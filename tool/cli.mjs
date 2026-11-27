#!/usr/bin/env node
// uothree: canonical translation between Three.js and LexLean models.
//
// Scenes:
//   uothree project <scene.json | scene.mjs> --into <prism-app>   Three.js -> LexLean
//   uothree generate <prism-app> --out <scene.json>               LexLean -> Three.js
//   uothree check <scene.json | scene.mjs> --against <prism-app>  exit 1 when the model is not the scene's projection
//   uothree view <prism-app> --store <url>...                     write the app's page: a viewer that fetches the scene by label
//   uothree push <prism-app> --into <dir>                         write the scene's objects into a Prism store folder
// Rules:
//   uothree project-rules <rules.js> --into <prism-app>           JavaScript -> LexLean, with frontier.toml
//   uothree generate-rules <prism-app> --out <rules.mjs>          LexLean -> JavaScript
//   uothree check-rules <rules.js> --against <prism-app>          exit 1 when the model is not the file's projection
//
// A scene.json is what scene.toJSON() returns. A scene.mjs exports a function (default, or named `scene`) that
// returns a THREE.Scene; it is run here, in this process, to take its toJSON. A rules file is only read, never run.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { basename, dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { kappa } from 'prism-code';
import { openHasher } from './viewer/hasher.mjs';
import { piecesOf, tableOf } from './viewer/pieces.mjs';
import { Refusal, digestOf, fromCanonical, toCanonical } from './src/canon.mjs';
import { emitParts, parseParts, theoremNames } from './src/lex.mjs';
import { emitFloat, emitRules, frontier, generateJs, liftSource, needsFloat, parseRules, ruleTheoremNames } from './src/rules.mjs';

const FLOAT = { id: 'RUL-02', statement: 'The float model gives the IEEE 754 result on each fixed case it states' };

const SCENE = { module: 'Scene', id: 'SCN-01', statement: 'Every node and entry of the lifted scene is well formed' };
const RULES = { module: 'Rules', id: 'RUL-01', statement: 'Every assertion the rules file makes about its lifted functions holds' };

/** lexlean.toml with one more entry point. LexLean wants them unique and sorted. */
/** lexlean.toml with exactly these entry points for the scene's modules, and every other entry point kept. */
function withSceneEntries(config, module, entries) {
  return config.replace(/entrypoints = \[([^\]]*)\]/, (_, inner) => {
    const others = inner.split(',').map((s) => s.trim()).filter((s) => s && !new RegExp(`^"src/${module}\\d*\\.lex\\.tex"$`).test(s));
    return `entrypoints = [${[...new Set([...others, ...entries.map((e) => `"${e}"`)])].sort().join(', ')}]`;
  });
}

function withEntry(config, entry) {
  return config.replace(/entrypoints = \[([^\]]*)\]/, (_, inner) => {
    const all = new Set([...inner.split(',').map((s) => s.trim()).filter(Boolean), `"${entry}"`]);
    return `entrypoints = [${[...all].sort().join(', ')}]`;
  });
}

/** model/ids.toml with one block of rows between markers, written again each time. An empty block removes it. */
function withRows(ids, tag, rows) {
  const begin = `# uothree:${tag}:begin (written by uothree; do not edit between the markers)`;
  const end = `# uothree:${tag}:end`;
  const from = ids.indexOf(begin);
  const block = rows ? `${begin}\n${rows}${end}` : '';
  // A block already there is written again where it stands, so two projections never trade places.
  if (from >= 0 && block) return `${ids.slice(0, from)}${block}${ids.slice(ids.indexOf(end, from) + end.length)}`;
  const rest = (from < 0 ? ids : `${ids.slice(0, from)}${ids.slice(ids.indexOf(end, from) + end.length)}`).trimEnd();
  return block ? `${rest}\n\n${block}\n` : `${rest}\n`;
}

const row = ({ id, statement }, suite, theorems) => `[[id]]\nid = "${id}"\nlevel = "build"\nsuite = "${suite}"\nstatement = "${statement}"\ntheorems = [${theorems.map((n) => `"${n}"`).join(', ')}]\n`;

async function readScene(source) {
  const path = resolve(source);
  if (path.endsWith('.json')) return JSON.parse(readFileSync(path, 'utf8'));
  const loaded = await import(pathToFileURL(path).href);
  const build = loaded.default ?? loaded.scene;
  if (typeof build !== 'function') throw new Refusal('three.not-a-scene', source, 'the module exports no function that returns a scene');
  const scene = await build();
  scene.updateMatrixWorld(true);
  return scene.toJSON();
}

/** The files a scene projection is: path relative to the Prism app, and text. */
function sceneProjection(json, appDir) {
  const assets = new Map();
  const doc = toCanonical(json, assets);
  const read = (path) => readFileSync(join(appDir, path), 'utf8');
  const { module, id, statement } = SCENE;
  const parts = emitParts(doc, module);
  const files = new Map([
    ['app/lexlean.toml', withSceneEntries(read('app/lexlean.toml'), module, parts.map((p) => `src/${p.module}.lex.tex`))],
    ['model/ids.toml', withRows(read('model/ids.toml'), 'scene', row(SCENE, 'scene', theoremNames(doc, module)))],
    ['features/suites/scene.feature', `Feature: scene\n\n  The Three.js scene lifted into app/src/${module}.lex.tex by uothree. The model holds ${doc.nodes.length} nodes and\n  ${doc.entries.length} entries; its label is ${digestOf(doc)}.\n\n  @${id} @build\n  Scenario: ${statement}\n    Given the scene model in app/src/${module}.lex.tex\n    When prism-code check has Lean's kernel prove every theorem ${id} names\n    Then each node's parent comes before it, its references are in range and its matrix is 16 finite numbers or absent\n    And each entry names only entries before it, its tag is one of the nine and its number is not NaN\n`],
  ]);
  for (const part of parts) files.set(`app/src/${part.module}.lex.tex`, part.text);
  // A part left from a larger scene projected before is removed: null means the file must not be there.
  for (const name of readdirSync(join(appDir, 'app', 'src'))) if (new RegExp(`^${module}\\d+\\.lex\\.tex$`).test(name) && !files.has(`app/src/${name}`)) files.set(`app/src/${name}`, null);
  // An asset is a file named by its label, beside the model. The page made by `view` carries the scene itself.
  for (const [label, bytes] of assets) files.set(assetPath(label), bytes);
  return { doc, files, assets, parts };
}

/** The files a rules projection is. */
function rulesProjection(source, file, appDir) {
  const lifted = liftSource(source, file);
  const read = (path) => readFileSync(join(appDir, path), 'utf8');
  const { module, id, statement } = RULES;
  const names = ruleTheoremNames(lifted, module);
  // Rules over numbers need the float model beside them: float/float.js, lifted by this same tool.
  const float = needsFloat(lifted) ? emitFloat(readFileSync(new URL('./float/float.js', import.meta.url), 'utf8')) : null;
  let config = withEntry(read('app/lexlean.toml'), `src/${module}.lex.tex`);
  let rows = names.length ? row(RULES, 'rules', names) : '';
  const files = new Map([[`app/src/${module}.lex.tex`, emitRules(lifted, module)], ['frontier.toml', frontier(file, lifted, module, source)]]);
  if (float) {
    config = withEntry(config, 'src/Float.lex.tex');
    rows += `\n${row(FLOAT, 'rules', ruleTheoremNames(float.lifted, 'Float'))}`;
    files.set('app/src/Float.lex.tex', float.text);
  }
  files.set('app/lexlean.toml', config);
  files.set('model/ids.toml', withRows(read('model/ids.toml'), 'rules', rows));
  if (names.length) {
    files.set('features/suites/rules.feature', `Feature: rules\n\n  The rules lifted from ${file} into app/src/${module}.lex.tex by uothree: ${lifted.functions.length} functions lifted, and\n  ${lifted.carried.length} things carried, each listed with its reason in frontier.toml.\n\n  @${id} @build\n  Scenario: ${statement}\n    Given the rules model in app/src/${module}.lex.tex\n    When prism-code check has Lean's kernel decide every theorem ${id} names\n    Then each of the ${names.length} assertions is true of the model's own definitions\n${float ? `\n  @${FLOAT.id} @build\n  Scenario: ${FLOAT.statement}\n    Given the float model in app/src/Float.lex.tex, lifted from float/float.js\n    When prism-code check has Lean's kernel decide every theorem ${FLOAT.id} names\n    Then each case, 0.1 + 0.2 among them, gives the bit pattern IEEE 754 binary64 gives\n` : ''}`);
  }
  return { lifted, files };
}

/** The most a page may be and still open in a holospace, less room for the files the build adds. */
const VIEW_BYTES = 4000000;
const assetPath = (label) => `app/assets/${label.slice(7)}.bin`;
/** The label of the asset an entry names, or null: numbers and text (tags 9, 10) are the label; a typed buffer (11) is its kind, then the label. */
const assetLabelOf = (e) => (e.tag === 9 || e.tag === 10 ? `blake3:${Buffer.from(e.text).toString('hex')}` : e.tag === 11 ? `blake3:${Buffer.from(e.text.subarray(1)).toString('hex')}` : null);
const flag = (args, name) => { const i = args.indexOf(name); return i < 0 ? undefined : args[i + 1]; };
const write = (appDir, files) => {
  for (const [path, text] of files) {
    if (text === null) { rmSync(join(appDir, path), { force: true }); continue; }
    mkdirSync(dirname(join(appDir, path)), { recursive: true });
    writeFileSync(join(appDir, path), text);
  }
};
const same = (had, want) => (typeof want === 'string' ? had.toString('utf8') === want : Buffer.compare(had, Buffer.from(want)) === 0);
const staleIn = (appDir, files) => [...files].filter(([path, want]) => (want === null ? existsSync(join(appDir, path)) : !existsSync(join(appDir, path)) || !same(readFileSync(join(appDir, path)), want))).map(([path]) => path);

/** A Prism app's scene, read from its model: the document, and the Three.js JSON generated from it. */
function readModel(app) {
  const source = join(app, 'app', 'src');
  const texts = [readFileSync(join(source, `${SCENE.module}.lex.tex`), 'utf8')];
  while (existsSync(join(source, `${SCENE.module}${texts.length}.lex.tex`))) texts.push(readFileSync(join(source, `${SCENE.module}${texts.length}.lex.tex`), 'utf8'));
  const doc = parseParts(texts);
  const asset = (label) => (existsSync(join(app, assetPath(label))) ? new Uint8Array(readFileSync(join(app, assetPath(label)))) : undefined);
  return { doc, scene: fromCanonical(doc, asset), parts: texts.length, asset };
}

/** The scene's skeleton: the JSON generated from the model with each asset a reference by label, and its label. */
function skeletonOf(app) {
  const { doc, asset } = readModel(app);
  const bytes = new TextEncoder().encode(JSON.stringify(fromCanonical(doc, asset, { refs: true })));
  return { doc, bytes, label: kappa(bytes) };
}

async function main([verb, target, ...rest]) {
  const started = performance.now();
  const ms = () => `${(performance.now() - started).toFixed(0)} ms`;
  const into = flag(rest, '--into') && resolve(flag(rest, '--into'));
  const against = flag(rest, '--against') && resolve(flag(rest, '--against'));
  const out = flag(rest, '--out') && resolve(flag(rest, '--out'));

  if (verb === 'project' && target && into) {
    const { doc, files, assets, parts } = sceneProjection(await readScene(target), into);
    write(into, files);
    console.log(`projected ${doc.nodes.length} nodes, ${doc.entries.length} entries, ${assets.size} assets, ${parts.length} module${parts.length === 1 ? '' : 's'}, ${theoremNames(doc).length} theorems in ${ms()}`);
    console.log(`scene ${digestOf(doc)}\nnext: npx prism-code lock && npx prism-code build`);
    return 0;
  }
  if (verb === 'generate' && target && out) {
    const { doc, scene } = readModel(resolve(target));
    writeFileSync(out, `${JSON.stringify(scene)}\n`);
    console.log(`generated ${doc.nodes.length} objects in ${ms()} from scene ${digestOf(doc)}`);
    return 0;
  }
  if (verb === 'view' && target) {
    // The page is the viewer and nothing of the scene but its label. The page fetches the skeleton and each asset by
    // label from the stores named here, and checks every byte. The model answers `scene` with the same label, so the
    // page can check its label against the verified holo before it uses anything.
    const app = resolve(target);
    const { doc, bytes, label } = skeletonOf(app);
    const stores = rest.flatMap((arg, i) => (arg === '--store' && rest[i + 1] ? [rest[i + 1]] : []));
    if (!stores.length) throw new Refusal('loader.store', '$', 'name at least one store the page may fetch from: --store <https address>');
    const view = join(app, 'app', 'view');
    const meta = { name: flag(rest, '--name') ?? 'Three.js scene', label: digestOf(doc), objects: doc.nodes.length, entries: doc.entries.length, assets: doc.entries.filter((e) => assetLabelOf(e)).length, theorems: theoremNames(doc).length, skeleton: bytes.length };
    const body = JSON.stringify({ meta, scene: label, stores }).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
    mkdirSync(view, { recursive: true });
    rmSync(join(view, 'app.js'), { force: true });
    for (const file of ['index.html', 'page.css', 'viewer.js']) copyFileSync(fileURLToPath(new URL(`./viewer/${file}`, import.meta.url)), join(view, file));
    writeFileSync(join(view, 'scene.js'), `globalThis.__uothree = ${body};\n`);
    // The model's answer to `scene`, and the vector that replays it.
    const model = join(app, 'app', 'src', 'App.lex.tex');
    const before = readFileSync(model, 'utf8');
    const after = before
      .replace(/(name: sceneLabel,\n  parameters: \[\],\n  result: Bytes,\n  body: \(prim utf8_encode ")[^"]*(" : Bytes\))/, `$1${label}$2`)
      .replace(/(request := \(prim utf8_encode "scene" : Bytes\), response := \(prim utf8_encode ")[^"]*(" : Bytes\))/, `$1${label}$2`);
    if (!after.includes(`"${label}" : Bytes)}`) || !after.includes(`body: (prim utf8_encode "${label}" : Bytes)`)) throw new Refusal('view.model', model, 'the model has no scene route to answer with the label');
    writeFileSync(model, after);
    const page = ['index.html', 'page.css', 'viewer.js', 'scene.js'].reduce((n, file) => n + readFileSync(join(view, file)).length, 0);
    console.log(`wrote a ${(page / 1024).toFixed(0)} KB page for ${meta.objects} objects; the scene is ${label} (${(bytes.length / 1024).toFixed(0)} KB of skeleton and ${meta.assets} assets, fetched by label) in ${ms()}`);
    console.log(`next: node tool/cli.mjs push ${target} --into <store folder>, then npx prism-code build`);
    return 0;
  }
  if (verb === 'push' && target && into) {
    // A Prism store as holospace reads one (stores.mjs): each object a file named by the hex of its label.
    const app = resolve(target);
    const { doc, bytes, label } = skeletonOf(app);
    mkdirSync(into, { recursive: true });
    const objects = [[label, bytes]];
    for (const e of doc.entries) { const asset = assetLabelOf(e); if (asset) objects.push([asset, readFileSync(join(app, assetPath(asset)))]); }
    // An object of more than one 1 MiB piece also gets its piece table, `<hex>.pieces`, so a page can check it as it
    // arrives. The table needs no trust: the page holds its root to the object's label before it uses it.
    const hasher = await openHasher();
    let written = 0;
    let total = 0;
    let tables = 0;
    for (const [name, data] of objects) {
      if (hasher.kappa(data) !== name) throw new Refusal('asset.label-mismatch', name, 'the bytes are not the bytes this label names');
      total += data.length;
      const path = join(into, name.slice(7));
      if (piecesOf(data.length) > 1 && !existsSync(`${path}.pieces`)) { writeFileSync(`${path}.pieces`, tableOf(data, hasher.piece)); tables += 1; }
      if (existsSync(path)) continue;
      writeFileSync(path, data);
      written += 1;
    }
    console.log(`store ${into}: ${objects.length} objects, ${(total / 1048576).toFixed(1)} MB, ${written} new, ${tables} piece tables, hashed by ${hasher.engine}, in ${ms()}\nscene ${label}`);
    return 0;
  }
  if (verb === 'check' && target && against) {
    const stale = staleIn(against, sceneProjection(await readScene(target), against).files);
    if (stale.length) { console.error(`stale: ${stale.join(', ')}`); return 1; }
    console.log(`current: the model is the scene's projection, byte for byte (${ms()})`);
    return 0;
  }
  if (verb === 'project-rules' && target && into) {
    const { lifted, files } = rulesProjection(readFileSync(resolve(target), 'utf8'), basename(target), into);
    write(into, files);
    console.log(`lifted ${lifted.functions.length} of ${lifted.declared} functions and ${lifted.asserts.length} assertions in ${ms()}; ${lifted.carried.length} things carried, listed in frontier.toml`);
    console.log('next: npx prism-code lock && npx prism-code build');
    return 0;
  }
  if (verb === 'generate-rules' && target && out) {
    const rules = parseRules(readFileSync(join(resolve(target), 'app', 'src', `${RULES.module}.lex.tex`), 'utf8'));
    writeFileSync(out, generateJs(rules));
    console.log(`generated ${rules.functions.length} functions and ${rules.asserts.length} assertions in ${ms()}`);
    return 0;
  }
  if (verb === 'check-rules' && target && against) {
    const stale = staleIn(against, rulesProjection(readFileSync(resolve(target), 'utf8'), basename(target), against).files);
    if (stale.length) { console.error(`stale: ${stale.join(', ')}`); return 1; }
    console.log(`current: the model is the rules file's projection, byte for byte (${ms()})`);
    return 0;
  }
  console.error('usage:\n  uothree project <scene.json | scene.mjs> --into <prism-app>\n  uothree generate <prism-app> --out <scene.json>\n  uothree check <scene.json | scene.mjs> --against <prism-app>\n  uothree view <prism-app> --store <https address>... [--name <title>]\n  uothree push <prism-app> --into <store folder>\n  uothree project-rules <rules.js> --into <prism-app>\n  uothree generate-rules <prism-app> --out <rules.mjs>\n  uothree check-rules <rules.js> --against <prism-app>');
  return 64;
}

main(process.argv.slice(2)).then((code) => process.exit(code), (error) => {
  if (!(error instanceof Refusal)) throw error;
  console.error(`refused ${error.code}\n  at ${error.path}\n  ${error.detail}`);
  process.exit(2);
});
