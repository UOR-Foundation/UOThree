// The label loader: fetch a scene and its assets by BLAKE3 label, check every byte, and assemble the Three.js JSON.
//
// One module for the page (bundled into viewer.js) and for the tests (run in Node). It touches nothing global: the
// page passes its fetch, its hasher and its store; the tests pass theirs.
//
// The scene is a skeleton: the JSON `uothree view` generates from the model, with every asset written as a reference
// `{ "uothree:asset": label, kind, count }` (tool/src/canon.mjs, fromCanonical with refs). Assets are the model's own
// assets, so the labels the page checks are the labels the model holds.
//
// An asset of more than one 1 MiB piece is checked as it arrives: its piece table (`<hex>.pieces`, pieces.mjs) is
// checked against its label first, then each piece against the table the moment it is whole. Hashing overlaps
// downloading, and a wrong piece stops the download at that piece.
import { PIECE, labelOfTable, pieceValueBytes, piecesOf } from './pieces.mjs';

const LABEL = /^blake3:[0-9a-f]{64}$/;
const KEY = 'uothree:asset';

/** A refusal, named. The page shows the code and the detail; it never draws from bytes that failed a check. */
export class LoaderRefusal extends Error {
  constructor(code, label, detail) {
    super(`${code}: ${detail}`);
    this.code = code;
    this.label = label;
  }
}

/**
 * A store's address, checked as holospace's own storeUrl checks one (stores.mjs): https, or http on this machine.
 * In a holospace frame only https is reachable at all: its policy is `connect-src https: wss:`.
 */
export function storeAddress(text) {
  let url;
  try { url = new URL(String(text)); } catch { throw new LoaderRefusal('loader.store', null, `${text} is not an address`); }
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) || url.username || url.password || url.search || url.hash) throw new LoaderRefusal('loader.store', null, `${text} is not an https store`);
  return url.href.endsWith('/') ? url.href : `${url.href}/`;
}

/**
 * The bytes of an answer, read as they arrive when the answer streams, each piece checked against `table`. `piece`
 * may answer at once or by a promise (a pool of workers, hasher.mjs): pieces are then checked side by side while
 * the download goes on, and the first that is wrong stops it.
 */
async function checkedStream(answer, table, size, piece, onPiece) {
  const out = new Uint8Array(size);
  const count = piecesOf(size);
  let at = 0;
  let next = 0;
  let failed = false;
  const checks = [];
  const checkUpTo = (end) => {
    while (next < count && Math.min((next + 1) * PIECE, size) <= end) {
      const index = next;
      const from = index * PIECE;
      const to = Math.min(from + PIECE, size);
      checks.push(Promise.resolve(piece(out.subarray(from, to), index)).then((got) => {
        for (let i = 0; i < 32; i++) if (table[index * 32 + i] !== got[i]) { failed = true; return; }
        onPiece(to - from);
      }));
      next += 1;
    }
  };
  if (answer.body?.getReader) {
    const reader = answer.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (failed || at + value.length > size) { await reader.cancel().catch(() => {}); await Promise.all(checks); return null; }
      out.set(value, at);
      at += value.length;
      // A piece whole but last is checked when the length is known to be the stated one.
      checkUpTo(Math.min(at, size - 1));
    }
  } else {
    const whole = new Uint8Array(await answer.arrayBuffer());
    if (whole.length !== size) return null;
    out.set(whole);
    at = size;
  }
  if (at !== size) { await Promise.all(checks); return null; }
  checkUpTo(size);
  await Promise.all(checks);
  return !failed && next === count ? out : null;
}

/**
 * Bytes by label: from `cache` if it holds them, else from each store in turn, the first answer that is the label.
 * Bytes that are not the label are never returned. `hasher` is `{ kappa, piece }` (hasher.mjs); `size`, when the
 * scene states it, lets a large object stream through its piece table.
 */
export function labelSource({ stores, fetch, hasher, hash, cache = null, onFetched = () => {}, onPiece = () => {} }) {
  const kappa = hasher?.kappa ?? hash;
  const piece = hasher?.piece ?? pieceValueBytes;
  const addresses = stores.map(storeAddress);
  const pending = new Map();
  const table = async (store, label, size) => {
    try {
      const answer = await fetch(`${store}${label.slice(7)}.pieces`);
      if (!answer.ok) return null;
      const bytes = new Uint8Array(await answer.arrayBuffer());
      // A table is trusted only as far as its root is the label: then each piece it names is the object's.
      return bytes.length === 32 * piecesOf(size) && labelOfTable(bytes) === label ? bytes : null;
    } catch { return null; }
  };
  const get = async (label, size) => {
    if (!LABEL.test(label)) throw new LoaderRefusal('loader.label', label, `${label} is not a BLAKE3 label`);
    if (cache) {
      const kept = await cache.get(label).catch(() => null);
      if (kept instanceof Uint8Array && kappa(kept) === label) return kept;
    }
    let refused = 0;
    for (const store of addresses) {
      let bytes = null;
      try {
        const pieces = size > PIECE ? await table(store, label, size) : null;
        const answer = await fetch(`${store}${label.slice(7)}`);
        if (!answer.ok) continue;
        if (pieces) bytes = await checkedStream(answer, pieces, size, piece, onPiece);
        else {
          const whole = new Uint8Array(await answer.arrayBuffer());
          bytes = (size === undefined || whole.length === size) && kappa(whole) === label ? whole : null;
        }
      } catch { continue; }
      if (!bytes) { refused += 1; continue; }
      onFetched(label, bytes.length, store);
      if (cache) await cache.set(label, bytes).catch(() => {});
      return bytes;
    }
    throw refused
      ? new LoaderRefusal('loader.not-the-label', label, `every store that answered served other bytes for ${label}`)
      : new LoaderRefusal('loader.missing', label, `no store served ${label}`);
  };
  // One fetch per label, however many places name it.
  return (label, size) => { if (!pending.has(label)) pending.set(label, get(label, size)); return pending.get(label); };
}

const TYPED = { Int8Array, Uint8Array, Uint8ClampedArray, Int16Array, Uint16Array, Int32Array, Uint32Array, Float32Array, Float64Array };
const isReference = (value) => value !== null && typeof value === 'object' && typeof value[KEY] === 'string' && Number.isSafeInteger(value.count)
  && ((Object.keys(value).length === 3 && (value.kind === 'numbers' || value.kind === 'text')) || (Object.keys(value).length === 4 && value.kind === 'typed' && Object.hasOwn(TYPED, value.type)));
const sizeOf = (reference) => reference.count * (reference.kind === 'numbers' ? 8 : reference.kind === 'typed' ? TYPED[reference.type].BYTES_PER_ELEMENT : 1);
// A typed buffer's bytes, little-endian, as that kind: on this (little-endian) machine a copy into an aligned buffer.
const typedFrom = (reference, bytes) => { const out = new TYPED[reference.type](reference.count); new Uint8Array(out.buffer).set(bytes); return out; };

/** Every asset reference in a skeleton, once each. */
export function assetsOf(skeleton) {
  return [...groupsOf(skeleton).values()].map((group) => group.reference);
}

/** Every asset reference in a skeleton with each path at which it stands: label → { reference, paths }. */
export function groupsOf(skeleton) {
  const found = new Map();
  const walk = (value, path) => {
    if (Array.isArray(value)) { value.forEach((item, i) => walk(item, [...path, i])); return; }
    if (value === null || typeof value !== 'object') return;
    if (isReference(value)) {
      const group = found.get(value[KEY]) ?? { label: value[KEY], reference: value, paths: [] };
      group.paths.push(path);
      found.set(value[KEY], group);
      return;
    }
    for (const key of Object.keys(value)) walk(value[key], [...path, key]);
  };
  walk(skeleton, []);
  return found;
}

/** Put `value` at `path` in `root`. */
export function setAt(root, path, value) {
  let at = root;
  for (const step of path.slice(0, -1)) at = at[step];
  at[path[path.length - 1]] = value;
}

const checkSize = (reference, bytes) => {
  if (bytes.length !== sizeOf(reference)) throw new LoaderRefusal('loader.size', reference[KEY], `the asset is ${bytes.length} bytes, and the scene states ${sizeOf(reference)}`);
};

/** The value an asset's bytes stand for, as JSON holds it: an array of numbers (big-endian doubles), or text. */
export function decodeAsset(reference, bytes) {
  checkSize(reference, bytes);
  if (reference.kind === 'text') return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  // As JSON holds it, which is what generate writes: an Array. (decodeNumbers gives a buffer its typed array, no copy between.)
  if (reference.kind === 'typed') return Array.from(typedFrom(reference, bytes));
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = new Array(reference.count);
  for (let i = 0; i < reference.count; i++) out[i] = view.getFloat64(i * 8);
  return out;
}

/** The numbers of an asset as a typed array of the given constructor, for a buffer attribute, with no array between. */
export function decodeNumbers(reference, bytes, Typed) {
  checkSize(reference, bytes);
  if (reference.kind === 'typed') { const values = typedFrom(reference, bytes); return values instanceof Typed ? values : Typed.from(values); }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = new Typed(reference.count);
  for (let i = 0; i < reference.count; i++) out[i] = view.getFloat64(i * 8);
  return out;
}

/** The skeleton with every reference replaced by its asset's value. The skeleton is changed in place and returned. */
export function assemble(skeleton, values) {
  const walk = (value) => {
    if (Array.isArray(value)) { for (let i = 0; i < value.length; i++) value[i] = walk(value[i]); return value; }
    if (value === null || typeof value !== 'object') return value;
    if (isReference(value)) {
      if (!values.has(value[KEY])) throw new LoaderRefusal('loader.missing', value[KEY], 'an asset the scene names was not loaded');
      return values.get(value[KEY]);
    }
    for (const key of Object.keys(value)) value[key] = walk(value[key]);
    return value;
  };
  return walk(skeleton);
}

/** The skeleton by its label, parsed. */
async function skeletonOf(label, source) {
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await source(label)));
}

/**
 * The whole load: the skeleton by its label, then every asset it names, in parallel, each checked, then assembled.
 * Resolves `{ json, assets, bytes, timing }`. `now` gives milliseconds.
 */
export async function loadScene(label, source, { now = () => 0 } = {}) {
  const started = now();
  const skeleton = await skeletonOf(label, source);
  const scened = now();
  const references = assetsOf(skeleton);
  const values = new Map();
  let bytes = 0;
  await Promise.all(references.map(async (reference) => {
    const got = await source(reference[KEY], sizeOf(reference));
    bytes += got.length;
    values.set(reference[KEY], decodeAsset(reference, got));
  }));
  const fetched = now();
  const json = assemble(skeleton, values);
  return { json, assets: references.length, bytes, timing: { skeleton: scened - started, assets: fetched - scened, assemble: now() - fetched } };
}

/**
 * The streaming load. The skeleton first; then the assets the scene cannot be built without (`isProgressive(path)`
 * false for any place they stand); then `onReady(skeleton, later)` with a placeholder (`placeholder(reference, path)`)
 * wherever a later asset stands, so the page can draw the scene's structure at once; then each later asset, smallest
 * first, `concurrency` at a time, given to `onAsset(group, bytes)` the moment all its bytes are checked.
 */
export async function streamScene(label, source, { isProgressive, placeholder, onReady, onAsset, concurrency = 6 }) {
  const skeleton = await skeletonOf(label, source);
  const groups = [...groupsOf(skeleton).values()];
  const later = groups.filter((group) => group.paths.every(isProgressive));
  const now = groups.filter((group) => !later.includes(group));
  await Promise.all(now.map(async (group) => {
    const value = decodeAsset(group.reference, await source(group.label, sizeOf(group.reference)));
    for (const path of group.paths) setAt(skeleton, path, value);
  }));
  for (const group of later) for (const path of group.paths) setAt(skeleton, path, placeholder(group.reference, path));
  await onReady(skeleton, later);
  const queue = [...later].sort((a, b) => sizeOf(a.reference) - sizeOf(b.reference));
  const work = async () => {
    for (let group = queue.shift(); group; group = queue.shift()) await onAsset(group, await source(group.label, sizeOf(group.reference)));
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, work));
  return { required: now.length, streamed: later.length };
}
