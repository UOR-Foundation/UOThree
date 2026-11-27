// The canonical scene document <-> LexLean 1.2 modules, in one normal form.
//
// emitParts writes the modules; parseParts reads them back and refuses any text that is not exactly what emitParts
// writes for the document it read. So a scene has one LexLean text, and a LexLean text has one scene. A scene too
// large for one LexLean file is written over several: the first holds the structures and checks, the rest import it.
import { readFileSync } from 'node:fs';
import { FORMAT, KINDS, Refusal, validate } from './canon.mjs';
import { definitionsOf } from './rules.mjs';

/** Rows per list. A LexLean list of n elements nests n levels, and the project's limit is 1024. */
export const CHUNK = 256;
/** lexlean.toml's max_file_bytes. */
export const MAX_MODULE_BYTES = 4194304;

const hex = (bytes) => `0x${Buffer.from(bytes).toString('hex')}`;
const list = (type, items) => items.reduceRight((rest, item) => `(cons ${item} ${rest})`, `(nil ${type})`);
const all = (terms) => terms.reduceRight((rest, term) => `(${term} && ${rest})`);
const chunks = (rows) => Array.from({ length: Math.ceil(rows.length / CHUNK) }, (_, k) => rows.slice(k * CHUNK, (k + 1) * CHUNK));

const nodeRow = (n) => `(record Node {kind := ${n.kind}, parent := ${n.parent}, matrix := ${matrixNat(n.matrix)}, geometry := ${n.geometry}, material := ${n.material}, uid := ${n.uid}, extra := ${n.extra}})`;
// A matrix is one number: a leading 1, then its 16 doubles' bit patterns, 64 bits each. An absent matrix is 0.
// One literal loads far faster than a list of sixteen.
const MATRIX_LOW = 1n << 1024n;
const matrixNat = (m) => (m.length ? m.reduce((all, bits) => (all << 64n) | bits, 1n) : 0n);
const matrixOf = (packed) => Array.from({ length: 16 }, (_, i) => (packed >> BigInt(64 * (15 - i))) & 0xffffffffffffffffn);
const entryRow = (e) => `(record Entry {tag := ${e.tag}, num := ${e.num}, text := ${hex(e.text)}, kids := ${list('Nat', e.kids.map(String))}})`;

const constant = (name, value) => `definition{\n  name: ${name},\n  parameters: [],\n  result: Nat,\n  body: ${value}\n}\n`;
const table = (name, type, rows) => `definition{\n  name: ${name},\n  parameters: [],\n  result: (List ${type}),\n  body: ${rows.map((r) => `(cons ${r}`).join('\n    ')}\n    (nil ${type})${')'.repeat(rows.length)}\n}\n`;
const theorem = (name, statement) => `theorem{\n  name: ${name},\n  parameters: [],\n  statement: (${statement} = true),\n  proof: decide{},\n  axioms: []\n}\n`;

const PRELUDE = String.raw`structure{
  name: Node,
  type_parameters: [],
  parameters: [],
  fields: [{name: kind, type: Nat}, {name: parent, type: Nat}, {name: matrix, type: Nat}, {name: geometry, type: Nat}, {name: material, type: Nat}, {name: uid, type: Nat}, {name: extra, type: Nat}]
}

structure{
  name: Entry,
  type_parameters: [],
  parameters: [],
  fields: [{name: tag, type: Nat}, {name: num, type: Nat}, {name: text, type: Bytes}, {name: kids, type: (List Nat)}]
}
`;

// The checks on numbers are core/checks.js, lifted by this tool: the functions validate() runs are these definitions.
const SHARED = definitionsOf(readFileSync(new URL('../core/checks.js', import.meta.url), 'utf8'), 'checks.js');

const CHECKS = `${SHARED}
definition{
  name: nodeOk,
  parameters: [node : Node, index : Nat],
  result: Bool,
  body: ${all([
    '((project node parent) <=? index)',
    `((project node kind) <=? ${KINDS.length})`,
    '((project node geometry) <=? (geometryCount))',
    '((project node material) <=? (materialCount))',
    '((project node uid) =? (index + 1))',
    '(1 <=? (project node extra))',
    '((project node extra) <=? (entryCount))',
    '(matrixOk (project node matrix))',
  ])}
}

definition{
  name: nodesWellFormed,
  parameters: [rest : (List Node), index : Nat],
  result: Bool,
  body: (match rest | List.nil => true | List.cons head tail => ((nodeOk head index) && (nodesWellFormed tail (index + 1)))),
  recursive_argument: rest
}

definition{
  name: nodesLength,
  parameters: [rest : (List Node)],
  result: Nat,
  body: (match rest | List.nil => 0 | List.cons head tail => ((nodesLength tail) + 1)),
  recursive_argument: rest
}

definition{
  name: kidsBefore,
  parameters: [rest : (List Nat), index : Nat],
  result: Bool,
  body: (match rest | List.nil => true | List.cons head tail => ((1 <=? head) && ((head <=? index) && (kidsBefore tail index)))),
  recursive_argument: rest
}

definition{
  name: entryOk,
  parameters: [entry : Entry, index : Nat],
  result: Bool,
  body: ${all([
    '(kidsBefore (project entry kids) index)',
    '((project entry tag) <=? 11)',
    '((not (((project entry tag) =? 9) || ((project entry tag) =? 10))) || (((prim length (project entry text) : Nat) =? 32) && (1 <=? (project entry num))))',
    '((not ((project entry tag) =? 11)) || (((prim length (project entry text) : Nat) =? 33) && (1 <=? (project entry num))))',
    '(notNan (project entry num))',
    '((not ((project entry tag) =? 8)) || ((1 <=? (project entry num)) && ((project entry num) <=? (uidCount))))',
  ])}
}

definition{
  name: entriesWellFormed,
  parameters: [rest : (List Entry), index : Nat],
  result: Bool,
  body: (match rest | List.nil => true | List.cons head tail => ((entryOk head index) && (entriesWellFormed tail (index + 1)))),
  recursive_argument: rest
}

definition{
  name: entriesLength,
  parameters: [rest : (List Entry)],
  result: Nat,
  body: (match rest | List.nil => 0 | List.cons head tail => ((entriesLength tail) + 1)),
  recursive_argument: rest
}
`;

/** A part is kept under this size, safely below LexLean's limit for one file. */
export const PART_BYTES = 3500000;
/** lexlean.toml's max_total_source_bytes, less room for the app's other modules. */
export const MAX_SCENE_BYTES = 60000000;

const head = (module, imports) => `\\begin{lexlean}{${module}}\n\\useglossary{lexlean.std.bool@1.2.0}\n\\useglossary{lexlean.std.nat@1.2.0}\n\\useglossary{prism.arch@1.0.0}\n${imports ? `\\importmodule{${imports}}\n` : ''}\\title{Bounded byte buffer}\n\\begin{semanticmodule}\n`;
const FOOT = '\\end{semanticmodule}\n\\end{lexlean}\n';
const partName = (module, index) => (index === 0 ? module : `${module}${index}`);

// The tables of a scene, in order: each is a chunk of rows and the theorem about it. `q` is the prefix the first
// module's names take: nothing inside it, `Scene::` in a later part.
const tablesOf = (doc) => [
  ...chunks(doc.nodes).map((rows, k) => ({ name: `nodes${k}`, text: (q) => `${table(`nodes${k}`, `${q}Node`, rows.map((n) => nodeRow(n).replace('(record Node {', `(record ${q}Node {`)))}\n${theorem(`nodes${k}_well_formed`, `((${q}nodesWellFormed (nodes${k}) ${k * CHUNK}) && ((${q}nodesLength (nodes${k})) =? ${rows.length}))`)}` })),
  ...chunks(doc.entries).map((rows, k) => ({ name: `entries${k}`, text: (q) => `${table(`entries${k}`, `${q}Entry`, rows.map((e) => entryRow(e).replace('(record Entry {', `(record ${q}Entry {`)))}\n${theorem(`entries${k}_well_formed`, `((${q}entriesWellFormed (entries${k}) ${k * CHUNK}) && ((${q}entriesLength (entries${k})) =? ${rows.length}))`)}` })),
];

/** Which part each table goes in: the first part is filled, then the next, none past PART_BYTES. */
function layout(doc, module) {
  const first = [
    `${head(module, null)}${PRELUDE}`,
    constant('nodeCount', doc.nodes.length),
    constant('entryCount', doc.entries.length),
    constant('uidCount', doc.uidCount),
    constant('geometryCount', doc.geometryCount),
    constant('materialCount', doc.materialCount),
    constant('libsRoot', doc.libsRoot),
    CHECKS,
    theorem('header_in_range', all(['(1 <=? (nodeCount))', '((nodeCount) <=? (uidCount))', '(1 <=? (libsRoot))', '((libsRoot) <=? (entryCount))'])),
  ];
  const parts = [{ module, pieces: first, bytes: first.reduce((n, p) => n + Buffer.byteLength(p) + 1, 0), tables: [] }];
  for (const t of tablesOf(doc)) {
    let part = parts[parts.length - 1];
    const size = Buffer.byteLength(t.text(parts.length === 1 ? '' : `${module}::`)) + 1;
    if (part.bytes + size > PART_BYTES && part.tables.length) {
      part = { module: partName(module, parts.length), pieces: [head(partName(module, parts.length), module)], bytes: 300, tables: [] };
      parts.push(part);
    }
    const text = t.text(parts.length === 1 ? '' : `${module}::`);
    if (Buffer.byteLength(text) > PART_BYTES) throw new Refusal('lex.too-large', t.name, `one table of ${CHUNK} rows is ${Buffer.byteLength(text)} bytes, more than a LexLean file holds`);
    part.pieces.push(text.trimEnd() + '\n');
    part.bytes += Buffer.byteLength(text) + 1;
    part.tables.push(t.name);
  }
  return parts;
}

/** The names of the theorems the scene's modules state, as `Module.name`. */
export function theoremNames(doc, module = 'Scene') {
  const parts = layout(doc, module);
  return [`${module}.header_in_range`, ...parts.flatMap((p) => p.tables.map((name) => `${p.module}.${name}_well_formed`))];
}

/**
 * The canonical document as LexLean modules: `[{ module, text }]`. The first holds the structures, the checks and
 * as many tables as fit; each later part imports it and holds more tables. A scene that fits is one module.
 */
export function emitParts(doc, module = 'Scene') {
  if (doc.format !== FORMAT) throw new Refusal('lex.format', '$', `expected ${FORMAT}`);
  const parts = layout(doc, module).map((p) => ({ module: p.module, text: `${p.pieces.join('\n')}${FOOT}` }));
  const total = parts.reduce((n, p) => n + Buffer.byteLength(p.text), 0);
  if (total > MAX_SCENE_BYTES) throw new Refusal('lex.too-large', '$', `the scene would be ${total} bytes of model, over the ${MAX_SCENE_BYTES} a LexLean project holds`);
  return parts;
}

/** The canonical document as one LexLean module. A scene that needs more than one is refused here: use emitParts. */
export function emit(doc, module = 'Scene') {
  const parts = emitParts(doc, module);
  if (parts.length > 1) throw new Refusal('lex.too-large', '$', `the scene needs ${parts.length} modules; emitParts writes them`);
  return parts[0].text;
}

// Reading. Only the terms emit writes: Nat literals, hex bytes, records and cons lists.
const TOKEN = /\(|\)|\{|\}|,|:=|[A-Za-z0-9_.]+(?:::[A-Za-z0-9_.]+)*/g;

function parseTable(body, type, fields, where) {
  const tokens = body.match(TOKEN) ?? [];
  let at = 0;
  const fail = (what) => { throw new Refusal('lex.noncanonical', where, `${what} near token ${at}`); };
  const take = (t) => { if (tokens[at] !== t) fail(`expected ${t}, found ${tokens[at]}`); at += 1; };
  const nat = () => { const t = tokens[at]; if (!/^(0|[1-9][0-9]*)$/.test(t ?? '')) fail('expected a number'); at += 1; return t; };
  const bytes = () => { const t = tokens[at]; if (!/^0x([0-9a-f]{2})*$/.test(t ?? '')) fail('expected hex bytes'); at += 1; return Uint8Array.from(Buffer.from(t.slice(2), 'hex')); };
  const matrix = () => {
    const packed = BigInt(nat());
    if (packed === 0n) return [];
    if (packed < MATRIX_LOW || packed >= MATRIX_LOW * 2n) fail('a matrix is 0 or sixteen doubles after a leading 1');
    return matrixOf(packed);
  };
  const natList = () => {
    const out = [];
    while (tokens[at] === '(' && tokens[at + 1] === 'cons') { at += 2; out.push(BigInt(nat())); }
    take('('); take('nil'); take('Nat'); take(')');
    for (let i = 0; i < out.length; i++) take(')');
    return out;
  };
  const rows = [];
  while (tokens[at] === '(' && tokens[at + 1] === 'cons') {
    at += 2;
    take('('); take('record'); take(type); take('{');
    const row = {};
    fields.forEach(([name, kind], i) => {
      if (i) take(',');
      take(name); take(':=');
      row[name] = kind === 'matrix' ? matrix() : kind === 'nat' ? Number(nat()) : kind === 'big' ? BigInt(nat()) : kind === 'bytes' ? bytes() : kind === 'nats' ? natList().map(Number) : natList();
    });
    take('}'); take(')');
    rows.push(row);
  }
  take('('); take('nil'); take(type); take(')');
  for (let i = 0; i < rows.length; i++) take(')');
  if (at !== tokens.length) fail('text after the list');
  return rows;
}

const NODE_FIELDS = [['kind', 'nat'], ['parent', 'nat'], ['matrix', 'matrix'], ['geometry', 'nat'], ['material', 'nat'], ['uid', 'nat'], ['extra', 'nat']];
const ENTRY_FIELDS = [['tag', 'nat'], ['num', 'big'], ['text', 'bytes'], ['kids', 'nats']];
const moduleOf = (text) => /^\\begin\{lexlean\}\{([A-Za-z0-9_.]+)\}\n/.exec(text)?.[1];

/**
 * The scene's modules, as emitParts writes them and in that order, back to the canonical document. Any other
 * text, a part missing, or a part too many is refused.
 */
export function parseParts(texts) {
  const module = moduleOf(texts[0] ?? '');
  if (!module) throw new Refusal('lex.noncanonical', '$', 'not a LexLean module');
  const definitions = new Map();
  texts.forEach((text, index) => {
    const q = index === 0 ? '' : `${module}::`;
    for (const m of text.matchAll(/definition\{\n  name: (\w+),\n  parameters: \[\],\n  result: ([^\n]+),\n  body: ([\s\S]*?)\n\}\n/g)) {
      if (definitions.has(m[1])) throw new Refusal('lex.noncanonical', m[1], 'defined twice across the scene\'s modules');
      definitions.set(m[1], { result: m[2], body: m[3], q });
    }
  });
  const number = (name) => {
    const d = definitions.get(name);
    if (!d || d.result !== 'Nat' || !/^(0|[1-9][0-9]*)$/.test(d.body)) throw new Refusal('lex.noncanonical', name, 'expected a Nat constant');
    return Number(d.body);
  };
  const rowsOf = (prefix, type, fields) => {
    const rows = [];
    for (let k = 0; definitions.has(`${prefix}${k}`); k++) { const d = definitions.get(`${prefix}${k}`); rows.push(...parseTable(d.body, `${d.q}${type}`, fields, `${prefix}${k}`)); }
    return rows;
  };
  const doc = {
    format: FORMAT,
    nodes: rowsOf('nodes', 'Node', NODE_FIELDS),
    entries: rowsOf('entries', 'Entry', ENTRY_FIELDS),
    libsRoot: number('libsRoot'),
    uidCount: number('uidCount'),
    geometryCount: number('geometryCount'),
    materialCount: number('materialCount'),
  };
  const written = emitParts(doc, module);
  if (written.length !== texts.length || written.some((p, i) => p.text !== texts[i])) throw new Refusal('lex.noncanonical', '$', 'the modules are not the text emitParts writes for the scene they hold');
  return validate(doc);
}

/** One LexLean module, as emit writes it, back to the canonical document. Any other text is refused. */
export const parse = (text) => parseParts([text]);
