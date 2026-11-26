# UOThree verification

This repository's own evidence, under the universal policy in
`VERIFICATION.md`. `TEMPLATE-VERIFICATION.md` is the template's and describes
the starter app this one replaced.

## Gates

| Command | What it holds |
| --- | --- |
| `npm test` in `tool/` | The translator's laws: round trips, canonical text, refusals, the float model against the machine's doubles |
| `prism-code build` | LexLean checks the model, Lean's kernel proves every theorem, every acceptance vector replays |
| `prism-code verify` | The built holo is the build of the model on disk; proofs and vectors again |
| `uothree check`, `uothree check-rules` | The committed models are the fixtures' projections, byte for byte |
| `node tool/defects.mjs` | Each planted defect below is caught |

`.github/workflows/check.yml` runs all of them on every pull request.

## Planted defects

`node tool/defects.mjs` plants each defect in a copy of the repository, runs
the gate named, and fails unless that gate fails with the diagnostic named.
Last run 2026-11-26: all nine caught.

| Defect | Gate | Exit | Diagnostic |
| --- | --- | --- | --- |
| A scene node whose parent comes after it | `prism-code check` | 1 | `Scene.nodes0_well_formed` not proved |
| The same scene, given to the generator | `uothree generate` | 2 | `lex.ill-formed` |
| A scene module reformatted by hand | `uothree generate` | 2 | `lex.noncanonical` |
| A rule changed in the source but not the model | `uothree check-rules` | 1 | `stale: app/src/Rules.lex.tex` |
| A rule changed so its own assertion is false | `prism-code check` | 1 | `Rules.assert_0` not proved |
| The claim `0.1 + 0.2 === 0.3` | `prism-code check` | 1 | `Rules.assert_9` not proved |
| One byte of a vertex buffer changed | `uothree generate` | 2 | `asset.label-mismatch` |
| The app answering `Mesh` with the wrong kind | `prism-code build` | 1 | an acceptance vector does not replay |
| A refusal registered with text the app does not answer | `prism-code build` | 1 | a `contract.` violation |

## What is not established

- The translator is JavaScript. It is tested and cross-checked, not proved.
- The float model agrees with the machine on about 520,000 tested cases and
  is proved on nine fixed ones. It is not proved for every input.
- Matching a type name to its kind is replayed, not proved: Prism's
  in-process prover does not cover comparing bytes.
- Rule theorems are single cases, except `App.one_verdict`.
- Speed figures in `tool/README.md` are measurements on one machine.

## History

The second commit on `main` (9054537) was pushed directly, past the
organisation rule that asks for pull requests. Changes since go through
pull requests.
