![UOThree: Three.js and LexLean](assets/readme-banner.webp)

# UOThree

**Canonical translation between Three.js and LexLean, in both directions.**

[Try it](#try-it) · [Translation guarantees](#what-is-translated) ·
[Corpus results](#on-real-threejs) · [Tool reference](tool/README.md) ·
[Conformance](CONFORMANCE.md) · [Checks](#checks)

[PNG banner fallback](assets/readme-banner.png)

A Three.js scene, and the rules a Three.js app keeps beside it, become a
LexLean model that Lean's kernel proves. The model becomes Three.js again,
exactly. What cannot be translated is listed with its reason, never guessed.

It is to Three.js what [UORust](https://github.com/UOR-Foundation/UORust) is
to Rust. The project is itself a Prism app, started with
`npx prism-code@latest init`.

> **Important limit:** UOThree does not prove a Three.js app correct. It
> proves the model it writes, and tests that the model matches the source.
> The translator is JavaScript and is tested, not proved. Rendering is not
> modelled.

## Try it

Use a disposable checkout with Git, Node.js 22 and npm. The locked
`tool/package-lock.json` selects Three.js r187 and prism-code 0.11.5.
The projection commands write model files in the checkout.

```sh
git clone https://github.com/UOR-Foundation/UOThree.git
cd UOThree
(cd tool && npm ci)

# a scene: Three.js -> LexLean -> Three.js
node tool/cli.mjs project tool/fixtures/demo.mjs --into .
node tool/cli.mjs generate . --out scene.json

# rules: JavaScript -> LexLean -> JavaScript
node tool/cli.mjs project-rules tool/fixtures/game-rules.js --into .
node tool/cli.mjs generate-rules . --out rules.mjs

# prove it
node tool/node_modules/prism-code/bin/prism-code.mjs lock
node tool/node_modules/prism-code/bin/prism-code.mjs build . --json
node tool/node_modules/prism-code/bin/prism-code.mjs verify . --json
```

The expected outputs are `scene.json` and `rules.mjs`. The verification
step checks the generated model; it does not prove rendering or the
translator itself. Use the [tool reference](tool/README.md) for refusals
and detailed limits.

## What is translated

| Part | Three.js side | LexLean side | Guarantee |
| --- | --- | --- | --- |
| Scene | Everything `scene.toJSON()` writes | A table of nodes and a table of entries addressed by content | Exact round trip, tested; well-formedness proved |
| Vertex buffers | Typed buffers (`Float32Array`, `Uint16Array`…) of more than 32 elements | Their kind, a count, and the BLAKE3 label of their own bytes, little-endian: the bytes three holds and a model file stores | The same buffer, typed or as its declared array, is one label; bytes that are not the label's are refused |
| Other number arrays | Arrays of more than 32 numbers with no declared kind (animation tracks) | A BLAKE3 label and a count; big-endian IEEE doubles | Bytes that are not the label's are refused |
| Whole-number rules | Functions over `bigint` | Definitions over `Nat` | Each `console.assert` proved as a theorem |
| Number rules | Functions over `number` | Definitions over an exact IEEE 754 model | The same; the model agrees with the machine on 520,000 tested cases |
| Everything else | Shaders, objects, general loops, callbacks, trigonometry | Nothing | Listed in `frontier.toml` with a reason |

## The app itself

The Prism app is UOThree's routing table, written in LexLean
(`app/src/App.lex.tex`). Asked a Three.js object type, the built holo
answers the kind that type has in a scene model, or refuses it:

```sh
node tool/node_modules/prism-code/bin/prism-code.mjs run app/.prism/build/uothree.holo --input Mesh            # kind 13
node tool/node_modules/prism-code/bin/prism-code.mjs run app/.prism/build/uothree.holo --input MyCustomObject  # refused three.unknown-type
```

The translator reads its type table out of that same model
(`tool/src/kinds.mjs`), so the table is written once.

## Compared with UORust

| | UORust | UOThree |
| --- | --- | --- |
| Source read | A Rust workspace | A Three.js scene, and a JavaScript rules file |
| Contract | Route, admit, or refuse | The same |
| Routing table | A LexLean model the app answers from | The same, for object types |
| What does not lift | `frontier.toml`, with reasons | The same |
| Drift check | `uorust check`, byte for byte | `check` and `check-rules`, byte for byte |
| Tests to theorems | Test assertions become `decide` theorems | `console.assert` becomes a `decide` theorem |
| Translator | Rust, trusted, cross-tested | JavaScript, trusted, cross-tested |
| Reverse direction | Function export only | Whole scene and whole rules file, exact |
| Facets | Architecture, design, features, behaviour, security, quality, release | Scene and behaviour only |
| Translator in LexLean | Partly: 167 functions certified | A start: the float model (32 functions) and the scene's number checks (4) are one source, run by the tool and lifted into the model |
| Routes | Rust facts | Object, material and geometry types, and the reasons a rule is carried |

Two things UORust has that UOThree does not: the other five facets, and a
self-model of the whole translator. Matching a name to its route is tested
by replayed vectors, not proved: Prism's in-process prover does not cover
comparing bytes yet.

## On real Three.js

[docs/CORPUS.md](docs/CORPUS.md) has the measurements on Three.js r187's own
examples. In short: 28 of 28 captured scenes round-trip exactly as JSON (not a rendered-image
comparison), and of 2,848 functions in the 620 examples, 3 lift. The examples
build and draw scenes; they hold almost no rules.

## Where things are

- [tool/README.md](tool/README.md): the commands, the laws and how each is
  held, the refusals, the limits.
- [docs/UOTHREE-SPEC.md](docs/UOTHREE-SPEC.md): the design, and what of it
  is built.
- `tool/src/`: the translator. `tool/float/float.js`: the float model.
- `app/src/`: the LexLean modules the fixtures project to.
- `model/ids.toml`, `features/suites/`: the registered claims and scenarios.
- `frontier.toml`: what lifted from the rules fixture, and what is carried.

## Checks

```sh
(cd tool && npm test)        # 42 tests in the recorded baseline
node tool/node_modules/prism-code/bin/prism-code.mjs build . --json
node tool/node_modules/prism-code/bin/prism-code.mjs verify . --json
node tool/cli.mjs check tool/fixtures/demo.mjs --against .
node tool/cli.mjs check-rules tool/fixtures/game-rules.js --against .
node tool/defects.mjs        # 9 planted defects in the recorded baseline
```

## License

[MIT](LICENSE-MIT) OR [Apache-2.0](LICENSE-APACHE).
