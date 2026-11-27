# Label loader specification, draft 1

Status: draft for review, 2026-11-27. Nothing in it is built. It removes the
page-size limit and three smaller limits recorded in `docs/HOLOSPACE.md`.
Each claim about holospace cites its shell, release `093125606e2c863d`, as
cached by `prism-code run`.

## 1. What changes, in one paragraph

Today a page carries its whole scene in `scene.js`, and holospace refuses a
page over 4 MiB. Under this specification the page is the viewer only: the
same bytes for every scene. It knows one thing about the scene, its BLAKE3
label. It fetches the scene's canonical bytes and each asset by label, over
https, from a Prism store, checks every one against its label before use, and
keeps what it fetched. No holospace or prism-code change is needed.

## 2. What holospace already allows

| Fact | Where |
| --- | --- |
| A page is refused over 4,194,304 bytes | `view.mjs:157,174` |
| A page may fetch over `https:` and `wss:`, and nothing else | `view.mjs:23`, `connect-src` |
| A page may run code and WebAssembly it holds, and workers from `blob:` | `view.mjs:17-23` |
| A page keeps only text files and images; other files are dropped | `view.mjs:166-180` |
| A page has `holospace.store`: get, set, delete, keys, per app, across opens | `view.mjs:82-89`, `318-345` |
| An app's storage is held to 64 MiB | `hologram.mjs:159` |
| A Prism store is static files named by the hex of their BLAKE3 label | `stores.mjs:1-14`, `81-88` |
| Opening does not prove the app again; a receipt skips replaying vectors | `space.mjs:238-239`, `receipt.mjs:1-14` |

A label everywhere here is `blake3:` and 64 hex digits: plain BLAKE3 of the
bytes. That is UOThree's asset label, holospace's (`store.mjs:28`) and
Hologram's (`hologram-space/src/substrate.rs:135-138`).

## 3. The objects

All are named by label and immutable.

| Object | Bytes | Made by |
| --- | --- | --- |
| Scene | The canonical document, as `canonicalBytes` writes it: nodes and entries | `uothree project` |
| Asset | The bytes of one large number array or long string | `uothree project` |
| Baked geometry | The vertex data Three.js built for one geometry (section 6) | capture |
| Carried script | The example's own module script, unchanged | capture |

The scene's label is the label `digestOf` already gives. A scene too large to
fetch as one object is cut as holospace's store cuts objects: 262,144-byte
chunks, each a blob, listed in a manifest that is itself a blob
(`store.mjs:1-22`). The scene's label is then the manifest's label.

## 4. The store

A store is an https address ending in `/`. An object with label
`blake3:<hex>` is at `<store><hex>`. This is the layout holospace's own
`storeSync` reads (`stores.mjs:81-88`), so a store UOThree writes is one
holospace can read, and the reverse.

`uothree push <prism-app> --store <dir>` writes every object of the app's
scene into a folder in that layout. Publishing the folder is a separate act,
by whoever owns the host.

The page is given a list of stores. It asks each in order and takes the first
bytes that are the label. Bytes that are not are skipped, never used. Where
bytes came from decides nothing.

## 5. The page's protocol

1. Read the scene label and the store list. Both are written into the page by
   `uothree view`, about 200 bytes.
2. Ask the model, through `prism.invoke("scene")`, for the scene label. If
   the model's answer is not the page's label, stop: `loader.label-mismatch`.
3. For the scene, then for each asset the scene names, in the order the
   viewer needs them:
   - look in `holospace.store` under the label;
   - else fetch `<store><hex>` from each store in turn;
   - hash the bytes; if they are not the label, discard them and try the next
     store;
   - keep the bytes in `holospace.store` under the label, if they fit.
4. Translate the canonical bytes to a Three.js scene with the same translator
   the tool uses, running in the page.
5. Draw. Assets may arrive after the first frame: an object whose asset has
   not arrived is not drawn yet, and the panel counts what is pending.

Step 2 needs one addition to the model: a route in `App.lex.tex` that answers
`scene` with the label, and an acceptance vector for it. The label is then
part of the verified holo.

### What is checked, and how

| Claim | Kind |
| --- | --- |
| Every byte used is the byte its label names | Checked in the page, every open |
| The page's label is the model's | Checked in the page against the holo's answer |
| The model's label is the label of the model's own tables | Tested by `uothree check`; not proved |
| The tables are well formed | Proved by Lean's kernel at build |

### Warm and cold

A cold open fetches every object once. A warm open reads from
`holospace.store` and fetches nothing. The app's storage is 64 MiB, so a
scene with more than that is fetched again on each open, from the browser's
own http cache when the store allows it. No open time has been measured.

## 6. Geometry Three.js cannot reload

Measured on three 0.187 over the 620 examples: 32 pages use a geometry
`ObjectLoader` throws on, and 6 use one whose `toJSON` throws.

- **Registered.** `RoundedBoxGeometry` has a working `fromJSON`. The viewer
  registers it with `ObjectLoader.registerGeometry`.
- **Baked.** For every other geometry with parameters, capture also records
  the attributes Three.js built (position, normal, uv, index, groups) as a
  baked geometry object. The scene keeps the exact type and parameters. A
  record `baked: <label>` beside them names the vertex data.
- **Drawn from the bake.** The viewer draws the baked data when the loader
  cannot build the type.

The bake is derived, not source. It is marked so, and `uothree check`
compares a fresh bake to the recorded one. The round trip of the scene's JSON
is unchanged: remove the `baked` records and the JSON is what `toJSON` wrote.

The `Line2` family writes nothing from `toJSON`. Capture reads its attributes
directly and records them the same way.

## 7. What capture cannot record

Named, never guessed. The panel lists each one.

| Thing | Pages (upper bound) | Recorded as |
| --- | --- | --- |
| Video, render-target and environment-map textures | about 100 | `not-captured: <kind>`; drawn without |
| Compressed and 3D texture data | about 30 | Bytes, as an asset; drawn when the viewer can |
| Helpers, CSS objects, mirrors | 128 | Kept by name as kind 0; not drawn |
| Node materials (WebGPU build) | 145 | Needs `NodeObjectLoader`; out of scope here |

## 8. The error channel

A page that fails must say so where it can be read. The viewer listens for
`error`, `unhandledrejection` and `securitypolicyviolation`, and writes each
into its panel with its kind. `tool/harness/` builds holospace's exact frame
from a holo, with the shell's own `viewFiles` and `viewDocument`, so a page
can be examined outside holospace.

## 9. The carried script (optional, later)

The example's own script may be carried by label and run in place of the
general viewer. On its first frame the page computes the canonical label of
the live scene and compares it with the model's. A match shows the script
built exactly the proved scene. It is a run-time check, not a proof, and the
panel says which.

## 10. Refusals

| Code | When |
| --- | --- |
| `loader.label-mismatch` | The page's scene label is not the model's |
| `loader.missing` | No store served an object |
| `loader.not-the-label` | Every store served other bytes for a label |
| `loader.store` | A store address is not https |
| `view.too-large` | Kept: the viewer itself must still fit in a page |

## 11. Decisions that are not UOThree's

1. **Where assets are published.** A page cannot read from this machine: the
   policy allows `https:` only. The example models and textures are other
   people's work under their own licences. Publishing them is the
   repository owner's decision.
2. **Proof reuse per chunk.** Building a 6,003-object scene took 19.6
   minutes. Proving each chunk once, by its label, and reusing it would need
   prism-code to accept a proof made in another app. Hologram's rule for a
   result keyed by its inputs is that the store is trusted for it
   (`hologram-exec/src/warm.rs:32-38`). Whether Prism takes that rule for
   proofs is prism-code's owner's decision. This specification does not
   assume it.
3. **The 4 MiB page limit and the 64 MiB app store.** Left as they are.

## 12. Order of work

1. The `scene` route in the model, and the translator running in a browser.
2. `uothree push`, the loader, and the error channel.
3. Baked geometry and the registered loader.
4. Measured cold and warm opens, with the Browser pane in view.
5. The 28 captured scenes, then the 620 examples, once decision 1 is made.
