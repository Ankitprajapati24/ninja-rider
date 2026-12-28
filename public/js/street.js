import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { mat, mesh, pivot, loft, compact, ellipsoid } from './util.js';

const ROAD_WIDTH = 8.4, ROAD_FROM = -16, ROAD_TO = 56;
const ROAD_LENGTH = ROAD_TO - ROAD_FROM, ROAD_MID = (ROAD_TO + ROAD_FROM) / 2;
const STALL_X = 6.4, HOUSE_X = 11.4, STALL_GAP = 6.5;
const BEAM_LENGTH = 11, RAIN = 900, RAIN_BOX = 18;
const SIGNS = [['DOJO', '#ff3b6b'], ['CHAI', '#ffb03a'], ['祭', '#ff4a3a'], ['NINJA', '#39e0ff'], ['忍', '#b45cff'], ['RAMEN', '#5dff9b']];
const CLOTHS = [0xc4231c, 0x1c6fb8, 0xe0a020, 0x2f9a5a, 0x9a3bb8];
const SHIRTS = [0xd94f3a, 0x3a7bd9, 0xe6c14a, 0xf0ece0, 0x4ca46a, 0xc65fa8, 0x5a5f73];
const SKINS = [0xe0b08a, 0xb5794e, 0x8a5a3a, 0xd7a47c];

const loader = new THREE.TextureLoader();
function surface(name, repeatX, repeatY) {
  const load = (kind) => {
    const t = loader.load(`assets/${name}-${kind}.webp`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeatX, repeatY);
    t.anisotropy = 8;
    return t;
  };
  const map = load('color');
  map.colorSpace = THREE.SRGBColorSpace;
  return { map, normalMap: load('normal'), roughnessMap: load('rough') };
}

function signTexture(text, color) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const g = c.getContext('2d');
  g.strokeStyle = g.fillStyle = color;
  g.shadowColor = color;
  g.shadowBlur = 14;
  g.lineWidth = 5;
  g.strokeRect(10, 10, 236, 76);
  g.font = '700 54px "Zen Antique", system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 128, 52, 210);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Adds the mirrored scene on top of the road, strongest in the puddles and at low angles.
const WET_SHADER = {
  uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, tBumps: { value: null }, uTime: { value: 0 } },
  vertexShader: `uniform mat4 textureMatrix; varying vec4 vMirror; varying vec3 vWorld;
    void main() {
      vMirror = textureMatrix * vec4(position, 1.0);
      vec4 world = modelMatrix * vec4(position, 1.0);
      vWorld = world.xyz;
      gl_Position = projectionMatrix * viewMatrix * world;
    }`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform sampler2D tBumps; uniform float uTime;
    varying vec4 vMirror; varying vec3 vWorld;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
    }
    void main() {
      float puddle = smoothstep(0.42, 0.62, noise(vWorld.xz * 0.45) * 0.7 + noise(vWorld.xz * 1.7) * 0.3);
      vec2 bump = texture2D(tBumps, vWorld.xz * 0.24).xy - 0.5;
      float drop = sin(uTime * 9.0 + noise(vWorld.xz * 7.0) * 40.0) * 0.004;
      vec2 uv = vMirror.xy / vMirror.w + bump * mix(0.075, 0.012, puddle) + drop * puddle;
      // rain-smeared: a few taps stretched along the view
      vec3 c = vec3(0.0);
      for (int i = 0; i < 4; i++) c += texture2D(tDiffuse, uv + vec2(0.0, (float(i) - 1.5) * mix(0.014, 0.003, puddle))).rgb;
      vec3 view = normalize(cameraPosition - vWorld);
      float fresnel = pow(1.0 - max(view.y, 0.0), 2.5);
      float edge = smoothstep(${(ROAD_WIDTH / 2).toFixed(2)}, ${(ROAD_WIDTH / 2 - 0.9).toFixed(2)}, abs(vWorld.x));
      gl_FragColor = vec4(min(c * 0.25, vec3(4.0)) * mix(0.22, 0.85, puddle) * mix(0.3, 1.0, fresnel) * edge, 1.0);
    }`,
};

const BEAM_SHADER = {
  uniforms: { uTime: { value: 0 } },
  vertexShader: `varying vec3 vLocal; varying vec3 vNormalV; varying vec3 vView;
    void main() {
      vLocal = position;
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vNormalV = normalize(normalMatrix * normal); vView = normalize(-mv.xyz);
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: `uniform float uTime; varying vec3 vLocal; varying vec3 vNormalV; varying vec3 vView;
    void main() {
      float along = clamp(vLocal.z / ${BEAM_LENGTH.toFixed(1)}, 0.0, 1.0);
      float soft = pow(abs(dot(normalize(vNormalV), normalize(vView))), 1.8);
      float fog = 0.8 + 0.2 * sin(vLocal.z * 2.1 - uTime * 1.4) * sin(vLocal.x * 3.0 + uTime);
      gl_FragColor = vec4(vec3(1.0, 0.82, 0.55) * pow(1.0 - along, 2.2) * soft * fog * 0.30, 1.0);
    }`,
};

// The festival street laid along the avenue through the torii gate, and the rain over the whole field.
// It is built after the trees and only in free spots, so nothing that was there before moves.
export function createStreet(scene, { obstacles, isFree }) {
  const dummy = new THREE.Object3D(), color = new THREE.Color();
  // `mirrored` things show in the wet road; leaving small ones out keeps the second drawing cheap
  const instanced = (geometry, material, transforms, { shadow = false, mirrored = false } = {}) => {
    const im = new THREE.InstancedMesh(geometry, material, transforms.length);
    transforms.forEach((t, i) => {
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(t.rx ?? 0, t.ry ?? 0, 0);
      dummy.scale.set(t.sx ?? t.s ?? 1, t.sy ?? t.s ?? 1, t.sz ?? t.s ?? 1);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
      if (t.color !== undefined) im.setColorAt(i, color.set(t.color).multiplyScalar(t.glow ?? 1));
    });
    im.castShadow = shadow;
    im.receiveShadow = true;
    if (!mirrored) im.layers.set(1);
    scene.add(im);
    return im;
  };

  // --- road
  const roadTex = surface('road', ROAD_WIDTH / 4.2, ROAD_LENGTH / 4.2);
  const road = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_WIDTH, ROAD_LENGTH), mat(0x8d94a3, 0.8, 0, { ...roadTex, envMapIntensity: 0.7 }));
  road.rotation.x = -Math.PI / 2;
  road.position.set(0, 0.012, ROAD_MID);
  road.receiveShadow = true;
  road.layers.set(1);
  scene.add(road);
  const wet = new Reflector(new THREE.PlaneGeometry(ROAD_WIDTH, ROAD_LENGTH), {
    textureWidth: 512, textureHeight: 512, clipBias: 0.003, multisample: 0, shader: WET_SHADER });
  wet.material.uniforms.tBumps.value = roadTex.normalMap;
  Object.assign(wet.material, { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  // the mirrored picture is redrawn every other frame; nobody can tell, and it halves the cost
  const mirror = wet.onBeforeRender;
  let mirrorFrame = 0;
  wet.onBeforeRender = function (...args) { if (mirrorFrame++ % 2 === 0) mirror.apply(this, args); };
  wet.rotation.x = -Math.PI / 2;
  wet.position.set(0, 0.022, ROAD_MID);
  wet.layers.set(1);
  scene.add(wet);
  const kerbs = [];
  for (const s of [1, -1]) kerbs.push({ x: s * (ROAD_WIDTH / 2 + 0.12), y: 0.05, z: ROAD_MID });
  instanced(new THREE.BoxGeometry(0.24, 0.12, ROAD_LENGTH), mat(0x5b5f68, 0.9), kerbs);

  // --- choose the plots
  const stalls = [], houses = [];
  for (const s of [1, -1]) {
    for (let z = -11; z <= 50; z += STALL_GAP) {
      if (Math.abs(z - 26) < 2.4 || Math.abs(z - 19) < 1.6) continue; // the gate and its lanterns
      if (isFree(s * STALL_X, z, 1.5)) stalls.push({ x: s * STALL_X, z, s });
      if (isFree(s * HOUSE_X, z, 2.9)) houses.push({ x: s * HOUSE_X, z, s });
    }
  }
  for (const p of stalls) obstacles.push({ x: p.x, z: p.z, r: 1.35 });
  for (const p of houses) obstacles.push({ x: p.x, z: p.z, r: 2.75 });
  const each = (plots, make) => plots.flatMap((p, i) => make(p, i));

  // --- stalls: counter, posts, curved canopy, goods, paper lanterns
  const arch = [0, 1].map((k) => ({ z: k ? 1.35 : -1.35, rx: 1.25, ry: 0.62 }));
  const canopy = loft(arch, 32, 0, Math.PI);
  const wood = mat(0x5a3c26, 0.75), chrome = mat(0xdfe6ee, 0.14, 1, { envMapIntensity: 1.5 });
  instanced(new THREE.BoxGeometry(0.8, 0.9, 2.3), wood, each(stalls, (p) => [{ x: p.x - p.s * 0.45, y: 0.45, z: p.z }]));
  instanced(new THREE.BoxGeometry(0.9, 0.05, 2.4), mat(0x4a1512, 0.25, 0.1), each(stalls, (p) => [{ x: p.x - p.s * 0.45, y: 0.92, z: p.z }]));
  instanced(new THREE.CylinderGeometry(0.04, 0.04, 2.25, 12), wood,
    each(stalls, (p) => [1, -1].flatMap((a) => [1, -1].map((b) => ({ x: p.x + a * 1.15, y: 1.12, z: p.z + b * 1.25 })))));
  instanced(canopy, mat(0xffffff, 0.7, 0, { side: THREE.DoubleSide }),
    each(stalls, (p, i) => [{ x: p.x, y: 2.2, z: p.z, color: CLOTHS[i % CLOTHS.length] }]), { shadow: true, mirrored: true });
  instanced(new THREE.SphereGeometry(0.1, 10, 7), mat(0xffffff, 0.35), each(stalls, (p, i) =>
    Array.from({ length: 12 }, (_, k) => ({ x: p.x - p.s * (0.3 + (k % 2) * 0.26), y: 1.03, z: p.z - 0.95 + Math.floor(k / 2) * 0.36,
      color: [0xff7a1f, 0xd8261c, 0xf2c62e, 0x7ab83a][(i + Math.floor(k / 4)) % 4] }))));
  const glow = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  instanced(new THREE.SphereGeometry(0.15, 14, 10), glow, each(stalls, (p, i) =>
    [1, -1].map((b) => ({ x: p.x - p.s * 1.12, y: 2.02, z: p.z + b * 0.9, sy: 1.25, color: i % 2 ? 0xff5a2a : 0xffb050, glow: 1.9 }))), { mirrored: true });

  // --- old painted shop-houses with lit windows
  const wallTex = surface('wall', 2, 1.4);
  instanced(new THREE.BoxGeometry(4.4, 3.8, 5.2), mat(0xffffff, 0.95, 0, wallTex), each(houses, (p, i) =>
    [{ x: p.x, y: 1.9, z: p.z, color: [0xffffff, 0x9fc4d8, 0xe8c98f, 0xb9d8a8][i % 4] }]), { shadow: true, mirrored: true });
  const roof = new THREE.CylinderGeometry(0.4, 3.6, 1.3, 4, 1);
  roof.rotateY(Math.PI / 4);
  instanced(roof, mat(0x23262f, 0.45), each(houses, (p) => [{ x: p.x, y: 4.4, z: p.z, sz: 1.12 }]), { shadow: true });
  instanced(new THREE.BoxGeometry(0.06, 0.95, 0.8), glow, each(houses, (p, i) =>
    [-1.6, 0, 1.6].filter((_, k) => (i + k) % 4 !== 3).map((dz, k) => ({ x: p.x - p.s * 2.2, y: 2.75, z: p.z + dz,
      color: (i + k) % 3 ? 0xffb566 : 0xff8f4a, glow: 1.15 }))), { mirrored: true });
  instanced(new THREE.BoxGeometry(0.1, 0.07, 0.95), wood, each(houses, () => [-1.6, 0, 1.6]).map((dz, i) => {
    const p = houses[Math.floor(i / 3)];
    return { x: p.x - p.s * 2.22, y: 2.24, z: p.z + dz };
  }));

  // --- neon signs
  const signGeo = new THREE.PlaneGeometry(2.3, 0.86);
  houses.forEach((p, i) => {
    const [text, tint] = SIGNS[i % SIGNS.length];
    const sign = new THREE.Mesh(signGeo, new THREE.MeshBasicMaterial({ map: signTexture(text, tint), color: new THREE.Color(2.6, 2.6, 2.6),
      transparent: true, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }));
    sign.position.set(p.x - p.s * 2.28, 3.62, p.z);
    sign.rotation.y = -p.s * Math.PI / 2;
    scene.add(sign);
  });
  // only two real lights: each one costs time on every surface in the scene
  for (const [x, z, tint] of [[4.6, 7, 0xff5a7a], [-4.6, 20, 0x45b8ff]]) {
    const light = new THREE.PointLight(tint, 18, 18);
    light.position.set(x, 3.2, z);
    scene.add(light);
  }

  // --- string lights sagging across the road
  const bulbs = [], wire = [];
  const tints = [0xffc36b, 0xff5a4a, 0x6bd6ff, 0x9dff8a, 0xff7ad0];
  for (let z = -8; z <= 50; z += 5) {
    if (Math.abs(z - 26) < 2) continue;
    let last = null;
    for (let i = 0; i <= 18; i++) {
      const u = i / 18, x = (u - 0.5) * 2 * STALL_X, y = 4.6 - 1.1 * (1 - (2 * u - 1) ** 2);
      if (last) wire.push(last[0], last[1], z, x, y, z);
      if (i % 2) bulbs.push({ x, y: y - 0.08, z, color: tints[(i + bulbs.length) % tints.length], glow: 2.4 });
      last = [x, y];
    }
  }
  const poles = [];
  for (let z = -8; z <= 50; z += 5) if (Math.abs(z - 26) >= 2) for (const s of [1, -1]) poles.push({ x: s * STALL_X, y: 2.3, z });
  instanced(new THREE.CylinderGeometry(0.035, 0.05, 4.6, 10), mat(0x2a2d36, 0.4, 0.8), poles);
  instanced(new THREE.SphereGeometry(0.065, 10, 8), glow, bulbs, { mirrored: true });
  const wireGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(wire, 3));
  scene.add(new THREE.LineSegments(wireGeo, new THREE.LineBasicMaterial({ color: 0x15171d })));

  // --- people: keepers behind the counters and visitors beside the stalls
  const people = each(stalls, (p, i) => [
    { x: p.x + p.s * 0.55, z: p.z - 0.2, ry: -p.s * Math.PI / 2, n: i * 3 },
    { x: p.x - p.s * 0.1, z: p.z + 1.75, ry: p.s * 2.4, n: i * 3 + 1 },
    ...(i % 2 ? [{ x: p.x + p.s * 0.5, z: p.z + 2.05, ry: -p.s * 1.2, n: i * 3 + 2 }] : []),
  ]);
  const crowdParts = [
    [new THREE.CapsuleGeometry(0.2, 0.5, 4, 14), 1.12, (n) => SHIRTS[n % SHIRTS.length], [1, 1, 0.72]],
    [new THREE.CylinderGeometry(0.16, 0.19, 0.8, 16), 0.4, (n) => [0x2b3044, 0x4a3a2c, 0x1d1f26][n % 3], [1, 1, 0.8]],
    [new THREE.SphereGeometry(0.135, 14, 12), 1.68, (n) => SKINS[n % SKINS.length], [0.92, 1.12, 1]],
    [new THREE.SphereGeometry(0.146, 14, 8, 0, Math.PI * 2, 0, 1.7), 1.71, (n) => [0x14100e, 0x2a1a12, 0xb3261e][n % 3], [0.95, 1.08, 1.03]],
  ].map(([geometry, y, tint, scale]) => ({ y, scale, im: instanced(geometry, mat(0xffffff, 0.75),
    people.map((p) => ({ ...p, y, sx: scale[0], sy: scale[1], sz: scale[2], color: tint(p.n) }))) }));
  // people sway and turn a little, as if chatting
  function moveCrowd(t) {
    for (const { im, y, scale } of crowdParts) {
      people.forEach((p, i) => {
        const beat = t * (1.6 + (p.n % 5) * 0.22) + p.n;
        dummy.position.set(p.x + Math.sin(beat * 0.5) * 0.03 * y, y + Math.abs(Math.sin(beat)) * 0.025, p.z);
        dummy.rotation.set(0, p.ry + Math.sin(beat * 0.37) * 0.35, Math.sin(beat * 0.5) * 0.03);
        dummy.scale.set(...scale);
        dummy.updateMatrix();
        im.setMatrixAt(i, dummy.matrix);
      });
      im.instanceMatrix.needsUpdate = true;
    }
  }

  // --- a chai cart: rounded body, curved canopy, spoked wheels, chrome bumper
  const CART_X = -5.4, CART_Z = 5.9;
  if (isFree(CART_X, CART_Z, 1)) {
    const cart = pivot(scene, CART_X, 0, CART_Z);
    cart.rotation.y = 0.25;
    const paint = mat(0x0c7a86, 0.16, 0.25, { envMapIntensity: 1.4 }), tyre = mat(0x111215, 0.85), trim = mat(0xf2b22c, 0.3, 0.4);
    const body = [[-0.95, 0.1], [-0.9, 0.42], [-0.7, 0.55], [0, 0.6], [0.7, 0.55], [0.9, 0.42], [0.95, 0.1]].map(([z, r]) => ({ z, y: 0.92, rx: r, ry: r * 0.72 }));
    mesh(loft(body, 40), paint, cart);
    mesh(loft([{ z: -1.05, y: 2.0, rx: 0.78, ry: 0.42 }, { z: 1.05, y: 2.0, rx: 0.78, ry: 0.42 }], 36, 0, Math.PI), trim, cart).material.side = THREE.DoubleSide;
    for (const a of [1, -1]) {
      for (const b of [1, -1]) mesh(new THREE.CylinderGeometry(0.025, 0.025, 1, 14), chrome, cart, a * 0.7, 1.55, b * 0.9);
      const wheel = pivot(cart, a * 0.68, 0.46, 0);
      wheel.rotation.y = Math.PI / 2;
      mesh(new THREE.TorusGeometry(0.42, 0.045, 16, 48), tyre, wheel);
      mesh(new THREE.TorusGeometry(0.37, 0.016, 10, 48), chrome, wheel);
      mesh(new THREE.SphereGeometry(0.06, 20, 14), chrome, wheel);
      for (let i = 0; i < 6; i++) mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.76, 8), chrome, wheel).rotation.z = (i / 6) * Math.PI;
    }
    const bumper = mesh(new THREE.CapsuleGeometry(0.045, 1.0, 8, 18), chrome, cart, 0, 0.72, 1.02);
    bumper.rotation.z = Math.PI / 2;
    ellipsoid(cart, 0.16, 0.2, 0.16, chrome, 0.1, 1.5, 0.2);
    compact(cart);
    obstacles.push({ x: CART_X, z: CART_Z, r: 1 });
  }

  // --- rain, wrapped around the camera entirely on the GPU
  const drops = new Float32Array(RAIN * 6), ends = new Float32Array(RAIN * 2);
  for (let i = 0; i < RAIN; i++) {
    const p = [Math.random(), Math.random(), Math.random()];
    drops.set([...p, ...p], i * 6);
    ends[i * 2 + 1] = 1;
  }
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(drops, 3));
  rainGeo.setAttribute('end', new THREE.BufferAttribute(ends, 1));
  const rainMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uTime: { value: 0 }, uCenter: { value: new THREE.Vector3() } },
    vertexShader: `attribute float end; uniform float uTime; uniform vec3 uCenter; varying float vA;
      void main() {
        vec3 box = vec3(${(RAIN_BOX * 2).toFixed(1)}, 14.0, ${(RAIN_BOX * 2).toFixed(1)});
        vec3 p = position * box;
        p.y -= uTime * (15.0 + 5.0 * position.x);
        p.x += uTime * 1.2;
        vec3 low = uCenter - box * 0.5;
        p = low + mod(p - low, box);
        p += vec3(-0.035, 0.55, 0.0) * end;
        vA = (1.0 - end) * 0.34 + 0.04;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: 'varying float vA; void main() { gl_FragColor = vec4(vec3(0.6, 0.72, 0.95) * vA, 1.0); }',
  });
  const rain = new THREE.LineSegments(rainGeo, rainMat);
  rain.frustumCulled = false;
  rain.layers.set(1);
  scene.add(rain);

  let beamMat = null;
  const beams = [];
  // Two lantern beams in front of a horse; the cones are cheap stand-ins for real volumetric light.
  function addBeams(horse) {
    beamMat = new THREE.ShaderMaterial({ ...BEAM_SHADER, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    const cone = new THREE.CylinderGeometry(0.05, 1.5, BEAM_LENGTH, 40, 12, true);
    cone.rotateX(-Math.PI / 2);
    cone.translate(0, 0, BEAM_LENGTH / 2);
    for (const lamp of horse.lamps) {
      const beam = new THREE.Mesh(cone, beamMat);
      beam.rotation.set(0.1, Math.sign(lamp.position.x) * 0.1, 0);
      beam.layers.set(1);
      lamp.add(beam);
      beams.push(beam);
    }
    const spot = new THREE.SpotLight(0xffd9a0, 50, 26, 0.5, 0.7, 1.6);
    spot.position.set(0, 1.4, 0.8);
    spot.target.position.set(0, 0.2, 9);
    horse.core.add(spot, spot.target);
  }

  function update(t, camera) {
    rainMat.uniforms.uTime.value = t;
    rainMat.uniforms.uCenter.value.copy(camera.position);
    wet.material.uniforms.uTime.value = t;
    if (beamMat) beamMat.uniforms.uTime.value = t;
    moveCrowd(t);
  }

  return {
    addBeams, update,
    setReflections(on) { wet.visible = on; },
    setBeams(on) { for (const b of beams) b.visible = on; },
  };
}
