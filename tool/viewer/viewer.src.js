// The page of a UOThree Prism app: it draws the scene the LexLean model holds.
//
// scene.js, written by `uothree view` from the model, sets globalThis.__uothree = { meta, scene }. This file loads
// that scene with Three's own ObjectLoader and draws it. It decides nothing about the scene: every object, matrix,
// material and animation clip is what the model says. It then asks the model, through prism.invoke, what kind each
// object type in the scene is, and shows the model's answers. viewer.js is this file bundled with three (MIT).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

// A holospace inlines the page's files into one document and may run them before the body exists, so wait for it.
if (document.readyState === 'loading') await new Promise((done) => addEventListener('DOMContentLoaded', done, { once: true }));
for (let waited = 0; !globalThis.__uothree && waited < 10000; waited += 50) await new Promise((done) => setTimeout(done, 50));
const { meta, scene: json } = globalThis.__uothree;
const canvas = document.getElementById('stage');
const panel = document.getElementById('panel');
const line = (text) => { const p = document.createElement('p'); p.textContent = text; panel.append(p); return p; };

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;

// Three's own loader cannot read back every geometry its toJSON writes: an addon geometry (ParametricGeometry,
// TextGeometry) is written as its type and parameters, and ObjectLoader r187 fails on a type it does not know. The
// model holds those geometries exactly as written; this page cannot draw them, so it draws nothing in their place
// and says which they were.
const undrawn = new Map();
for (const geometry of json.geometries ?? []) {
  const known = geometry.type === 'BufferGeometry' || geometry.type === 'InstancedBufferGeometry' || typeof THREE[geometry.type]?.fromJSON === 'function';
  if (known) continue;
  undrawn.set(geometry.type, (undrawn.get(geometry.type) ?? 0) + 1);
  for (const key of Object.keys(geometry)) if (key !== 'uuid') delete geometry[key];
  Object.assign(geometry, { type: 'BufferGeometry', data: { attributes: {} } });
}

const scene = new THREE.ObjectLoader().parse(json);

// Frame what is there: the box around every mesh that is not vast (a ground plane or a sky dome would hide the rest).
const sizes = [];
const lively = new THREE.Box3();
const sized = new THREE.Box3();
scene.updateMatrixWorld(true);
scene.traverse((object) => {
  if (!object.geometry) return;
  const box = new THREE.Box3().setFromObject(object);
  if (box.isEmpty()) return;
  sizes.push(box);
  // What moves is what the scene is about: a skinned mesh, or one with morph targets.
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
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  renderer.setSize(width, height, false);
  camera.aspect = width / Math.max(height, 1);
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
});

line(`${meta.name}`).className = 'title';
line(`${meta.objects} objects, ${meta.entries} entries and ${meta.assets} assets, read from the LexLean model`);
line(`${meta.theorems} theorems about this scene, proved by Lean's kernel when the app was built`);
line(`scene ${meta.label.slice(0, 23)}…`);
if (clips) line(`${clips} animation clip${clips === 1 ? '' : 's'} playing, as the model holds ${clips === 1 ? 'it' : 'them'}`);

for (const [type, count] of undrawn) line(`not drawn: ${count} ${type}, which three's own loader cannot read back`).className = 'warn';

// Ask the model itself, in this holo, what each object type in the scene is. The page shows its words.
(async () => {
  const types = new Map();
  scene.traverse((object) => types.set(object.type, (types.get(object.type) ?? 0) + 1));
  for (let waited = 0; !globalThis.prism && waited < 5000; waited += 100) await new Promise((done) => setTimeout(done, 100));
  if (!globalThis.prism) { line('the model could not be asked: prism.js did not load').className = 'warn'; return; }
  line('asked of the model in this holo:').className = 'head';
  for (const [type, count] of [...types].sort((a, b) => b[1] - a[1]).slice(0, 8)) {
    let answer;
    try { answer = await globalThis.prism.invoke(type); } catch (error) { answer = `no answer: ${error.message}`; }
    line(`${type} × ${count}  →  ${answer}`);
  }
})();
