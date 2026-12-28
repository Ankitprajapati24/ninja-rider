import * as THREE from 'three';
import { mat, mesh, compact } from './util.js';
import { seeded, perlin } from './noise.js';
import { heightAt, WATER_Y } from './land.js';
import { createTerrain, boughs } from './terrain.js';

const FOG = 0x13203a;
// same side as the moon in assets/night-sky.hdr, but higher so shadows stay short
const MOON_OFFSET = new THREE.Vector3(33, 36, 24);
const SUN_OFFSET = new THREE.Vector3(-20, 24, 46), KEY_DISTANCE = 54;
const LEFT_FIELD = 80, HOME = { x: 0, z: 0 };
const NIGHT_LIGHT = new THREE.Color(0x7f9be0), SUNSET_LIGHT = new THREE.Color(0xffb27d), MOONLIGHT = new THREE.Color(0xa9c2ff);
const PETALS = 500, PETAL_BOX = 22;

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

// Turns a smooth ball into a clump of blossom: bumps pushed in and out, darker in the hollows.
function leafy(geometry, depth) {
  const pos = geometry.attributes.position, colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const bump = perlin(x * 2.6 + z * 1.3 + 7, y * 2.6 - z * 1.9) + 0.6 * perlin(x * 6 - y * 3, z * 6 + y * 2);
    const r = 1 + bump * depth, shade = 0.75 + bump * 0.55;
    pos.setXYZ(i, x * r, y * r, z * r);
    colors.set([shade, shade * 0.92, shade * 0.96], i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

export function createWorld(scene, phone) {
  const rand = seeded(7);
  const obstacles = [];
  const isFree = (x, z, r) => obstacles.every((o) => Math.hypot(o.x - x, o.z - z) >= o.r + r);

  scene.fog = new THREE.Fog(FOG, 25, 185);

  const skyLight = new THREE.HemisphereLight(0x7f9be0, 0x2a3a30, 1.1);
  scene.add(skyLight);
  const moon = new THREE.DirectionalLight(0xa9c2ff, 1.7);
  moon.castShadow = true;
  moon.shadow.mapSize.set(2048, 2048);
  const sc = moon.shadow.camera;
  sc.left = sc.bottom = -26; sc.right = sc.top = 26; sc.near = 1; sc.far = 140;
  moon.shadow.bias = -0.0004;
  moon.shadow.normalBias = 0.03;
  scene.add(moon, moon.target);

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
    const lamp = new THREE.PointLight(0xffa850, 14, 15);
    lamp.position.set(lx, 1.4, lz);
    scene.add(lamp);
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
    dummy.position.set(x, y + heightAt(x, z), z);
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
      const spot = { x, z, r: radius, drowned: heightAt(x, z) < WATER_Y + 0.5 };
      obstacles.push(spot);
      place(n++, x, z, spot.drowned ? 0 : 1);
    }
    return n;
  };

  const bark = mat(0x4a3526, 0.95), needles = mat(0x24492c, 0.9, 0, { flatShading: true }), blossom = mat(0xf3a9c0, 0.85, 0, { vertexColors: true, flatShading: true });
  const SAKURA = 16, PINES = 110, ROCKS = 34;
  const sTrunks = inst(new THREE.CylinderGeometry(0.14, 0.24, 2.4, 8), bark, SAKURA);
  const sCrowns = inst(leafy(new THREE.IcosahedronGeometry(1, 4), 0.42), blossom, SAKURA * 4);
  const sakuraPlaced = scatter(SAKURA, 20, 44, 0.3, (i, x, z, dry) => {
    const k = (0.85 + rand() * 0.5) * dry;
    put(sTrunks, i, x, 1.2 * k, z, k, k, k);
    for (let j = 0; j < 4; j++) {
      const a = (j / 4) * Math.PI * 2 + rand(), r = j === 0 ? 0 : 0.95 * k, size = (1.05 + rand() * 0.5) * k;
      put(sCrowns, i * 4 + j, x + Math.sin(a) * r, (2.9 + rand() * 0.6) * k, z + Math.cos(a) * r, size, size * 0.8, size, a);
    }
  });
  const pTrunks = inst(new THREE.CylinderGeometry(0.16, 0.3, 2.6, 8), bark, PINES);
  const pTiers = inst(boughs(new THREE.ConeGeometry(1.5, 2.6, 18, 3, true)), needles, PINES * 3);
  const pinesPlaced = scatter(PINES, 46, 170, 0.4, (i, x, z, dry) => {
    const k = (0.9 + rand() * 1.1) * dry;
    put(pTrunks, i, x, 1.3 * k, z, k, k, k);
    for (let j = 0; j < 3; j++) {
      const w = (1.25 - j * 0.3) * k;
      put(pTiers, i * 3 + j, x, (2.7 + j * 1.45) * k, z, w, k, w, rand() * 3);
    }
  });
  const rocks = inst(new THREE.DodecahedronGeometry(0.7, 0), mat(0x77756f, 0.95, 0, { flatShading: true }), ROCKS);
  rocks.count = scatter(ROCKS, 10, 120, 0.8, (i, x, z, dry) => {
    const k = (0.5 + rand() * 0.8) * dry;
    put(rocks, i, x, 0.2 * k, z, k * (0.8 + rand() * 0.6), k * 0.7, k, rand() * 6);
  });
  // draw only the instances that found a free spot
  sTrunks.count = sakuraPlaced; sCrowns.count = sakuraPlaced * 4;
  pTrunks.count = pinesPlaced; pTiers.count = pinesPlaced * 3;

  // spots now under the lake: nothing stands there. The rest of the scatter is unchanged.
  for (let i = obstacles.length - 1; i >= 0; i--) if (obstacles[i].drowned) obstacles.splice(i, 1);

  const still = [...obstacles];
  const terrain = createTerrain(scene, (x, z, r) => still.every((o) => Math.hypot(o.x - x, o.z - z) >= o.r + r), phone);

  // two hazy ridgelines on the horizon; unlit and unfogged so they read as flat silhouettes
  const ridges = new THREE.Group(), ridgeMats = [];
  scene.add(ridges);
  [{ color: 0x16233d, dist: 430, count: 22, height: 70 }, { color: 0x0d1629, dist: 370, count: 26, height: 42 }].forEach((ridge) => {
    const haze = new THREE.MeshBasicMaterial({ color: ridge.color, fog: false }), hills = new THREE.Group();
    ridgeMats.push(haze);
    for (let i = 0; i < ridge.count; i++) {
      const a = (i / ridge.count) * Math.PI * 2 + rand() * 0.2, h = ridge.height * (0.45 + rand() * 0.55);
      const hill = new THREE.Mesh(new THREE.ConeGeometry(h * (2.2 + rand() * 1.6), h, 24), haze);
      hill.position.set(Math.sin(a) * ridge.dist, h / 2 - 1, Math.cos(a) * ridge.dist);
      hills.add(hill);
    }
    compact(hills);
    for (const hill of hills.children) { hill.castShadow = false; hill.layers.set(1); }
    ridges.add(hills);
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

  // evening: 1 at sunset .. 0 at night
  function update(dt, t, center, evening) {
    skyLight.color.lerpColors(NIGHT_LIGHT, SUNSET_LIGHT, evening);
    skyLight.intensity = 1.5 + 0.6 * evening;
    moon.color.lerpColors(MOONLIGHT, SUNSET_LIGHT, evening);
    moon.intensity = 2.3 + 1.1 * evening;
    ridgeMats.forEach((m, i) => m.color.copy(scene.fog.color).multiplyScalar(i ? 0.5 : 0.75));
    terrain.update(t, center.x, center.z);
    ridges.position.set(center.x, 0, center.z);
    // one light plays both parts: it swings slowly from the low sun to the moon
    moon.position.lerpVectors(MOON_OFFSET, SUN_OFFSET, evening).setLength(KEY_DISTANCE).add(center);
    moon.target.position.copy(center);
    for (let i = 0; i < PETALS; i++) {
      const k = i * 3;
      petalPos[k] = wrap(petalPos[k] + Math.sin(t * 0.8 + i) * 0.5 * dt, center.x, PETAL_BOX);
      petalPos[k + 1] = wrap(petalPos[k + 1] - (0.35 + (i % 7) * 0.06) * dt, center.y + 7, 7);
      petalPos[k + 2] = wrap(petalPos[k + 2] + Math.cos(t * 0.6 + i * 1.3) * 0.4 * dt, center.z, PETAL_BOX);
    }
    petalGeo.attributes.position.needsUpdate = true;
  }

  // Pushes a rider out of anything solid.
  function collide(rider, radius) {
    for (const o of obstacles) if (!o.soft) push(rider, o, radius);
    for (const o of terrain.treesNear(rider.x, rider.z)) push(rider, o, radius);
  }
  function push(rider, o, radius) {
    const dx = rider.x - o.x, dz = rider.z - o.z;
    const d = Math.hypot(dx, dz), min = o.r + radius;
    if (d < min && d > 1e-4) {
      rider.x += (dx / d) * (min - d);
      rider.z += (dz / d) * (min - d);
    }
  }

  // How much of the line from `from` to `to` is clear of trunks and posts, 0..1, so the camera can move in.
  function clearView(from, to) {
    const dx = to.x - from.x, dz = to.z - from.z, len2 = dx * dx + dz * dz;
    let clear = 1;
    const check = (o) => {
      if (o.soft) return;
      const t = ((o.x - from.x) * dx + (o.z - from.z) * dz) / len2;
      if (t < 0.25 || t > 1.05) return;
      if (Math.hypot(from.x + dx * t - o.x, from.z + dz * t - o.z) < o.r + 0.3) clear = Math.min(clear, t - 0.08);
    };
    obstacles.forEach(check);
    terrain.treesNear(to.x, to.z).forEach(check);
    return clear;
  }

  // Targets and orbs appear in the fighting field, or around a rider who has left it.
  const fieldCentre = (rider) => (Math.hypot(rider.x, rider.z) > LEFT_FIELD ? rider : HOME);

  return { obstacles, isFree, collide, clearView, fieldCentre, terrain, update };
}
