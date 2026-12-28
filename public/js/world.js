import * as THREE from 'three';
import { mat, mesh, compact } from './util.js';

const FOG = 0x13203a;
// same side as the moon in assets/night-sky.hdr, but higher so shadows stay short
const MOON_OFFSET = new THREE.Vector3(33, 36, 24);
const WORLD_RADIUS = 185;
const PETALS = 500, PETAL_BOX = 22;

// small seeded generator so the landscape is the same on every load
function seeded(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function grassTexture(rand) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#4c7437';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 5000; i++) {
    const l = 24 + rand() * 20, h = 85 + rand() * 30;
    g.fillStyle = `hsla(${h}, 38%, ${l}%, 0.5)`;
    g.fillRect(rand() * 256, rand() * 256, 1 + rand() * 2, 2 + rand() * 4);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(110, 110);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function petalTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.beginPath();
  g.ellipse(16, 16, 14, 8, 0.6, 0, Math.PI * 2);
  g.fill();
  return new THREE.CanvasTexture(c);
}

export function createWorld(scene) {
  const rand = seeded(7);
  const obstacles = [];
  const isFree = (x, z, r) => obstacles.every((o) => Math.hypot(o.x - x, o.z - z) >= o.r + r);

  scene.fog = new THREE.Fog(FOG, 30, 260);

  scene.add(new THREE.HemisphereLight(0x7f9be0, 0x2a3a30, 1.1));
  const moon = new THREE.DirectionalLight(0xa9c2ff, 1.7);
  moon.castShadow = true;
  moon.shadow.mapSize.set(2048, 2048);
  const sc = moon.shadow.camera;
  sc.left = sc.bottom = -26; sc.right = sc.top = 26; sc.near = 1; sc.far = 140;
  moon.shadow.bias = -0.0004;
  moon.shadow.normalBias = 0.03;
  scene.add(moon, moon.target);

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(800, 800), mat(0x7f93a8, 1, 0, { map: grassTexture(rand) }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  ground.layers.set(1);
  scene.add(ground);

  // --- torii gate and stone lanterns ahead of the start
  const vermilion = mat(0xc4231c, 0.18, 0.1, { envMapIntensity: 1.2 }), black = mat(0x17110f, 0.6), stone = mat(0x8b8b84, 0.95);
  const glow = mat(0xffd9a0, 0.6, 0, { emissive: 0xffa544, emissiveIntensity: 5 });
  const GATE_Z = 26;
  for (const s of [1, -1]) {
    mesh(new THREE.CylinderGeometry(0.2, 0.24, 5, 16), vermilion, scene, s * 2.6, 2.5, GATE_Z);
    mesh(new THREE.CylinderGeometry(0.3, 0.32, 0.4, 16), black, scene, s * 2.6, 0.2, GATE_Z);
    obstacles.push({ x: s * 2.6, z: GATE_Z, r: 0.35 });
    const lx = s * 3.6, lz = GATE_Z - 7;
    mesh(new THREE.CylinderGeometry(0.3, 0.36, 0.2, 6), stone, scene, lx, 0.1, lz);
    mesh(new THREE.CylinderGeometry(0.1, 0.13, 1.0, 8), stone, scene, lx, 0.7, lz);
    mesh(new THREE.BoxGeometry(0.34, 0.3, 0.34), glow, scene, lx, 1.35, lz).castShadow = false;
    mesh(new THREE.ConeGeometry(0.42, 0.3, 4), stone, scene, lx, 1.65, lz).rotation.y = Math.PI / 4;
    obstacles.push({ x: lx, z: lz, r: 0.4 });
  }
  mesh(new THREE.BoxGeometry(6.0, 0.26, 0.3), vermilion, scene, 0, 4.1, GATE_Z);
  mesh(new THREE.BoxGeometry(7.0, 0.3, 0.42), vermilion, scene, 0, 5.05, GATE_Z);
  mesh(new THREE.BoxGeometry(7.6, 0.16, 0.56), black, scene, 0, 5.28, GATE_Z);

  // --- scattered trees and rocks (instanced)
  const dummy = new THREE.Object3D();
  const inst = (geometry, material, count) => {
    const im = new THREE.InstancedMesh(geometry, material, count);
    im.castShadow = im.receiveShadow = true;
    im.layers.set(1); // layer 1 is left out of the wet road's reflection
    scene.add(im);
    return im;
  };
  const put = (im, i, x, y, z, sx, sy, sz, ry = 0) => {
    dummy.position.set(x, y, z);
    dummy.scale.set(sx, sy, sz);
    dummy.rotation.set(0, ry, 0);
    dummy.updateMatrix();
    im.setMatrixAt(i, dummy.matrix);
  };
  // picks free spots in a ring, keeping the start area and the gate avenue clear
  const scatter = (count, rMin, rMax, radius, place) => {
    let n = 0;
    for (let tries = 0; n < count && tries < count * 40; tries++) {
      const a = rand() * Math.PI * 2, d = rMin + (rMax - rMin) * Math.sqrt(rand());
      const x = Math.sin(a) * d, z = Math.cos(a) * d;
      if ((Math.abs(x) < 5 && z > 0 && z < 45) || !isFree(x, z, radius + 1.2)) continue;
      obstacles.push({ x, z, r: radius });
      place(n++, x, z);
    }
    return n;
  };

  const bark = mat(0x4a3526, 0.95), needles = mat(0x24492c, 0.9), blossom = mat(0xf3a9c0, 0.85);
  const SAKURA = 16, PINES = 110, ROCKS = 34;
  const sTrunks = inst(new THREE.CylinderGeometry(0.14, 0.24, 2.4, 8), bark, SAKURA);
  const sCrowns = inst(new THREE.IcosahedronGeometry(1, 2), blossom, SAKURA * 4);
  const sakuraPlaced = scatter(SAKURA, 20, 44, 0.3, (i, x, z) => {
    const k = 0.85 + rand() * 0.5;
    put(sTrunks, i, x, 1.2 * k, z, k, k, k);
    for (let j = 0; j < 4; j++) {
      const a = (j / 4) * Math.PI * 2 + rand(), r = j === 0 ? 0 : 0.95 * k, size = (1.05 + rand() * 0.5) * k;
      put(sCrowns, i * 4 + j, x + Math.sin(a) * r, (2.9 + rand() * 0.6) * k, z + Math.cos(a) * r, size, size * 0.8, size, a);
    }
  });
  const pTrunks = inst(new THREE.CylinderGeometry(0.16, 0.3, 2.6, 8), bark, PINES);
  const pTiers = inst(new THREE.ConeGeometry(1.5, 2.6, 9), needles, PINES * 3);
  const pinesPlaced = scatter(PINES, 46, 170, 0.4, (i, x, z) => {
    const k = 0.9 + rand() * 1.1;
    put(pTrunks, i, x, 1.3 * k, z, k, k, k);
    for (let j = 0; j < 3; j++) {
      const w = (1.25 - j * 0.3) * k;
      put(pTiers, i * 3 + j, x, (2.7 + j * 1.45) * k, z, w, k, w, rand() * 3);
    }
  });
  const rocks = inst(new THREE.DodecahedronGeometry(0.7, 0), mat(0x77756f, 0.95, 0, { flatShading: true }), ROCKS);
  rocks.count = scatter(ROCKS, 10, 120, 0.8, (i, x, z) => {
    const k = 0.5 + rand() * 0.8;
    put(rocks, i, x, 0.2 * k, z, k * (0.8 + rand() * 0.6), k * 0.7, k, rand() * 6);
  });
  // draw only the instances that found a free spot
  sTrunks.count = sakuraPlaced; sCrowns.count = sakuraPlaced * 4;
  pTrunks.count = pinesPlaced; pTiers.count = pinesPlaced * 3;

  // two hazy ridgelines on the horizon; unlit and unfogged so they read as flat silhouettes
  [{ color: 0x16233d, dist: 430, count: 22, height: 70 }, { color: 0x0d1629, dist: 370, count: 26, height: 42 }].forEach((ridge) => {
    const haze = new THREE.MeshBasicMaterial({ color: ridge.color, fog: false }), hills = new THREE.Group();
    for (let i = 0; i < ridge.count; i++) {
      const a = (i / ridge.count) * Math.PI * 2 + rand() * 0.2, h = ridge.height * (0.45 + rand() * 0.55);
      const hill = new THREE.Mesh(new THREE.ConeGeometry(h * (2.2 + rand() * 1.6), h, 24), haze);
      hill.position.set(Math.sin(a) * ridge.dist, h / 2 - 1, Math.cos(a) * ridge.dist);
      hills.add(hill);
    }
    compact(hills);
    for (const hill of hills.children) { hill.castShadow = false; hill.layers.set(1); }
    scene.add(hills);
  });

  // --- drifting cherry petals that wrap around the rider
  const petalPos = new Float32Array(PETALS * 3);
  for (let i = 0; i < PETALS * 3; i++) petalPos[i] = (rand() - 0.5) * 2 * PETAL_BOX;
  const petalGeo = new THREE.BufferGeometry();
  petalGeo.setAttribute('position', new THREE.BufferAttribute(petalPos, 3));
  const petals = new THREE.Points(petalGeo, new THREE.PointsMaterial({
    color: 0xff9fbd, size: 0.1, map: petalTexture(), transparent: true, opacity: 0.9, depthWrite: false }));
  petals.frustumCulled = false;
  petals.layers.set(1);
  scene.add(petals);
  const wrap = (v, c, half) => c + ((((v - c + half) % (2 * half)) + 2 * half) % (2 * half)) - half;

  function update(dt, t, center) {
    moon.position.copy(center).add(MOON_OFFSET);
    moon.target.position.copy(center);
    for (let i = 0; i < PETALS; i++) {
      const k = i * 3;
      petalPos[k] = wrap(petalPos[k] + Math.sin(t * 0.8 + i) * 0.5 * dt, center.x, PETAL_BOX);
      petalPos[k + 1] = wrap(petalPos[k + 1] - (0.35 + (i % 7) * 0.06) * dt, 7, 7);
      petalPos[k + 2] = wrap(petalPos[k + 2] + Math.cos(t * 0.6 + i * 1.3) * 0.4 * dt, center.z, PETAL_BOX);
    }
    petalGeo.attributes.position.needsUpdate = true;
  }

  // Pushes a rider out of anything solid and keeps them inside the field.
  function collide(rider, radius) {
    for (const o of obstacles) {
      if (o.soft) continue;
      const dx = rider.x - o.x, dz = rider.z - o.z;
      const d = Math.hypot(dx, dz), min = o.r + radius;
      if (d < min && d > 1e-4) {
        rider.x += (dx / d) * (min - d);
        rider.z += (dz / d) * (min - d);
      }
    }
    const far = Math.hypot(rider.x, rider.z);
    if (far > WORLD_RADIUS) {
      rider.x *= WORLD_RADIUS / far;
      rider.z *= WORLD_RADIUS / far;
    }
  }

  return { obstacles, isFree, collide, update };
}
