import * as THREE from 'three';
import { mat, mesh, pivot, ellipsoid, limb, segment, loft, lerp, clamp, damp, compact } from './util.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const ease = (u) => u * u * (3 - 2 * u);

// Torso rings from seat to neck; lofted along z, then stood upright.
const TORSO = [
  { z: -0.10, rx: 0.02, ry: 0.02 }, { z: -0.08, rx: 0.15, ry: 0.11 }, { z: 0.0, rx: 0.165, ry: 0.12 },
  { z: 0.14, rx: 0.135, ry: 0.10 }, { z: 0.30, rx: 0.17, ry: 0.115 }, { z: 0.42, rx: 0.19, ry: 0.11 },
  { z: 0.48, rx: 0.12, ry: 0.09 }, { z: 0.52, rx: 0.055, ry: 0.055 }, { z: 0.60, rx: 0.05, ry: 0.05 },
];

// Arm poses: [shoulder x, shoulder z, elbow x, wrist x, spine twist]
const REST_R = [-0.3, -0.4, -1.3, 0.25, 0];
const REST_L = [-0.45, 0.12, -1.15, 0, 0];
const SLASH = [
  { t: 0, v: REST_R }, { t: 0.32, v: [-2.5, -0.55, -0.9, -0.3, -0.35] },
  { t: 0.55, v: [-0.75, -0.75, -0.2, 1.4, 0.4] }, { t: 1, v: REST_R },
];
const THROW = [
  { t: 0, v: REST_L }, { t: 0.4, v: [-0.9, -0.5, -2.1, 0, 0.25] },
  { t: 0.62, v: [-1.45, 0.25, -0.15, 0, -0.3] }, { t: 1, v: REST_L },
];
const SLASH_TIME = 0.5, STRIKE_AT = 0.5;
const THROW_TIME = 0.42, RELEASE_AT = 0.56;

function sample(keys, u, out) {
  let i = 1;
  while (i < keys.length - 1 && keys[i].t < u) i++;
  const a = keys[i - 1], b = keys[i];
  const k = ease(clamp((u - a.t) / (b.t - a.t), 0, 1));
  for (let j = 0; j < out.length; j++) out[j] = lerp(a.v[j], b.v[j], k);
}

// A single-edged blade; `curve` bends it from a straight katana to a deep talwar.
function createSword(parent, look, curve) {
  const sword = pivot(parent);
  const steel = mat(0xe6ebf0, 0.18, 0.8, { envMapIntensity: 1.6 });
  const shape = new THREE.Shape();
  const back = (t) => 0.012 + curve * t * t;
  shape.moveTo(0, back(0));
  for (let i = 1; i <= 16; i++) shape.lineTo(0.72 * (i / 16), back(i / 16));
  for (let i = 15; i >= 0; i--) { const t = (i / 16) * 0.94; shape.lineTo(0.72 * t, back(t) - 0.03 - curve * 0.12 * t); }
  shape.closePath();
  const blade = new THREE.ExtrudeGeometry(shape, { depth: 0.006, bevelEnabled: false });
  blade.rotateY(-Math.PI / 2);
  blade.translate(0.003, 0, 0.165);
  mesh(blade, steel, sword);
  const grip = new THREE.CylinderGeometry(0.016, 0.016, 0.26, 16);
  grip.rotateX(Math.PI / 2);
  mesh(grip, mat(0x14161b, 0.9), sword, 0, 0, 0.03);
  const guard = new THREE.CylinderGeometry(0.042, 0.042, 0.008, 28);
  guard.rotateX(Math.PI / 2);
  mesh(guard, mat(look.metal, 0.25, 0.9), sword, 0, 0, 0.162);
  return sword;
}

// The wrestler's gada: a long handle and a heavy ribbed head.
function createMace(parent, look) {
  const mace = pivot(parent);
  const gold = mat(look.metal, 0.22, 0.95, { envMapIntensity: 1.4 });
  const handle = new THREE.CylinderGeometry(0.018, 0.022, 0.72, 16);
  handle.rotateX(Math.PI / 2);
  mesh(handle, gold, mace, 0, 0, 0.26);
  ellipsoid(mace, 0.15, 0.15, 0.15, gold, 0, 0, 0.72);
  for (let i = 0; i < 4; i++) {
    const rib = mesh(new THREE.TorusGeometry(0.152, 0.012, 8, 32), gold, mace, 0, 0, 0.72);
    rib.rotation.y = Math.PI / 2;
    rib.rotation.x = (i / 4) * Math.PI;
    rib.rotation.order = 'XYZ';
  }
  const spike = new THREE.ConeGeometry(0.035, 0.1, 16);
  spike.rotateX(Math.PI / 2);
  mesh(spike, gold, mace, 0, 0, 0.91);
  return mace;
}

// Heads are a little larger than life so each face reads from the chase camera.
function buildHead(head, look, m) {
  const eyeWhite = mat(0xf2efe8, 0.3), pupil = mat(0x0a0705, 0.2), hair = mat(0x120d0b, 0.55);
  const soft = look.head === 'crown';
  const eyes = (z, brow) => {
    for (const s of [1, -1]) {
      ellipsoid(head, 0.019, 0.011, 0.008, eyeWhite, s * 0.04, 0.012, z);
      ellipsoid(head, 0.008, 0.009, 0.005, pupil, s * 0.04, 0.012, z + 0.006);
      const b = mesh(new THREE.BoxGeometry(0.046, soft ? 0.006 : 0.009, 0.014), brow, head, s * 0.041, soft ? 0.038 : 0.034, z);
      b.rotation.z = s * (soft ? -0.08 : 0.28);
    }
  };

  if (look.head === 'hood') {
    const hood = mesh(new THREE.SphereGeometry(0.108, 32, 24), m.cloth, head);
    hood.scale.set(0.95, 1.08, 1);
    const face = mesh(new THREE.SphereGeometry(0.1095, 32, 8, Math.PI / 2 - 0.8, 1.6, Math.PI / 2 - 0.24, 0.3), m.skin, head);
    face.scale.copy(hood.scale);
    const band = mesh(new THREE.TorusGeometry(0.107, 0.012, 10, 40), m.accent, head, 0, 0.052, 0);
    band.rotation.x = Math.PI / 2;
    band.scale.x = 0.95;
    mesh(new THREE.BoxGeometry(0.075, 0.034, 0.012), m.metal, head, 0, 0.054, 0.107);
    ellipsoid(head, 0.02, 0.02, 0.02, m.accent, 0, 0.05, -0.11);
    eyes(0.1, m.cloth);
    return;
  }

  // a bare face: skull, jaw, cheeks, nose, ears and mouth
  ellipsoid(head, 0.098, 0.115, 0.103, m.skin, 0, 0.005, 0);
  ellipsoid(head, 0.074, 0.056, 0.07, m.skin, 0, -0.072, 0.03);
  ellipsoid(head, soft ? 0.011 : 0.016, soft ? 0.024 : 0.03, soft ? 0.016 : 0.02, m.skin, 0, -0.014, 0.105);
  for (const s of [1, -1]) {
    ellipsoid(head, 0.032, 0.024, 0.02, m.skin, s * 0.045, -0.03, 0.074);
    ellipsoid(head, 0.014, 0.028, 0.02, m.skin, s * 0.1, -0.005, 0);
  }
  ellipsoid(head, 0.026, 0.009, 0.01, soft ? mat(0xc2304a, 0.4) : mat(0x6e2f26, 0.6), 0, -0.068, 0.097);
  eyes(0.093, hair);
  const cap = (material, k, tilt, size = 1.75) => {
    const c = mesh(new THREE.SphereGeometry(0.11, 32, 20, 0, Math.PI * 2, 0, size), material, head, 0, 0.012, -0.008);
    c.scale.set(0.98 * k, 1.12 * k, 1.03 * k);
    c.rotation.x = tilt;
    return c;
  };

  if (look.head === 'kabuto') {
    cap(m.armour, 1.08, -0.16, 1.5);
    const brim = mesh(new THREE.TorusGeometry(0.117, 0.013, 10, 40), m.metal, head, 0, 0.042, 0);
    brim.rotation.x = Math.PI / 2 - 0.08;
    // neck guard, in three flared plates
    for (let i = 0; i < 3; i++) {
      const plate = new THREE.CylinderGeometry(0.122 + i * 0.016, 0.136 + i * 0.018, 0.04, 28, 1, true, Math.PI * 0.42, Math.PI * 1.16);
      mesh(plate, i === 1 ? m.metal : m.armour, head, 0, 0.012 - i * 0.034, 0).material.side = THREE.DoubleSide;
    }
    // the gold crescent
    const crest = mesh(new THREE.TorusGeometry(0.1, 0.011, 8, 32, Math.PI * 0.95), m.metal, head, 0, 0.2, 0.1);
    crest.rotation.z = Math.PI * 1.025;
    ellipsoid(head, 0.02, 0.02, 0.012, m.metal, 0, 0.1, 0.112);
    ellipsoid(head, 0.042, 0.012, 0.012, hair, 0, -0.045, 0.103);
    ellipsoid(head, 0.02, 0.035, 0.016, hair, 0, -0.112, 0.082);
  } else if (look.head === 'crown') {
    cap(hair, 1.06, -0.5);
    ellipsoid(head, 0.06, 0.06, 0.055, hair, 0, 0.02, -0.11);
    const ring = mesh(new THREE.TorusGeometry(0.108, 0.012, 10, 40), m.metal, head, 0, 0.07, 0.002);
    ring.rotation.x = Math.PI / 2 - 0.14;
    for (let i = -2; i <= 2; i++) {
      const a = i * 0.42, h = 0.085 - Math.abs(i) * 0.018;
      mesh(new THREE.ConeGeometry(0.018, h, 12), m.metal, head, Math.sin(a) * 0.108, 0.085 + h / 2, Math.cos(a) * 0.105);
    }
    ellipsoid(head, 0.014, 0.018, 0.01, m.accent, 0, 0.092, 0.118);
    ellipsoid(head, 0.007, 0.007, 0.004, m.accent, 0, 0.043, 0.103);
    for (const s of [1, -1]) ellipsoid(head, 0.01, 0.026, 0.01, m.metal, s * 0.11, -0.05, 0);
  } else {
    // turban, wound in rings, with a jewel; and a big moustache
    [[0.108, 0.052, 0.034], [0.1, 0.092, 0.036], [0.075, 0.13, 0.034]].forEach(([r, y, w], i) => {
      const wind = mesh(new THREE.TorusGeometry(r, w, 14, 40), m.accent, head, 0, y, -0.008);
      wind.rotation.x = Math.PI / 2 - 0.1;
      wind.rotation.y = i % 2 ? 0.12 : -0.12;
    });
    ellipsoid(head, 0.07, 0.05, 0.07, m.accent, 0, 0.14, -0.008);
    ellipsoid(head, 0.018, 0.024, 0.012, m.metal, 0, 0.075, 0.136);
    for (const s of [1, -1]) {
      const half = ellipsoid(head, 0.042, 0.014, 0.014, hair, s * 0.035, -0.046, 0.102);
      half.rotation.z = s * 0.35;
    }
  }
}

// look: one of FIGHTERS (fighters.js)
export function createNinja(look, { onStrike, onRelease }) {
  const m = {
    cloth: mat(look.cloth, look.head === 'turban' ? 0.55 : 0.85),
    wrap: mat(look.wrap, look.head === 'turban' ? 0.55 : 0.8),
    accent: mat(look.accent, 0.7),
    skin: mat(look.skin, 0.55),
    metal: mat(look.metal, 0.25, 0.9, { envMapIntensity: 1.3 }),
    armour: mat(look.armour ?? look.accent, 0.28, look.head === 'crown' ? 0.85 : 0.25, { envMapIntensity: 1.1 }),
    dark: mat(0x0b0b0d, 0.3),
  };
  const legs = look.trousers ? mat(look.trousers, 0.75) : m.cloth;
  const { cloth, wrap, accent } = m;
  const b = look.build;

  const root = new THREE.Group();
  const spine = pivot(root, 0, 0.09, 0);
  const torsoGeo = loft(TORSO.map((r) => ({ ...r, rx: r.rx * b, ry: r.ry * b })), 36);
  torsoGeo.rotateX(-Math.PI / 2);
  mesh(torsoGeo, cloth, spine);
  const sash = mesh(new THREE.TorusGeometry(0.135 * b, 0.026, 10, 36), accent, spine, 0, 0.12, 0);
  sash.rotation.x = Math.PI / 2;
  sash.scale.y = 0.78;
  ellipsoid(spine, 0.025, 0.09, 0.02, accent, 0.13, 0.05, 0.05);
  if (look.weapon !== 'mace') segment(spine, V(0.17, 0.52, -0.13), V(-0.2, -0.02, -0.14), 0.02, 0.018, m.dark);

  if (look.armour) {
    // chest plate, shoulder guards and hip plates
    const chest = loft(TORSO.slice(3, 6).map((r) => ({ ...r, rx: r.rx * b + 0.014, ry: r.ry * b + 0.016 })), 36);
    chest.rotateX(-Math.PI / 2);
    mesh(chest, m.armour, spine);
    for (let i = 0; i < 3; i++) {
      const trim = mesh(new THREE.TorusGeometry(0.158 * b + i * 0.012, 0.006, 8, 36), m.metal, spine, 0, 0.17 + i * 0.085, 0);
      trim.rotation.x = Math.PI / 2;
      trim.scale.y = 0.74;
    }
    for (const s of [1, -1]) {
      const plate = ellipsoid(root, 0.07, 0.13, 0.12, m.armour, s * 0.2, 0.04, 0.06);
      plate.rotation.z = s * 0.5;
    }
  } else if (look.head === 'turban') {
    // bare chest: muscles, a gold chain and a garland of beads
    for (const s of [1, -1]) {
      ellipsoid(spine, 0.1, 0.062, 0.028, m.skin, s * 0.085, 0.385, 0.105);
      ellipsoid(spine, 0.06, 0.05, 0.05, m.skin, s * 0.19, 0.44, 0);
    }
    ellipsoid(spine, 0.13, 0.12, 0.07, m.skin, 0, 0.17, 0.075);
    const chain = mesh(new THREE.TorusGeometry(0.1, 0.011, 8, 32), m.metal, spine, 0, 0.43, 0.075);
    chain.rotation.x = 0.35;
  } else {
    segment(spine, V(0.12, 0.45, 0.1), V(-0.13, 0.14, 0.1), 0.012, 0.012, wrap);
  }

  const head = pivot(spine, 0, 0.67, 0.01);
  head.scale.setScalar(1.22);
  buildHead(head, look, m);

  // --- cloth that streams behind: headband tails, a braid, or a cape
  const tails = [];
  const streamer = (parent, x, y, z, w, len, material) => {
    const tail = pivot(parent, x, y, z);
    const geo = new THREE.BoxGeometry(w, 0.006, len, 6, 1, 8);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) pos.setY(i, pos.getY(i) + Math.sin(pos.getX(i) * 26) * 0.012 + Math.sin(pos.getZ(i) * 12) * 0.01);
    geo.computeVertexNormals();
    geo.translate(0, 0, -len / 2);
    mesh(geo, material, tail);
    tails.push(tail);
  };
  if (look.head === 'crown') streamer(head, 0, -0.01, -0.13, 0.045, 0.34, mat(0x120d0b, 0.55));
  else for (const s of [1, -1]) streamer(head, s * 0.012, 0.05, -0.115, 0.032, 0.26, accent);
  if (look.cape) streamer(spine, 0, 0.47, -0.12, 0.34, 0.62, mat(look.cape, 0.6, 0, { side: THREE.DoubleSide }));

  // --- arms (the rider's left is +x, right is -x)
  const arm = (s) => {
    const shoulder = pivot(spine, s * 0.2 * b, 0.41, 0);
    limb(shoulder, 0.058 * b * b, 0.046 * b, 0.27, cloth);
    if (look.armour) {
      ellipsoid(shoulder, 0.085, 0.055, 0.085, m.armour, s * 0.02, 0.025, 0);
      ellipsoid(shoulder, 0.078, 0.045, 0.08, m.metal, s * 0.032, -0.022, 0);
    }
    const elbow = pivot(shoulder, 0, -0.27, 0);
    limb(elbow, 0.046 * b, 0.04 * b, 0.25, wrap);
    if (look.weapon !== 'katana') {
      const bangle = mesh(new THREE.TorusGeometry(0.046 * b, 0.009, 8, 24), m.metal, elbow, 0, -0.2, 0);
      bangle.rotation.x = Math.PI / 2;
    }
    const hand = pivot(elbow, 0, -0.25, 0);
    mesh(new THREE.SphereGeometry(0.045, 18, 14), look.head === 'hood' ? cloth : m.skin, hand);
    return { shoulder, elbow, hand };
  };
  const left = arm(1);
  const right = arm(-1);
  const katana = look.weapon === 'mace' ? createMace(right.hand, look)
    : createSword(right.hand, look, look.weapon === 'talwar' ? 0.16 : 0.045);
  katana.rotation.y = -0.35;
  // ends of the weapon, for the slash trail
  const bladeBase = pivot(katana, 0, 0.035, look.weapon === 'mace' ? 0.55 : 0.2);
  const bladeTip = pivot(katana, 0, 0.04, 0.88);

  // --- legs wrapped around the barrel, feet in the stirrups
  for (const s of [1, -1]) {
    const hip = V(s * 0.11, 0.07, 0), knee = V(s * 0.33, -0.12, 0.32), ankle = V(s * 0.39, -0.52, 0.22);
    segment(root, hip, knee, 0.088 * b, 0.07 * b, legs);
    segment(root, knee, ankle, 0.068 * b, 0.05, look.armour ? m.armour : look.trousers ? m.skin : wrap);
    ellipsoid(root, 0.05, 0.045, 0.12, m.dark, s * 0.39, -0.56, 0.27);
    mesh(new THREE.TorusGeometry(0.075, 0.008, 8, 28), m.metal, root, s * 0.39, -0.55, 0.3);
  }
  compact(root);

  let slashT = -1, throwT = -1, lean = 0;
  const poseR = [...REST_R], poseL = [...REST_L];

  // s: same motion state the horse gets; gait: the horse's stride info
  function update(dt, t, s, gait) {
    const m = gait.move, wg = gait.gallop * m, wt = gait.trot * m;
    poseR.splice(0, 5, ...REST_R);
    poseL.splice(0, 5, ...REST_L);
    if (slashT >= 0) {
      const before = slashT;
      slashT += dt / SLASH_TIME;
      if (before < STRIKE_AT && slashT >= STRIKE_AT) onStrike();
      if (slashT >= 1) slashT = -1; else sample(SLASH, slashT, poseR);
    }
    if (throwT >= 0) {
      const before = throwT;
      throwT += dt / THROW_TIME;
      if (before < RELEASE_AT && throwT >= RELEASE_AT) onRelease();
      if (throwT >= 1) throwT = -1; else sample(THROW, throwT, poseL);
    }
    const sway = Math.sin(gait.phase * 2) * 0.05 * m;
    right.shoulder.rotation.set(poseR[0] + sway, 0, poseR[1]);
    right.elbow.rotation.x = poseR[2];
    katana.rotation.x = poseR[3];
    left.shoulder.rotation.set(poseL[0] - sway * 0.5, 0, poseL[1]);
    left.elbow.rotation.x = poseL[2];

    lean = damp(lean, 0.06 + 0.32 * wg + s.rear * 0.5 - s.pitch * 0.6, 8, dt);
    spine.rotation.x = lean + Math.sin(gait.phase + 0.4) * 0.03 * wg;
    spine.rotation.y = poseR[4] + poseL[4];
    spine.rotation.z = -s.turn * 0.08 * m;
    spine.position.y = 0.09 + Math.max(0, Math.sin(gait.phase * 2)) * 0.035 * wt * (1 - gait.gallop);
    head.rotation.x = -lean * 0.75;
    head.rotation.y = s.turn * 0.35 - spine.rotation.y * 0.6;
    tails.forEach((tail, i) => {
      tail.rotation.x = -1.25 + 1.1 * Math.max(wg, wt * 0.5) + Math.sin(t * (3 + 9 * m) + i * 1.7) * (0.06 + 0.14 * m);
      tail.rotation.y = Math.sin(t * (2 + 6 * m) + i) * (0.1 + 0.15 * m);
    });
  }

  return {
    root, head, update,
    reinHand: left.hand,
    throwHand: left.hand,
    get busy() { return slashT >= 0 || throwT >= 0; },
    // the fast part of the swing, when the blade should leave a trail
    get swinging() { return slashT > 0.28 && slashT < 0.72; },
    bladeBase, bladeTip,
    slash() { if (slashT < 0 && throwT < 0) slashT = 0; },
    throwStar() { if (slashT < 0 && throwT < 0) throwT = 0; },
  };
}
