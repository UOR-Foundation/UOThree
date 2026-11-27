// The label loader: fetch a scene and its assets by BLAKE3 label, check every byte, and assemble the Three.js JSON.
//
// One module for the page (bundled into viewer.js) and for the tests (run in Node). It touches nothing global: the
// page passes its fetch, its BLAKE3 and its store; the tests pass theirs.
//
// The scene is a skeleton: the JSON `uothree view` generates from the model, with every asset written as a reference
// `{ "uothree:asset": label, kind, count }` (tool/src/canon.mjs, fromCanonical with refs). Assets are the model's own
// assets, so the labels the page checks are the labels the model holds.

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
 * Bytes by label: from `cache` if it holds them, else from each store in turn, the first answer that is the label.
 * Bytes that are not the label are never returned. `hash(bytes)` gives a label; `fetch` is the page's.
 */
export function labelSource({ stores, fetch, hash, cache = null, onFetched = () => {} }) {
  const addresses = stores.map(storeAddress);
  const pending = new Map();
  const get = async (label) => {
    if (!LABEL.test(label)) throw new LoaderRefusal('loader.label', label, `${label} is not a BLAKE3 label`);
    if (cache) {
      const kept = await cache.get(label).catch(() => null);
      if (kept instanceof Uint8Array && hash(kept) === label) return kept;
    }
    let refused = 0;
    for (const store of addresses) {
      let bytes;
      try {
        const answer = await fetch(`${store}${label.slice(7)}`);
        if (!answer.ok) continue;
        bytes = new Uint8Array(await answer.arrayBuffer());
      } catch { continue; }
      if (hash(bytes) !== label) { refused += 1; continue; }
      onFetched(label, bytes.length, store);
      if (cache) await cache.set(label, bytes).catch(() => {});
      return bytes;
    }
    throw refused
      ? new LoaderRefusal('loader.not-the-label', label, `every store that answered served other bytes for ${label}`)
      : new LoaderRefusal('loader.missing', label, `no store served ${label}`);
  };
  // One fetch per label, however many places name it.
  return (label) => { if (!pending.has(label)) pending.set(label, get(label)); return pending.get(label); };
}

/** Every asset reference in a skeleton, once each. */
export function assetsOf(skeleton) {
  const found = new Map();
  const walk = (value) => {
    if (Array.isArray(value)) { value.forEach(walk); return; }
    if (value === null || typeof value !== 'object') return;
    if (isReference(value)) { found.set(value[KEY], value); return; }
    for (const key of Object.keys(value)) walk(value[key]);
  };
  walk(skeleton);
  return [...found.values()];
}

const isReference = (value) => typeof value[KEY] === 'string' && Object.keys(value).length === 3 && (value.kind === 'numbers' || value.kind === 'text') && Number.isSafeInteger(value.count);

/** The value an asset's bytes stand for: big-endian doubles, or UTF-8 text. Its size must be the count stated. */
export function decodeAsset(reference, bytes) {
  const unit = reference.kind === 'numbers' ? 8 : 1;
  if (bytes.length !== reference.count * unit) throw new LoaderRefusal('loader.size', reference[KEY], `the asset is ${bytes.length} bytes, and the scene states ${reference.count * unit}`);
  if (reference.kind === 'text') return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = new Array(reference.count);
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

/**
 * The whole load: the skeleton by its label, then every asset it names, in parallel, each checked, then assembled.
 * Resolves `{ json, assets, bytes, timing }`. `now` gives milliseconds.
 */
export async function loadScene(label, source, { now = () => 0 } = {}) {
  const started = now();
  const skeletonBytes = await source(label);
  const skeleton = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(skeletonBytes));
  const scened = now();
  const references = assetsOf(skeleton);
  const values = new Map();
  let bytes = skeletonBytes.length;
  await Promise.all(references.map(async (reference) => {
    const got = await source(reference[KEY]);
    bytes += got.length;
    values.set(reference[KEY], decodeAsset(reference, got));
  }));
  const fetched = now();
  const json = assemble(skeleton, values);
  return { json, assets: references.length, bytes, timing: { skeleton: scened - started, assets: fetched - scened, assemble: now() - fetched } };
}
