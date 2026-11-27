// Real Three.js scenes, built with three itself, that the round-trip laws are held to.
import * as THREE from 'three';

const finish = (scene) => { scene.updateMatrixWorld(true); return scene; };

export const scenes = {
  empty: () => finish(new THREE.Scene()),

  primitives: () => {
    const scene = new THREE.Scene();
    scene.name = 'primitives';
    scene.background = new THREE.Color(0x10141c);
    scene.fog = new THREE.Fog(0x10141c, 1, 60);
    const material = new THREE.MeshStandardMaterial({ color: 0x3fa7ff, roughness: 0.3, metalness: 0.4 });
    const makers = [
      new THREE.BoxGeometry(1, 2, 3, 2, 2, 2), new THREE.SphereGeometry(0.7, 12, 8), new THREE.TorusKnotGeometry(0.8, 0.28, 32, 8),
      new THREE.CylinderGeometry(0.5, 0.7, 1.5, 12), new THREE.ConeGeometry(0.5, 1, 10), new THREE.PlaneGeometry(4, 4, 2, 2),
      new THREE.IcosahedronGeometry(0.6, 1), new THREE.CapsuleGeometry(0.3, 0.8, 4, 8), new THREE.RingGeometry(0.2, 0.6, 16),
      new THREE.TorusGeometry(0.6, 0.2, 8, 24), new THREE.DodecahedronGeometry(0.5), new THREE.OctahedronGeometry(0.5),
      new THREE.TetrahedronGeometry(0.5), new THREE.CircleGeometry(0.5, 12),
    ];
    makers.forEach((geometry, i) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = geometry.type;
      mesh.position.set(i * 1.37 - 9, Math.sin(i) * 2, Math.PI * i * 0.1);
      mesh.rotation.set(i * 0.31, i * 0.77, -i * 0.13);
      mesh.scale.setScalar(1 + i / 7);
      mesh.castShadow = i % 2 === 0;
      mesh.userData = { prism: { id: `p${i}` }, tags: ['a', 'b'], weight: 1 / 3, nested: { on: true, none: null } };
      scene.add(mesh);
    });
    return finish(scene);
  },

  lightsAndCameras: () => {
    const scene = new THREE.Scene();
    const rig = new THREE.Group();
    rig.name = 'rig';
    const perspective = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 100);
    perspective.position.set(0, 1.2, 4);
    const ortho = new THREE.OrthographicCamera(-2, 2, 1.5, -1.5, 0.01, 50);
    ortho.zoom = 1.25;
    rig.add(perspective, ortho);
    const sun = new THREE.DirectionalLight(0xfff2e0, 2.5);
    sun.position.set(3, 5, 2);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    const spot = new THREE.SpotLight(0x88aaff, 30, 20, Math.PI / 7, 0.4, 1.5);
    spot.position.set(-2, 4, 1);
    scene.add(rig, sun, spot, new THREE.AmbientLight(0x404050, 0.6), new THREE.HemisphereLight(0xffffff, 0x202030, 1.1), new THREE.PointLight(0xff8844, 4, 12, 2), new THREE.RectAreaLight(0xffffff, 3, 2, 1));
    return finish(scene);
  },

  deepHierarchy: () => {
    const scene = new THREE.Scene();
    let parent = scene;
    for (let i = 0; i < 40; i++) {
      const group = i % 3 === 0 ? new THREE.Object3D() : new THREE.Group();
      group.name = `level-${i}`;
      group.position.set(0.1 * i, -0.05 * i, 0.3);
      group.rotation.z = 0.07 * i;
      if (i % 5 === 0) group.matrixAutoUpdate = false;
      parent.add(group);
      parent = group;
    }
    return finish(scene);
  },

  materials: () => {
    const scene = new THREE.Scene();
    const geometry = new THREE.SphereGeometry(0.5, 8, 6);
    const list = [
      new THREE.MeshBasicMaterial({ color: 0xff0000, wireframe: true }), new THREE.MeshLambertMaterial({ color: 0x00ff00, emissive: 0x111111 }),
      new THREE.MeshPhongMaterial({ color: 0x0000ff, shininess: 80, specular: 0x222222 }), new THREE.MeshStandardMaterial({ color: 0xcccccc, roughness: 0.15 }),
      new THREE.MeshPhysicalMaterial({ color: 0xffffff, transmission: 0.9, ior: 1.45, thickness: 0.4, clearcoat: 1 }), new THREE.MeshToonMaterial({ color: 0xffaa00 }),
      new THREE.MeshNormalMaterial({ flatShading: true }), new THREE.MeshDepthMaterial(), new THREE.MeshMatcapMaterial({ color: 0x8888ff }),
    ];
    list.forEach((material, i) => {
      material.name = material.type;
      material.transparent = i % 2 === 1;
      material.opacity = 1 - i / 20;
      material.side = i % 3 === 0 ? THREE.DoubleSide : THREE.FrontSide;
      scene.add(new THREE.Mesh(geometry, material));
    });
    const multi = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), [list[0], list[1], list[2], list[3], list[4], list[5]]);
    multi.name = 'multi-material';
    scene.add(multi);
    return finish(scene);
  },

  buffersLinesPoints: () => {
    const scene = new THREE.Scene();
    const geometry = new THREE.BufferGeometry();
    const positions = new Float32Array(3 * 300);
    const colors = new Float32Array(3 * 300);
    for (let i = 0; i < positions.length; i++) { positions[i] = Math.sin(i * 12.9898) * 5; colors[i] = (i % 7) / 7; }
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.setIndex(Array.from({ length: 297 }, (_, i) => i));
    geometry.addGroup(0, 150, 0);
    geometry.computeBoundingSphere();
    scene.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true })));
    scene.add(new THREE.Points(geometry, new THREE.PointsMaterial({ size: 0.05, sizeAttenuation: true })));
    scene.add(new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: 0xffffff })));
    scene.add(new THREE.LineSegments(geometry, new THREE.LineDashedMaterial({ dashSize: 0.2, gapSize: 0.1 })));
    scene.add(new THREE.LineLoop(geometry, new THREE.LineBasicMaterial({ color: 0x00ffff })));
    scene.add(new THREE.Sprite(new THREE.SpriteMaterial({ color: 0xff00ff, rotation: 0.4 })));
    return finish(scene);
  },

  instancedAndLod: () => {
    const scene = new THREE.Scene();
    const instanced = new THREE.InstancedMesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), new THREE.MeshStandardMaterial(), 64);
    const m = new THREE.Matrix4();
    for (let i = 0; i < 64; i++) { m.makeRotationY(i * 0.37).setPosition(i % 8, Math.floor(i / 8), Math.cos(i)); instanced.setMatrixAt(i, m); }
    scene.add(instanced);
    const lod = new THREE.LOD();
    [[4, 0], [2, 10], [1, 30]].forEach(([detail, distance]) => lod.addLevel(new THREE.Mesh(new THREE.IcosahedronGeometry(1, detail), new THREE.MeshLambertMaterial()), distance));
    scene.add(lod);
    return finish(scene);
  },

  skinnedAndAnimated: () => {
    const scene = new THREE.Scene();
    const geometry = new THREE.CylinderGeometry(0.3, 0.3, 4, 6, 8);
    const position = geometry.attributes.position;
    const skinIndex = [];
    const skinWeight = [];
    for (let i = 0; i < position.count; i++) {
      const t = (position.getY(i) + 2) / 4 * 3;
      const bone = Math.min(2, Math.floor(t));
      skinIndex.push(bone, Math.min(3, bone + 1), 0, 0);
      skinWeight.push(1 - (t - bone), t - bone, 0, 0);
    }
    geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
    geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4));
    const bones = Array.from({ length: 4 }, (_, i) => { const bone = new THREE.Bone(); bone.name = `bone-${i}`; bone.position.y = i === 0 ? -2 : 4 / 3; return bone; });
    bones.forEach((bone, i) => { if (i) bones[i - 1].add(bone); });
    const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshStandardMaterial());
    mesh.name = 'tube';
    mesh.add(bones[0]);
    mesh.bind(new THREE.Skeleton(bones));
    const clip = new THREE.AnimationClip('sway', 2, [
      new THREE.QuaternionKeyframeTrack('bone-1.quaternion', [0, 1, 2], [0, 0, 0, 1, 0, 0, 0.2588190451, 0.9659258263, 0, 0, 0, 1]),
      new THREE.VectorKeyframeTrack('tube.position', [0, 2], [0, 0, 0, 0, 1, 0]),
    ]);
    mesh.animations.push(clip);
    scene.add(mesh);
    return finish(scene);
  },

  large: () => {
    const scene = new THREE.Scene();
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    const material = new THREE.MeshStandardMaterial();
    for (let i = 0; i < 1200; i++) {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set((i % 30) * 1.1, Math.floor(i / 30) * 1.1, Math.sqrt(i));
      mesh.rotation.y = i * 0.01;
      scene.add(mesh);
    }
    return finish(scene);
  },

  // Interleaved buffers, as glTF models often load: toJSON keys `interleavedBuffers` by their uuids, and each attribute
  // names its buffer by that uuid. A translation that renames the uuid but not the key breaks the load.
  interleaved: () => {
    const scene = new THREE.Scene();
    const data = new Float32Array(Array.from({ length: 3 * 8 * 6 }, (_, i) => Math.sin(i * 0.7)));
    const buffer = new THREE.InterleavedBuffer(data, 8);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.InterleavedBufferAttribute(buffer, 3, 0));
    geometry.setAttribute('normal', new THREE.InterleavedBufferAttribute(buffer, 3, 3));
    geometry.setAttribute('uv', new THREE.InterleavedBufferAttribute(buffer, 2, 6));
    scene.add(new THREE.Mesh(geometry, new THREE.MeshStandardMaterial()));
    return finish(scene);
  },
};
