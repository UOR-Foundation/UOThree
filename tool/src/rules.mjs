// JavaScript rules <-> LexLean definitions, through one term form.
//
// What lifts: a top-level function over bigint, number and boolean values, built from arithmetic, comparisons,
// && || !, ?:, const, if with return, calls to other lifted functions, a few Math functions, and recursion that
// counts a fuel parameter down. Everything else is carried: listed with its reason, never guessed.
//
//   bigint   a LexLean Nat: exact, no bound, never below zero (monus, quotient and remainder say what happens there)
//   number   a Float::F64: the IEEE 754 bit pattern, with + - * / and Math.sqrt rounded exactly as the machine does
//   boolean  a Bool
//
// A top-level console.assert(expression) over lifted functions becomes a theorem Lean's kernel decides.
import { parse as parseJs } from 'acorn';
import { kappa } from 'prism-code';
import { Refusal, bitsOf, numberOf } from './canon.mjs';

/** Why a function did not lift. The closed list the frontier register uses. */
export const REASONS = ['signed', 'text', 'mutation', 'loop', 'effect', 'object', 'closure', 'transcendental', 'operator', 'parameter', 'recursion', 'calls-carried', 'free-variable', 'untyped', 'type', 'no-return', 'name', 'top-level'];

class Carried extends Error {
  constructor(reason, detail, line) { super(detail); this.reason = reason; this.detail = detail; this.line = line ?? 0; }
}
const carry = (reason, detail, node) => { throw new Carried(reason, detail, node?.loc?.start.line); };

const RESERVED = new Set(['if', 'then', 'else', 'let', 'match', 'prim', 'project', 'record', 'cons', 'nil', 'not', 'true', 'false', 'Nat', 'Bool', 'monus', 'quotient', 'remainder', 'Infinity', 'NaN', 'Math']);
const NAME = /^[A-Za-z][A-Za-z0-9]*$/;
const checkName = (name, node) => { if (!NAME.test(name) || RESERVED.has(name)) carry('name', `${name} is not a name both languages accept`, node); return name; };
const MATH = { sqrt: 1, abs: 1, floor: 1, min: 2, max: 2 };
const SIGN = 1n << 63n;
const NAN_BITS = bitsOf(NaN);

// ---------------------------------------------------------------------------------------------------------------
// JavaScript -> terms. Arithmetic and comparisons are kept open (arith, cmp) until the types are known.

function liftExpr(node, scope) {
  const sub = (n) => liftExpr(n, scope);
  switch (node.type) {
    case 'Literal':
      if (typeof node.value === 'bigint') return { k: 'nat', v: node.value };
      if (typeof node.value === 'boolean') return { k: 'bool', v: node.value };
      if (typeof node.value === 'number') return { k: 'f64', bits: bitsOf(node.value) };
      return carry('text', 'a string or other literal has no rule form', node);
    case 'Identifier':
      if (scope.has(node.name)) return { k: 'var', name: node.name };
      if (node.name === 'Infinity') return { k: 'f64', bits: bitsOf(Infinity) };
      if (node.name === 'NaN') return { k: 'f64', bits: NAN_BITS };
      return carry('free-variable', `${node.name} is not a parameter or a const of this function`, node);
    case 'BinaryExpression': {
      const { operator: op, left, right } = node;
      const line = node.loc.start.line;
      if ('+-*/%'.includes(op) && op.length === 1) return { k: 'arith', op, a: sub(left), b: sub(right), t: null, line };
      if (op === '===') return { k: 'cmp', op: 'eq', a: sub(left), b: sub(right), t: null };
      if (op === '!==') return { k: 'not', a: { k: 'cmp', op: 'eq', a: sub(left), b: sub(right), t: null } };
      if (op === '<') return { k: 'cmp', op: 'lt', a: sub(left), b: sub(right), t: null };
      if (op === '<=') return { k: 'cmp', op: 'le', a: sub(left), b: sub(right), t: null };
      if (op === '>') return { k: 'cmp', op: 'lt', a: sub(right), b: sub(left), t: null };
      if (op === '>=') return { k: 'cmp', op: 'le', a: sub(right), b: sub(left), t: null };
      return carry('operator', `${op} has no rule form`, node);
    }
    case 'LogicalExpression':
      if (node.operator === '&&') return { k: 'bin', op: 'and', a: sub(node.left), b: sub(node.right) };
      if (node.operator === '||') return { k: 'bin', op: 'or', a: sub(node.left), b: sub(node.right) };
      return carry('operator', `${node.operator} has no rule form`, node);
    case 'UnaryExpression':
      if (node.operator === '!') return { k: 'not', a: sub(node.argument) };
      if (node.operator === '-') return { k: 'neg', a: sub(node.argument), line: node.loc.start.line };
      return carry('operator', `${node.operator} has no rule form`, node);
    case 'ConditionalExpression':
      return { k: 'if', c: sub(node.test), a: sub(node.consequent), b: sub(node.alternate) };
    case 'CallExpression': {
      const callee = node.callee;
      const args = () => node.arguments.map((a) => (a.type === 'SpreadElement' ? carry('operator', 'a spread argument', a) : sub(a)));
      if (callee.type === 'MemberExpression') {
        if (callee.object.type === 'Identifier' && callee.object.name === 'Math' && !callee.computed) {
          const fn = callee.property.name;
          if (MATH[fn] === node.arguments.length) return { k: 'math', op: fn, args: args() };
          if (fn in MATH) return carry('operator', `Math.${fn} with ${node.arguments.length} values is not modelled; give it ${MATH[fn]}`, node);
          return carry('transcendental', `Math.${fn} is not fixed to the last digit by the language, so browsers may differ`, node);
        }
        return carry('effect', 'a method call reaches outside the function', node);
      }
      if (callee.type !== 'Identifier') return carry('closure', 'a call to a computed function', node);
      const a = args();
      if (callee.name === 'monus' && a.length === 2) return { k: 'bin', op: 'monus', a: a[0], b: a[1] };
      if ((callee.name === 'quotient' || callee.name === 'remainder') && a.length === 3) return { k: 'div', op: callee.name, a: a[0], b: a[1], d: a[2] };
      return { k: 'call', name: callee.name, args: a };
    }
    case 'MemberExpression': case 'NewExpression': case 'ThisExpression': case 'ObjectExpression': case 'ArrayExpression':
      return carry('object', 'objects and arrays have no rule form yet', node);
    case 'AssignmentExpression': case 'UpdateExpression':
      return carry('mutation', 'a value is changed in place', node);
    case 'ArrowFunctionExpression': case 'FunctionExpression':
      return carry('closure', 'a function made inside a function', node);
    case 'TemplateLiteral':
      return carry('text', 'a string has no rule form', node);
    case 'AwaitExpression': case 'YieldExpression':
      return carry('effect', 'the function waits on something outside it', node);
    default:
      return carry('operator', `${node.type} has no rule form`, node);
  }
}

function liftBlock(statements, scope, owner) {
  if (statements.length === 0) return carry('no-return', 'a path through the function returns nothing', owner);
  const [first, ...rest] = statements;
  switch (first.type) {
    case 'ReturnStatement':
      if (!first.argument) return carry('no-return', 'a return with no value', first);
      return liftExpr(first.argument, scope);
    case 'VariableDeclaration': {
      if (first.kind !== 'const') return carry('mutation', `${first.kind} declares a value that can change; use const`, first);
      if (first.declarations.length !== 1 || first.declarations[0].id.type !== 'Identifier' || !first.declarations[0].init) return carry('parameter', 'one plain name per const', first);
      const name = checkName(first.declarations[0].id.name, first);
      const value = liftExpr(first.declarations[0].init, scope);
      return { k: 'let', name, type: null, value, body: liftBlock(rest, new Set(scope).add(name), owner) };
    }
    case 'IfStatement': {
      const inner = (s) => liftBlock(s.type === 'BlockStatement' ? s.body : [s], scope, s);
      const c = liftExpr(first.test, scope);
      if (first.alternate) return { k: 'if', c, a: inner(first.consequent), b: inner(first.alternate) };
      return { k: 'if', c, a: inner(first.consequent), b: liftBlock(rest, scope, owner) };
    }
    case 'BlockStatement':
      return liftBlock([...first.body, ...rest], scope, owner);
    case 'ForStatement': case 'WhileStatement': case 'DoWhileStatement': case 'ForOfStatement': case 'ForInStatement':
      return carry('loop', 'a loop has no rule form; count a fuel parameter down by recursion', first);
    case 'ExpressionStatement':
      return carry(first.expression.type === 'AssignmentExpression' || first.expression.type === 'UpdateExpression' ? 'mutation' : 'effect', 'a statement that only acts, and returns nothing', first);
    default:
      return carry('effect', `${first.type} has no rule form`, first);
  }
}

// `if (fuel === 0n) return base; const rest = fuel - 1n; ...` is recursion on fuel: LexLean's match on a Nat.
function liftBody(node, params) {
  const [test, step, ...rest] = node.body.body;
  const scope = new Set(params);
  const isParam = (n) => n?.type === 'Identifier' && params.includes(n.name);
  const lit = (n, v) => n?.type === 'Literal' && n.value === v;
  const counts = test?.type === 'IfStatement' && !test.alternate && test.test.type === 'BinaryExpression' && test.test.operator === '===' && isParam(test.test.left) && lit(test.test.right, 0n)
    && step?.type === 'VariableDeclaration' && step.kind === 'const' && step.declarations.length === 1 && step.declarations[0].id.type === 'Identifier'
    && step.declarations[0].init?.type === 'BinaryExpression' && step.declarations[0].init.operator === '-' && step.declarations[0].init.left.name === test.test.left.name && lit(step.declarations[0].init.right, 1n);
  if (!counts) return liftBlock(node.body.body, scope, node);
  const on = test.test.left.name;
  const name = checkName(step.declarations[0].id.name, step);
  // Inside the match the fuel itself is gone: it is 0 in the first arm and rest + 1 in the second.
  const replace = (t, value) => {
    if (!t || typeof t !== 'object') return t;
    if (Array.isArray(t)) return t.map((x) => replace(x, value));
    if (t.k === 'var' && t.name === on) return value();
    if (t.k === 'let' && t.name === on) return { ...t, value: replace(t.value, value) };
    return Object.fromEntries(Object.entries(t).map(([key, v]) => [key, typeof v === 'object' ? replace(v, value) : v]));
  };
  const zero = liftBlock(test.consequent.type === 'BlockStatement' ? test.consequent.body : [test.consequent], scope, test);
  const succ = liftBlock(rest, new Set(scope).add(name), node);
  return { k: 'match', on, zero: replace(zero, () => ({ k: 'nat', v: 0n })), name, succ: replace(succ, () => ({ k: 'arith', op: '+', a: { k: 'var', name }, b: { k: 'nat', v: 1n }, t: null, line: node.loc.start.line })) };
}

const walk = (t, visit) => {
  if (!t || typeof t !== 'object') return;
  if (t.k) visit(t);
  for (const v of Object.values(t)) { if (Array.isArray(v)) v.forEach((x) => walk(x, visit)); else if (v && typeof v === 'object') walk(v, visit); }
};
const callsOf = (t) => { const out = new Set(); walk(t, (n) => { if (n.k === 'call') out.add(n.name); }); return out; };

// Types: Nat, F64 or Bool. A value's type is found from how the function uses it, or said in a JSDoc line.
function typeFunction(fn, signatures) {
  const cells = new Map(fn.params.map((p) => [p.name, { t: p.type }]));
  const clash = (what) => { throw new Carried('type', what, fn.line); };
  const infer = (t, want, env) => {
    const need = (got) => { if (want && got && want !== got) clash(`a ${got} where a ${want} is needed`); return got; };
    const both = (kind) => {
      let type = t.t ?? (kind === 'arith' ? want : null) ?? null;
      const ta = infer(t.a, type, env);
      type ??= ta;
      const tb = infer(t.b, type, env);
      type ??= tb;
      if (type && !ta) infer(t.a, type, env);
      if (type === 'Bool') clash('booleans are not added or compared; use the value itself, or !');
      t.t = type;
      return type;
    };
    switch (t.k) {
      case 'nat': return need('Nat');
      case 'bool': return need('Bool');
      case 'f64': return need('F64');
      case 'var': { const cell = env.get(t.name); if (!cell.t && want) cell.t = want; return need(cell.t); }
      case 'arith': return need(both('arith'));
      case 'cmp': both('cmp'); return need('Bool');
      case 'neg': infer(t.a, 'F64', env); return need('F64');
      case 'math': t.args.forEach((a) => infer(a, 'F64', env)); return need('F64');
      case 'bin':
        if (t.op === 'monus') { infer(t.a, 'Nat', env); infer(t.b, 'Nat', env); return need('Nat'); }
        infer(t.a, 'Bool', env); infer(t.b, 'Bool', env); return need('Bool');
      case 'div': infer(t.a, 'Nat', env); infer(t.b, 'Nat', env); infer(t.d, 'Nat', env); return need('Nat');
      case 'not': infer(t.a, 'Bool', env); return need('Bool');
      case 'if': {
        infer(t.c, 'Bool', env);
        let type = infer(t.a, want, env);
        type = infer(t.b, want ?? type, env) ?? type;
        if (type) infer(t.a, type, env);
        return type;
      }
      case 'let': {
        const cell = { t: t.type };
        cell.t = infer(t.value, cell.t, env) ?? cell.t;
        const out = infer(t.body, want, new Map(env).set(t.name, cell));
        if (cell.t) { infer(t.value, cell.t, env); t.type = cell.t; }
        return out;
      }
      case 'match': {
        const cell = env.get(t.on);
        if (cell.t && cell.t !== 'Nat') clash('fuel is a bigint');
        cell.t = 'Nat';
        let type = infer(t.zero, want, env);
        type = infer(t.succ, want ?? type, new Map(env).set(t.name, { t: 'Nat' })) ?? type;
        if (type) infer(t.zero, type, env);
        return type;
      }
      default: {
        if (t.name === fn.name) {
          if (t.args.length !== fn.params.length) clash(`${fn.name} takes ${fn.params.length} values`);
          t.args.forEach((a, i) => { const cell = cells.get(fn.params[i].name); const got = infer(a, cell.t, env); if (!cell.t && got) cell.t = got; });
          return need(fn.result);
        }
        const sig = signatures.get(t.name);
        if (sig.params.length !== t.args.length) clash(`${t.name} takes ${sig.params.length} values`);
        t.args.forEach((a, i) => infer(a, sig.params[i].type, env));
        return need(sig.result);
      }
    }
  };
  for (let pass = 0; pass < 4; pass++) fn.result = infer(fn.body, fn.result, cells) ?? fn.result;
  let open = !fn.result || fn.params.some((p) => !cells.get(p.name).t);
  walk(fn.body, (n) => { if ((n.k === 'let' && !n.type) || ((n.k === 'arith' || n.k === 'cmp') && !n.t)) open = true; });
  if (open) throw new Carried('untyped', 'a value is never used in a way that says whether it is a bigint, a number or a boolean; say it above the function: @param {number} name', fn.line);
  fn.params.forEach((p) => { p.type = cells.get(p.name).t; });
}

// Once types are known, arithmetic and comparisons become whole-number forms or float operations.
function resolve(t, fn) {
  const r = (x) => resolve(x, fn);
  const stop = (reason, detail) => { throw new Carried(reason, detail, t.line ?? fn.line); };
  switch (t.k) {
    case 'arith': {
      const a = r(t.a);
      const b = r(t.b);
      if (t.t === 'F64') {
        if (t.op === '%') stop('operator', '% on numbers is not modelled');
        return { k: 'fop', op: { '+': 'add', '-': 'sub', '*': 'mul', '/': 'div' }[t.op], args: [a, b] };
      }
      if (t.op === '+' || t.op === '*') return { k: 'bin', op: t.op, a, b };
      if (t.op === '-') stop('signed', 'a - b on bigints can go below zero; write monus(a, b), which stops at zero');
      if (b.k !== 'nat' || b.v === 0n) stop('operator', `${t.op} by a bigint that may be zero; write ${t.op === '/' ? 'quotient' : 'remainder'}(a, b, whenZero)`);
      return { k: 'div', op: t.op === '/' ? 'quotient' : 'remainder', a, b, d: { k: 'nat', v: 0n } };
    }
    case 'cmp': return t.t === 'F64' ? { k: 'fop', op: t.op, args: [r(t.a), r(t.b)] } : { k: 'bin', op: t.op, a: r(t.a), b: r(t.b) };
    case 'neg': { const a = r(t.a); return a.k === 'f64' ? { k: 'f64', bits: a.bits === NAN_BITS ? NAN_BITS : a.bits ^ SIGN } : { k: 'fop', op: 'neg', args: [a] }; }
    case 'math': return { k: 'fop', op: t.op, args: t.args.map(r) };
    case 'bin': return { k: 'bin', op: t.op, a: r(t.a), b: r(t.b) };
    case 'div': return { k: 'div', op: t.op, a: r(t.a), b: r(t.b), d: r(t.d) };
    case 'not': return { k: 'not', a: r(t.a) };
    case 'if': return { k: 'if', c: r(t.c), a: r(t.a), b: r(t.b) };
    case 'let': return { k: 'let', name: t.name, type: t.type, value: r(t.value), body: r(t.body) };
    case 'match': return { k: 'match', on: t.on, zero: r(t.zero), name: t.name, succ: r(t.succ) };
    case 'call': return { k: 'call', name: t.name, args: t.args.map(r) };
    default: return t.k === 'nat' ? { k: 'nat', v: t.v } : t.k === 'bool' ? { k: 'bool', v: t.v } : t.k === 'f64' ? { k: 'f64', bits: t.bits } : { k: 'var', name: t.name };
  }
}

/**
 * JavaScript source to rules: `{ functions, asserts, carried, declared }`. functions are in an order where each uses
 * only those before it. carried lists every top-level thing that did not lift, with its reason.
 */
export function liftSource(text, file = 'rules.js') {
  const comments = [];
  const program = parseJs(text, { ecmaVersion: 'latest', sourceType: 'module', locations: true, onComment: comments });
  // A JSDoc block directly above a function may say a parameter's type.
  const SAID = { bigint: 'Nat', number: 'F64', boolean: 'Bool' };
  const annotated = (start) => {
    const doc = comments.find((k) => k.type === 'Block' && k.end <= start && text.slice(k.end, start).trim() === '');
    return new Map([...(doc?.value ?? '').matchAll(/@param\s+\{(bigint|number|boolean)\}\s+(\w+)/g)].map((m) => [m[2], SAID[m[1]]]));
  };
  const carried = [];
  const declared = new Map();
  const starts = new Map();
  const assertNodes = [];
  for (const top of program.body) {
    const node = top.type === 'ExportNamedDeclaration' && top.declaration ? top.declaration : top;
    if (node.type === 'FunctionDeclaration') { declared.set(node.id.name, node); starts.set(node.id.name, top.start); continue; }
    const call = node.type === 'ExpressionStatement' ? node.expression : null;
    if (call?.type === 'CallExpression' && call.callee.type === 'MemberExpression' && call.callee.object.name === 'console' && call.callee.property.name === 'assert' && call.arguments.length === 1) { assertNodes.push(call); continue; }
    if (node.type === 'VariableDeclaration' && node.declarations.every((d) => d.id.type === 'Identifier' && PRELUDE.has(d.id.name) && text.slice(node.start, node.end) === PRELUDE.get(d.id.name))) continue;
    const names = node.type === 'VariableDeclaration' ? node.declarations.map((d) => d.id.name ?? 'pattern').join(',') : node.type === 'ClassDeclaration' ? node.id.name : node.type;
    carried.push({ key: `${file}#${names}`, reason: 'top-level', detail: `a top-level ${node.type} is not a function`, line: node.loc.start.line });
  }

  const drafts = new Map();
  const note = (name, e) => carried.push({ key: `${file}#${name}`, reason: e.reason, detail: e.detail, line: e.line || declared.get(name).loc.start.line });
  for (const [name, node] of declared) {
    try {
      checkName(name, node);
      if (node.async || node.generator) carry('effect', 'an async or generator function waits on something outside it', node);
      const said = annotated(starts.get(name));
      const params = node.params.map((p) => (p.type === 'Identifier' ? { name: checkName(p.name, p), type: said.get(p.name) ?? null } : carry('parameter', 'a parameter with a default or a pattern', p)));
      if (new Set(params.map((p) => p.name)).size !== params.length) carry('parameter', 'two parameters share a name', node);
      const body = liftBody(node, params.map((p) => p.name));
      const fn = { name, params, result: null, body, line: node.loc.start.line };
      if (callsOf(body).has(name)) {
        if (body.k !== 'match') carry('recursion', `${name} calls itself; start it with: if (fuel === 0n) return ...; const rest = fuel - 1n;`, node);
        const at = params.findIndex((p) => p.name === body.on);
        if (callsOf(body.zero).has(name)) carry('recursion', `${name} calls itself when its fuel is spent`, node);
        walk(body.succ, (n) => { if (n.k === 'call' && n.name === name && !(n.args[at]?.k === 'var' && n.args[at].name === body.name)) carry('recursion', `${name} must pass ${body.name} as its fuel when it calls itself`, node); });
        fn.recursive = body.on;
      }
      drafts.set(name, fn);
    } catch (e) {
      if (!(e instanceof Carried)) throw e;
      note(name, e);
    }
  }

  // Order by use. A function that reaches itself through another, or calls one that did not lift, does not lift.
  const functions = [];
  const signatures = new Map();
  const state = new Map();
  const drop = (name, reason, detail, line) => { state.set(name, 'carried'); note(name, { reason, detail, line }); return 'carried'; };
  const visit = (name) => {
    if (state.get(name) === 'done' || state.get(name) === 'carried') return state.get(name);
    if (state.get(name) === 'open') return 'cycle';
    state.set(name, 'open');
    const fn = drafts.get(name);
    for (const callee of callsOf(fn.body)) {
      if (callee === name) continue;
      const seen = drafts.has(callee) ? visit(callee) : 'carried';
      if (seen === 'cycle') return drop(name, 'recursion', `${name} reaches itself through ${callee}`);
      if (seen === 'carried') return drop(name, 'calls-carried', `${name} calls ${callee}, which did not lift`);
    }
    try {
      typeFunction(fn, signatures);
      fn.body = resolve(fn.body, fn);
    } catch (e) {
      if (!(e instanceof Carried)) throw e;
      return drop(name, e.reason, e.detail, e.line);
    }
    signatures.set(name, fn);
    functions.push(fn);
    state.set(name, 'done');
    return 'done';
  };
  for (const name of drafts.keys()) visit(name);

  const asserts = [];
  for (const call of assertNodes) {
    const line = call.loc.start.line;
    try {
      const probe = { name: '', params: [], result: 'Bool', body: liftExpr(call.arguments[0], new Set()), line };
      for (const callee of callsOf(probe.body)) if (!signatures.has(callee)) carry('calls-carried', `the assertion calls ${callee}, which did not lift`, call);
      typeFunction(probe, signatures);
      asserts.push(resolve(probe.body, probe));
    } catch (e) {
      if (!(e instanceof Carried)) throw e;
      carried.push({ key: `${file}#assert@${line}`, reason: e.reason, detail: e.detail, line });
    }
  }
  carried.sort((a, b) => a.line - b.line || (a.key < b.key ? -1 : 1));
  return {
    functions: functions.map(({ name, params, result, body, recursive }) => (recursive ? { name, params, result, body, recursive } : { name, params, result, body })),
    asserts,
    carried,
    declared: declared.size,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// terms -> LexLean, and back

const OPS = { '+': '+', eq: '=?', lt: '<?', le: '<=?', and: '&&', or: '||' };
const LEX_TYPE = { Nat: 'Nat', Bool: 'Bool', F64: 'Float::F64' };
const TYPE_OF = Object.fromEntries(Object.entries(LEX_TYPE).map(([k, v]) => [v, k]));
const lexTerm = (t) => {
  switch (t.k) {
    case 'nat': return String(t.v);
    case 'bool': return String(t.v);
    case 'f64': return `(record Float::F64 {bits := ${t.bits}})`;
    case 'var': return t.name;
    case 'bin':
      if (t.op === '*') return `(prim multiply ${lexTerm(t.a)} ${lexTerm(t.b)} : Nat)`;
      if (t.op === 'monus') return `(prim subtract ${lexTerm(t.a)} ${lexTerm(t.b)} : Nat)`;
      return `(${lexTerm(t.a)} ${OPS[t.op]} ${lexTerm(t.b)})`;
    case 'div': return `(prim ${t.op} ${lexTerm(t.a)} ${lexTerm(t.b)} ${lexTerm(t.d)} : Nat)`;
    case 'not': return `(not ${lexTerm(t.a)})`;
    case 'if': return `(if ${lexTerm(t.c)} then ${lexTerm(t.a)} else ${lexTerm(t.b)})`;
    case 'let': return `(let ${t.name} : ${LEX_TYPE[t.type]} := ${lexTerm(t.value)}; ${lexTerm(t.body)})`;
    case 'match': return `(match ${t.on} | Nat.zero => ${lexTerm(t.zero)} | Nat.succ ${t.name} => ${lexTerm(t.succ)})`;
    case 'fop': return `(Float::f${t.op} ${t.args.map(lexTerm).join(' ')})`;
    default: return `(${[t.name, ...t.args.map(lexTerm)].join(' ')})`;
  }
};

const usesFloat = (rules) => {
  let found = rules.functions.some((fn) => fn.result === 'F64' || fn.params.some((p) => p.type === 'F64'));
  walk([...rules.functions.map((f) => f.body), ...rules.asserts], (n) => { if (n.k === 'f64' || n.k === 'fop' || (n.k === 'let' && n.type === 'F64')) found = true; });
  return found;
};
const header = (module, imports) => `\\begin{lexlean}{${module}}\n\\useglossary{lexlean.std.bool@1.2.0}\n\\useglossary{lexlean.std.nat@1.2.0}\n\\useglossary{prism.arch@1.0.0}\n${imports ? '\\importmodule{Float}\n' : ''}\\title{Bounded byte buffer}\n\\begin{semanticmodule}\n`;
const FOOTER = '\\end{semanticmodule}\n\\end{lexlean}\n';

/** The names of the theorems emitRules states, as `Module.name`. */
export const ruleTheoremNames = (rules, module = 'Rules') => rules.asserts.map((_, i) => `${module}.assert_${i}`);

/** Whether a rules module needs the float model beside it. */
export const needsFloat = usesFloat;

/** Rules as one LexLean module: a definition per function, then `between`, then a theorem per assertion. */
const definitionText = (fn) => `definition{\n  name: ${fn.name},\n  parameters: [${fn.params.map((p) => `${p.name} : ${LEX_TYPE[p.type]}`).join(', ')}],\n  result: ${LEX_TYPE[fn.result]},\n  body: ${lexTerm(fn.body)}${fn.recursive ? `,\n  recursive_argument: ${fn.recursive}` : ''}\n}\n`;

/** The LexLean definitions of a lifted source, as text: one definition per function, a blank line between. */
export const definitionsOf = (source, file) => {
  const lifted = liftSource(source, file);
  if (lifted.carried.length) throw new Refusal('core.carried', lifted.carried[0].key, `this source must lift whole: ${lifted.carried[0].reason}, ${lifted.carried[0].detail}`);
  return lifted.functions.map(definitionText).join('\n');
};

export function emitRules(rules, module = 'Rules', between = '') {
  const parts = rules.functions.map(definitionText);
  if (between) parts.push(between);
  rules.asserts.forEach((body, i) => parts.push(`theorem{\n  name: assert_${i},\n  parameters: [],\n  statement: (${lexTerm(body)} = true),\n  proof: decide{},\n  axioms: []\n}\n`));
  return `${header(module, usesFloat(rules))}${parts.join('\n')}${FOOTER}`;
}

const LEX_TOKEN = /\(|\)|\{|\}|:=|;|=>|=\?|<=\?|<\?|&&|\|\||\||\+|=|:(?!:)|[A-Za-z_][A-Za-z0-9_.]*(?:::[A-Za-z_][A-Za-z0-9_.]*)*|[0-9]+/g;
const BACK = Object.fromEntries(Object.entries(OPS).map(([k, v]) => [v, k]));

function parseLexTerm(source, where) {
  const tokens = source.match(LEX_TOKEN) ?? [];
  let at = 0;
  const fail = (what) => { throw new Refusal('lex.noncanonical', where, `${what} near token ${at}`); };
  const take = (t) => { if (tokens[at] !== t) fail(`expected ${t}, found ${tokens[at]}`); at += 1; };
  const word = () => { const t = tokens[at]; if (!/^[A-Za-z]/.test(t ?? '')) fail('expected a name'); at += 1; return t; };
  const term = () => {
    const t = tokens[at];
    if (t === undefined) fail('the term ends early');
    if (t !== '(') {
      at += 1;
      if (/^[0-9]+$/.test(t)) return { k: 'nat', v: BigInt(t) };
      if (t === 'true' || t === 'false') return { k: 'bool', v: t === 'true' };
      if (/^[A-Za-z]/.test(t)) return { k: 'var', name: t };
      return fail(`unexpected ${t}`);
    }
    at += 1;
    const head = tokens[at];
    if (head === 'not') { at += 1; const a = term(); take(')'); return { k: 'not', a }; }
    if (head === 'if') { at += 1; const c = term(); take('then'); const a = term(); take('else'); const b = term(); take(')'); return { k: 'if', c, a, b }; }
    if (head === 'let') { at += 1; const name = word(); take(':'); const type = TYPE_OF[word()] ?? fail('an unknown type'); take(':='); const value = term(); take(';'); const body = term(); take(')'); return { k: 'let', name, type, value, body }; }
    if (head === 'match') { at += 1; const on = word(); take('|'); take('Nat.zero'); take('=>'); const zero = term(); take('|'); take('Nat.succ'); const name = word(); take('=>'); const succ = term(); take(')'); return { k: 'match', on, zero, name, succ }; }
    if (head === 'record') { at += 1; take('Float::F64'); take('{'); take('bits'); take(':='); const bits = tokens[at++]; if (!/^[0-9]+$/.test(bits ?? '')) fail('expected a bit pattern'); take('}'); take(')'); return { k: 'f64', bits: BigInt(bits) }; }
    if (head === 'prim') {
      at += 1;
      const op = tokens[at++];
      const args = [];
      while (tokens[at] !== ':') { if (at >= tokens.length) fail('a prim with no type'); args.push(term()); }
      take(':'); take('Nat'); take(')');
      if (op === 'multiply' && args.length === 2) return { k: 'bin', op: '*', a: args[0], b: args[1] };
      if (op === 'subtract' && args.length === 2) return { k: 'bin', op: 'monus', a: args[0], b: args[1] };
      if ((op === 'quotient' || op === 'remainder') && args.length === 3) return { k: 'div', op, a: args[0], b: args[1], d: args[2] };
      return fail(`prim ${op} is not a rule form`);
    }
    const first = term();
    if (tokens[at] in BACK) { const op = BACK[tokens[at++]]; const b = term(); take(')'); return { k: 'bin', op, a: first, b }; }
    if (first.k !== 'var') fail('a call names a function');
    const args = [];
    while (tokens[at] !== ')') { if (at >= tokens.length) fail('a call with no end'); args.push(term()); }
    take(')');
    return first.name.startsWith('Float::f') ? { k: 'fop', op: first.name.slice(8), args } : { k: 'call', name: first.name, args };
  };
  const out = term();
  if (at !== tokens.length) fail('text after the term');
  return out;
}

/** One LexLean rules module, as emitRules writes it, back to rules. Any other text is refused. */
export function parseRules(text) {
  const module = /^\\begin\{lexlean\}\{([A-Za-z0-9_.]+)\}\n/.exec(text)?.[1];
  if (!module) throw new Refusal('lex.noncanonical', '$', 'not a LexLean module');
  const functions = [...text.matchAll(/definition\{\n  name: (\w+),\n  parameters: \[([^\]]*)\],\n  result: ([\w:.]+),\n  body: ([^\n]*?)(?:,\n  recursive_argument: (\w+))?\n\}\n/g)].map((m) => {
    const type = (name) => TYPE_OF[name] ?? (() => { throw new Refusal('lex.noncanonical', m[1], `${name} is not a rule type`); })();
    const fn = { name: m[1], params: m[2] === '' ? [] : m[2].split(', ').map((p) => { const [name, t] = p.split(' : '); return { name, type: type(t) }; }), result: type(m[3]), body: parseLexTerm(m[4], m[1]) };
    if (m[5]) fn.recursive = m[5];
    return fn;
  });
  const asserts = [...text.matchAll(/theorem\{\n  name: (assert_\d+),\n  parameters: \[\],\n  statement: \(([^\n]*) = true\),\n/g)].map((m) => parseLexTerm(m[2], m[1]));
  const rules = { functions, asserts };
  if (emitRules(rules, module) !== text) throw new Refusal('lex.noncanonical', '$', 'the module is not the text emitRules writes for the rules it holds');
  return rules;
}

// ---------------------------------------------------------------------------------------------------------------
// terms -> JavaScript

const PRELUDE = new Map([
  ['monus', 'const monus = (a, b) => (a > b ? a - b : 0n);'],
  ['quotient', 'const quotient = (a, b, whenZero) => (b === 0n ? whenZero : a / b);'],
  ['remainder', 'const remainder = (a, b, whenZero) => (b === 0n ? whenZero : a % b);'],
]);
const JS_OPS = { '+': '+', '*': '*', eq: '===', lt: '<', le: '<=', and: '&&', or: '||' };
const JS_FOPS = { add: '+', sub: '-', mul: '*', div: '/', eq: '===', lt: '<', le: '<=' };
const JS_TYPE = { Nat: 'bigint', F64: 'number', Bool: 'boolean' };
const literalDivisor = (t) => t.b.k === 'nat' && t.b.v !== 0n && t.d.k === 'nat' && t.d.v === 0n;
const jsNumber = (bits) => { const n = numberOf(bits); return Object.is(n, -0) ? '-0' : String(n); };

const jsExpr = (t) => {
  switch (t.k) {
    case 'nat': return `${t.v}n`;
    case 'bool': return String(t.v);
    case 'f64': return jsNumber(t.bits);
    case 'var': return t.name;
    case 'bin': return t.op === 'monus' ? `monus(${jsExpr(t.a)}, ${jsExpr(t.b)})` : `(${jsExpr(t.a)} ${JS_OPS[t.op]} ${jsExpr(t.b)})`;
    case 'div': return literalDivisor(t) ? `(${jsExpr(t.a)} ${t.op === 'quotient' ? '/' : '%'} ${jsExpr(t.b)})` : `${t.op}(${jsExpr(t.a)}, ${jsExpr(t.b)}, ${jsExpr(t.d)})`;
    case 'not': return `(!${jsExpr(t.a)})`;
    case 'if': return `(${jsExpr(t.c)} ? ${jsExpr(t.a)} : ${jsExpr(t.b)})`;
    case 'fop':
      if (t.op in JS_FOPS) return `(${jsExpr(t.args[0])} ${JS_FOPS[t.op]} ${jsExpr(t.args[1])})`;
      if (t.op === 'neg') return `(-${jsExpr(t.args[0])})`;
      if (t.op in MATH) return `Math.${t.op}(${t.args.map(jsExpr).join(', ')})`;
      throw new Refusal('lex.unsupported', t.op, 'not a float operation this tool writes');
    case 'let': case 'match': throw new Refusal('lex.unsupported', t.name, `a ${t.k} inside an expression has no JavaScript form here`);
    default: return `${t.name}(${t.args.map(jsExpr).join(', ')})`;
  }
};
const needsStatements = (t) => t.k === 'let' || (t.k === 'if' && (needsStatements(t.a) || needsStatements(t.b)));
const jsBlock = (t, pad) => {
  if (t.k === 'let') return `${pad}const ${t.name} = ${jsExpr(t.value)};\n${jsBlock(t.body, pad)}`;
  if (t.k === 'if' && needsStatements(t)) { const c = jsExpr(t.c); return `${pad}if ${c.startsWith('(') ? c : `(${c})`} {\n${jsBlock(t.a, `${pad}  `)}${pad}}\n${jsBlock(t.b, pad)}`; }
  return `${pad}return ${jsExpr(t)};\n`;
};
const jsBody = (t) => (t.k === 'match' ? `  if (${t.on} === 0n) {\n${jsBlock(t.zero, '    ')}  }\n  const ${t.name} = ${t.on} - 1n;\n${jsBlock(t.succ, '  ')}` : jsBlock(t, '  '));

/** Rules as one JavaScript module: the canonical text. liftSource reads it back to the same rules. */
export function generateJs(rules) {
  const parts = ['// Generated by uothree from the LexLean model. Change the model, not this file.', ...PRELUDE.values(), ''];
  for (const fn of rules.functions) {
    parts.push(`/** ${fn.params.map((p) => `@param {${JS_TYPE[p.type]}} ${p.name} `).join('')}@returns {${JS_TYPE[fn.result]}} */`);
    parts.push(`export function ${fn.name}(${fn.params.map((p) => p.name).join(', ')}) {\n${jsBody(fn.body)}}\n`);
  }
  for (const body of rules.asserts) parts.push(`console.assert(${jsExpr(body)});`);
  return `${parts.join('\n').trimEnd()}\n`;
}

// ---------------------------------------------------------------------------------------------------------------
// The float model: float/float.js, lifted, with a typed face so a number is never mistaken for a bigint.

const face = (name, core, arity, result) => {
  const params = ['a', 'b'].slice(0, arity);
  const call = `(${core} ${params.map((p) => `(project ${p} bits)`).join(' ')})`;
  return `definition{\n  name: ${name},\n  parameters: [${params.map((p) => `${p} : F64`).join(', ')}],\n  result: ${result},\n  body: ${result === 'F64' ? `(record F64 {bits := ${call}})` : call}\n}\n`;
};
const FLOAT_FACE = [
  'structure{\n  name: F64,\n  type_parameters: [],\n  parameters: [],\n  fields: [{name: bits, type: Nat}]\n}\n',
  ...['add', 'sub', 'mul', 'div', 'min', 'max'].map((op) => face(`f${op}`, `bits${op[0].toUpperCase()}${op.slice(1)}`, 2, 'F64')),
  ...['neg', 'abs', 'sqrt', 'floor'].map((op) => face(`f${op}`, `bits${op[0].toUpperCase()}${op.slice(1)}`, 1, 'F64')),
  ...['lt', 'le', 'eq'].map((op) => face(`f${op}`, `bits${op[0].toUpperCase()}${op.slice(1)}`, 2, 'Bool')),
].join('\n');

/** The float model as a LexLean module, from the source of float/float.js. Every function of it must lift. */
export function emitFloat(source) {
  const lifted = liftSource(source, 'float.js');
  if (lifted.carried.length) throw new Refusal('float.carried', lifted.carried[0].key, `the float model must lift whole: ${lifted.carried[0].reason}, ${lifted.carried[0].detail}`);
  return { lifted, text: emitRules(lifted, 'Float', FLOAT_FACE) };
}

/** The frontier register: what lifted, what is carried and why. */
export function frontier(file, lifted, module = 'Rules', source = null) {
  const q = (s) => JSON.stringify(String(s));
  const rows = [`# frontier.toml: what uothree lifted from ${file}, and what it carries unproved.`, 'spec = "uothree/frontier/1"', ...(source === null ? [] : [`source = "${kappa(new TextEncoder().encode(source))}"`, `model = "${kappa(new TextEncoder().encode(emitRules(lifted, module)))}"`]), '', '[lift]', `functions = ${lifted.declared}`, `lifted = ${lifted.functions.length}`, `carried = ${lifted.carried.filter((c) => !c.key.includes('#assert@') && c.reason !== 'top-level').length}`, `assertions = ${lifted.asserts.length}`, ''];
  for (const fn of lifted.functions) rows.push('[[lifted]]', `key = ${q(`${file}#${fn.name}`)}`, `definition = ${q(`${module}::${fn.name}`)}`, '');
  for (const c of lifted.carried) rows.push('[[carried]]', `key = ${q(c.key)}`, `reason = ${q(c.reason)}`, `detail = ${q(c.detail)}`, `line = ${c.line}`, '');
  return `${rows.join('\n').trimEnd()}\n`;
}
