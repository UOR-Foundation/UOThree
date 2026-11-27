# The label loader, as built

Built and measured 2026-11-27, following `docs/LABEL-LOADER-SPEC.md`. The page
no longer carries the scene. It carries the scene's BLAKE3 label and where to
fetch it, and checks every byte it uses against a label.

## Commands

```sh
node tool/cli.mjs project <scene.json> --into <app>
node tool/cli.mjs view <app> --store <https address>    # the page, the same size for every scene
node tool/cli.mjs push <app> --into <store folder>      # the scene's objects, each named by its label
npx prism-code build && npx prism-code run
```

`tool/showcase.mjs` does all three for one scene.

## How it works

- **The skeleton.** `view` generates the scene's JSON from the model with every
  asset written as `{ "uothree:asset": <label>, kind, count }`. Its label is
  the scene's label. The assets are the model's own assets, under the labels
  the model holds.
- **The model answers.** `App.lex.tex` answers the request `scene` with that
  label, and an acceptance vector replays it. The page asks first and draws
  nothing if the label is not its own: `loader.label-mismatch`.
- **Fetch and check.** `tool/viewer/loader.mjs` fetches the skeleton, then
  every asset in parallel, from each store in turn. Bytes that do not hash to
  their label are discarded and the next store is asked. Inside holospace,
  what was fetched is kept in the app's own store and read from there next
  time.
- **Address once.** The store is a folder of files named by label, the layout
  holospace's own stores use. A label is stored once however many scenes name
  it: rebuilding four example apps after a format change wrote one new object
  each, the skeleton, and reused every asset.

## Measured

Four scenes taken from Three.js r187's own examples. Each app built and passed
`prism-code verify`. The page was served by `prism-code run`, and the store at
the same address, on this machine (`tool/serve-local.mjs`). The Browser pane
was hidden, so frame timing is not reliable and is not reported.

| Example | Before | Page | Fetched and checked | Loaded | Parsed |
| --- | --- | --- | --- | --- | --- |
| webgl_loader_gltf | Refused: page over 4 MiB | 766 KB | 92.1 MB, 10 assets | 907 ms | 1,362 ms |
| webgl_materials_car | Refused: page over 4 MiB | 766 KB | 44.6 MB, 192 assets | 1,127 ms | 1,169 ms |
| webgl_animation_skinning_blending | Refused: page over 4 MiB | 766 KB | 5.9 MB, 14 assets | 71 ms | 117 ms |
| webgl_lights_hemisphere | Ran | 766 KB | 0.2 MB, 23 assets | 66 ms | 93 ms |

"Loaded" is from the page's start to every byte fetched, checked and
assembled. "Parsed" adds Three's `ObjectLoader`. All four drew.

A second open of the 92 MB scene, from the browser's cache, measured 1,872 ms
to loaded: slower than the first. A hidden pane slows timers, so this figure
is not trusted either way. No open inside holospace has been measured.

## Found on the way: a fault in the translation

Three's JSON names an interleaved buffer by a random uuid used both as a value
and as an object key. The translator renamed the value and kept the key, so
`webgl_animation_skinning_blending` generated JSON that Three could not load.
The canonical bytes still matched, so the round-trip check did not see it.

Fixed: such keys are references too, and the uuids of shared array buffers
get ordinals like any other. The format is now `uothree/scene/4`. The corpus
check (`tool/scenes-corpus.mjs`) now also loads every generated scene with
Three's own loader and compares object by object.

On the 28 captured scenes: 28 exact. For 4 of them Three cannot load even its
own original JSON (`TextGeometry`, `ParametricGeometry`, `EdgesGeometry`), so
for those, exactness is of the JSON only.

## Not done

- **Holospace itself.** A holospace frame may fetch only over https, so the
  store must be on a public https host. Where that is, is the owner's
  decision. Nothing here has been opened inside holospace.
- **Streaming checks.** A whole asset is fetched before it is hashed. Hashing
  in JavaScript is about a third of the 907 ms. Hologram's piece table
  (`hologram-space/src/piece.rs`) checks 1 MiB pieces against the same label
  as they arrive; using it would overlap hashing with fetching.
- **Baked geometry** for the types Three cannot reload, and the `Line2`
  family. Specified, not built.
- **64 MiB.** The app's own store in holospace holds at most that, so a
  larger scene would be fetched again on each open.
