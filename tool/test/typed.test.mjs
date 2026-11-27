// A buffer given as a typed array is the same canonical document, with the same BLAKE3 labels, as the same numbers
// given as an Array; and reading back with { typed: true } gives exactly those numbers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kappa } from 'prism-code';
import { canonicalBytes, fromCanonical, numbersOf, toCanonical } from '../src/canon.mjs';

const scene = (array) => ({
  metadata: { version: 4.7, type: 'Object', generator: 'Object3D.toJSON' },
  geometries: [{ uuid: 'g', type: 'BufferGeometry', data: { attributes: { position: { itemSize: 3, type: 'Float32Array', array, normalized: false } } } }],
  object: { uuid: 'o', type: 'Mesh', layers: 1, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], up: [0, 1, 0], geometry: 'g' },
});

const values = new Float32Array(3000);
for (let i = 0; i < values.length; i += 1) values[i] = Math.sin(i) * 1e3 * (i % 7 === 0 ? -1 : 1);
values[5] = -0;
values[9] = 1e-40; // subnormal in float32
values[11] = Infinity;

test('a typed array and an Array of the same numbers give one canonical document and one label', () => {
  const typedAssets = new Map();
  const plainAssets = new Map();
  const typed = toCanonical(scene(values), typedAssets);
  const plain = toCanonical(scene(Array.from(values)), plainAssets);
  assert.equal(kappa(canonicalBytes(typed)), kappa(canonicalBytes(plain)));
  assert.deepEqual([...typedAssets.keys()], [...plainAssets.keys()]);
});

test('a typed buffer is its own bytes: the asset is the buffer, little-endian, and its label is theirs', () => {
  const assets = new Map();
  toCanonical(scene(values), assets);
  const own = new Uint8Array(values.buffer, values.byteOffset, values.byteLength);
  assert.equal(assets.size, 1);
  const [[label, bytes]] = [...assets];
  assert.deepEqual(bytes, own);
  assert.equal(label, kappa(own));
});

test('reading back with typed gives the buffer as its own kind, exactly', () => {
  const assets = new Map();
  const back = fromCanonical(toCanonical(scene(values), assets), assets, { typed: true });
  const array = back.geometries[0].data.attributes.position.array;
  assert.ok(array instanceof Float32Array);
  assert.equal(array.length, values.length);
  for (let i = 0; i < values.length; i += 1) assert.ok(Object.is(array[i], values[i]), `number ${i}`);
});

test('without typed the numbers come back as an Array, as before', () => {
  const assets = new Map();
  const back = fromCanonical(toCanonical(scene(values), assets), assets);
  assert.ok(Array.isArray(back.geometries[0].data.attributes.position.array));
});

test('NaN in a typed array is refused, as in an Array', () => {
  const bad = Float32Array.from(values);
  bad[17] = NaN;
  assert.throws(() => toCanonical(scene(bad), new Map()), (e) => e.code === 'three.nan');
});

test('numbersOf reads big-endian IEEE doubles', () => {
  const bytes = new Uint8Array([0x3f, 0xf0, 0, 0, 0, 0, 0, 0, 0xc0, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(Array.from(numbersOf(bytes)), [1, -2]);
});
