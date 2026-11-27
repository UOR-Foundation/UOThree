// The page of a UOThree Prism app: it draws the scene the LexLean model holds, fetched by label.
//
// scene.js, written by `uothree view`, sets globalThis.__uothree = { meta, scene, stores }: the scene's label and
// where it may be fetched, nothing of the scene itself, so this page is the same size for every scene. The page
// asks the model for the scene's label and stops unless it is the page's. It fetches the skeleton and every asset by
// label (loader.mjs), checks each byte against its label, keeps what it fetched in the app's holospace store, then
// loads the scene with Three's own ObjectLoader and draws it. viewer.js is this file bundled with three (MIT) and
// prism-code's BLAKE3.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { kappa } from '../node_modules/prism-code/src/blake3.mjs';
import { LoaderRefusal, labelSource, loadScene } from './loader.mjs';

const started = performance.now();
const timing = {};
globalThis.__uothreeTiming = timing;
const mark = (name) => { timing[name] = Math.round(performance.now() - started); };

// A holospace inlines the page's files into one document and may run them before the body exists, so wait for it.
if (document.readyState === 'loading') await new Promise((done) => addEventListener('DOMContentLoaded', done, { once: true }));
for (let waited = 0; !globalThis.__uothree && waited < 10000; waited += 50) await new Promise((done) => setTimeout(done, 50));
const { meta, scene: label, stores } = globalThis.__uothree;
const canvas = document.getElementById('stage');
const panel = document.getElementById('panel');
const line = (text, kind = '') => { const p = document.createElement('p'); p.textContent = text; if (kind) p.className = kind; panel.append(p); return p; };

// The error channel: whatever goes wrong is written where it can be read, in the panel, with its kind.
addEventListener('error', (event) => line(`error: ${event.message}`, 'warn'));
addEventListener('unhandledrejection', (event) => line(`error: ${event.reason?.code ?? ''} ${event.reason?.message ?? event.reason}`, 'warn'));
addEventListener('securitypolicyviolation', (event) => line(`refused by the page's policy: ${event.violatedDirective} ${String(event.blockedURI).slice(0, 80)}`, 'warn'));

line(`${meta.name}`, 'title');
line(`${meta.objects} objects, ${meta.entries} entries and ${meta.assets} assets, in the LexLean model`);
line(`${meta.theorems} theorems about this scene, proved by Lean's kernel when the app was built`);
const status = line(`fetching the scene ${label.slice(0, 23)}… by label`);

// The model answers `scene` with the label of the scene it holds. A page whose label is not the model's draws nothing.
for (let waited = 0; !globalThis.prism && waited < 5000; waited += 50) await new Promise((done) => setTimeout(done, 50));
if (!globalThis.prism) throw new LoaderRefusal('loader.model', label, 'the model could not be asked: prism.js did not load');
const asked = await globalThis.prism.invoke('scene');
mark('asked');
if (asked !== label) {
  status.textContent = `refused loader.label-mismatch: the model's scene is ${String(asked).slice(0, 23)}…, the page's is ${label.slice(0, 23)}…`;
  status.className = 'warn';
  throw new LoaderRefusal('loader.label-mismatch', label, 'the page does not name the model\'s scene');
}

// Bytes are kept in the app's own store when there is one (a holospace frame), and fetched otherwise.
let fetchedBytes = 0;
let keptBytes = 0;
const kept = globalThis.holospace?.store;
const cache = kept ? {
  get: async (name) => { const bytes = await kept.get(name); if (bytes instanceof Uint8Array) keptBytes += bytes.length; return bytes; },
  set: (name, bytes) => kept.set(name, bytes),
} : null;
const source = labelSource({ stores, fetch: (url) => globalThis.fetch(url), hash: kappa, cache, onFetched: (name, size) => { fetchedBytes += size; } });
let loaded;
try {
  loaded = await loadScene(label, source, { now: () => performance.now() });
} catch (error) {
  status.textContent = `refused ${error.code ?? 'loader'}: ${error.message}`;
  status.className = 'warn';
  throw error;
}
mark('loaded');
const json = loaded.json;
status.textContent = `scene ${label.slice(0, 23)}…: ${loaded.assets} assets, ${(loaded.bytes / 1048576).toFixed(1)} MB, every byte checked against its BLAKE3 label`;
line(`${(fetchedBytes / 1048576).toFixed(1)} MB fetched, ${(keptBytes / 1048576).toFixed(1)} MB read from the app's store`);

// Three's own loader rebuilds RoundedBoxGeometry once it is registered. It cannot rebuild some other types its toJSON
// writes (ParametricGeometry, TextGeometry, EdgesGeometry, WireframeGeometry, LoftGeometry): the model holds them
// exactly, this page draws nothing in their place, and says which they were.
THREE.ObjectLoader.registerGeometry('RoundedBoxGeometry', RoundedBoxGeometry);
const registered = new Set(['RoundedBoxGeometry']);
const undrawn = new Map();
for (const geometry of json.geometries ?? []) {
  const known = geometry.type === 'BufferGeometry' || geometry.type === 'InstancedBufferGeometry' || registered.has(geometry.type) || typeof THREE[geometry.type]?.fromJSON === 'function';
  if (known) continue;
  undrawn.set(geometry.type, (undrawn.get(geometry.type) ?? 0) + 1);
  for (const key of Object.keys(geometry)) if (key !== 'uuid') delete geometry[key];
  Object.assign(geometry, { type: 'BufferGeometry', data: { attributes: {} } });
}

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
// parse, not parseAsync: on webgl_animation_skinning_blending, three r187's parseAsync fails reading a buffer that
// parse reads. Images still arrive after the first frame, as parse lets them.
const scene = new THREE.ObjectLoader().parse(json);
mark('parsed');

// Frame what is there: what moves, else the middle-sized objects (a ground plane or a sky dome would hide the rest).
const sizes = [];
const lively = new THREE.Box3();
const sized = new THREE.Box3();
scene.updateMatrixWorld(true);
scene.traverse((object) => {
  if (!object.geometry) return;
  const box = new THREE.Box3().setFromObject(object);
  if (box.isEmpty()) return;
  sizes.push(box);
  if (object.isSkinnedMesh || object.morphTargetInfluences?.length) lively.union(box);
});
const extent = (box) => box.getSize(new THREE.Vector3()).length();
const sorted = sizes.map(extent).sort((a, b) => a - b);
const typical = sorted[Math.floor((sorted.length - 1) / 2)] ?? 1;
if (!lively.isEmpty()) sized.copy(lively);
else for (const box of sizes) if (extent(box) <= typical * 6) sized.union(box);
if (sized.isEmpty()) sized.setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3(2, 2, 2));
const centre = sized.getCenter(new THREE.Vector3());
const radius = Math.max(sized.getSize(new THREE.Vector3()).length() / 2, 0.001);

const camera = new THREE.PerspectiveCamera(45, 1, radius / 100, Math.max(radius * 400, 20000));
camera.position.copy(centre).add(new THREE.Vector3(radius * 1.3, radius * 0.7, radius * 1.9));
const controls = new OrbitControls(camera, canvas);
controls.target.copy(centre);
controls.autoRotate = true;
controls.autoRotateSpeed = 1.2;

let lights = 0;
scene.traverse((object) => { if (object.isLight) lights += 1; });
if (!lights) scene.add(new THREE.HemisphereLight(0xffffff, 0x444466, 2.5));

// Every animation clip the model holds plays on the object the model attaches it to.
const mixers = [];
let clips = 0;
scene.traverse((object) => {
  if (!object.animations?.length) return;
  const mixer = new THREE.AnimationMixer(object);
  for (const clip of object.animations) { mixer.clipAction(clip).play(); clips += 1; }
  mixers.push(mixer);
});

const resize = () => {
  renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
  camera.aspect = canvas.clientWidth / Math.max(canvas.clientHeight, 1);
  camera.updateProjectionMatrix();
};
addEventListener('resize', resize);
resize();

const timer = new THREE.Timer();
let first = true;
renderer.setAnimationLoop((now) => {
  timer.update(now);
  for (const mixer of mixers) mixer.update(timer.getDelta());
  controls.update();
  renderer.render(scene, camera);
  if (first) {
    first = false;
    mark('firstFrame');
    line(`asked ${timing.asked} ms, loaded ${timing.loaded} ms, parsed ${timing.parsed} ms, first frame ${timing.firstFrame} ms`);
  }
});

if (clips) line(`${clips} animation clip${clips === 1 ? '' : 's'} playing, as the model holds ${clips === 1 ? 'it' : 'them'}`);
for (const [type, count] of undrawn) line(`not drawn: ${count} ${type}, which three's own loader cannot read back`, 'warn');

// Ask the model itself, in this holo, what each object type in the scene is. The page shows its words.
const types = new Map();
scene.traverse((object) => types.set(object.type, (types.get(object.type) ?? 0) + 1));
line('asked of the model in this holo:', 'head');
for (const [type, count] of [...types].sort((a, b) => b[1] - a[1]).slice(0, 8)) {
  let answer;
  try { answer = await globalThis.prism.invoke(type); } catch (error) { answer = `no answer: ${error.message}`; }
  line(`${type} × ${count}  →  ${answer}`);
}
