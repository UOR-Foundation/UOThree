// The worker pool answers as the single-thread hasher does, where workers can start (Node has Worker as a global).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openHasher, openPool } from '../viewer/hasher.mjs';
import { PIECE, labelOfTable, tableOf } from '../viewer/pieces.mjs';
import { kappa } from 'prism-code';

test('the pool gives the same piece values as one thread, in any order, and its table roots to the plain label', async (t) => {
  const pool = await openPool(4);
  t.after(() => pool.close?.());
  const one = await openHasher();
  const bytes = new Uint8Array(9 * PIECE + 4321);
  for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 2654435761) >>> 24;
  const pieces = Array.from({ length: 10 }, (_, i) => bytes.subarray(i * PIECE, Math.min((i + 1) * PIECE, bytes.length)));
  const got = await Promise.all(pieces.map((p, i) => pool.piece(p, i)));
  pieces.forEach((p, i) => assert.deepEqual(got[i], one.piece(p, i), `piece ${i}`));
  const table = new Uint8Array(32 * 10);
  got.forEach((value, i) => table.set(value, i * 32));
  assert.equal(labelOfTable(table), kappa(bytes));
  assert.deepEqual(table, tableOf(bytes));
});
