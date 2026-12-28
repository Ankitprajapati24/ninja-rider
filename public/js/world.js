import * as THREE from 'three';
import { mat, mesh } from './util.js';
import { seeded, perlin } from './noise.js';
import { heightAt, WATER_Y } from './land.js';
import { createTerrain, boughs } from './terrain.js';

const KEY_DISTANCE = 54;
const LEFT_FIELD = 80, HOME = { x: 0, z: 0 };
const BODY = [1.15, 0.2, -0.75]; // where along the horse, from chest to rump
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

// A ring of mountains seen from inside: ridged Perlin noise makes sharp tops and deep valleys.
function rangeGeometry({ dist, height, seed }) {
  const around = 420, up = 7, pos = [], shade = [], index = [];
  for (let i = 0; i <= around; i++) {
    const a = (i / around) * Math.PI * 2, x = Math.sin(a), z = Math.cos(a);
    const ridge = (f) => 1 - Math.abs(perlin(x * f + seed, z * f - seed)) * 2;
    const top = height * (0.16 + 0.62 * Math.max(0, ridge(3.1)) ** 2.2 + 0.2 * ridge(9) ** 2 + 0.07 * perlin(x * 40, z * 40 + seed));
    for (let j = 0; j <= up; j++) {
      const u = j / up, rough = perlin(x * 26 + j * 1.7, z * 26 + seed);
      const d = dist * (1 + (1 - u) * -0.12 + rough * 0.035);
      pos.push(x * d, -14 + (top + 14) * u, z * d);
      shade.push(0.8 + rough * 0.75);
    }
  }
  for (let i = 0; i < around; i++) for (let j = 0; j < up; j++) {
    const a = i * (up + 1) + j, b = a + up + 1;
    index.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('shade', new THREE.Float32BufferAttribute(shade, 1));
  geometry.setIndex(index);
  return geometry;
}

export function createWorld(scene, phone) {
  const rand = seeded(7);
  const obstacles = [];
  const isFree = (x, z, r) => obstacles.every((o) => Math.hypot(o.x - x, o.z - z) >= o.r + r);

  scene.fog = new THREE.Fog(0xb4cbe0, 30, 190);

  const skyLight = new THREE.HemisphereLight(0x7f9be0, 0x2a3a30, 1.1);
  scene.add(skyLight);
  const key = new THREE.DirectionalLight(0xa9c2ff, 1.7);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  const sc = key.shadow.camera;
  sc.left = sc.bottom = -26; sc.right = sc.top = 26; sc.near = 1; sc.far = 140;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.03;
  scene.add(key, key.target);

  // --- torii gate and stone lanterns ahead of the start
  const vermilion = mat(0xc4231c, 0.18, 0.1, { envMapIntensity: 1.2 }), black = mat(0x17110f, 0.6), stone = mat(0x8b8b84, 0.95);
  const GATE_Z = 26;
  for (const s of [1, -1]) {
    mesh(new THREE.CylinderGeometry(0.2, 0.24, 5, 16), vermilion, scene, s * 2.6, 2.5, GATE_Z);
    mesh(new THREE.CylinderGeometry(0.3, 0.32, 0.4, 16), black, scene, s * 2.6, 0.2, GATE_Z);
    obstacles.push({ x: s * 2.6, z: GATE_Z, r: 0.35 });
    const lx = s * 3.6, lz = GATE_Z - 7;
    mesh(new THREE.CylinderGeometry(0.3, 0.36, 0.2, 6), stone, scene, lx, 0.1, lz);
    mesh(new THREE.CylinderGeometry(0.1, 0.13, 1.0, 8), stone, scene, lx, 0.7, lz);
    mesh(new THREE.BoxGeometry(0.3, 0.3, 0.3), stone, scene, lx, 1.35, lz);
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
      spot.solid = place(n++, x, z, spot.drowned ? 0 : 1);
    }
    return n;
  };

  const bark = mat(0x4a3526, 0.95), needles = mat(0x24492c, 0.9, 0, { flatShading: true }), blossom = mat(0xf3a9c0, 0.85, 0, { vertexColors: true, flatShading: true });
  const SAKURA = 16, PINES = 110, ROCKS = 34;
  const sTrunks = inst(new THREE.CylinderGeometry(0.16, 0.3, 4.2, 10), bark, SAKURA);
  const sCrowns = inst(leafy(new THREE.IcosahedronGeometry(1, 4), 0.42), blossom, SAKURA * 4);
  const sakuraPlaced = scatter(SAKURA, 20, 44, 0.3, (i, x, z, dry) => {
    const k = (0.85 + rand() * 0.5) * dry;
    put(sTrunks, i, x, 2.1 * k, z, k, k, k);
    for (let j = 0; j < 4; j++) {
      const a = (j / 4) * Math.PI * 2 + rand(), r = j === 0 ? 0 : 0.95 * k, size = (1.05 + rand() * 0.5) * k;
      put(sCrowns, i * 4 + j, x + Math.sin(a) * r, (4.7 + rand() * 0.6) * k, z + Math.cos(a) * r, size, size * 0.8, size, a);
    }
    return 0.32 * k;
  });
  const pTrunks = inst(new THREE.CylinderGeometry(0.16, 0.34, 4, 10), bark, PINES);
  const pTiers = inst(boughs(new THREE.ConeGeometry(1.5, 2.6, 18, 3, true)), needles, PINES * 3);
  const pinesPlaced = scatter(PINES, 46, 170, 0.4, (i, x, z, dry) => {
    const k = (0.9 + rand() * 1.1) * dry;
    put(pTrunks, i, x, 2 * k, z, k, k, k);
    for (let j = 0; j < 3; j++) {
      const w = (1.25 - j * 0.3) * k;
      put(pTiers, i * 3 + j, x, (3.9 + j * 1.45) * k, z, w, k, w, rand() * 3);
    }
    return 0.36 * k;
  });
  const rocks = inst(new THREE.DodecahedronGeometry(0.7, 0), mat(0x77756f, 0.95, 0, { flatShading: true }), ROCKS);
  rocks.count = scatter(ROCKS, 10, 120, 0.8, (i, x, z, dry) => {
    const k = (0.5 + rand() * 0.8) * dry;
    put(rocks, i, x, 0.2 * k, z, k * (0.8 + rand() * 0.6), k * 0.7, k, rand() * 6);
    return 0.85 * k;
  });
  // draw only the instances that found a free spot
  sTrunks.count = sakuraPlaced; sCrowns.count = sakuraPlaced * 4;
  pTrunks.count = pinesPlaced; pTiers.count = pinesPlaced * 3;

  // spots now under the lake: nothing stands there. The rest of the scatter is unchanged.
  for (let i = obstacles.length - 1; i >= 0; i--) if (obstacles[i].drowned) obstacles.splice(i, 1);

  // now that everything has its place, each thing is exactly as solid as it looks
  for (const o of obstacles) if (o.solid) o.r = o.solid;

  const still = [...obstacles];
  const terrain = createTerrain(scene, (x, z, r) => still.every((o) => Math.hypot(o.x - x, o.z - z) >= o.r + r), phone);

  // --- far mountains: three ranges of steep peaks, each paler than the one before, with mist at their feet
  const ranges = new THREE.Group();
  scene.add(ranges);
  const mist = { uFog: { value: scene.fog.color }, uRock: { value: new THREE.Color() } };
  [{ dist: 330, height: 78, depth: 0.55, seed: 3 }, { dist: 460, height: 135, depth: 0.36, seed: 11 }, { dist: 620, height: 210, depth: 0.2, seed: 29 }].forEach((range) => {
    ranges.add(new THREE.Mesh(rangeGeometry(range), new THREE.ShaderMaterial({
      side: THREE.DoubleSide, uniforms: { ...mist, uDepth: { value: range.depth }, uTop: { value: range.height } },
      vertexShader: `attribute float shade; varying float vY; varying float vShade;
        void main() { vY = position.y; vShade = shade; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform vec3 uFog, uRock; uniform float uDepth, uTop; varying float vY; varying float vShade;
        void main() {
          float clear = smoothstep(0.04, 0.55, vY / uTop) * uDepth;
          gl_FragColor = vec4(mix(uFog, uRock * vShade, clear), 1.0);
        }`,
    })));
  });
  ranges.children.forEach((m) => m.layers.enable(1));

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

  const keyFrom = new THREE.Vector3();
  // time: one of TIMES
  function setTime(time) {
    skyLight.color.set(time.sky);
    skyLight.groundColor.set(time.ground);
    skyLight.intensity = time.fill;
    key.color.set(time.key);
    key.intensity = time.keyPower;
    keyFrom.set(...time.keyFrom).setLength(KEY_DISTANCE);
    mist.uRock.value.set(time.fog).multiplyScalar(0.34);
  }

  function update(dt, t, center) {
    terrain.update(t, center.x, center.z);
    ranges.position.set(center.x, 0, center.z);
    key.position.copy(center).add(keyFrom);
    key.target.position.copy(center);
    for (let i = 0; i < PETALS; i++) {
      const k = i * 3;
      petalPos[k] = wrap(petalPos[k] + Math.sin(t * 0.8 + i) * 0.5 * dt, center.x, PETAL_BOX);
      petalPos[k + 1] = wrap(petalPos[k + 1] - (0.35 + (i % 7) * 0.06) * dt, center.y + 7, 7);
      petalPos[k + 2] = wrap(petalPos[k + 2] + Math.cos(t * 0.6 + i * 1.3) * 0.4 * dt, center.z, PETAL_BOX);
    }
    petalGeo.attributes.position.needsUpdate = true;
  }

  // Keeps a horse out of everything solid. The horse is long, so its chest, belly and rump are each checked.
  // Returns how squarely it ran into something: 0 not at all .. 1 head on.
  function collide(rider, radius) {
    const sin = Math.sin(rider.yaw), cos = Math.cos(rider.yaw);
    let bump = 0;
    for (const along of BODY) {
      const spot = { x: rider.x + sin * along, z: rider.z + cos * along }, fromX = spot.x, fromZ = spot.z;
      for (const o of obstacles) if (!o.soft) push(spot, o, radius);
      for (const o of terrain.treesNear(spot.x, spot.z)) push(spot, o, radius);
      const dx = spot.x - fromX, dz = spot.z - fromZ, moved = Math.hypot(dx, dz);
      if (moved < 1e-6) continue;
      rider.x += dx;
      rider.z += dz;
      if (along >= 0) bump = Math.max(bump, -(dx * sin + dz * cos) / moved);
    }
    return bump;
  }

  // Is there something solid at this point, up to a trunk's height? Used by thrown stars.
  const blocked = (x, z, room = 0) => obstacles.some((o) => o.solid && Math.hypot(o.x - x, o.z - z) < o.r + room)
    || terrain.treesNear(x, z).some((o) => Math.hypot(o.x - x, o.z - z) < o.r + room);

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

  return { obstacles, isFree, collide, blocked, setTime, clearView, fieldCentre, terrain, update };
}
