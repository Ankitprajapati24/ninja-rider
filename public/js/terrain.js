import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { seeded, poisson, perlin } from './noise.js';
import { heightAt, WATER_Y } from './land.js';

const SIZE = 48, CELLS = 24, VIEW = 4;              // chunk width in metres, squares per side, chunks kept each way
const TREE_GAP = 6.5, TREE_FROM = 64, TREE_MAX = 40, TREE_RADIUS = 0.42;
const TUFT_CELL = 14, TUFTS = 330, TUFT_CLEAR = 1.2;
const BUILDS_PER_FRAME = 1, WATER_SEEN = 170;

const loader = new THREE.TextureLoader();
function texture(name) {
  const t = loader.load(`assets/${name}.webp`);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// Splat mapping: grass on gentle ground, rock on steep slopes and shores, snow on the heights.
function groundMaterial() {
  // a simple light model: the ground fills most of the screen, so this is where speed is won
  const material = new THREE.MeshLambertMaterial({ color: 0xa9bcc6 });
  const maps = { tGrass: { value: texture('grass') }, tRock: { value: texture('rock') }, tSnow: { value: texture('snow') } };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, maps);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLand; varying vec3 vLandNormal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLand = (modelMatrix * vec4(position, 1.0)).xyz; vLandNormal = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLand; varying vec3 vLandNormal; uniform sampler2D tGrass, tRock, tSnow;')
      .replace('#include <map_fragment>', `
        vec2 g = vLand.xz;
        // a second, larger copy hides the repeats
        vec3 grass = texture2D(tGrass, g * 0.13).rgb * (0.55 + 1.6 * texture2D(tGrass, g * 0.017).g) * vec3(1.25, 2.3, 1.2);
        float patches = texture2D(tRock, g * 0.021).r;
        float steep = 1.0 - normalize(vLandNormal).y;
        vec3 side = abs(vLandNormal.x) > abs(vLandNormal.z) ? texture2D(tRock, vLand.zy * 0.11).rgb : texture2D(tRock, vLand.xy * 0.11).rgb;
        vec3 rock = mix(texture2D(tRock, g * 0.11).rgb, side, smoothstep(0.25, 0.5, steep));
        float shore = 1.0 - smoothstep(${(WATER_Y + 0.1).toFixed(2)}, ${(WATER_Y + 0.75).toFixed(2)}, vLand.y + (patches - 0.4) * 0.6);
        float rockPart = max(smoothstep(0.10, 0.24, steep + (patches - 0.4) * 0.16), shore);
        float snowPart = smoothstep(14.0, 19.0, vLand.y + (patches - 0.4) * 9.0) * (1.0 - smoothstep(0.2, 0.42, steep));
        vec3 land = mix(mix(grass, rock * (1.0 - 0.45 * shore), rockPart), texture2D(tSnow, g * 0.1).rgb * 1.5, snowPart);
        diffuseColor.rgb *= land;`);
  };
  return material;
}

// Bends tall things in gusts that travel across the land. `bend` is GLSL giving how much a vertex moves.
const wind = { uTime: { value: 0 }, uRider: { value: new THREE.Vector3() } };
export function windy(material, bend, extra = '') {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, wind);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime; uniform vec3 uRider;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 root = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        float gust = sin(uTime * 1.3 + root.x * 0.09 + root.z * 0.06) * 0.5 + 0.5;
        float flutter = sin(uTime * 5.0 + root.x * 1.7 + root.z * 2.3);
        vec2 push = vec2(0.8, 0.35) * (0.25 + gust) + vec2(0.12, 0.2) * flutter;
        ${extra}
        transformed.xz += push * (${bend});`);
    // thin leaves are lit the same from both sides; without this their backs turn black
    if (!material.flatShading) shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);');
  };
  return material;
}

// Gives a cone the ragged, drooping edge of pine branches.
export function boughs(cone) {
  const pos = cone.attributes.position;
  let low = Infinity;
  for (let i = 0; i < pos.count; i++) low = Math.min(low, pos.getY(i));
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), turn = Math.round((Math.atan2(z, x) / Math.PI) * 9);
    const out = turn % 2 ? 1.16 : 0.8, drop = pos.getY(i) - low < 0.01 && turn % 2 ? 0.28 : 0;
    pos.setXYZ(i, x * out, pos.getY(i) - drop, z * out);
  }
  cone.computeVertexNormals();
  return cone;
}

function pineGeometry() {
  const paint = (geo, hex) => {
    const c = new THREE.Color(hex), n = geo.attributes.position.count, colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.toArray(colors, i * 3);
    geo.deleteAttribute('uv');
    return geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  };
  const parts = [paint(new THREE.CylinderGeometry(0.15, 0.32, 4.8, 8, 1, true).translate(0, 2.4, 0), 0x4a3526)];
  for (let j = 0; j < 3; j++) {
    const r = 1.5 - j * 0.33;
    parts.push(paint(boughs(new THREE.ConeGeometry(r, 2.6, 18, 1, true)).translate(0, 4.7 + j * 1.5, 0), [0x1f4229, 0x28522f, 0x336338][j]));
  }
  return mergeGeometries(parts);
}

// a bamboo clump: tall jointed stalks that arch over, with leaves near the top
const BAMBOO_RADIUS = 0.62;
function bambooGeometry() {
  const rand = seeded(12), parts = [];
  const paint = (shape, hex, k) => {
    const geo = shape.index ? shape.toNonIndexed() : shape;
    const c = new THREE.Color(hex).multiplyScalar(k), n = geo.attributes.position.count, colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.toArray(colors, i * 3);
    geo.deleteAttribute('uv');
    parts.push(geo.setAttribute('color', new THREE.BufferAttribute(colors, 3)));
  };
  for (let i = 0; i < 7; i++) {
    const a = i * 0.9, r = i ? 0.42 : 0, x = Math.cos(a) * r, z = Math.sin(a) * r, h = 7 + rand() * 3, k = 0.8 + rand() * 0.4;
    const arch = (geo) => {
      const p = geo.attributes.position;
      for (let v = 0; v < p.count; v++) {
        const u = p.getY(v) / h, out = u * u * 1.1;
        p.setX(v, p.getX(v) + Math.cos(a) * out);
        p.setZ(v, p.getZ(v) + Math.sin(a) * out);
      }
      geo.computeVertexNormals();
      return geo;
    };
    paint(arch(new THREE.CylinderGeometry(0.035, 0.06, h, 5, 6, true).translate(x, h / 2, z)), 0xa6c462, k);
    for (let j = 0; j < 7; j++) {
      const y = h * (0.52 + 0.48 * (j / 6)), b = rand() * 6.3, leaf = new THREE.ConeGeometry(0.26, 1.7, 3, 1, true);
      leaf.scale(1, 1, 0.16).rotateZ(1.9).translate(0.7, 0, 0).rotateY(b).translate(x, y, z);
      arch(leaf);
      const up = leaf.attributes.normal; // leaves take light from the sky on both sides
      for (let v = 0; v < up.count; v++) up.setXYZ(v, 0, 1, 0);
      paint(leaf, 0x7fae48, k * (0.8 + rand() * 0.4));
    }
  }
  return mergeGeometries(parts);
}

// a tuft: four curved blades, each a tapering strip
function tuftGeometry() {
  const pos = [], rand = seeded(5);
  for (let b = 0; b < 6; b++) {
    const a = rand() * 6.28, r = 0.04 + rand() * 0.3, x = Math.cos(a) * r, z = Math.sin(a) * r;
    const dx = Math.cos(a * 2.1) * 0.017, dz = Math.sin(a * 2.1) * 0.017, h = 0.2 + rand() * 0.2, lean = 0.07 + rand() * 0.09;
    const mx = x + Math.cos(a) * lean * 0.35, mz = z + Math.sin(a) * lean * 0.35;
    const base = [[x - dx, 0, z - dz], [x + dx, 0, z + dz]], mid = [[mx - dx * 0.7, h * 0.55, mz - dz * 0.7], [mx + dx * 0.7, h * 0.55, mz + dz * 0.7]];
    const tip = [x + Math.cos(a) * lean, h, z + Math.sin(a) * lean];
    pos.push(...base[0], ...base[1], ...mid[0], ...base[1], ...mid[1], ...mid[0], ...mid[0], ...mid[1], ...tip);
  }
  const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  // all blades take the light of the ground they stand on, which looks softer than flat facets
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  return geo;
}

// The endless ground. Chunks around the rider are kept; those left behind are reused for the land ahead,
// so memory stays the same however far you go. isFree(x, z, r) says where the hand-placed things leave room.
export function createTerrain(scene, isFree, phone) {
  const dummy = new THREE.Object3D(), color = new THREE.Color();
  const material = groundMaterial();
  const pine = pineGeometry(), pineMat = windy(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide }), 'position.y * position.y * 0.006');
  const bamboo = bambooGeometry(), bambooMat = windy(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), 'position.y * position.y * 0.009');
  const tuft = tuftGeometry();
  const tuftMat = windy(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), 'position.y * position.y * 1.5', `
        float gone = smoothstep(${phone ? '16.0, 26.0' : '26.0, 40.0'}, distance(root.xz, uRider.xz));
        transformed *= 1.0 - gone;
        // hooves part the grass
        vec2 off = root.xz - uRider.xz;
        push += normalize(off + 0.001) * 1.6 * (1.0 - smoothstep(0.3, 1.5, length(off)));`);

  const row = CELLS + 1, index = [];
  for (let j = 0; j < CELLS; j++) for (let i = 0; i < CELLS; i++) {
    const a = j * row + i;
    index.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
  }
  const step = SIZE / CELLS, heights = new Float32Array((row + 2) ** 2);

  function buildChunk(chunk, cx, cz) {
    Object.assign(chunk, { cx, cz, trees: [] });
    const x0 = cx * SIZE, z0 = cz * SIZE, wide = row + 2;
    let low = Infinity, high = -Infinity;
    for (let j = 0; j < wide; j++) for (let i = 0; i < wide; i++) {
      const h = heightAt(x0 + (i - 1) * step, z0 + (j - 1) * step);
      heights[j * wide + i] = h;
      low = Math.min(low, h);
      high = Math.max(high, h);
    }
    const pos = chunk.ground.geometry.attributes.position, nor = chunk.ground.geometry.attributes.normal;
    for (let j = 0, k = 0; j < row; j++) for (let i = 0; i < row; i++, k++) {
      const at = (j + 1) * wide + i + 1;
      pos.setXYZ(k, i * step, heights[at], j * step);
      const nx = heights[at - 1] - heights[at + 1], nz = heights[at - wide] - heights[at + wide], len = Math.hypot(nx, 2 * step, nz);
      nor.setXYZ(k, nx / len, (2 * step) / len, nz / len);
    }
    pos.needsUpdate = nor.needsUpdate = true;
    chunk.ground.position.set(x0, 0, z0);
    chunk.ground.geometry.boundingSphere.center.set(SIZE / 2, (low + high) / 2, SIZE / 2);
    chunk.ground.geometry.boundingSphere.radius = Math.hypot(SIZE * 0.71, (high - low) / 2);
    chunk.wet = low < WATER_Y;

    // --- trees: Poisson scatter, thinned into woods and clearings by Perlin noise
    const rand = seeded(cx * 73856093 ^ cz * 19349663);
    const counts = [0, 0], kinds = [chunk.pines, chunk.bamboo];
    for (const [px, pz] of poisson(rand, SIZE, TREE_GAP)) {
      const x = x0 + px, z = z0 + pz, k = 0.8 + rand() * 0.9, turn = rand() * 6;
      if (chunk.trees.length >= TREE_MAX || Math.hypot(x, z) < TREE_FROM || perlin(x / 60, z / 60) < 0.02) continue;
      const kind = perlin(x / 85 + 30, z / 85) > 0.08 ? 1 : 0; // bamboo grows in groves
      const y = heightAt(x, z);
      if (y < WATER_Y + 0.7 || y > 17 || !isFree(x, z, 1.5)) continue;
      dummy.position.set(x, y - 0.15, z);
      dummy.rotation.set(0, turn, 0);
      dummy.scale.set(k, k * (0.9 + rand() * 0.3), k);
      dummy.updateMatrix();
      kinds[kind].setMatrixAt(counts[kind]++, dummy.matrix);
      chunk.trees.push({ x, z, r: (kind ? BAMBOO_RADIUS : TREE_RADIUS) * k });
    }
    kinds.forEach((im, i) => {
      im.count = counts[i];
      im.visible = counts[i] > 0;
      im.instanceMatrix.needsUpdate = true;
      im.boundingSphere.center.set(x0 + SIZE / 2, (low + high) / 2 + 5, z0 + SIZE / 2);
      im.boundingSphere.radius = SIZE * 0.71 + (high - low) / 2 + 8;
    });
  }

  const chunks = new Map(), key = (cx, cz) => `${cx},${cz}`;
  const spare = Array.from({ length: (VIEW * 2 + 1) ** 2 }, () => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(row * row * 3), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(row * row * 3), 3));
    geo.setIndex(index);
    geo.boundingSphere = new THREE.Sphere();
    const ground = new THREE.Mesh(geo, material);
    ground.receiveShadow = true;
    const [pines, stalks] = [[pine, pineMat], [bamboo, bambooMat]].map(([shape, look]) => {
      const im = new THREE.InstancedMesh(shape, look, TREE_MAX);
      im.boundingSphere = new THREE.Sphere();
      im.layers.set(1);
      im.visible = false;
      return im;
    });
    ground.visible = false;
    scene.add(ground, pines, stalks);
    return { ground, pines, bamboo: stalks, trees: [], wet: false };
  });

  // Drops far chunks and builds missing ones, nearest first.
  function stream(x, z, limit) {
    const cx = Math.floor(x / SIZE), cz = Math.floor(z / SIZE);
    for (const [k, chunk] of chunks) {
      if (Math.max(Math.abs(chunk.cx - cx), Math.abs(chunk.cz - cz)) <= VIEW) continue;
      chunks.delete(k);
      chunk.ground.visible = chunk.pines.visible = chunk.bamboo.visible = false;
      spare.push(chunk);
    }
    for (let ring = 0, built = 0; ring <= VIEW; ring++) {
      for (let j = -ring; j <= ring; j++) for (let i = -ring; i <= ring; i++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== ring || chunks.has(key(cx + i, cz + j))) continue;
        const chunk = spare.pop();
        buildChunk(chunk, cx + i, cz + j);
        chunk.ground.visible = true;
        chunks.set(key(cx + i, cz + j), chunk);
        if (++built >= limit) return;
      }
    }
  }

  // --- grass: a small moving carpet of tufts around the rider
  const reach = phone ? 2 : 3, side = reach * 2 + 1;
  const carpet = Array.from({ length: side * side }, () => {
    const im = new THREE.InstancedMesh(tuft, tuftMat, phone ? TUFTS / 2 : TUFTS);
    im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(im.count * 3), 3);
    im.boundingSphere = new THREE.Sphere();
    im.receiveShadow = !phone;
    im.layers.set(1);
    scene.add(im);
    return { im, gx: NaN, gz: NaN };
  });
  let density = 1;
  const wrap = (v, n) => ((v % n) + n) % n;
  function layGrass(x, z, limit) {
    const gx0 = Math.floor(x / TUFT_CELL), gz0 = Math.floor(z / TUFT_CELL);
    let laid = 0;
    for (let gz = gz0 - reach; gz <= gz0 + reach; gz++) for (let gx = gx0 - reach; gx <= gx0 + reach; gx++) {
      const cell = carpet[wrap(gz, side) * side + wrap(gx, side)]; // each square of land has a fixed slot
      if (cell.gx === gx && cell.gz === gz) continue;
      Object.assign(cell, { gx, gz });
      const rand = seeded(gx * 83492791 ^ gz * 2971215), { im } = cell;
      const max = im.instanceMatrix.count * density;
      let n = 0;
      for (let i = 0; i < max; i++) {
        const px = (gx + rand()) * TUFT_CELL, pz = (gz + rand()) * TUFT_CELL, y = heightAt(px, pz);
        const s = 0.7 + rand() * 0.7 + perlin(px / 9, pz / 9) * 0.6, turn = rand() * 6.3, shade = rand();
        const steep = Math.abs(heightAt(px + 1, pz) - y) + Math.abs(heightAt(px, pz + 1) - y);
        if (y < WATER_Y + 0.6 || y > 14 || steep > 0.62 || !isFree(px, pz, TUFT_CLEAR - 1)) continue;
        dummy.position.set(px, y - 0.02, pz);
        dummy.rotation.set(0, turn, 0);
        dummy.scale.set(s, s, s);
        dummy.updateMatrix();
        im.setMatrixAt(n, dummy.matrix);
        im.setColorAt(n++, color.setHSL(0.23 + shade * 0.07, 0.5, 0.13 + shade * 0.1));
      }
      im.count = n;
      im.instanceMatrix.needsUpdate = im.instanceColor.needsUpdate = true;
      im.boundingSphere.center.set((gx + 0.5) * TUFT_CELL, heightAt((gx + 0.5) * TUFT_CELL, (gz + 0.5) * TUFT_CELL), (gz + 0.5) * TUFT_CELL);
      im.boundingSphere.radius = TUFT_CELL * 0.71 + 5;
      if (++laid >= limit) return;
    }
  }

  stream(0, 0, Infinity);

  return {
    // time in seconds; x, z: the rider
    update(time, x, z) {
      wind.uTime.value = time;
      wind.uRider.value.set(x, 0, z);
      stream(x, z, BUILDS_PER_FRAME);
      layGrass(x, z, side);
    },
    // half the grass, for slow devices
    thinGrass() {
      density = 0.5;
      for (const { im } of carpet) im.count = Math.floor(im.count / 2);
    },
    // after a jump back to the start, build everything at once instead of over many frames
    refill(x, z) { stream(x, z, Infinity); },
    // the trees that could touch a rider at this spot
    treesNear(x, z) {
      const cx = Math.floor(x / SIZE), cz = Math.floor(z / SIZE);
      // a tree just over the border of the next square counts too
      const px = x - cx * SIZE, pz = z - cz * SIZE, near = 4, found = [];
      for (let j = pz < near ? -1 : 0; j <= (pz > SIZE - near ? 1 : 0); j++) {
        for (let i = px < near ? -1 : 0; i <= (px > SIZE - near ? 1 : 0); i++) found.push(...(chunks.get(key(cx + i, cz + j))?.trees ?? []));
      }
      return found;
    },
    // is any water within the camera's view?
    waterInView(frustum, x, z) {
      for (const chunk of chunks.values()) {
        const near = Math.hypot((chunk.cx + 0.5) * SIZE - x, (chunk.cz + 0.5) * SIZE - z) < WATER_SEEN;
        if (chunk.wet && near && frustum.intersectsObject(chunk.ground)) return true;
      }
      return false;
    },
  };
}
