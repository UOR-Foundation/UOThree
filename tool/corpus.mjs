#!/usr/bin/env node
// Measure the rule lifter on the official Three.js examples: how many functions lift, and why the rest do not.
//
//   node tool/corpus.mjs <three.js checkout>/examples [--json out.json]
//
// It reads every examples/*.html, takes its module scripts, and gives each to liftSource. Nothing is run.
// The figures are measurements of this tool on that corpus, not claims about the examples.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { liftSource } from './src/rules.mjs';

const dir = resolve(process.argv[2] ?? '.');
const out = process.argv.includes('--json') ? process.argv[process.argv.indexOf('--json') + 1] : null;
const files = readdirSync(dir).filter((f) => f.endsWith('.html')).sort();

const total = { files: 0, withScript: 0, unparsed: 0, functions: 0, lifted: 0, carried: 0 };
const reasons = new Map();
const liftedNames = [];
const perKind = new Map();
for (const file of files) {
  total.files += 1;
  const html = readFileSync(join(dir, file), 'utf8');
  const scripts = [...html.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  if (!scripts.length) continue;
  total.withScript += 1;
  const kind = file.split('_')[0];
  const row = perKind.get(kind) ?? { files: 0, functions: 0, lifted: 0 };
  row.files += 1;
  for (const script of scripts) {
    let lifted;
    try { lifted = liftSource(script, file); } catch { total.unparsed += 1; continue; }
    total.functions += lifted.declared;
    total.lifted += lifted.functions.length;
    row.functions += lifted.declared;
    row.lifted += lifted.functions.length;
    for (const fn of lifted.functions) liftedNames.push(`${file}#${fn.name}`);
    for (const c of lifted.carried) {
      if (c.reason === 'top-level' || c.key.includes('#assert@')) continue;
      total.carried += 1;
      reasons.set(c.reason, (reasons.get(c.reason) ?? 0) + 1);
    }
  }
  perKind.set(kind, row);
}

const share = (n, of) => (of ? `${((100 * n) / of).toFixed(1)}%` : '-');
console.log(`examples ${total.files}, with a module script ${total.withScript}, scripts that did not parse ${total.unparsed}`);
console.log(`top-level functions ${total.functions}: lifted ${total.lifted} (${share(total.lifted, total.functions)}), carried ${total.carried}`);
console.log('\nwhy functions were carried:');
for (const [reason, n] of [...reasons].sort((a, b) => b[1] - a[1])) console.log(`  ${String(n).padStart(5)}  ${share(n, total.carried).padStart(6)}  ${reason}`);
console.log('\nby kind of example:');
for (const [kind, row] of [...perKind].sort((a, b) => b[1].functions - a[1].functions).slice(0, 8)) console.log(`  ${kind.padEnd(10)} ${String(row.files).padStart(4)} files  ${String(row.functions).padStart(5)} functions  ${row.lifted} lifted`);
console.log(`\nlifted: ${liftedNames.slice(0, 40).join(', ') || 'none'}`);
if (out) writeFileSync(out, `${JSON.stringify({ total, reasons: Object.fromEntries(reasons), perKind: Object.fromEntries(perKind), lifted: liftedNames }, null, 2)}\n`);
