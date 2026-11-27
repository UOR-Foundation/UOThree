// The label loader: `view` writes a page that holds no scene, `push` writes a store, and the loader rebuilds from the
// store exactly the scene the model generates, refusing every byte that is not its label.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { kappa } from 'prism-code';
import { LoaderRefusal, labelSource, loadScene, storeAddress } from '../viewer/loader.mjs';
import { scenes } from './scenes.mjs';

const tool = resolve(fileURLToPath(new URL('..', import.meta.url)));
const repo = resolve(tool, '..');
const STORE = 'http://127.0.0.1:4540/';
const cli = (...args) => spawnSync(process.execPath, [join(tool, 'cli.mjs'), ...args], { encoding: 'utf8', maxBuffer: 1 << 28 });
const copy = () => {
  const dir = mkdtempSync(join(tmpdir(), 'uothree-view-'));
  cpSync(repo, dir, { recursive: true, filter: (from) => !/[\\/](node_modules|\.prism|\.lexlean|\.git|tool|docs)([\\/]|$)/.test(from) });
  return dir;
};
const configOf = (dir) => { const text = readFileSync(join(dir, 'app/view/scene.js'), 'utf8'); return JSON.parse(text.slice('globalThis.__uothree = '.length, -2)); };
const pageBytes = (dir) => ['index.html', 'page.css', 'viewer.js', 'scene.js'].reduce((n, f) => n + readFileSync(join(dir, 'app/view', f)).length, 0);
/** A fetch that serves a store folder at STORE, as an http server would. */
const storeFetch = (folder) => async (url) => {
  const name = basename(new URL(url).pathname);
  const path = join(folder, name);
  if (!existsSync(path)) return { ok: false };
  // A small file's Buffer can be a view into a shared pool: copy out exactly its own bytes.
  const bytes = readFileSync(path);
  return { ok: true, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) };
};
const refused = async (promise, code) => assert.rejects(promise, (e) => e instanceof LoaderRefusal && e.code === code, code);

/** An app with `scene` projected into it, its page written and its store pushed. */
function made(scene) {
  const dir = copy();
  writeFileSync(join(dir, 'scene.json'), JSON.stringify(scene.toJSON()));
  for (const args of [['project', join(dir, 'scene.json'), '--into', dir], ['view', dir, '--store', STORE, '--name', 'demo'], ['push', dir, '--into', join(dir, 'store')]]) {
    const run = cli(...args);
    assert.equal(run.status, 0, `${args[0]}: ${run.stderr}`);
  }
  return dir;
}

test('the page holds the scene\'s label and stores, nothing of the scene; the model answers scene with the same label', () => {
  const dir = made(scenes.buffersLinesPoints());
  try {
    const config = configOf(dir);
    assert.match(config.scene, /^blake3:[0-9a-f]{64}$/);
    assert.deepEqual(config.stores, [STORE]);
    assert.ok(readFileSync(join(dir, 'app/view/scene.js')).length < 2000);
    const model = readFileSync(join(dir, 'app/src/App.lex.tex'), 'utf8');
    assert.ok(model.includes(`body: (prim utf8_encode "${config.scene}" : Bytes)`));
    assert.ok(model.includes(`request := (prim utf8_encode "scene" : Bytes), response := (prim utf8_encode "${config.scene}" : Bytes)`));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the store holds the skeleton and every asset under its label, and the loader rebuilds exactly what generate writes', async () => {
  const dir = made(scenes.buffersLinesPoints());
  try {
    const folder = join(dir, 'store');
    for (const name of readdirSync(folder)) assert.equal(kappa(readFileSync(join(folder, name))), `blake3:${name}`, name);
    assert.equal(cli('generate', dir, '--out', join(dir, 'generated.json')).status, 0);
    const config = configOf(dir);
    const loaded = await loadScene(config.scene, labelSource({ stores: config.stores, fetch: storeFetch(folder), hash: kappa }));
    assert.deepEqual(loaded.json, JSON.parse(readFileSync(join(dir, 'generated.json'), 'utf8')));
    assert.ok(loaded.assets > 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the page is the same size for a small scene and one with 5 MB of image data, which was refused before', () => {
  const big = scenes.empty();
  big.userData.image = `data:image/png;base64,${'A'.repeat(5000000)}`;
  const small = made(scenes.empty());
  const large = made(big);
  try {
    assert.equal(pageBytes(large) - pageBytes(small), configOf(large).meta.skeleton.toString().length - configOf(small).meta.skeleton.toString().length + configOf(large).meta.assets.toString().length - configOf(small).meta.assets.toString().length);
    assert.ok(pageBytes(large) < 1000000);
  } finally { for (const d of [small, large]) rmSync(d, { recursive: true, force: true }); }
});

test('bytes that are not their label are never used: a changed byte, a missing object, a store that is not https', async () => {
  const dir = made(scenes.buffersLinesPoints());
  try {
    const folder = join(dir, 'store');
    const config = configOf(dir);
    const asset = readdirSync(folder).find((name) => `blake3:${name}` !== config.scene);
    const bytes = readFileSync(join(folder, asset));
    bytes[5] ^= 1;
    writeFileSync(join(folder, asset), bytes);
    await refused(loadScene(config.scene, labelSource({ stores: config.stores, fetch: storeFetch(folder), hash: kappa })), 'loader.not-the-label');
    rmSync(join(folder, asset));
    await refused(loadScene(config.scene, labelSource({ stores: config.stores, fetch: storeFetch(folder), hash: kappa })), 'loader.missing');
    assert.throws(() => storeAddress('http://example.com/store/'), (e) => e.code === 'loader.store');
    assert.equal(storeAddress('https://raw.githubusercontent.com/o/r/HEAD'), 'https://raw.githubusercontent.com/o/r/HEAD/');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a second store is asked when the first serves other bytes, and a kept copy is used without fetching', async () => {
  const dir = made(scenes.buffersLinesPoints());
  try {
    const folder = join(dir, 'store');
    const config = configOf(dir);
    const bad = join(dir, 'bad');
    cpSync(folder, bad, { recursive: true });
    for (const name of readdirSync(bad)) writeFileSync(join(bad, name), 'not the bytes');
    const both = async (url) => (url.startsWith('http://127.0.0.1:1/') ? storeFetch(bad) : storeFetch(folder))(url);
    const kept = new Map();
    const cache = { get: async (name) => kept.get(name) ?? null, set: async (name, bytes) => { kept.set(name, bytes); } };
    let fetched = 0;
    const first = await loadScene(config.scene, labelSource({ stores: ['http://127.0.0.1:1/', STORE], fetch: both, hash: kappa, cache, onFetched: () => { fetched += 1; } }));
    assert.ok(fetched > 0 && kept.size === fetched);
    let again = 0;
    const second = await loadScene(config.scene, labelSource({ stores: [STORE], fetch: async () => { again += 1; return { ok: false }; }, hash: kappa, cache }));
    assert.equal(again, 0);
    assert.deepEqual(second.json, first.json);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('view without a store is refused by name', () => {
  const dir = copy();
  try {
    const run = cli('view', dir);
    assert.equal(run.status, 2);
    assert.match(run.stderr, /loader\.store/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
