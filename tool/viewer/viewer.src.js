// The page of a UOThree Prism app: it draws the scene the LexLean model holds, streamed by label.
//
// scene.js, written by `uothree view`, sets globalThis.__uothree = { meta, scene, stores }: the scene's label and
// where it may be fetched, nothing of the scene itself, so this page is the same size for every scene. The page asks
// the model for the scene's label and stops unless it is the page's. Then it streams (loader.mjs): the skeleton, the
// few assets the scene cannot be built without, then a first frame of the scene's structure, then each vertex buffer
// and image the moment all its bytes are checked against its BLAKE3 label, piece by piece as they arrive. A mesh is
// shown when every buffer it draws from is checked; until then it is not drawn at all. viewer.js is this file bundled
// with three (MIT), prism-code's BLAKE3, and BLAKE3's own crate as WebAssembly.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { openPool } from './hasher.mjs';
import { LoaderRefusal, decodeNumbers, labelSource, streamScene } from './loader.mjs';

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
// The panel is hidden behind the details button. A refusal or an error opens it: those are never hidden.
const details = document.getElementById('details');
const showPanel = (open) => { panel.hidden = !open; details?.setAttribute('aria-expanded', String(open)); };
details?.addEventListener('click', () => showPanel(panel.hidden));
const line = (text, kind = '') => { const p = document.createElement('p'); p.textContent = text; if (kind) p.className = kind; if (kind === 'warn') showPanel(true); panel.append(p); return p; };

// The error channel: whatever goes wrong is written where it can be read, in the panel, with its kind.
addEventListener('error', (event) => line(`error: ${event.message}`, 'warn'));
addEventListener('unhandledrejection', (event) => line(`error: ${event.reason?.code ?? ''} ${event.reason?.message ?? event.reason}`, 'warn'));
addEventListener('securitypolicyviolation', (event) => { if (event.violatedDirective !== 'script-src') line(`refused by the page's policy: ${event.violatedDirective} ${String(event.blockedURI).slice(0, 80)}`, 'warn'); });

line(`${meta.name}`, 'title');
line(`${meta.objects} objects, ${meta.entries} entries and ${meta.assets} assets, in the LexLean model`);
line(`${meta.theorems} theorems about this scene, proved by Lean's kernel when the app was built`);
const status = line(`fetching the scene ${label.slice(0, 23)}… by label`);
const progress = line('');

// The hasher opens while the model is asked: WebAssembly where the page's policy allows it, JavaScript otherwise.
const hashing = openPool();
for (let waited = 0; !globalThis.prism && waited < 5000; waited += 50) await new Promise((done) => setTimeout(done, 50));
if (!globalThis.prism) throw new LoaderRefusal('loader.model', label, 'the model could not be asked: prism.js did not load');
const asked = await globalThis.prism.invoke('scene');
mark('asked');
if (asked !== label) {
  status.textContent = `refused loader.label-mismatch: the model's scene is ${String(asked).slice(0, 23)}…, the page's is ${label.slice(0, 23)}…`;
  status.className = 'warn';
  throw new LoaderRefusal('loader.label-mismatch', label, 'the page does not name the model\'s scene');
}
const hasher = await hashing;
line(`BLAKE3 by ${hasher.engine === 'wasm' ? `WebAssembly with SIMD${hasher.threads ? `, ${hasher.threads} workers` : ', one thread'}` : `JavaScript (${hasher.why})`}`);

// Bytes are kept in the app's own store when there is one (a holospace frame), and fetched otherwise.
let fetchedBytes = 0;
let keptBytes = 0;
let checkedBytes = 0;
const kept = globalThis.holospace?.store;
const cache = kept ? {
  get: async (name) => { const bytes = await kept.get(name); if (bytes instanceof Uint8Array) keptBytes += bytes.length; return bytes; },
  set: (name, bytes) => kept.set(name, bytes),
} : null;
const source = labelSource({ stores, fetch: (url) => globalThis.fetch(url), hasher, cache, onFetched: (name, size) => { fetchedBytes += size; }, onPiece: (size) => { checkedBytes += size; } });

// Which places in the skeleton can be filled after the first frame: vertex buffers and images. Anything else (an
// animation track, an interleaved buffer, a cube map) is needed to build the scene, so it is loaded before it.
const isProgressive = (p) => (p[0] === 'geometries' && p[2] === 'data' && ((p[3] === 'attributes' && p[5] === 'array' && p.length === 6) || (p[3] === 'index' && p[4] === 'array' && p.length === 5) || (p[3] === 'morphAttributes' && p[6] === 'array' && p.length === 7))) || (p[0] === 'images' && p[2] === 'url' && (p.length === 3 || (p[3] === 'data' && p.length === 4)));
const BLANK = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
// An image's pixels as numbers (an HDR environment map) stand in as one black pixel until they arrive.
const placeholder = (reference, path) => (reference.kind === 'text' ? BLANK : path[0] === 'images' ? [0, 0, 0, 0] : []);
const pixelSizes = new Map();
const TYPED = { Float32Array, Float64Array, Int8Array, Uint8Array, Uint8ClampedArray, Int16Array, Uint16Array, Int32Array, Uint32Array };

// Three's own loader rebuilds RoundedBoxGeometry once it is registered. It cannot rebuild some other types its toJSON
// writes (ParametricGeometry, TextGeometry, EdgesGeometry, WireframeGeometry, LoftGeometry): the model holds them
// exactly, this page draws nothing in their place, and says which they were.
THREE.ObjectLoader.registerGeometry('RoundedBoxGeometry', RoundedBoxGeometry);
const registered = new Set(['RoundedBoxGeometry']);
const undrawn = new Map();

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
let scene = null;
let skeleton = null;
const geometries = new Map();
const meshesOf = new Map();
const waiting = new Map();
const texturesOf = new Map();
let shown = 0;
let streamed = 0;
let total = 0;

function ready(built, later) {
  skeleton = built;
  for (const geometry of skeleton.geometries ?? []) {
    const known = geometry.type === 'BufferGeometry' || geometry.type === 'InstancedBufferGeometry' || registered.has(geometry.type) || typeof THREE[geometry.type]?.fromJSON === 'function';
    if (known) continue;
    undrawn.set(geometry.type, (undrawn.get(geometry.type) ?? 0) + 1);
    for (const key of Object.keys(geometry)) if (key !== 'uuid') delete geometry[key];
    Object.assign(geometry, { type: 'BufferGeometry', data: { attributes: {} } });
  }
  // An image whose pixels come later is one pixel wide until then; its own size is kept for when they arrive.
  for (const group of later) for (const path of group.paths) if (path[0] === 'images' && path[3] === 'data') {
    const url = skeleton.images[path[1]].url;
    pixelSizes.set(skeleton.images[path[1]].uuid, { width: url.width, height: url.height, type: url.type });
    url.width = 1;
    url.height = 1;
  }
  scene = new THREE.ObjectLoader().parse(skeleton);
  globalThis.__uothreeScene = scene;
  mark('parsed');
  scene.traverse((object) => {
    if (!object.geometry) return;
    geometries.set(object.geometry.uuid, object.geometry);
    if (!meshesOf.has(object.geometry.uuid)) meshesOf.set(object.geometry.uuid, []);
    meshesOf.get(object.geometry.uuid).push(object);
  });
  // A mesh is not drawn until every buffer it draws from is checked.
  for (const group of later) {
    for (const path of group.paths) {
      if (path[0] !== 'geometries') continue;
      const uuid = skeleton.geometries[path[1]].uuid;
      waiting.set(uuid, (waiting.get(uuid) ?? 0) + 1);
    }
  }
  for (const [uuid, count] of waiting) if (count) for (const mesh of meshesOf.get(uuid) ?? []) { mesh.userData.uothreeVisible = mesh.visible; mesh.visible = false; }
  // The textures each image is used by, found through the scene's texture records, which name their image.
  const textures = new Map();
  scene.traverse((object) => {
    for (const material of [object.material].flat().filter(Boolean)) for (const value of Object.values(material)) if (value?.isTexture) textures.set(value.uuid, value);
  });
  for (const value of [scene.background, scene.environment]) if (value?.isTexture) textures.set(value.uuid, value);
  for (const record of skeleton.textures ?? []) if (textures.has(record.uuid)) { if (!texturesOf.has(record.image)) texturesOf.set(record.image, []); texturesOf.get(record.image).push(textures.get(record.uuid)); }
  total = later.length;
  start();
}

function arrived(group, bytes) {
  for (const path of group.paths) {
    if (path[0] === 'images' && path[3] === 'data') {
      // Pixels as numbers: a fresh texture with them, put everywhere the stand-in was, because the renderer keeps
      // what it built from an environment map per texture object and would not see new pixels in the old one.
      const uuid = skeleton.images[path[1]].uuid;
      const size = pixelSizes.get(uuid);
      const data = decodeNumbers(group.reference, bytes, TYPED[size.type] ?? Float32Array);
      for (const old of texturesOf.get(uuid) ?? []) {
        const fresh = new THREE.DataTexture(data, size.width, size.height, old.format, old.type, old.mapping, old.wrapS, old.wrapT, old.magFilter, old.minFilter, old.anisotropy, old.colorSpace);
        Object.assign(fresh, { name: old.name, flipY: old.flipY, generateMipmaps: old.generateMipmaps, unpackAlignment: old.unpackAlignment });
        fresh.needsUpdate = true;
        if (scene.environment === old) scene.environment = fresh;
        if (scene.background === old) scene.background = fresh;
        scene.traverse((object) => { for (const material of [object.material].flat().filter(Boolean)) for (const [key, value] of Object.entries(material)) if (value === old) { material[key] = fresh; material.needsUpdate = true; } });
        old.dispose();
      }
      continue;
    }
    if (path[0] === 'images') {
      const uuid = skeleton.images[path[1]].uuid;
      const image = new Image();
      image.onload = () => { for (const texture of texturesOf.get(uuid) ?? []) { texture.image = image; texture.needsUpdate = true; } };
      image.src = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      continue;
    }
    const record = skeleton.geometries[path[1]];
    const geometry = geometries.get(record.uuid);
    if (!geometry) continue;
    if (path[3] === 'attributes') {
      const a = record.data.attributes[path[4]];
      const attribute = new THREE.BufferAttribute(decodeNumbers(group.reference, bytes, TYPED[a.type] ?? Float32Array), a.itemSize, a.normalized);
      if (a.name) attribute.name = a.name;
      geometry.setAttribute(path[4], attribute);
    } else if (path[3] === 'index') {
      geometry.setIndex(new THREE.BufferAttribute(decodeNumbers(group.reference, bytes, TYPED[record.data.index.type] ?? Uint32Array), 1));
    } else {
      const m = record.data.morphAttributes[path[4]][path[5]];
      geometry.morphAttributes[path[4]][path[5]] = new THREE.BufferAttribute(decodeNumbers(group.reference, bytes, TYPED[m.type] ?? Float32Array), m.itemSize, m.normalized);
    }
    const left = (waiting.get(record.uuid) ?? 1) - 1;
    waiting.set(record.uuid, left);
    if (left === 0) {
      for (const mesh of meshesOf.get(record.uuid) ?? []) {
        if (mesh.morphTargetInfluences !== undefined) mesh.updateMorphTargets();
        mesh.visible = mesh.userData.uothreeVisible ?? true;
        shown += 1;
      }
      if (!timing.firstMesh) mark('firstMesh');
    }
  }
  streamed += 1;
  progress.textContent = `${streamed} of ${total} streamed assets checked and drawn; ${shown} meshes shown; ${(checkedBytes / 1048576).toFixed(1)} MB checked piece by piece`;
}

// Framing, camera, light, animation and the draw loop, as soon as the structure exists.
const camera = new THREE.PerspectiveCamera(45, 1, 0.01, 20000);
let controls = null;
const mixers = [];
function start() {
  // Frame what is there from the bounding spheres the model holds, so the camera is placed before any buffer arrives:
  // what moves, else the middle-sized objects (a ground plane or a sky dome would hide the rest).
  const spheres = [];
  const lively = new THREE.Box3();
  scene.updateMatrixWorld(true);
  scene.traverse((object) => {
    const sphere = object.geometry?.boundingSphere;
    if (!sphere) return;
    const world = sphere.clone().applyMatrix4(object.matrixWorld);
    const box = new THREE.Box3().setFromCenterAndSize(world.center, new THREE.Vector3().setScalar(world.radius * 2));
    spheres.push(box);
    if (object.isSkinnedMesh || object.morphTargetInfluences?.length) lively.union(box);
  });
  const extent = (box) => box.getSize(new THREE.Vector3()).length();
  const sorted = spheres.map(extent).sort((a, b) => a - b);
  const typical = sorted[Math.floor((sorted.length - 1) / 2)] ?? 1;
  const sized = new THREE.Box3();
  if (!lively.isEmpty()) sized.copy(lively);
  else for (const box of spheres) if (extent(box) <= typical * 6) sized.union(box);
  if (sized.isEmpty()) sized.setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3(2, 2, 2));
  const centre = sized.getCenter(new THREE.Vector3());
  const radius = Math.max(sized.getSize(new THREE.Vector3()).length() / 2, 0.001);
  camera.near = radius / 100;
  camera.far = Math.max(radius * 400, 20000);
  camera.position.copy(centre).add(new THREE.Vector3(radius * 1.3, radius * 0.7, radius * 1.9));
  controls = new OrbitControls(camera, canvas);
  controls.target.copy(centre);
  controls.autoRotate = true;
  controls.autoRotateSpeed = 1.2;
  let lights = 0;
  scene.traverse((object) => { if (object.isLight) lights += 1; });
  if (!lights) scene.add(new THREE.HemisphereLight(0xffffff, 0x444466, 2.5));
  scene.traverse((object) => {
    if (!object.animations?.length) return;
    const mixer = new THREE.AnimationMixer(object);
    for (const clip of object.animations) mixer.clipAction(clip).play();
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
  renderer.setAnimationLoop((now) => {
    timer.update(now);
    for (const mixer of mixers) mixer.update(timer.getDelta());
    controls.update();
    renderer.render(scene, camera);
    if (!timing.firstFrame) mark('firstFrame');
  });
}

try {
  await streamScene(label, source, { isProgressive, placeholder, onReady: ready, onAsset: arrived });
} catch (error) {
  status.textContent = `refused ${error.code ?? 'loader'}: ${error.message}`;
  status.className = 'warn';
  throw error;
}
mark('complete');
status.textContent = `scene ${label.slice(0, 23)}…: every byte checked against its BLAKE3 label`;
line(`${(fetchedBytes / 1048576).toFixed(1)} MB fetched, ${(keptBytes / 1048576).toFixed(1)} MB read from the app's store`);
line(`asked ${timing.asked} ms, structure ${timing.parsed} ms, first mesh ${timing.firstMesh ?? '-'} ms, all checked ${timing.complete} ms`);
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
