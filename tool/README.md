# uothree

Canonical translation between Three.js scenes, supported JavaScript rules
and LexLean models. Scene and rule commands have distinct guarantees;
rendering and unsupported behavior are outside the model.

See the [project README](../README.md) for installation and the locked
verification procedure.

```
node tool/cli.mjs project <scene.json | scene.mjs> --into <prism-app>
node tool/cli.mjs generate <prism-app> --out <scene.json>
node tool/cli.mjs check <scene.json | scene.mjs> --against <prism-app>
```

A `scene.json` is what `scene.toJSON()` returns. A `scene.mjs` exports a
function returning a `THREE.Scene`; `project` and `check` run it.

After `project`, use the locked prism-code installation described in the
[project README](../README.md) to refresh the lock and build.

## What it does

- `project` writes `app/src/Scene.lex.tex` (and `Scene1`, `Scene2`, … for a
  large scene), one row in `model/ids.toml` (`SCN-01`), and
  `features/suites/scene.feature`. It removes parts a smaller scene no
  longer needs.
- The model holds a table of nodes and a table of entries. Every number is
  its IEEE 754 bit pattern. Every uuid is an ordinal.
- Entries are addressed by content: a value that occurs many times is one
  entry, named many times. A 1,201-object scene needs 113 entries, not
  13,302.
- An array of more than 32 numbers (a vertex buffer) is an asset: the model
  holds its BLAKE3 label and count, and the bytes are a file named by that
  label in `app/assets/`, beside the model. `generate` refuses
  bytes that are missing or are not the bytes the label names.
- A matrix is one whole number: a leading 1, then its 16 bit patterns. One
  literal loads faster than a list of sixteen.
- A scene is named by its BLAKE3 label (`blake3:...`), from prism-code's own
  `kappa`. `frontier.toml` names the rules source and model the same way.
- The model states one theorem per 256 rows. Lean's kernel proves each.
- `generate` reads the module back and writes JSON that
  `THREE.ObjectLoader` loads.
- `check` projects again and compares every file byte for byte.

## Laws, and how each is held

| Law | Held by |
| --- | --- |
| A scene has one module: building it twice gives the same bytes | Test, 9 scenes |
| A module has one scene: any other text is refused | Test |
| Scene to module to scene to module is the same at every step | Test, 9 scenes, through three's own loader |
| Numbers come back bit for bit, including -0 and infinities | Test |
| Nodes and entries are well formed | Theorems, Lean's kernel |
| What has no canonical form is refused by name | Test, 9 refusals |

## Refusals

`three.not-a-scene`, `three.unknown-type`, `three.uuid`, `three.children`,
`three.matrix`, `three.non-finite`, `three.nan`, `three.text`,
`three.non-json`, `lex.noncanonical`, `lex.ill-formed`, `lex.format`,
`lex.too-large`.

## Rules

```
node tool/cli.mjs project-rules <rules.js> --into <prism-app>
node tool/cli.mjs generate-rules <prism-app> --out <rules.mjs>
node tool/cli.mjs check-rules <rules.js> --against <prism-app>
```

A rules file is read, never run. `project-rules` writes
`app/src/Rules.lex.tex`, the `RUL-01` row, its scenario and `frontier.toml`.

What lifts: a top-level function over `bigint`, `number` and `boolean`
values, built from arithmetic, comparisons, `&& || !`, `?:`, `const`, `if`
with `return`, calls to other lifted functions, and recursion that counts a
fuel parameter down.

- A `bigint` is a LexLean `Nat`: exact, no bound. Use `monus`, `quotient`
  and `remainder` where a result could go below zero or divide by zero.
- A `number` is a `Float::F64`: its IEEE 754 bit pattern. `+ - * /`,
  `Math.sqrt`, `Math.abs`, `Math.floor`, `Math.min` and `Math.max` are
  modelled, rounded exactly as the machine rounds.
- Where nothing in a function says which of the two a value is, say it
  above the function: `/** @param {number} t */`.

The float model is `float/float.js`: IEEE arithmetic in whole numbers,
written in the dialect this tool lifts, so `app/src/Float.lex.tex` is that
file, lifted. `test/float.test.mjs` holds it to the machine's own doubles
on about 520,000 cases.

A top-level `console.assert(...)` over lifted functions becomes a theorem
that Lean's kernel decides.

What is carried, each with its reason in `frontier.toml`: `float`,
`transcendental`, `signed`, `mutation`, `loop`, `recursion`, `effect`,
`object`, `closure`, `text`, `operator`, `parameter`, `untyped`, `type`,
`name`, `free-variable`, `no-return`, `calls-carried`, `top-level`.

| Law | Held by |
| --- | --- |
| The LexLean module reads back to the same rules and the same text | Test |
| Generated JavaScript lifts back to the same rules, and regenerates unchanged | Test |
| Original and generated functions agree | Test, 20,000 inputs |
| Each assertion holds of the model | Theorems, Lean's kernel |
| A function that does not lift is listed, never guessed | Test, 8 functions |

## Known limits

- `Math.sin`, `cos`, `atan2`, `pow` and the like do not lift: the language
  does not fix their last digit.
- Loops, objects, arrays, vectors and shaders do not lift yet.
- The float model is tested against the machine and proved on fixed cases.
  It is not proved equal to IEEE 754 for every input.
- Proved rule theorems are single cases, not laws over all inputs.
- A scene too large for one LexLean file (4 MB) is written over several
  modules: `Scene`, then `Scene1`, `Scene2`, each importing the first. A
  scene over 60 MB of model is refused.
- Textures with images are untested: Node has no image decoder.
- A scene file written by an older three is exact through the model, but
  three rewrites it on load, so it differs after three saves it again.
- The translator is JavaScript and is tested, not proved.
- First-time building takes 12 s for 1,201 objects (383 s at first).
  Cached: 0.2 s. Measured: the time is spent loading the node table, not
  proving, so reusing proofs per chunk would not help. Any change to a scene
  loads the whole scene again, because prism-code keys its cache on the
  whole model.
- Assets no longer named by a scene are left in `app/assets/`.
- An asset's numbers are not read by the model: it states only the label
  and the count. NaN is refused when the scene is projected.
