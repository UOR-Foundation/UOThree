// The translation's laws, held to real Three.js scenes.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Refusal, canonicalBytes, fromCanonical, toCanonical } from '../src/canon.mjs';
import { PART_BYTES, emit, emitParts, parse, parseParts } from '../src/lex.mjs';
import { scenes } from './scenes.mjs';

const text = (doc) => Buffer.from(canonicalBytes(doc)).toString();
const refused = (fn, code) => assert.throws(fn, (e) => e instanceof Refusal && e.code === code, code);

for (const [name, build] of Object.entries(scenes)) {
  test(`${name}: Three.js -> LexLean -> Three.js -> LexLean gives the same bytes at every step`, () => {
    const scene = build();
    const assets = new Map();
    const doc = toCanonical(scene.toJSON(), assets);
    const lex = emit(doc);

    // LexLean side: the module reads back to the same scene, and writes back to the same module.
    const read = parse(lex);
    assert.equal(text(read), text(doc));
    assert.equal(emit(read), lex);

    // Three.js side: the generated JSON loads with three's own loader, and the loaded scene projects to the same
    // scene and the same module, though every uuid in it is new.
    const generated = fromCanonical(read, assets);
    const loaded = new THREE.ObjectLoader().parse(generated);
    const again = toCanonical(loaded.toJSON());
    assert.equal(text(again), text(doc));
    assert.equal(emit(again), lex);

    // Generation is repeatable: the same module gives the same JSON, uuids included.
    assert.deepEqual(fromCanonical(parse(lex), assets), generated);
  });
}

test('projection does not depend on the uuids three assigned: building a scene twice gives the same module', () => {
  for (const [name, build] of Object.entries(scenes)) assert.equal(emit(toCanonical(build().toJSON())), emit(toCanonical(build().toJSON())), name);
});

test('numbers are exact: negative zero, the smallest subnormal and the largest double all come back bit for bit', () => {
  const scene = new THREE.Scene();
  const values = [-0, 5e-324, Number.MAX_VALUE, 0.1 + 0.2, -1 / 3, Infinity, -Infinity];
  scene.userData.values = values;
  scene.userData.single = -0;
  const back = fromCanonical(parse(emit(toCanonical(scene.toJSON()))));
  back.object.userData.values.forEach((v, i) => assert.ok(Object.is(v, values[i]), `${values[i]}`));
  assert.ok(Object.is(back.object.userData.single, -0));
});

test('what has no canonical form is refused by name, never guessed', () => {
  const json = () => scenes.lightsAndCameras().toJSON();
  refused(() => { const j = json(); j.object.children[0].type = 7; toCanonical(j); }, 'three.unknown-type');
  refused(() => { const j = json(); j.object.children[1].matrix[3] = NaN; toCanonical(j); }, 'three.non-finite');
  refused(() => { const j = json(); j.object.userData = { bad: NaN }; toCanonical(j); }, 'three.nan');
  refused(() => { const j = json(); j.object.userData = { bad: [1, NaN] }; toCanonical(j); }, 'three.nan');
  refused(() => { const j = json(); j.object.userData = { when: new Date(0) }; toCanonical(j); }, 'three.non-json');
  refused(() => { const j = json(); j.object.userData = { text: '\ud800' }; toCanonical(j); }, 'three.text');
  refused(() => { const j = json(); j.object.children[1].uuid = j.object.children[2].uuid; toCanonical(j); }, 'three.uuid');
  refused(() => { const j = json(); j.object.children[1].matrix = [1, 2, 3]; toCanonical(j); }, 'three.matrix');
  refused(() => toCanonical({ metadata: {} }), 'three.not-a-scene');
});

test('a LexLean module that is not the canonical text of its scene is refused', () => {
  const lex = emit(toCanonical(scenes.lightsAndCameras().toJSON()));
  refused(() => parse(lex.replace('kind := 2,', 'kind :=  2,')), 'lex.noncanonical');
  refused(() => parse(lex.replace('\\title{', '\n\\title{')), 'lex.noncanonical');
  refused(() => parse(lex.replace('proof: decide{}', 'proof: reflexivity{}')), 'lex.noncanonical');
  refused(() => parse('hello'), 'lex.noncanonical');
  // In normal form, but breaking what the theorems state: a parent after its child, a reference to nothing.
  refused(() => parse(lex.replace('(record Node {kind := 23, parent := 1,', '(record Node {kind := 23, parent := 9,')), 'lex.ill-formed');
  refused(() => parse(lex.replace('geometry := 0, material := 0, uid := 2,', 'geometry := 7, material := 0, uid := 2,')), 'lex.ill-formed');
});

test('large number arrays are assets: named in the model by BLAKE3 label, kept outside it, and refused when they are not the bytes named', () => {
  const assets = new Map();
  const doc = toCanonical(scenes.buffersLinesPoints().toJSON(), assets);
  assert.equal(assets.size, 3);
  for (const [label, bytes] of assets) { assert.match(label, /^blake3:[0-9a-f]{64}$/); assert.ok(bytes.length > 32 * 8); }
  const lex = emit(doc);
  assert.ok(lex.length < 40000, `the module is ${lex.length} bytes`);
  refused(() => fromCanonical(parse(lex)), 'asset.missing');
  const [label, bytes] = [...assets][0];
  const altered = Uint8Array.from(bytes);
  altered[0] ^= 1;
  refused(() => fromCanonical(parse(lex), new Map(assets).set(label, altered)), 'asset.label-mismatch');
  assert.ok(fromCanonical(parse(lex), (name) => assets.get(name)).geometries.length > 0);
});

test('a type the table does not list (a helper, an app class) keeps its name and comes back as it was', () => {
  const json = scenes.lightsAndCameras().toJSON();
  json.object.children[0].type = 'HemisphereLightHelper';
  const doc = toCanonical(json);
  assert.equal(doc.nodes[1].kind, 0);
  const back = fromCanonical(parse(emit(doc)));
  assert.equal(back.object.children[0].type, 'HemisphereLightHelper');
  assert.equal(text(toCanonical(back)), text(doc));
});

test('a long string (an embedded image) is an asset, and a short one stays in the model', () => {
  const scene = scenes.empty();
  const image = `data:image/png;base64,${'A'.repeat(5000)}`;
  scene.userData = { image, note: 'short' };
  const assets = new Map();
  const doc = toCanonical(scene.toJSON(), assets);
  assert.equal(assets.size, 1);
  const lex = emit(doc);
  assert.ok(!lex.includes('41'.repeat(100)) && lex.includes(Buffer.from('short').toString('hex')));
  assert.equal(fromCanonical(parse(lex), assets).object.userData.image, image);
  refused(() => fromCanonical(parse(lex)), 'asset.missing');
});

test('a scene too large for one LexLean file is written over several modules, and reads back from them', () => {
  const scene = scenes.large();
  for (let copy = 0; copy < 7; copy++) for (const mesh of [...scenes.large().children]) scene.add(mesh);
  scene.updateMatrixWorld(true);
  const doc = toCanonical(scene.toJSON());
  assert.equal(doc.nodes.length, 9601);
  refused(() => emit(doc), 'lex.too-large');
  const parts = emitParts(doc);
  assert.ok(parts.length >= 2, `${parts.length} parts`);
  assert.deepEqual(parts.map((p) => p.module), parts.map((_, i) => (i ? `Scene${i}` : 'Scene')));
  for (const part of parts) assert.ok(Buffer.byteLength(part.text) <= PART_BYTES + 400, part.module);
  assert.match(parts[1].text, /\\importmodule\{Scene\}/);
  assert.ok(parts[1].text.includes('(record Scene::Node {') || parts[1].text.includes('(record Scene::Entry {'));
  const read = parseParts(parts.map((p) => p.text));
  assert.equal(text(read), text(doc));
  assert.equal(text(toCanonical(fromCanonical(read))), text(doc));
  // A part missing, out of order, or edited is not the scene's text.
  refused(() => parseParts(parts.slice(0, -1).map((p) => p.text)), 'lex.noncanonical');
  refused(() => parseParts([parts[1].text, parts[0].text]), 'lex.noncanonical');
  refused(() => parseParts([parts[0].text, parts[1].text.replace('kind := 13,', 'kind :=  13,'), ...parts.slice(2).map((p) => p.text)]), 'lex.noncanonical');
});
