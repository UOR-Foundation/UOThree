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
get ordinals like any other. The format was then `uothree/scene/4`; it is now `uothree/scene/5`, in which a typed buffer is its own bytes (see the README). The corpus
check (`tool/scenes-corpus.mjs`) now also loads every generated scene with
Three's own loader and compares object by object.

On the 28 captured scenes: 28 exact. For 4 of them Three cannot load even its
own original JSON (`TextGeometry`, `ParametricGeometry`, `EdgesGeometry`), so
for those, exactness is of the JSON only.

## Streaming

Built 2026-11-27. The page now draws the scene as a projection of its model
while the model's bytes arrive, and checks every byte before it is drawn.

- **Piece tables.** `push` writes, beside each object of more than 1 MiB, a
  table of its 1 MiB pieces' BLAKE3 chaining values (`<hex>.pieces`, 32 bytes
  per piece). The page computes the BLAKE3 root from the table and uses it only
  if the root is the object's plain label. Then each piece is checked the
  moment it is whole, as the download streams; a wrong piece stops the
  download there. This is the construction of Hologram's piece table
  (`hologram-space/src/piece.rs`). `tool/viewer/pieces.mjs` writes it from the
  BLAKE3 specification, and `test/pieces.test.mjs` holds its roots to
  prism-code's BLAKE3 on every size class.
- **A WebAssembly hasher.** No browser has BLAKE3 built in: Web Crypto offers
  only the SHA family. `tool/hash/` builds BLAKE3's own crate (1.8.8) for
  wasm32 with SIMD, 46 KB, exposing piece values and whole hashes. The page
  holds it to its pinned label and a known answer before using it, and uses
  JavaScript where WebAssembly may not run. Holospace's frame allows
  WebAssembly. A page served by `prism-code run` does not
  (`script-src 'self'`), so there the page falls back to JavaScript and says
  so in its panel.
- **Hashing in parallel.** Pieces are independent, so the page starts a pool
  of workers from a `blob:` (one less than the cores, at most eight), each
  with its own instance of the same checked WebAssembly. Each worker is held
  to the single-thread answer before use; if workers cannot start, one thread
  hashes. Pieces are checked as they arrive, in parallel, and the first
  mismatch cancels the download.
- **Holospace's policy, on this machine.** `tool/serve-local.mjs
  --holospace-policy` serves each app's page under the View policy read from
  the holospace shell release prism-code keeps (`tool/holospace-policy.mjs`),
  its scripts and stylesheet inlined as holospace inlines a View. One change:
  the local store's http address is added to connect-src, because a frame
  reaches stores over https only. It is not the frame: the page is not
  sandboxed and has no holospace store.
- **Structure first.** The page builds the scene from the skeleton and the
  few assets it cannot be built without (animation tracks, interleaved
  buffers), and draws it. Vertex buffers and images stream after, smallest
  first, six at a time. A mesh is not drawn until every buffer it draws from
  is checked, then appears. A texture is filled the moment its image is
  checked. An environment map's pixels arrive as a fresh texture, put
  everywhere the stand-in was.

### Measured

BLAKE3 throughput, 64 MiB, best of three, on this machine:

| | Node 22 | This browser (Chromium) |
| --- | --- | --- |
| JavaScript (prism-code), whole | 361 MB/s | 235 MB/s |
| JavaScript (pieces.mjs), per piece | 385 MB/s | 290 MB/s |
| WebAssembly with SIMD, whole | 1,408 MB/s | 1,413 MB/s |
| WebAssembly with SIMD, per piece | 1,585 MB/s | 1,458 MB/s |

The worker pool in Chromium, 256 MiB, under holospace's policy
(`tool/hash/bench.mjs`); every pool's table root equalled the plain label:

| Hasher | Throughput |
| --- | --- |
| JavaScript, per piece | 237 MB/s |
| WebAssembly with SIMD, one thread | 1,667 MB/s |
| 4 workers | 2,750 MB/s |
| 8 workers | 4,580 MB/s |
| 12 workers | 5,278 MB/s |
| 16 workers | 4,507 MB/s |

Four large three.js r187 examples, converted to Prism apps and built
(every theorem proved, every vector passed), pages under holospace's policy,
hashing by WebAssembly with 8 workers. Times from the page asking the model:

| Example | Store | Structure | First mesh | All checked, local | All checked, 50 MB/s |
| --- | --- | --- | --- | --- | --- |
| webgl_animation_keyframes (Littlest Tokyo), 217 nodes | 45.0 MB | 120 ms | 253 ms | 818 ms | 2,246 ms |
| webgl_loader_fbx (Samba dancing), 127 nodes | 21.3 MB | 155 ms | 220 ms | 262 ms | 639 ms |
| webgl_loader_gltf (helmet, HDR environment) | 92.1 MB | 127 ms | 164 ms | 1,069 ms | 4,364 ms |
| webgl_materials_car, 61 nodes | 44.6 MB | 134 ms | 164 ms | 551 ms | 1,816 ms |

With JavaScript hashing the car's structure came at 1,104 ms; it now comes at
108 to 134 ms. Hashing is no longer the limit: 92 MB takes about 20 ms at the
pool's rate. The helmet at 50 MB/s finishes at 4.4 s, slower than its 1.8 s of
transfer, so something other than hashing holds it, not yet found.

Frame times could not be measured: the Browser pane draws any WebGL page at
15 frames a second (a bare WebGL clear runs at 66.6 ms a frame there, a page
without WebGL at 5.6 ms). None of this ran inside a holospace frame.

## Not done

- **Holospace itself.** A holospace frame may fetch only over https, so the
  store must be on a public https host. Where that is, is the owner's
  decision. Nothing here has been opened inside holospace.
- **Partial meshes.** A mesh appears whole. Drawing the part of a buffer that
  has already been checked is not built.
- **Baked geometry** for the types Three cannot reload, and the `Line2`
  family. Specified, not built.
- **64 MiB.** The app's own store in holospace holds at most that, so a
  larger scene would be fetched again on each open.
