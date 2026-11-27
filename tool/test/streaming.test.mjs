// Streaming checks: a large asset is checked piece by piece as it arrives, against its plain BLAKE3 label.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { kappa } from 'prism-code';
import { openHasher } from '../viewer/hasher.mjs';
import { LoaderRefusal, labelSource, loadScene, streamScene } from '../viewer/loader.mjs';
import { PIECE, tableOf } from '../viewer/pieces.mjs';
import { scenes } from './scenes.mjs';

const tool = resolve(fileURLToPath(new URL('..', import.meta.url)));
const repo = resolve(tool, '..');
const STORE = 'http://127.0.0.1:4540/';
const cli = (...args) => spawnSync(process.execPath, [join(tool, 'cli.mjs'), ...args], { encoding: 'utf8', maxBuffer: 1 << 28 });
const configOf = (dir) => { const text = readFileSync(join(dir, 'app/view/scene.js'), 'utf8'); return JSON.parse(text.slice('globalThis.__uothree = '.length, -2)); };

/** An app whose scene holds a 3.5 MB image and a 1.6 MB vertex buffer: both more than one piece. */
function bigApp() {
  const dir = mkdtempSync(join(tmpdir(), 'uothree-stream-'));
  cpSync(repo, dir, { recursive: true, filter: (from) => !/[\\/](node_modules|\.prism|\.lexlean|\.git|tool|docs)([\\/]|$)/.test(from) });
  const scene = scenes.buffersLinesPoints();
  scene.userData.image = `data:image/png;base64,${'Q'.repeat(3500000)}`;
  const big = scene.children[0].geometry.clone();
  big.setAttribute('position', new big.attributes.position.constructor(new Float32Array(3 * 140000).map((_, i) => Math.sin(i)), 3));
  scene.children[0].geometry = big;
  writeFileSync(join(dir, 'scene.json'), JSON.stringify(scene.toJSON()));
  for (const args of [['project', join(dir, 'scene.json'), '--into', dir], ['view', dir, '--store', STORE], ['push', dir, '--into', join(dir, 'store')]]) assert.equal(cli(...args).status, 0, args[0]);
  return dir;
}

/** A fetch that serves a store folder, streaming each answer in 64 KiB parts, and counts the bytes it sent. */
function streamingFetch(folder, sent = { bytes: 0 }) {
  return async (url) => {
    const path = join(folder, basename(new URL(url).pathname));
    if (!existsSync(path)) return { ok: false };
    const bytes = new Uint8Array(readFileSync(path));
    let at = 0;
    const body = new ReadableStream({
      pull(controller) {
        if (at >= bytes.length) { controller.close(); return; }
        const part = bytes.slice(at, at + 65536);
        at += part.length;
        sent.bytes += part.length;
        controller.enqueue(part);
      },
    });
    return { ok: true, body, arrayBuffer: async () => bytes.buffer.slice(0) };
  };
}

const big = bigApp();
const folder = join(big, 'store');
const config = configOf(big);
const largest = readdirSync(folder).filter((n) => !n.endsWith('.pieces')).sort((a, b) => readFileSync(join(folder, b)).length - readFileSync(join(folder, a)).length)[0];
test.after(() => rmSync(big, { recursive: true, force: true }));

test('push writes a piece table for each object of more than one piece, and the table is the one the JavaScript code computes', async () => {
  const tables = readdirSync(folder).filter((n) => n.endsWith('.pieces'));
  assert.equal(tables.length, 2);
  for (const name of tables) assert.deepEqual(new Uint8Array(readFileSync(join(folder, name))), tableOf(new Uint8Array(readFileSync(join(folder, name.slice(0, -7))))));
  assert.equal((await openHasher()).engine, 'wasm');
});

test('streamed and checked piece by piece, the scene is exactly what generate writes, by either hasher', async () => {
  assert.equal(cli('generate', big, '--out', join(big, 'generated.json')).status, 0);
  const want = JSON.parse(readFileSync(join(big, 'generated.json'), 'utf8'));
  for (const hasher of [await openHasher(), { kappa, piece: undefined }]) {
    let pieces = 0;
    const loaded = await loadScene(config.scene, labelSource({ stores: config.stores, fetch: streamingFetch(folder), hasher, onPiece: () => { pieces += 1; } }));
    assert.deepEqual(loaded.json, want);
    assert.ok(pieces >= 6, `${pieces} pieces checked`);
  }
});

test('a changed byte in the second piece stops the download there, long before the end', async () => {
  const copy = join(big, 'bad');
  cpSync(folder, copy, { recursive: true });
  const bytes = readFileSync(join(copy, largest));
  bytes[PIECE + 12345] ^= 1;
  writeFileSync(join(copy, largest), bytes);
  const sent = { bytes: 0 };
  const source = labelSource({ stores: config.stores, fetch: streamingFetch(copy, sent), hasher: await openHasher() });
  await assert.rejects(source(`blake3:${largest}`, bytes.length), (e) => e instanceof LoaderRefusal && e.code === 'loader.not-the-label');
  // The stream reads one part ahead of the check, so the refusal lands within a few 64 KiB parts of the bad piece.
  assert.ok(sent.bytes < 2 * PIECE + 3 * 65536, `${sent.bytes} of ${bytes.length} bytes were sent before the refusal`);
});

test('a missing or wrong piece table is not trusted: the object is then checked whole, and still loads', async () => {
  for (const damage of ['missing', 'wrong']) {
    const copy = join(big, damage);
    cpSync(folder, copy, { recursive: true });
    const table = join(copy, `${largest}.pieces`);
    if (damage === 'missing') rmSync(table);
    else { const t = readFileSync(table); t[3] ^= 1; writeFileSync(table, t); }
    const size = readFileSync(join(copy, largest)).length;
    const got = await labelSource({ stores: config.stores, fetch: streamingFetch(copy), hasher: await openHasher() })(`blake3:${largest}`, size);
    assert.equal(kappa(got), `blake3:${largest}`, damage);
  }
});

test('the streaming load draws the structure first: the skeleton with placeholders, then each vertex buffer in turn', async () => {
  const order = [];
  const isProgressive = (p) => p[0] === 'geometries' && p[3] === 'attributes' && p[5] === 'array';
  const result = await streamScene(config.scene, labelSource({ stores: config.stores, fetch: streamingFetch(folder), hasher: await openHasher() }), {
    isProgressive,
    placeholder: () => [],
    onReady: (skeleton, later) => { order.push(`ready ${later.length}`); assert.ok(skeleton.geometries.some((g) => g.data?.attributes?.position?.array?.length === 0)); },
    onAsset: (group, bytes) => order.push(`asset ${bytes.length}`),
  });
  assert.ok(result.streamed > 0 && result.required > 0);
  assert.match(order[0], /^ready /);
  const sizes = order.slice(1).map((s) => Number(s.split(' ')[1]));
  assert.equal(sizes.length, result.streamed);
});
