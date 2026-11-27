# UOThree on the official Three.js examples

Measurements of this tool on Three.js r187's own examples, taken 2026-11-27.
They are open figures: measured and reported, not proved.

## Scenes

Thirty example pages were loaded in a browser, each with Three's devtools
hook set so the scene it built could be taken. Twenty-seven gave a scene;
one more was taken the same way earlier. Each scene went through
`node tool/scenes-corpus.mjs`: Three.js JSON to a LexLean module, back to
JSON, and to a module again.

**28 of 28 scenes came back exact.** None was refused; none differed.

| Example | Objects | Entries | Assets | Asset bytes | Module | Out | Back |
| --- | --- | --- | --- | --- | --- | --- | --- |
| webgl_lod | 6,003 | 12,178 | 0 | 0 | 4,089 KB | 237 ms | 295 ms |
| webgl_interactive_cubes | 2,002 | 6,142 | 0 | 0 | 3,636 KB | 245 ms | 186 ms |
| webgl_animation_keyframes | 217 | 1,856 | 289 | 45,879 KB | 403 KB | 399 ms | 222 ms |
| webgl_sprites | 202 | 631 | 2 | 22 KB | 331 KB | 31 ms | 26 ms |
| webgl_loader_fbx | 127 | 1,323 | 68 | 21,667 KB | 276 KB | 438 ms | 208 ms |
| webgl_animation_skinning_blending | 74 | 712 | 14 | 5,955 KB | 144 KB | 42 ms | 34 ms |
| webgl_materials_car | 61 | 1,204 | 192 | 45,567 KB | 223 KB | 767 ms | 445 ms |
| webgl_loader_gltf | 3 | 232 | 10 | 94,266 KB | 35 KB | 972 ms | 593 ms |

The other twenty are smaller: 2 to 20 objects, 23 to 300 KB of module, and
under 120 ms each way. `webgl_materials_car` was also projected into a fresh
Prism app and built: Lean's kernel proved its 8 theorems in 16 s.

Three pages gave no scene to take: `webgl_buffergeometry`,
`webgl_skinning_simple`, `webgl_materials_variations_standard`.

### What the real scenes changed

Before these fixes, 3 of the first 5 scenes were refused.

- **Helper objects.** `SkeletonHelper`, `CameraHelper` and the light helpers
  have types `ObjectLoader` does not list. They are now kept by name, as kind
  0, and come back as they were.
- **Embedded images.** A texture's image is written as a long data string. A
  string over 256 bytes is now an asset, named by its BLAKE3 label.

### Limits the real scenes show

- **Large scenes build slowly.** `webgl_lod`, 6,003 objects and 12,178
  entries, was at LexLean's 4 MB file limit and is now written as two
  modules. Lean's kernel proved all 74 of its theorems, and the build took
  19.6 minutes. Translating it took half a second each way; the time is in
  loading and proving the model. A scene over 60 MB of model is refused.
- **Exactness is of the JSON.** These scenes were not loaded back through
  `ObjectLoader` and rendered: the tool runs in Node, which has no image
  decoder. The round trip through `ObjectLoader` is tested on the nine
  scenes in `tool/test/scenes.mjs`.
- **What `toJSON` does not write is not there.** Callbacks, shader uniforms
  set at run time, and render state are outside every scene here.

## Rules

`node tool/corpus.mjs <three.js>/examples` read all 620 example pages and
gave each module script to the rule lifter. Nothing was run.

| | Count |
| --- | --- |
| Example pages | 620 |
| Top-level functions | 2,848 |
| Lifted | 3 (0.1%) |
| Carried | 2,845 |

Why functions were carried:

| Reason | Functions | Share |
| --- | --- | --- |
| effect | 1,148 | 40.4% |
| mutation | 1,085 | 38.1% |
| object | 415 | 14.6% |
| free-variable | 86 | 3.0% |
| parameter | 27 | 0.9% |
| loop | 26 | 0.9% |
| transcendental | 18 | 0.6% |
| other | 40 | 1.4% |

The three that lifted: `isEqual` in `physics_ammo_volume`, and `saturate`
and `smoothstep` in `webgl_postprocessing_dof2`.

**What this says.** The examples are `init`, `animate` and `onWindowResize`:
functions that build a scene, draw it, and react to the page. They act; they
do not compute rules. Lifting loops, vectors and objects would move the
`loop` and part of the `object` rows, about 16% at most, and would not touch
the 78% that is effect and mutation. For a Three.js demo, the part that can
be a model is its scene, and that part is exact.
