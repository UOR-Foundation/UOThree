// A page that times BLAKE3 in the browser: prism-code's JavaScript, BLAKE3's crate as WebAssembly with SIMD on one
// thread, and the same module on a pool of workers. Bundled by tool/hash/bench.mjs into a page whose policy is
// holospace's frame policy (tool/hash/bench.mjs), so what runs here is what may run in a holospace View.
import { kappa as kappaJs } from '../node_modules/prism-code/src/blake3.mjs';
import { openHasher, openPool } from '../viewer/hasher.mjs';
import { PIECE, labelOfTable, pieceValueBytes } from '../viewer/pieces.mjs';

const out = document.getElementById('out');
const say = (text) => { out.textContent += `${text}\n`; };
const MIB = 256;
const one = await openHasher();
say(`one thread: ${one.engine} (${one.why}); cores reported: ${navigator.hardwareConcurrency}`);
const bytes = new Uint8Array(MIB * PIECE);
for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 31) & 255;
const pieces = Array.from({ length: MIB }, (_, i) => bytes.subarray(i * PIECE, (i + 1) * PIECE));
const results = {};
const time = async (name, fn, runs = 3) => {
  await fn();
  let best = Infinity;
  for (let i = 0; i < runs; i++) { const t = performance.now(); await fn(); best = Math.min(best, performance.now() - t); }
  results[name] = Math.round(MIB / best * 1000);
  say(`${name.padEnd(34)} ${best.toFixed(0).padStart(5)} ms for ${MIB} MiB  ${String(results[name]).padStart(5)} MB/s`);
};
await time('JavaScript, whole', () => kappaJs(bytes), 1);
await time('JavaScript, pieces', () => { for (let i = 0; i < MIB; i++) pieceValueBytes(pieces[i], i); }, 1);
await time('WebAssembly, one thread, whole', () => one.kappa(bytes));
await time('WebAssembly, one thread, pieces', () => { for (let i = 0; i < MIB; i++) one.piece(pieces[i], i); });
const label = one.kappa(bytes);
for (const size of [2, 4, 8, 12, 16]) {
  const pool = await openPool(size);
  if (!pool.threads) { say(`pool of ${size}: not available (${pool.why})`); break; }
  let table;
  await time(`WebAssembly, pool of ${size}, pieces`, async () => {
    const values = await Promise.all(pieces.map((p, i) => pool.piece(p, i)));
    table = new Uint8Array(32 * MIB);
    values.forEach((v, i) => table.set(v, i * 32));
  });
  results[`pool ${size} root`] = labelOfTable(table) === label;
  say(`  root of the pool's table is the plain label: ${results[`pool ${size} root`]}`);
  pool.close();
}
say(`JavaScript and WebAssembly give the same label: ${kappaJs(bytes) === label}`);
globalThis.__bench = { engine: one.engine, results };
