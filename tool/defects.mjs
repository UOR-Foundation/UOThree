#!/usr/bin/env node
// Planted defects: a gate is evidence only after a defect shows it can fail (AGENTS.md, gate quality).
//
// Each defect is planted in a copy of this repository, never in the repository itself. The command named must then
// fail with the diagnostic named. A defect that passes is this script's failure: exit 1.
//
//   node tool/defects.mjs          run every defect, print one line each
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const tool = dirname(fileURLToPath(import.meta.url));
const repo = resolve(tool, '..');
const prism = join(tool, 'node_modules', 'prism-code', JSON.parse(readFileSync(join(tool, 'node_modules', 'prism-code', 'package.json'), 'utf8')).bin['prism-code']);

/** A fresh copy of the repository, without build output; the tool's dependencies stay where they are. */
function copy() {
  const dir = mkdtempSync(join(tmpdir(), 'uothree-defect-'));
  cpSync(repo, dir, { recursive: true, filter: (from) => !/[\\/](node_modules|\.prism|\.lexlean|\.git)([\\/]|$)/.test(from) });
  return dir;
}
const run = (args, cwd) => { const r = spawnSync(process.execPath, args, { cwd, encoding: 'utf8', maxBuffer: 1 << 26 }); return { code: r.status, text: `${r.stdout}${r.stderr}` }; };
const uothree = (dir, ...args) => run([join(tool, 'cli.mjs'), ...args], dir);
const prismCode = (dir, verb) => run([prism, verb, dir, '--json'], dir);
const edit = (dir, path, from, to) => {
  const text = readFileSync(join(dir, path), 'utf8');
  if (!text.includes(from)) throw new Error(`${path} does not hold the text this defect changes: ${from}`);
  writeFileSync(join(dir, path), text.replace(from, to));
};

const DEFECTS = [
  {
    name: 'a scene node whose parent comes after it',
    gate: 'prism-code check',
    expect: 'nodes0_well_formed',
    plant: (dir) => edit(dir, 'app/src/Scene.lex.tex', '(record Node {kind := 23, parent := 1,', '(record Node {kind := 23, parent := 9,'),
    probe: (dir) => prismCode(dir, 'check'),
  },
  {
    name: 'the same ill-formed scene, given to the generator',
    gate: 'uothree generate',
    expect: 'lex.ill-formed',
    plant: (dir) => edit(dir, 'app/src/Scene.lex.tex', '(record Node {kind := 23, parent := 1,', '(record Node {kind := 23, parent := 9,'),
    probe: (dir) => uothree(dir, 'generate', dir, '--out', join(dir, 'out.json')),
  },
  {
    name: 'a scene module reformatted by hand',
    gate: 'uothree generate',
    expect: 'lex.noncanonical',
    plant: (dir) => edit(dir, 'app/src/Scene.lex.tex', 'kind := 2,', 'kind :=  2,'),
    probe: (dir) => uothree(dir, 'generate', dir, '--out', join(dir, 'out.json')),
  },
  {
    name: 'a rule changed in the source but not in the model',
    gate: 'uothree check-rules',
    expect: 'stale: app/src/Rules.lex.tex',
    plant: (dir) => edit(dir, 'tool/fixtures/game-rules.js', 'kind === 1n ? 25n : 100n', 'kind === 1n ? 25n : 90n'),
    probe: (dir) => uothree(dir, 'check-rules', join(dir, 'tool/fixtures/game-rules.js'), '--against', dir),
  },
  {
    name: 'a rule changed so that its own assertion is false',
    gate: 'prism-code check',
    expect: 'assert_0',
    plant: (dir) => { edit(dir, 'tool/fixtures/game-rules.js', 'kind === 1n ? 25n : 100n', 'kind === 1n ? 25n : 90n'); uothree(dir, 'project-rules', join(dir, 'tool/fixtures/game-rules.js'), '--into', dir); },
    probe: (dir) => prismCode(dir, 'check'),
  },
  {
    name: 'a false claim about doubles: 0.1 + 0.2 === 0.3',
    gate: 'prism-code check',
    expect: 'assert_9',
    plant: (dir) => { edit(dir, 'tool/fixtures/game-rules.js', 'console.assert(0.1 + 0.2 === 0.30000000000000004);', 'console.assert(0.1 + 0.2 === 0.3);'); uothree(dir, 'project-rules', join(dir, 'tool/fixtures/game-rules.js'), '--into', dir); },
    probe: (dir) => prismCode(dir, 'check'),
  },
  {
    name: 'one byte of a vertex buffer changed',
    gate: 'uothree generate',
    expect: 'asset.label-mismatch',
    plant: (dir) => {
      uothree(dir, 'project', join(tool, 'fixtures/mesh.mjs'), '--into', dir);
      const assets = join(dir, 'app/view/assets');
      const file = join(assets, readdirSync(assets).sort()[0]);
      const bytes = readFileSync(file);
      bytes[5] ^= 1;
      writeFileSync(file, bytes);
    },
    probe: (dir) => uothree(dir, 'generate', dir, '--out', join(dir, 'out.json')),
  },
  {
    name: 'the app answering Mesh with the wrong kind',
    gate: 'prism-code build',
    expect: '"ok": false',
    plant: (dir) => edit(dir, 'app/src/App.lex.tex', '(if (kind =? 13) then (prim utf8_encode "kind 13" : Bytes)', '(if (kind =? 13) then (prim utf8_encode "kind 12" : Bytes)'),
    probe: (dir) => prismCode(dir, 'build'),
  },
  {
    name: 'a refusal registered with a text the app does not answer',
    gate: 'prism-code build',
    expect: 'contract.',
    plant: (dir) => edit(dir, 'model/ids.toml', 'failure = "refused three.unknown-type"', 'failure = "refused something-else"'),
    probe: (dir) => prismCode(dir, 'build'),
  },
];

let failed = 0;
for (const defect of DEFECTS) {
  const dir = copy();
  try {
    defect.plant(dir);
    const { code, text } = defect.probe(dir);
    const caught = code !== 0 && text.includes(defect.expect);
    if (!caught) failed += 1;
    console.log(`${caught ? 'caught ' : 'MISSED '} ${defect.name}\n         ${defect.gate} exited ${code}${caught ? `, naming ${defect.expect}` : `; expected a failure naming ${defect.expect}\n${text.slice(0, 600)}`}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
console.log(failed ? `${failed} of ${DEFECTS.length} defects were not caught` : `all ${DEFECTS.length} planted defects were caught`);
process.exit(failed ? 1 : 0);
