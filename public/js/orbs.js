import * as THREE from 'three';
import { rideHeight } from './land.js';

const COUNT = 4, HEIGHT = 1.7;
const REACH = 1.15, RESPAWN = 12, FIELD_MIN = 8, FIELD_MAX = 50, LEFT_BEHIND = 115;
// the rider's body spans this height above the horse's feet
const BODY_BOTTOM = 0.9, BODY_TOP = 2.6;

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const gradient = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.25, 'rgba(190,255,200,0.7)');
  gradient.addColorStop(1, 'rgba(80,220,110,0)');
  g.fillStyle = gradient;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

// Green healing orbs. Ride through one to get health back.
export function createOrbs(scene, world, onCollect) {
  const coreGeo = new THREE.IcosahedronGeometry(0.17, 2);
  const coreMat = new THREE.MeshBasicMaterial({ color: 0xc9ffd2, toneMapped: false });
  const haloMat = new THREE.SpriteMaterial({ map: glowTexture(), color: 0x5fe07c, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, toneMapped: false });

  const list = Array.from({ length: COUNT }, (_, i) => {
    const group = new THREE.Group();
    const core = new THREE.Mesh(coreGeo, coreMat);
    const halo = new THREE.Sprite(haloMat);
    halo.scale.setScalar(0.75);
    group.add(core, halo);
    scene.add(group);
    return { x: 0, z: 0, y: HEIGHT, group, phase: i * 1.7, timer: 0, active: false };
  });

  function place(orb, rider) {
    const centre = world.fieldCentre(rider);
    for (let tries = 0; tries < 200; tries++) {
      const a = Math.random() * Math.PI * 2, d = FIELD_MIN + Math.random() * (FIELD_MAX - FIELD_MIN);
      const x = centre.x + Math.sin(a) * d, z = centre.z + Math.cos(a) * d;
      if (Math.hypot(x - rider.x, z - rider.z) < 8 || !world.isFree(x, z, 1.2)) continue;
      orb.x = x;
      orb.z = z;
      break;
    }
    orb.ground = rideHeight(orb.x, orb.z);
    orb.active = true;
    orb.group.visible = true;
    orb.group.scale.setScalar(0.01);
  }

  function reset(rider) {
    for (const orb of list) place(orb, rider);
  }

  function update(dt, t, rider, collecting) {
    for (const orb of list) {
      if (!orb.active) {
        orb.timer -= dt;
        if (orb.timer <= 0) place(orb, rider);
        continue;
      }
      const s = orb.group.scale.x;
      orb.group.scale.setScalar(s + (1 - s) * Math.min(1, dt * 6));
      orb.group.position.set(orb.x, orb.ground + orb.y + Math.sin(t * 2 + orb.phase) * 0.12, orb.z);
      orb.group.children[0].rotation.y = t * 1.5 + orb.phase;
      if (!collecting) continue;
      if (Math.hypot(rider.x - orb.x, rider.z - orb.z) > LEFT_BEHIND) { place(orb, rider); continue; }
      const near = Math.hypot(rider.x - orb.x, rider.z - orb.z) < REACH;
      const level = orb.y >= rider.y + BODY_BOTTOM && orb.y <= rider.y + BODY_TOP;
      if (near && level) {
        orb.active = false;
        orb.group.visible = false;
        orb.timer = RESPAWN;
        onCollect(orb);
      }
    }
  }

  // no orbs in the lobby
  function show(on) { for (const orb of list) orb.group.visible = on && orb.active; }

  return { list, reset, update, show };
}
