#!/usr/bin/env node
// Hold the scene translator to scenes captured from real Three.js pages.
//
//   node tool/scenes-corpus.mjs <dir of scene .json files>
//
// For each scene: Three.js JSON -> canonical document -> LexLean module -> document -> Three.js JSON -> document.
// It passes when the module reads back to the same document, and the generated JSON projects to the same document
// and the same module. A scene the translator refuses is reported with its refusal; that is an answer, not a pass.
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Refusal, canonicalBytes, digestOf, fromCanonical, toCanonical } from './src/canon.mjs';
import { emit, parse } from './src/lex.mjs';

const dir = resolve(process.argv[2] ?? 'captured');
const same = (a, b) => Buffer.compare(Buffer.from(canonicalBytes(a)), Buffer.from(canonicalBytes(b))) === 0;
const kb = (n) => `${(n / 1024).toFixed(0)} KB`;
const rows = [];
for (const file of readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
  const name = file.replace('.json', '');
  const text = readFileSync(join(dir, file), 'utf8');
  const row = { name, source: text.length };
  try {
    const started = performance.now();
    const assets = new Map();
    const doc = toCanonical(JSON.parse(text), assets);
    const lex = emit(doc);
    row.projectMs = performance.now() - started;
    const back = performance.now();
    const read = parse(lex);
    const generated = fromCanonical(read, assets);
    row.generateMs = performance.now() - back;
    const again = toCanonical(generated, new Map());
    row.exact = same(read, doc) && same(again, doc) && emit(again) === lex;
    Object.assign(row, { nodes: doc.nodes.length, entries: doc.entries.length, assets: assets.size, assetBytes: [...assets.values()].reduce((n, b) => n + b.length, 0), module: lex.length, label: digestOf(doc) });
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    row.refused = `${error.code} at ${error.path.slice(0, 60)}`;
  }
  rows.push(row);
}

for (const r of rows) {
  if (r.refused) console.log(`refused  ${r.name.padEnd(38)} ${r.refused}`);
  else console.log(`${r.exact ? 'exact  ' : 'DIFFERS'}  ${r.name.padEnd(38)} ${String(r.nodes).padStart(5)} nodes ${String(r.entries).padStart(6)} entries ${String(r.assets).padStart(3)} assets ${kb(r.assetBytes).padStart(9)}  module ${kb(r.module).padStart(8)}  ${r.projectMs.toFixed(0).padStart(5)} ms out, ${r.generateMs.toFixed(0).padStart(4)} ms back`);
}
const exact = rows.filter((r) => r.exact).length;
const refused = rows.filter((r) => r.refused).length;
console.log(`\n${rows.length} scenes: ${exact} exact, ${refused} refused, ${rows.length - exact - refused} differ`);
process.exit(rows.length - exact - refused ? 1 : 0);
