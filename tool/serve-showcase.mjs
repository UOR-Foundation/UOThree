#!/usr/bin/env node
// Run several built Prism apps, each in its own local holospace, and print where each one opened.
//
//   node tool/serve-showcase.mjs <dir of app folders> [first port]
//
// Each app is run with `prism-code run . --no-open`, which checks the holo before it serves it.
import { readdirSync, existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const tool = dirname(fileURLToPath(import.meta.url));
const prism = join(tool, 'node_modules', 'prism-code', 'bin', 'prism-code.mjs');
const root = resolve(process.argv[2] ?? '.');
let port = Number(process.argv[3] ?? 4520);
for (const name of readdirSync(root).sort()) {
  const dir = join(root, name);
  if (!existsSync(join(dir, 'prism.toml'))) continue;
  const mine = port++;
  const child = spawn(process.execPath, [prism, 'run', '.', '--no-open', '--port', String(mine)], { cwd: dir });
  let seen = '';
  const read = (chunk) => {
    seen += chunk;
    const at = /http:\/\/127\.0\.0\.1:\d+\/holospace\S+/.exec(seen);
    if (at) { console.log(`${name}\n  ${at[0]}`); child.stdout.off('data', read); }
  };
  child.stdout.on('data', read);
  child.stderr.on('data', (chunk) => { if (/refused|error/i.test(String(chunk))) console.log(`${name}: ${String(chunk).trim().slice(0, 200)}`); });
}
