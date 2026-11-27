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
import { emitParts, parseParts } from './src/lex.mjs';
const emit = (doc) => emitParts(doc).map((p) => p.text).join('\u0000');
const parse = (text) => parseParts(text.split('\u0000'));
import * as THREE from 'three';

// Node has no DOM: images are given an element that never loads, which is all the loader needs to build the scene.
globalThis.document ??= { createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, set src(value) {} }) };
const kindsOf = (root) => { const seen = []; root.traverse((o) => seen.push(`${o.type}:${o.geometry?.attributes?.position?.count ?? '-'}`)); return seen.join(' '); };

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
    // Equal bytes are not enough: the generated JSON must load with Three's own loader into the scene the original
    // loads into, object by object, with the same vertex counts.
    let original = null;
    try { original = kindsOf(new THREE.ObjectLoader().parse(JSON.parse(text))); } catch (error) { row.threeCannot = String(error.message).slice(0, 70); }
    if (original !== null) {
      try { row.loads = kindsOf(new THREE.ObjectLoader().parse(generated)) === original; } catch (error) { row.loads = false; row.loadError = String(error.message).slice(0, 70); }
      row.exact = row.exact && row.loads;
    }
    Object.assign(row, { nodes: doc.nodes.length, entries: doc.entries.length, assets: assets.size, assetBytes: [...assets.values()].reduce((n, b) => n + b.length, 0), module: lex.length, label: digestOf(doc) });
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    row.refused = `${error.code} at ${error.path.slice(0, 60)}`;
  }
  rows.push(row);
}

for (const r of rows) {
  if (r.refused) console.log(`refused  ${r.name.padEnd(38)} ${r.refused}`);
  else if (r.threeCannot) console.log(`${r.exact ? 'exact* ' : 'DIFFERS'}  ${r.name.padEnd(38)} three cannot load its own JSON either: ${r.threeCannot}`);
  else console.log(`${r.exact ? 'exact  ' : r.loads === false ? 'NO LOAD' : 'DIFFERS'}  ${r.name.padEnd(38)} ${String(r.nodes).padStart(5)} nodes ${String(r.entries).padStart(6)} entries ${String(r.assets).padStart(3)} assets ${kb(r.assetBytes).padStart(9)}  module ${kb(r.module).padStart(8)}  ${r.projectMs.toFixed(0).padStart(5)} ms out, ${r.generateMs.toFixed(0).padStart(4)} ms back`);
}
const exact = rows.filter((r) => r.exact).length;
const threeLimit = rows.filter((r) => r.threeCannot).length;
const refused = rows.filter((r) => r.refused).length;
console.log(`\n${rows.length} scenes: ${exact} exact (${threeLimit} of them marked *: exact as JSON, but three cannot load the original JSON either), ${refused} refused, ${rows.length - exact - refused} differ`);
process.exit(rows.length - exact - refused ? 1 : 0);
