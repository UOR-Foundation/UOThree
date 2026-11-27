// Three.js scene JSON <-> the canonical scene document (uothree/scene/1).
//
// The canonical document is the one form a scene has: a typed table of nodes in pre-order, and one table of entries
// holding every other value Object3D.toJSON wrote. Entries are addressed by content: a value that occurs a thousand
// times is one entry, named a thousand times. That is Hologram's rule, the same content addressed once, applied here. Numbers are IEEE 754 binary64 bit patterns, so nothing is
// rounded. Three's random uuids are replaced by ordinals, so the same scene always gives the same bytes.
import { kappa } from 'prism-code';

export const FORMAT = 'uothree/scene/5';

import { finite, notNan } from '../core/checks.js';
import { KINDS } from './kinds.mjs';

/** The object types a scene knows, as the app's model lists them. kind = index + 1. */
export { KINDS };

export const TAG = { null: 0, false: 1, true: 2, number: 3, string: 4, array: 5, object: 6, numbers: 7, ref: 8, asset: 9, text: 10, typed: 11 };

/**
 * A buffer of a typed kind is kept as its own bytes: its elements, little-endian, as three holds them and as a model
 * file stores them. The entry is the kind's code (one byte) then the BLAKE3 label of those bytes; its number is the
 * count of elements. So the bytes streamed are the bytes of the buffer, and a vertex buffer read from a glTF file is
 * labelled by exactly the bytes of that file's buffer view.
 */
export const TYPED_KINDS = ['Int8Array', 'Uint8Array', 'Uint8ClampedArray', 'Int16Array', 'Uint16Array', 'Int32Array', 'Uint32Array', 'Float32Array', 'Float64Array'];
const TYPED_CTORS = { Int8Array, Uint8Array, Uint8ClampedArray, Int16Array, Uint16Array, Int32Array, Uint32Array, Float32Array, Float64Array };
const kindCode = (v) => TYPED_KINDS.indexOf(v.constructor.name) + 1;
/** The bytes of a typed array, little-endian, in a fresh buffer of their own. */
function littleEndianBytes(v) {
  const bytes = new Uint8Array(v.buffer, v.byteOffset, v.byteLength).slice();
  if (!LITTLE_HOST && v.BYTES_PER_ELEMENT > 1) for (let i = 0; i < bytes.length; i += v.BYTES_PER_ELEMENT) bytes.subarray(i, i + v.BYTES_PER_ELEMENT).reverse();
  return bytes;
}
/** A typed array of kind `code` read from little-endian bytes. */
export function typedOf(code, bytes) {
  const Kind = TYPED_CTORS[TYPED_KINDS[code - 1]];
  const out = new Kind(bytes.length / Kind.BYTES_PER_ELEMENT);
  const raw = new Uint8Array(out.buffer);
  raw.set(bytes);
  if (!LITTLE_HOST && Kind.BYTES_PER_ELEMENT > 1) for (let i = 0; i < raw.length; i += Kind.BYTES_PER_ELEMENT) raw.subarray(i, i + Kind.BYTES_PER_ELEMENT).reverse();
  return out;
}
const LITTLE_HOST = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
/**
 * three's toJSON writes a buffer as a JS array beside its kind (`{ type: 'Float32Array', array: [...] }`, an image's
 * `{ data, type }`, an interleaved buffer's words). Such an array is taken as that kind when it is exactly that kind's
 * values, so the same buffer, given either way, is one canonical document with one label.
 */
const declaredKind = (holder, key, path) => {
  if (/\.arrayBuffers$/.test(path)) return 'Uint32Array';
  if ((key === 'array' || key === 'data') && TYPED_KINDS.includes(holder.type)) return holder.type;
  return null;
};
function asDeclared(value, kind) {
  if (!Array.isArray(value) || value.length <= INLINE_NUMBERS || !value.every((x) => typeof x === 'number')) return value;
  const typed = TYPED_CTORS[kind].from(value);
  for (let i = 0; i < value.length; i += 1) if (!Object.is(typed[i], value[i])) return value;
  return typed;
}

/** An array of more numbers than this is an asset: its bytes are kept outside the model, named by their BLAKE3 label. */
export const INLINE_NUMBERS = 32;

/** A string of more UTF-8 bytes than this (an embedded image) is an asset too. */
export const INLINE_TEXT = 256;
const LIBRARIES = ['geometries', 'materials', 'textures', 'images', 'shapes', 'skeletons', 'animations', 'nodes'];
const NODE_TYPED = new Set(['type', 'uuid', 'matrix', 'children']);
const ROOT = '$';

/** A fact the translation has no route for. It is refused by name, never guessed. */
export class Refusal extends Error {
  constructor(code, path, detail) {
    super(`${code} at ${path}: ${detail}`);
    this.code = code;
    this.path = path;
    this.detail = detail;
  }
}

const enc = new TextEncoder();
const dec = new TextDecoder('utf-8', { fatal: true });
const view = new DataView(new ArrayBuffer(8));
export const bitsOf = (n) => { view.setFloat64(0, n); return view.getBigUint64(0); };
export const numberOf = (bits) => { view.setBigUint64(0, bits); return view.getFloat64(0); };
const hex = (bytes) => Buffer.from(bytes).toString('hex');
const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
const sortedKeys = (o) => Object.keys(o).filter((k) => o[k] !== undefined).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
const NAN = 'NaN equals nothing, itself included, so it has no canonical form';

// Numbers as their IEEE double bits, big-endian, eight bytes each: the bytes a number asset is and is labelled by.
// Done in bulk (one typed copy and a byte swap) rather than a DataView call per number; the bytes are the same.
const LITTLE = new Uint8Array(new Float64Array([1]).buffer)[7] === 0x3f;
function bigEndianBytes(values, path) {
  const n = values.length;
  const doubles = new Float64Array(n);
  doubles.set(values);
  for (let i = 0; i < n; i += 1) if (doubles[i] !== doubles[i]) throw new Refusal('three.nan', `${path}[${i}]`, NAN);
  const native = new Uint8Array(doubles.buffer);
  if (!LITTLE) return native;
  const out = new Uint8Array(n * 8);
  for (let i = 0; i < out.length; i += 8) {
    out[i] = native[i + 7]; out[i + 1] = native[i + 6]; out[i + 2] = native[i + 5]; out[i + 3] = native[i + 4];
    out[i + 4] = native[i + 3]; out[i + 5] = native[i + 2]; out[i + 6] = native[i + 1]; out[i + 7] = native[i];
  }
  return out;
}
/** The numbers big-endian IEEE double bytes hold, as a Float64Array. */
export function numbersOf(bytes) {
  const out = new Float64Array(bytes.length / 8);
  const native = new Uint8Array(out.buffer);
  if (!LITTLE) { native.set(bytes); return out; }
  for (let i = 0; i < bytes.length; i += 8) {
    native[i] = bytes[i + 7]; native[i + 1] = bytes[i + 6]; native[i + 2] = bytes[i + 5]; native[i + 3] = bytes[i + 4];
    native[i + 4] = bytes[i + 3]; native[i + 5] = bytes[i + 2]; native[i + 6] = bytes[i + 1]; native[i + 7] = bytes[i];
  }
  return out;
}

/**
 * Three.js scene JSON (the object scene.toJSON() returns) to the canonical document. Large number arrays (vertex
 * buffers) are put in `assets`, label to bytes; the document holds only each one's label and count.
 */
export function toCanonical(json, assets = new Map()) {
  if (!isPlain(json) || !isPlain(json.object)) throw new Refusal('three.not-a-scene', ROOT, 'expected the object Object3D.toJSON returns, with an object member');

  // Ordinals for uuids. First the object tree in pre-order, so a node's ordinal is its position. Then the uuids
  // held inside each node's own fields (a light's shadow camera), in pre-order. Then each library, in a fixed order.
  const ordinal = new Map();
  const register = (uuid, path) => {
    if (typeof uuid !== 'string' || uuid === '') throw new Refusal('three.uuid', path, 'a uuid must be a non-empty string');
    if (!ordinal.has(uuid)) ordinal.set(uuid, ordinal.size + 1);
  };
  const walkObjects = (o, path, visit) => {
    visit(o, path);
    if (o.children === undefined) return;
    if (!Array.isArray(o.children)) throw new Refusal('three.children', path, 'children must be an array');
    o.children.forEach((c, i) => {
      if (!isPlain(c)) throw new Refusal('three.children', `${path}.children[${i}]`, 'a child must be an object');
      walkObjects(c, `${path}.children[${i}]`, visit);
    });
  };
  // BufferGeometry.toJSON keys `arrayBuffers` and `interleavedBuffers` by uuids it makes at random, and names a buffer
  // by that uuid elsewhere. A key of either is a uuid the scene names, so it gets an ordinal like any other.
  const KEYED_BY_UUID = /\.(arrayBuffers|interleavedBuffers)$/;
  const findUuids = (v, path) => {
    if (Array.isArray(v)) v.forEach((x, i) => findUuids(x, `${path}[${i}]`));
    else if (isPlain(v)) {
      for (const k of sortedKeys(v)) {
        if (k === 'uuid') register(v[k], `${path}.uuid`);
        else {
          if (KEYED_BY_UUID.test(path)) register(k, `${path}.${k}`);
          findUuids(v[k], `${path}.${k}`);
        }
      }
    }
  };
  walkObjects(json.object, `${ROOT}.object`, (o, path) => register(o.uuid, `${path}.uuid`));
  walkObjects(json.object, `${ROOT}.object`, (o, path) => {
    for (const k of sortedKeys(o)) if (k !== 'uuid' && k !== 'children') findUuids(o[k], `${path}.${k}`);
  });
  for (const lib of LIBRARIES) if (json[lib] !== undefined) findUuids(json[lib], `${ROOT}.${lib}`);

  // Entries, children before parents. An entry equal to one already written is that entry: its index is returned.
  const entries = [];
  const seen = new Map();
  const intern = (tag, num, text, kids) => {
    const key = `${tag}|${num}|${hex(text)}|${kids.join(',')}`;
    const had = seen.get(key);
    if (had) return had;
    const index = entries.push({ tag, num, text, kids });
    seen.set(key, index);
    return index;
  };
  const NONE = new Uint8Array(0);
  const encode = (v, path) => {
    if (v === null) return intern(TAG.null, 0n, NONE, []);
    if (v === false) return intern(TAG.false, 0n, NONE, []);
    if (v === true) return intern(TAG.true, 0n, NONE, []);
    if (typeof v === 'number') {
      if (Number.isNaN(v)) throw new Refusal('three.nan', path, NAN);
      return intern(TAG.number, bitsOf(v), NONE, []);
    }
    if (typeof v === 'string') {
      if (!v.isWellFormed()) throw new Refusal('three.text', path, 'a string with a lone surrogate has no exact UTF-8 form');
      if (ordinal.has(v)) return intern(TAG.ref, BigInt(ordinal.get(v)), NONE, []);
      const bytes = enc.encode(v);
      if (bytes.length <= INLINE_TEXT) return intern(TAG.string, 0n, bytes, []);
      const label = kappa(bytes);
      assets.set(label, bytes);
      return intern(TAG.text, BigInt(bytes.length), Uint8Array.from(Buffer.from(label.slice(7), 'hex')), []);
    }
    const numeric = ArrayBuffer.isView(v) && !(v instanceof DataView) && !(v instanceof BigInt64Array) && !(v instanceof BigUint64Array);
    // A typed buffer past the inline size is its own bytes, by label (TAG.typed). NaN has no canonical bits: refused.
    if (numeric && v.length > INLINE_NUMBERS && kindCode(v) > 0) {
      if (v instanceof Float32Array || v instanceof Float64Array) for (let i = 0; i < v.length; i += 1) if (v[i] !== v[i]) throw new Refusal('three.nan', `${path}[${i}]`, NAN);
      const bytes = littleEndianBytes(v);
      const label = kappa(bytes);
      assets.set(label, bytes);
      const text = new Uint8Array(33);
      text[0] = kindCode(v);
      text.set(Buffer.from(label.slice(7), 'hex'), 1);
      return intern(TAG.typed, BigInt(v.length), text, []);
    }
    // A short typed array is its numbers, as the same values in an Array are.
    if (Array.isArray(v) || numeric) {
      if (v.length > 0 && (numeric || v.every((x) => typeof x === 'number'))) {
        const bytes = bigEndianBytes(v, path);
        if (v.length <= INLINE_NUMBERS) return intern(TAG.numbers, 0n, bytes, []);
        const label = kappa(bytes);
        assets.set(label, bytes);
        return intern(TAG.asset, BigInt(v.length), Uint8Array.from(Buffer.from(label.slice(7), 'hex')), []);
      }
      return intern(TAG.array, 0n, NONE, Array.from(v, (x, i) => {
        if (x === undefined) throw new Refusal('three.non-json', `${path}[${i}]`, 'an array holds undefined');
        return encode(x, `${path}[${i}]`);
      }));
    }
    // An object is its keys and values in turn. A key is a string entry, so a key used everywhere is written once.
    // A key that is a uuid the scene names (interleavedBuffers is keyed by its buffers' uuids) is a reference too, so it
    // is renamed with every other place that names the same object, and still finds it after generation.
    if (isPlain(v)) return intern(TAG.object, 0n, NONE, sortedKeys(v).flatMap((k) => { const kind = declaredKind(v, k, path); const value = kind ? asDeclared(v[k], kind) : v[k]; return [ordinal.has(k) ? intern(TAG.ref, BigInt(ordinal.get(k)), NONE, []) : intern(TAG.string, 0n, enc.encode(k), []), encode(value, `${path}.${k}`)]; }));
    throw new Refusal('three.non-json', path, `a ${Object.prototype.toString.call(v)} value is not JSON`);
  };

  const indexIn = (lib) => new Map((Array.isArray(json[lib]) ? json[lib] : []).map((item, i) => [item?.uuid, i + 1]));
  const geometryIndex = indexIn('geometries');
  const materialIndex = indexIn('materials');

  const nodes = [];
  const walk = (o, parent, path) => {
    // A type ObjectLoader does not list (a helper, an app's own class) has kind 0 and keeps its name. ObjectLoader
    // loads it as a plain Object3D, from this JSON as from the original; nothing is guessed about it.
    if (typeof o.type !== 'string' || o.type === '') throw new Refusal('three.unknown-type', `${path}.type`, 'an object needs a type name');
    const kind = KINDS.indexOf(o.type) + 1;
    let matrix = [];
    if (o.matrix !== undefined) {
      if (!Array.isArray(o.matrix) || o.matrix.length !== 16 || !o.matrix.every((x) => typeof x === 'number')) throw new Refusal('three.matrix', `${path}.matrix`, 'a matrix is 16 numbers');
      o.matrix.forEach((x, i) => { if (!Number.isFinite(x)) throw new Refusal('three.non-finite', `${path}.matrix[${i}]`, `${x} is not a finite matrix entry`); });
      matrix = o.matrix.map(bitsOf);
    }
    const extra = {};
    for (const k of sortedKeys(o)) if (!NODE_TYPED.has(k)) extra[k] = o[k];
    if (kind === 0) extra.type = o.type;
    // A light's target that is not in the scene is written as the uuid of an object the JSON does not hold
    // (Light.toJSON). It names nothing here, so it gets an ordinal of its own and stays a reference.
    if (typeof extra.target === 'string' && !ordinal.has(extra.target)) register(extra.target, `${path}.target`);
    let geometry = 0;
    let material = 0;
    if (typeof o.geometry === 'string' && geometryIndex.has(o.geometry)) { geometry = geometryIndex.get(o.geometry); delete extra.geometry; }
    if (typeof o.material === 'string' && materialIndex.has(o.material)) { material = materialIndex.get(o.material); delete extra.material; }
    const node = { kind, parent, matrix, geometry, material, uid: ordinal.get(o.uuid), extra: 0 };
    const index = nodes.push(node);
    if (node.uid !== index) throw new Refusal('three.uuid', `${path}.uuid`, 'two objects share a uuid');
    node.extra = encode(extra, path);
    (o.children ?? []).forEach((c, i) => walk(c, index, `${path}.children[${i}]`));
  };
  walk(json.object, 0, `${ROOT}.object`);

  const libs = {};
  for (const k of sortedKeys(json)) if (k !== 'object') libs[k] = json[k];
  const libsRoot = encode(libs, ROOT);

  return { format: FORMAT, nodes, entries, libsRoot, uidCount: ordinal.size, geometryCount: geometryIndex.size, materialCount: materialIndex.size };
}

/** The conditions the model's theorems state, checked here too so nothing is generated from a document that breaks them. */
export function validate(doc) {
  const bad = (path, detail) => { throw new Refusal('lex.ill-formed', path, detail); };
  if (doc.nodes.length < 1 || doc.nodes.length > doc.uidCount) bad(ROOT, 'a scene has at least one node and an ordinal for each');
  if (doc.libsRoot < 1 || doc.libsRoot > doc.entries.length) bad('libsRoot', 'out of range');
  doc.nodes.forEach((n, i) => {
    if (n.parent > i) bad(`nodes[${i}].parent`, 'a parent comes before its child');
    if (n.kind > KINDS.length) bad(`nodes[${i}].kind`, 'not a known kind');
    if (n.geometry > doc.geometryCount || n.material > doc.materialCount) bad(`nodes[${i}]`, 'a geometry or material index is out of range');
    if (n.uid !== i + 1) bad(`nodes[${i}].uid`, 'the ordinal of a node is its position');
    if (n.extra < 1 || n.extra > doc.entries.length) bad(`nodes[${i}].extra`, 'out of range');
    if ((n.matrix.length !== 16 && n.matrix.length !== 0) || n.matrix.some((b) => !finite(b))) bad(`nodes[${i}].matrix`, 'a matrix is 16 finite numbers, or absent');
  });
  const rows = new Set();
  const used = new Set([doc.libsRoot, ...doc.nodes.map((n) => n.extra)]);
  doc.entries.forEach((e, i) => {
    if (e.kids.some((k) => k < 1 || k > i)) bad(`entries[${i}].kids`, 'an entry names only entries before it');
    if (e.tag > 11) bad(`entries[${i}].tag`, 'not one of the twelve tags');
    if (e.tag === TAG.typed && (e.text.length !== 33 || e.text[0] < 1 || e.text[0] > TYPED_KINDS.length || e.num < 1n)) bad(`entries[${i}]`, 'a typed buffer is a kind, a 32-byte label and a count');
    if ((e.tag === TAG.asset || e.tag === TAG.text) && (e.text.length !== 32 || e.num < 1n)) bad(`entries[${i}]`, 'an asset is a 32-byte label and a count');
    if (e.tag !== TAG.array && e.tag !== TAG.object && e.kids.length) bad(`entries[${i}].kids`, 'only an array or an object has parts');
    if (e.tag === TAG.object && (e.kids.length % 2 !== 0 || e.kids.some((k, at) => at % 2 === 0 && doc.entries[k - 1].tag !== TAG.string && doc.entries[k - 1].tag !== TAG.ref))) bad(`entries[${i}].kids`, 'an object is keys and values in turn, and a key is a string or a reference');
    const row = `${e.tag}|${e.num}|${hex(e.text)}|${e.kids.join(',')}`;
    if (rows.has(row)) bad(`entries[${i}]`, 'the same content is written twice');
    rows.add(row);
    e.kids.forEach((k) => used.add(k));
    if (!notNan(e.num)) bad(`entries[${i}].num`, 'NaN');
    if (e.tag === TAG.ref && (e.num < 1n || e.num > BigInt(doc.uidCount))) bad(`entries[${i}].num`, 'a reference to no ordinal');
    if (e.tag === TAG.numbers && e.text.length % 8 !== 0) bad(`entries[${i}].text`, 'packed numbers are eight bytes each');
  });
  if (used.size !== doc.entries.length) bad('entries', 'an entry that nothing names');
  return doc;
}

/** The canonical document as bytes: one line per row, fields in a fixed order. Equal scenes give equal bytes. */
export function canonicalBytes(doc) {
  const lines = [doc.format, `nodes ${doc.nodes.length} entries ${doc.entries.length} uids ${doc.uidCount} geometries ${doc.geometryCount} materials ${doc.materialCount} libs ${doc.libsRoot}`];
  for (const n of doc.nodes) lines.push(`n ${n.kind} ${n.parent} ${n.geometry} ${n.material} ${n.uid} ${n.extra} ${n.matrix.join(',')}`);
  for (const e of doc.entries) lines.push(`e ${e.tag} ${e.num} ${hex(e.text)} ${e.kids.join(',')}`);
  return enc.encode(lines.join('\n') + '\n');
}

/** The scene's kappa label: BLAKE3 over its canonical bytes, the name the rest of the stack gives content. */
export const digestOf = (doc) => kappa(canonicalBytes(doc));

/** The uuid a generated object gets: derived from the scene's digest and the ordinal, so generation is repeatable. */
const uuidFor = (seed, n) => {
  const h = Buffer.from(kappa(enc.encode(`${seed}:${n}`)).slice(7, 39), 'hex');
  h[6] = (h[6] & 0x0f) | 0x40;
  h[8] = (h[8] & 0x3f) | 0x80;
  const s = h.toString('hex');
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20, 32)}`;
};

/**
 * The canonical document to Three.js scene JSON, which ObjectLoader.parse reads. `assets` gives an asset's bytes for
 * its label (a Map, or a function); bytes that are missing, or are not the bytes the label names, are refused.
 *
 * With `refs`, an asset is not read: it is written as `{ "uothree:asset": label, kind, count }`, a reference the page
 * resolves by fetching the label (tool/viewer/loader.mjs). This is the skeleton a label loader fetches.
 */
export function fromCanonical(doc, assets = new Map(), { refs = false, typed = false } = {}) {
  if (doc.format !== FORMAT) throw new Refusal('lex.format', ROOT, `expected ${FORMAT}`);
  validate(doc);
  const seed = digestOf(doc);
  const uuid = (n) => uuidFor(seed, Number(n));
  const assetBytes = (e, unit) => {
    const label = `blake3:${hex(e.text)}`;
    const bytes = typeof assets === 'function' ? assets(label) : assets.get(label);
    if (!bytes) throw new Refusal('asset.missing', label, 'the scene names an asset that was not given');
    if (kappa(bytes) !== label) throw new Refusal('asset.label-mismatch', label, 'the bytes given are not the bytes this label names');
    if (BigInt(bytes.length) !== e.num * unit) throw new Refusal('asset.size', label, 'the asset is not the size the scene states');
    return bytes;
  };
  const decode = (i) => {
    const e = doc.entries[i];
    switch (e.tag) {
      case TAG.null: return null;
      case TAG.false: return false;
      case TAG.true: return true;
      case TAG.number: return numberOf(e.num);
      case TAG.string: return dec.decode(e.text);
      case TAG.ref: return uuid(e.num);
      case TAG.numbers: {
        const dv = new DataView(e.text.buffer, e.text.byteOffset, e.text.byteLength);
        return Array.from({ length: e.text.length / 8 }, (_, k) => dv.getFloat64(k * 8));
      }
      case TAG.text: return refs ? { 'uothree:asset': `blake3:${hex(e.text)}`, kind: 'text', count: Number(e.num) } : dec.decode(assetBytes(e, 1n));
      case TAG.typed: {
        const label = `blake3:${hex(e.text.subarray(1))}`;
        const kind = TYPED_KINDS[e.text[0] - 1];
        if (refs) return { 'uothree:asset': label, kind: 'typed', type: kind, count: Number(e.num) };
        const bytes = typeof assets === 'function' ? assets(label) : assets.get(label);
        if (!bytes) throw new Refusal('asset.missing', label, 'the scene names an asset that was not given');
        if (kappa(bytes) !== label) throw new Refusal('asset.label-mismatch', label, 'the bytes given are not the bytes this label names');
        if (BigInt(bytes.length) !== e.num * BigInt(TYPED_CTORS[kind].BYTES_PER_ELEMENT)) throw new Refusal('asset.size', label, 'the asset is not the size the scene states');
        const values = typedOf(e.text[0], bytes);
        return typed ? values : Array.from(values);
      }
      case TAG.asset: {
        if (refs) return { 'uothree:asset': `blake3:${hex(e.text)}`, kind: 'numbers', count: Number(e.num) };
        // An asset's numbers: an Array, or with `typed` a Float64Array, which three takes as it is.
        const numbers = numbersOf(assetBytes(e, 8n));
        return typed ? numbers : Array.from(numbers);
      }
      case TAG.array: return e.kids.map((k) => decode(k - 1));
      default: return Object.fromEntries(Array.from({ length: e.kids.length / 2 }, (_, at) => {
        const key = doc.entries[e.kids[at * 2] - 1];
        return [key.tag === TAG.ref ? uuid(key.num) : dec.decode(key.text), decode(e.kids[at * 2 + 1] - 1)];
      }));
    }
  };
  const json = decode(doc.libsRoot - 1);
  const objects = doc.nodes.map((n) => {
    const extra = decode(n.extra - 1);
    if (n.kind === 0 && (typeof extra.type !== 'string' || KINDS.includes(extra.type))) throw new Refusal('lex.ill-formed', `nodes[${n.uid - 1}]`, 'a node of kind 0 keeps the name of a type the table does not list');
    const o = { uuid: uuid(n.uid), ...extra, type: n.kind === 0 ? extra.type : KINDS[n.kind - 1] };
    if (n.matrix.length) o.matrix = n.matrix.map(numberOf);
    if (n.geometry) o.geometry = json.geometries[n.geometry - 1].uuid;
    if (n.material) o.material = json.materials[n.material - 1].uuid;
    return o;
  });
  doc.nodes.forEach((n, i) => { if (n.parent) (objects[n.parent - 1].children ??= []).push(objects[i]); });
  json.object = objects[0];
  return json;
}
