// `uothree view`: the page it writes holds the scene the model holds, and a page too large for a holospace is refused.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scenes } from './scenes.mjs';

const tool = resolve(fileURLToPath(new URL('..', import.meta.url)));
const repo = resolve(tool, '..');
const cli = (...args) => spawnSync(process.execPath, [join(tool, 'cli.mjs'), ...args], { encoding: 'utf8', maxBuffer: 1 << 28 });
const copy = () => {
  const dir = mkdtempSync(join(tmpdir(), 'uothree-view-'));
  cpSync(repo, dir, { recursive: true, filter: (from) => !/[\\/](node_modules|\.prism|\.lexlean|\.git|tool|docs)([\\/]|$)/.test(from) });
  return dir;
};

test('view writes a page whose scene is the one generated from the model', () => {
  const dir = copy();
  try {
    const made = cli('view', dir, '--name', 'demo');
    assert.equal(made.status, 0, made.stderr);
    for (const file of ['index.html', 'page.css', 'viewer.js', 'scene.js']) assert.ok(existsSync(join(dir, 'app/view', file)), file);
    assert.ok(!existsSync(join(dir, 'app/view/app.js')));
    const script = readFileSync(join(dir, 'app/view/scene.js'), 'utf8');
    assert.ok(script.startsWith('globalThis.__uothree = {') && !script.includes('</'));
    const { meta, scene } = JSON.parse(script.slice('globalThis.__uothree = '.length, -2));
    assert.equal(meta.name, 'demo');
    assert.match(meta.label, /^blake3:[0-9a-f]{64}$/);
    assert.equal(cli('generate', dir, '--out', join(dir, 'scene.json')).status, 0);
    assert.deepEqual(scene, JSON.parse(readFileSync(join(dir, 'scene.json'), 'utf8')));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a scene too large to be a holospace page is refused by name', () => {
  const dir = copy();
  try {
    const scene = scenes.empty();
    scene.userData.image = `data:image/png;base64,${'A'.repeat(5000000)}`;
    writeFileSync(join(dir, 'big.json'), JSON.stringify(scene.toJSON()));
    assert.equal(cli('project', join(dir, 'big.json'), '--into', dir).status, 0);
    const refused = cli('view', dir);
    assert.equal(refused.status, 2);
    assert.match(refused.stderr, /view\.too-large/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
