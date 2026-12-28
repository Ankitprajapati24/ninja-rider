import * as THREE from 'three';
import { clamp, damp, smoothstep } from './util.js';
import { createMount } from './mount.js';
import { FIGHTERS } from './fighters.js';
import { inWater } from './land.js';

const MAX_RIVALS = 3;
const WAVES = [{ at: 0, count: 1 }, { at: 22, count: 2 }, { at: 50, count: MAX_RIVALS }];
const FIRST_SPAWN = 2, RESPAWN = 2.5, SPAWN_DIST = 26, WADE = 0.55;
const BASE_HP = 60, HP_PER_WAVE = 14, DAMAGE = 14;
const TOP_SPEED = 13, TURN_RATE = 2.7, RADIUS = 0.55, SPACING = 1.5;
const ATTACK_RANGE = 2.7, HIT_RANGE = 3.4, WINDUP = 0.5, COOLDOWN = 2.2, GATE = 0.8, RETREAT = 1.3;
const DODGE_HEIGHT = 0.45, HIT_COOLDOWN = 0.18, FALL_TIME = 1.3;
const BAR_WIDTH = 1.1, HEAD_HEIGHT = 3.15;

const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

function markTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.font = '900 60px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#fff';
  g.fillText('!', 32, 34);
  return new THREE.CanvasTexture(c);
}

// Rival riders. They chase the player, wind up (a red "!" shows), strike, then ride off for a moment.
// Jumping or galloping clear makes the strike miss.
// hooks: { onStrikePlayer(foe, damage), onDodge(foe), onHurt(foe, damage, kind), onKo(foe, kind), onSwing() }
export function createRivals(scene, world, hooks) {
  const backMat = new THREE.MeshBasicMaterial({ color: 0x0d0f14, transparent: true, opacity: 0.75, depthTest: false });
  const fillMat = new THREE.MeshBasicMaterial({ color: 0xff4d3d, depthTest: false, toneMapped: false });
  const markMat = new THREE.SpriteMaterial({ map: markTexture(), color: new THREE.Color(4, 0.5, 0.3), depthTest: false });
  const barGeo = new THREE.PlaneGeometry(1, 0.1);
  const fillGeo = barGeo.clone().translate(0.5, 0, 0);

  let rider = null, playerDown = false, spawnTimer = 0, gate = 0;

  const list = Array.from({ length: MAX_RIVALS }, (_, i) => {
    const foe = {
      x: 0, z: 0, y: 0, vx: 0, vz: 0, yaw: 0, speed: 0, hp: 1, maxHp: 1, state: 'off', timer: 0, cooldown: 0, hurtCooldown: 0,
      side: i % 2 ? 1 : -1, motion: { stride: 0, rear: 0, tuck: 0, pitch: 0, turn: 0, feet: [0, 0, 0, 0] }, ground: 0,
    };
    foe.mount = createMount(scene, FIGHTERS[(i + 1) % FIGHTERS.length], { onStrike: () => strike(foe), onRelease() {} });
    foe.mount.group.visible = false;
    foe.bar = new THREE.Group();
    const back = new THREE.Mesh(barGeo, backMat);
    back.scale.set(BAR_WIDTH + 0.08, 1.7, 1);
    foe.fill = new THREE.Mesh(fillGeo, fillMat);
    foe.fill.position.set(-BAR_WIDTH / 2, 0, 0.001);
    back.renderOrder = 10;
    foe.fill.renderOrder = 11;
    foe.mark = new THREE.Sprite(markMat);
    foe.mark.scale.setScalar(0.9);
    foe.mark.position.y = 0.6;
    foe.mark.renderOrder = 12;
    foe.bar.add(back, foe.fill, foe.mark);
    foe.bar.traverse((o) => o.layers.set(1)); // not in the road's reflection
    foe.mount.group.add(foe.bar);
    return foe;
  });
  const fighting = (foe) => foe.state !== 'off' && foe.state !== 'fall';

  function strike(foe) {
    if (!rider || !fighting(foe) || playerDown) return;
    if (Math.hypot(foe.x - rider.x, foe.z - rider.z) > HIT_RANGE) return;
    if (rider.y > DODGE_HEIGHT) hooks.onDodge(foe);
    else hooks.onStrikePlayer(foe, Math.round(DAMAGE * foe.mount.fighter.power));
  }

  function spawn(foe, wave) {
    // ahead of the player when there is room, so a fight is always in view
    for (let tries = 0; tries < 60; tries++) {
      const a = rider.yaw + (Math.random() - 0.5) * (1.2 + tries * 0.1);
      const x = rider.x + Math.sin(a) * SPAWN_DIST, z = rider.z + Math.cos(a) * SPAWN_DIST;
      if (tries < 50 && (inWater(x, z) || !world.isFree(x, z, 1))) continue;
      foe.x = x;
      foe.z = z;
      break;
    }
    foe.maxHp = Math.round((BASE_HP + wave * HP_PER_WAVE) * foe.mount.fighter.health / 100);
    Object.assign(foe, { y: 0, vx: 0, vz: 0, hp: foe.maxHp, state: 'ride', timer: 0, cooldown: 1, speed: 4, hurtCooldown: 0 });
    foe.yaw = Math.atan2(rider.x - foe.x, rider.z - foe.z);
    foe.mount.group.visible = true;
    foe.mount.root.scale.setScalar(1);
    foe.mount.rider.root.position.set(0, 0, 0);
    foe.mount.rider.root.rotation.set(0, 0, 0);
  }

  // Returns whether the blow landed. A foe ignores blows for a moment after each one.
  function hurt(foe, damage, kind) {
    if (!fighting(foe) || foe.hurtCooldown > 0) return false;
    foe.hurtCooldown = HIT_COOLDOWN;
    foe.hp = Math.max(0, foe.hp - Math.round(damage));
    foe.speed *= 0.55;
    if (foe.hp > 0) {
      // a blade that lands first breaks the rival's attack; a star does not
      if (kind !== 'star' && foe.state === 'windup') { foe.state = 'ride'; foe.cooldown = COOLDOWN / 2; }
      hooks.onHurt(foe, Math.round(damage), kind);
    } else {
      foe.state = 'fall';
      foe.timer = FALL_TIME;
      hooks.onKo(foe, kind);
    }
    return true;
  }

  function steer(foe, dt) {
    const dx = rider.x - foe.x, dz = rider.z - foe.z, dist = Math.hypot(dx, dz);
    const away = foe.state === 'retreat' || playerDown;
    // aim beside the player and a little ahead of where they are going
    const sin = Math.sin(rider.yaw), cos = Math.cos(rider.yaw), lead = Math.min(1, dist / 14) * rider.speed;
    const tx = dx + sin * lead + cos * foe.side * 1.8, tz = dz + cos * lead - sin * foe.side * 1.8;
    const wanted = away ? Math.atan2(-dx, -dz) + foe.side * 0.7 : Math.atan2(tx, tz);
    const turn = clamp(wrapAngle(wanted - foe.yaw), -1, 1);
    foe.yaw += turn * TURN_RATE * dt;
    foe.motion.turn = damp(foe.motion.turn, turn, 5, dt);
    const top = TOP_SPEED * foe.mount.fighter.speed * (inWater(foe.x, foe.z) ? WADE : 1);
    const target = away ? top * 0.75 : dist > 6 ? top : clamp(rider.speed + (dist - 1.6) * 1.4, 1.2, top);
    foe.speed += clamp(target - foe.speed, -9 * dt, 7 * dt);
    const ox = foe.x, oz = foe.z;
    foe.x += Math.sin(foe.yaw) * foe.speed * dt;
    foe.z += Math.cos(foe.yaw) * foe.speed * dt;
    // give way to the player and to other rivals
    for (const other of [rider, ...list]) {
      if (other === foe || (other !== rider && !fighting(other))) continue;
      const sx = foe.x - other.x, sz = foe.z - other.z, d = Math.hypot(sx, sz);
      if (d < SPACING && d > 1e-4) { foe.x += (sx / d) * (SPACING - d); foe.z += (sz / d) * (SPACING - d); }
    }
    const bump = world.collide(foe, RADIUS);
    if (bump > 0.3) {
      // turn away from whatever is in the road
      foe.speed *= 1 - bump * Math.min(1, 5 * dt);
      foe.yaw += foe.side * 2.6 * dt;
    }
    foe.vx = (foe.x - ox) / dt;
    foe.vz = (foe.z - oz) / dt;
    return dist;
  }

  function think(foe, dist, dt) {
    foe.cooldown -= dt;
    foe.timer -= dt;
    if (foe.state === 'ride' && dist < ATTACK_RANGE && foe.cooldown <= 0 && gate <= 0 && !playerDown) {
      foe.state = 'windup';
      foe.timer = WINDUP;
      gate = GATE; // rivals take turns
    } else if (foe.state === 'windup' && foe.timer <= 0) {
      foe.mount.rider.slash();
      hooks.onSwing();
      foe.state = 'swing';
    } else if (foe.state === 'swing' && !foe.mount.rider.busy) {
      foe.state = 'retreat';
      foe.timer = RETREAT;
      foe.cooldown = COOLDOWN;
      foe.side *= -1;
    } else if (foe.state === 'retreat' && foe.timer <= 0) {
      foe.state = 'ride';
    }
  }

  // the rider is thrown off backwards while the horse shrinks away
  function fall(foe, dt) {
    foe.timer -= dt;
    const u = 1 - Math.max(0, foe.timer) / FALL_TIME;
    const thrown = foe.mount.rider.root;
    thrown.position.set(0, Math.sin(Math.min(1, u * 1.6) * Math.PI) * 1.3 - u * 1.2, -u * 3);
    thrown.rotation.x = -u * 5;
    foe.speed = damp(foe.speed, 0, 2, dt);
    foe.motion.rear = smoothstep(0, 0.3, u) * (1 - smoothstep(0.6, 1, u));
    foe.mount.root.scale.setScalar(1 - smoothstep(0.75, 1, u));
    if (foe.timer <= 0) {
      foe.state = 'off';
      foe.mount.group.visible = false;
      foe.motion.rear = 0;
      spawnTimer = Math.max(spawnTimer, RESPAWN);
    }
  }

  // active: rivals only spawn and fight during a round
  function update(dt, time, player, played, active, down) {
    rider = player;
    playerDown = down;
    gate -= dt;
    if (active) {
      spawnTimer -= dt;
      const wave = WAVES.findLastIndex((w) => played >= w.at);
      const free = list.find((f) => f.state === 'off');
      if (spawnTimer <= 0 && free && list.filter((f) => f.state !== 'off').length < WAVES[wave].count) {
        spawn(free, wave);
        spawnTimer = RESPAWN;
      }
    }
    for (const foe of list) {
      if (foe.state === 'off') continue;
      foe.hurtCooldown -= dt;
      if (foe.state === 'fall') fall(foe, dt);
      else if (active) think(foe, steer(foe, dt), dt);
      foe.motion.stride = foe.speed;
      foe.mount.place(foe, -foe.motion.turn * foe.speed * 0.014, foe.motion, dt);
      foe.mount.update(dt, time, foe.motion);
    }
  }

  function faceCamera(camera) {
    for (const foe of list) {
      foe.bar.visible = fighting(foe);
      foe.bar.position.set(foe.x, foe.ground + HEAD_HEIGHT, foe.z);
      foe.bar.quaternion.copy(camera.quaternion);
      foe.fill.scale.x = Math.max(0.001, (foe.hp / foe.maxHp) * BAR_WIDTH);
      foe.mark.visible = foe.state === 'windup';
    }
  }

  // Clears the field; the player's rivals are the fighters they did not pick.
  function reset(playerFighter) {
    const others = FIGHTERS.filter((f) => f !== playerFighter);
    list.forEach((foe, i) => {
      foe.state = 'off';
      foe.mount.group.visible = false;
      foe.motion.rear = 0;
      foe.mount.setFighter(others[i % others.length]);
    });
    spawnTimer = FIRST_SPAWN;
    gate = 0;
  }

  return { list, get active() { return list.filter(fighting); }, hurt, update, faceCamera, reset };
}
