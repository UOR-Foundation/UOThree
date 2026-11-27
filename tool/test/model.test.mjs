// The tool and the app's model say the same things: one table, one set of checks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { KINDS, toCanonical } from '../src/canon.mjs';
import { emit } from '../src/lex.mjs';
import { REASONS, definitionsOf } from '../src/rules.mjs';
import * as checks from '../core/checks.js';
import { scenes } from './scenes.mjs';

const model = readFileSync(new URL('../../app/src/App.lex.tex', import.meta.url), 'utf8');
const tableOf = (name) => {
  const body = new RegExp(`definition\\{\\n  name: ${name},\\n[^}]*?\\n  body: ([^\\n]*)\\n\\}`).exec(model)[1];
  return [...body.matchAll(/prim utf8_encode "([\w-]+)" : Bytes\) : Bool\) then (\d+) else/g)].map((m) => m[1]);
};

test('the object types the tool knows are the ones the model lists, in its order', () => {
  assert.deepEqual(KINDS, tableOf('kindOf'));
  assert.equal(KINDS.length, 24);
});

test('every reason the lifter can give for carrying a function is a route in the model', () => {
  assert.deepEqual(tableOf('reasonOf'), REASONS);
});

test('the model routes the material and geometry types three r187 loads, and carries the two shader materials', () => {
  assert.equal(tableOf('materialOf').length, 18);
  assert.equal(tableOf('geometryOf').length, 23);
  assert.equal(model.match(/"carried shader"/g).length, 3);
});

test('the checks in a scene model are core/checks.js, lifted: the text is the same, and the functions agree with it on cases', () => {
  const lifted = definitionsOf(readFileSync(new URL('../core/checks.js', import.meta.url), 'utf8'), 'checks.js');
  assert.ok(emit(toCanonical(scenes.empty().toJSON())).includes(lifted));
  const bits = (n) => { const v = new DataView(new ArrayBuffer(8)); v.setFloat64(0, n); return v.getBigUint64(0); };
  for (const n of [0, -0, 1.5, -1e308, 5e-324]) assert.ok(checks.finite(bits(n)) && checks.notNan(bits(n)), String(n));
  for (const n of [Infinity, -Infinity]) assert.ok(!checks.finite(bits(n)) && checks.notNan(bits(n)), String(n));
  assert.ok(!checks.finite(bits(NaN)) && !checks.notNan(bits(NaN)));
  const pack = (numbers) => numbers.reduce((all, n) => (all << 64n) | bits(n), 1n);
  assert.ok(checks.matrixOk(0n) && checks.matrixOk(pack(Array(16).fill(1.25))));
  assert.ok(!checks.matrixOk(pack([...Array(15).fill(1), Infinity])) && !checks.matrixOk(pack(Array(15).fill(1))) && !checks.matrixOk(5n));
});
