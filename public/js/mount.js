import * as THREE from 'three';
import { mat, stretch } from './util.js';
import { createHorse } from './horse.js';
import { createNinja } from './ninja.js';

const reinGeo = new THREE.CylinderGeometry(0.006, 0.006, 1, 6);
const reinMat = mat(0x1d1410, 0.6);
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
  const mount = { group, horse, root: horse.root, fighter: null, rider: null, setFighter, update };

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
