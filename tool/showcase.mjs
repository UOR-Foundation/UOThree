#!/usr/bin/env node
// Make a Prism app out of one Three.js scene: this repository's own app (the routing model, started with
// npx prism-code@latest init) with that scene projected into it and a page that draws it.
//
//   node tool/showcase.mjs <scene.json> --out <dir> [--name <title>]
//
// Then, in <dir>: npx prism-code lock && npx prism-code build && npx prism-code verify && npx prism-code run
import { cpSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const tool = dirname(fileURLToPath(import.meta.url));
const repo = resolve(tool, '..');
const args = process.argv.slice(2);
const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const scene = args[0] && resolve(args[0]);
const out = flag('--out') && resolve(flag('--out'));
if (!scene || !out) { console.error('usage: node tool/showcase.mjs <scene.json> --out <dir> [--name <title>]'); process.exit(64); }

rmSync(out, { recursive: true, force: true });
cpSync(repo, out, { recursive: true, filter: (from) => !/[\\/](node_modules|\.prism|\.lexlean|\.git|tool|docs)([\\/]|$)/.test(from) });
const run = (...argv) => { const r = spawnSync(process.execPath, [join(tool, 'cli.mjs'), ...argv], { stdio: 'inherit' }); if (r.status !== 0) process.exit(r.status ?? 1); };
run('project', scene, '--into', out);
run('view', out, ...(flag('--name') ? ['--name', flag('--name')] : []));
