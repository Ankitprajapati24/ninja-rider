import * as THREE from 'three';
import { mat, stretch, damp, clamp } from './util.js';
import { heightAt, rideHeight, slopeClamp } from './land.js';
import { createHorse } from './horse.js';
import { createNinja } from './ninja.js';

const reinGeo = new THREE.CylinderGeometry(0.006, 0.006, 1, 6);
const reinMat = mat(0x1d1410, 0.6);
// where the hooves stand, across and along the horse: left fore, right fore, left hind, right hind
const HOOVES = [[0.19, 0.6], [-0.19, 0.6], [0.2, -0.62], [-0.2, -0.62]], MAX_REACH = 0.22;
const _hand = new THREE.Vector3(), _bit = new THREE.Vector3();

// A horse with a fighter in the saddle, for the player and for rivals alike.
// hooks: { onStrike(), onRelease() }, called at the moment a slash or throw lands.
export function createMount(scene, fighter, hooks) {
  const horse = createHorse();
  const group = new THREE.Group();
  group.add(horse.root);
  scene.add(group);
  const reins = horse.bits.map(() => {
    const rein = new THREE.Mesh(reinGeo, reinMat);
    group.add(rein);
    return rein;
  });
  const mount = { group, horse, root: horse.root, fighter: null, rider: null, setFighter, place, update };
  let pitch = 0;
  horse.root.rotation.order = 'YXZ'; // turn first, then lean along the slope

  function setFighter(next) {
    if (mount.fighter === next) return;
    if (mount.rider) {
      horse.saddle.remove(mount.rider.root);
      mount.rider.root.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
    }
    mount.fighter = next;
    mount.rider = createNinja(next, hooks);
    horse.saddle.add(mount.rider.root);
    horse.paint(next.coat, next.blanket);
  }

  // Stands the horse on the land at r = { x, z, y (height above the ground), yaw }, tilted along the slope,
  // and tells each leg how far to reach. Sets r.ground, the land's height there.
  function place(r, roll, motion, dt) {
    const sin = Math.sin(r.yaw), cos = Math.cos(r.yaw);
    const front = rideHeight(r.x + sin * 0.7, r.z + cos * 0.7), back = rideHeight(r.x - sin * 0.7, r.z - cos * 0.7);
    const slope = slopeClamp((front - back) / 1.4), air = clamp(1 - r.y * 3, 0, 1);
    pitch = damp(pitch, -Math.atan(slope) * air, 12, dt);
    r.ground = (front + back) / 2;
    horse.root.position.set(r.x, r.ground + r.y, r.z);
    horse.root.rotation.set(pitch, r.yaw, roll);
    HOOVES.forEach(([across, along], i) => {
      const x = r.x + sin * along + cos * across, z = r.z + cos * along - sin * across;
      const gap = Math.max(heightAt(x, z), r.ground - MAX_REACH) - (r.ground + slope * along);
      motion.feet[i] = clamp(gap, -MAX_REACH, MAX_REACH) * air;
    });
  }

  function update(dt, time, motion) {
    horse.update(dt, time, motion);
    horse.root.updateMatrixWorld(true);
    mount.rider.update(dt, time, motion, horse.gait);
    horse.root.updateMatrixWorld(true);
    mount.rider.reinHand.getWorldPosition(_hand);
    horse.bits.forEach((bit, i) => stretch(reins[i], bit.getWorldPosition(_bit), _hand));
  }

  setFighter(fighter);
  return mount;
}
