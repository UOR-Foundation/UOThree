# Three.js examples as Prism apps, running in holospace

Tried 2026-11-27 with scenes taken from Three.js r187's own example pages
and the local holospace that `prism-code run` serves (prism-code 0.11.5).

## What "converted" means here

```sh
node tool/showcase.mjs <scene.json> --out <dir> --name "<title>"
cd <dir>
npx prism-code lock && npx prism-code build && npx prism-code verify
npx prism-code run
```

- **The scene is a LexLean model.** Every object, matrix, material and
  animation clip is in `app/src/Scene.lex.tex`, and Lean's kernel proves its
  theorems when the app is built.
- **The page draws that model.** `uothree view` generates the scene back
  from the model and writes it into the page with Three.js r187. The page
  decides nothing about the scene.
- **The page asks the model at run time.** For each object type in the
  scene it calls `prism.invoke`, and shows the holo's own answer
  (`Mesh → kind 13`).

What is not converted: the example's own script. Its `init`, its animation
loop and its controls are not in the model and are not run. The page is a
general viewer: it frames the scene, plays the clips the model holds, and
turns the camera. `docs/CORPUS.md` says why the scripts do not lift.

## Results

| Example | Objects | Theorems | Holo | In holospace |
| --- | --- | --- | --- | --- |
| webgl_lights_hemisphere | 11 | 32 of 32 | 2.2 MB | Runs: sky, ground and the flamingo, animated |
| webgl_morphtargets_horse | 4 | 31 of 31 | 2.4 MB | Runs: the horse, animated by its morph clip |
| webgl_geometries | 20 | 32 of 32 | 3.4 MB | Runs: 18 textured solids; 2 not drawn (below) |
| webgl_shadowmap | 16 | 38 of 38 | 6.3 MB | Opens, verified, but draws nothing. Cause not found |
| webgl_animation_skinning_blending | 74 | 33 of 33 | 10.9 MB | Refused by holospace: page over 4 MiB |

Each one built and passed `prism-code verify`. Holospace showed the three
that ran as verified (`holo://uothree`, green shield), and each showed the
model's answers in its panel. Opening takes 10 to 20 seconds, because
holospace checks the app before it runs it.

## Limits found

Superseded in part by `docs/LABEL-LOADER.md`: the page now fetches its scene
by label, so a scene's size no longer counts against the page.

- **A page may be at most 4 MiB.** Holospace says "the View is larger than
  4194304 bytes" and does not open it. The scene travels in the page, so a
  scene with more than about 3 MB of mesh and image data cannot run there.
  `uothree view` now refuses such a page by name, `view.too-large`. Of the
  28 scenes in `docs/CORPUS.md`, 11 are over that size.
- **Three.js cannot reload some of its own geometries.** `ParametricGeometry`
  and `TextGeometry` are written by `toJSON` as a type and parameters, and
  `ObjectLoader` r187 fails on them. The model holds them exactly; the page
  draws nothing in their place and names them in its panel.
- **One app draws nothing in holospace.** `webgl_shadowmap` draws when its
  page is served directly, and not inside holospace's sandboxed frame. The
  frame's console cannot be read from outside, so the cause is not known.
- **The camera is the viewer's.** An example's camera is usually not part of
  its scene, so the page frames what moves, or the middle-sized objects.
- **Tested in the local holospace only**, not the hosted one.
