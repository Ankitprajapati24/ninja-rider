import * as THREE from 'three';
import { clamp, damp, smoothstep } from './util.js';
import { createMount } from './mount.js';
import { FIGHTERS, WARLORD } from './fighters.js';
import { heightAt, inWater } from './land.js';

const MAX_RIVALS = 3;
const SPAWN_FAR = 52, SPAWN_NEAR = 26, WADE = 0.55, WAIT = 1.5;
const BASE_HP = 70, DAMAGE = 14;
const TOP_SPEED = 12.5, DUEL_SPEED = 7.5, DUEL_FROM = 11, FLANK_SPEED = 1.5, TURN_RATE = 3, RADIUS = 0.55, SPACING = 1.5;
const FLANK_AHEAD = 15, FLANK_SIDE = 9;
const ATTACK_RANGE = 2.9, HIT_RANGE = 3.6, WINDUP = 0.55, SWING = 0.25, COOLDOWN = 1.8, GATE = 0.9, RETREAT = 1.1;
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

// Rival riders. Each one appears far off in front, waits a moment so it can be seen, then charges. It winds up
// (a red "!" shows), strikes and rides on past. One that ends up behind the player does not chase from there:
// it overtakes wide on the flank and comes in again from the front or side.
// Jumping or galloping clear makes the strike miss.
// hooks: { onStrikePlayer(foe, damage), onDodge(foe), onHurt(foe, damage, kind), onKo(foe, kind), onSwing() }
export function createRivals(scene, world, hooks) {
  const backMat = new THREE.MeshBasicMaterial({ color: 0x0d0f14, transparent: true, opacity: 0.75, depthTest: false });
  const fillMat = new THREE.MeshBasicMaterial({ color: 0xff4d3d, depthTest: false, toneMapped: false });
  const markMat = new THREE.SpriteMaterial({ map: markTexture(), color: new THREE.Color(4, 0.5, 0.3), depthTest: false });
  const barGeo = new THREE.PlaneGeometry(1, 0.1);
  const fillGeo = barGeo.clone().translate(0.5, 0, 0);

  let rider = null, gate = 0;

  const list = Array.from({ length: MAX_RIVALS }, (_, i) => {
    const foe = {
      x: 0, z: 0, y: 0, vx: 0, vz: 0, yaw: 0, speed: 0, hp: 1, maxHp: 1, state: 'off', timer: 0, cooldown: 0, hurtCooldown: 0, size: 1, boss: false,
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
    if (!rider || !fighting(foe)) return;
    if (Math.hypot(foe.x - rider.x, foe.z - rider.z) > HIT_RANGE * foe.size) return;
    if (rider.y > DODGE_HEIGHT) hooks.onDodge(foe);
    else hooks.onStrikePlayer(foe, Math.round(DAMAGE * foe.mount.fighter.power));
  }

  // Is the way between the two clear of trees and hills?
  function inSight(from, to) {
    const dist = Math.hypot(to.x - from.x, to.z - from.z), y0 = heightAt(from.x, from.z) + 3, y1 = heightAt(to.x, to.z) + 2;
    for (let d = 6; d < dist; d += 1.5) {
      const u = d / dist, x = from.x + (to.x - from.x) * u, z = from.z + (to.z - from.z) * u;
      if (world.blocked(x, z, 0.7) || heightAt(x, z) > y0 + (y1 - y0) * u) return false;
    }
    return true;
  }

  // Sends in a wave (see WAVES in battle.js), each rival at its own angle in front of the player.
  function spawnWave(wave, player, playerFighter) {
    const others = FIGHTERS.filter((f) => f !== playerFighter);
    wave.from.forEach((angle, i) => {
      const foe = list[i], boss = wave.boss && i === 0;
      foe.mount.setFighter(boss ? WARLORD : others[(i + wave.from.length) % others.length]);
      // as far out as the land allows: not in water, not inside a tree
      for (let tries = 0; tries < 60; tries++) {
        const a = player.yaw + angle + (Math.random() - 0.5) * 0.02 * tries, d = SPAWN_FAR - (SPAWN_FAR - SPAWN_NEAR) * (tries / 60);
        foe.x = player.x + Math.sin(a) * d;
        foe.z = player.z + Math.cos(a) * d;
        const stands = !inWater(foe.x, foe.z) && world.isFree(foe.x, foe.z, 1.4) && !world.blocked(foe.x, foe.z);
        if (stands && (tries > 45 || inSight(player, foe))) break; // the player should see it coming
      }
      foe.size = foe.mount.fighter.size ?? 1;
      foe.maxHp = Math.round(boss ? foe.mount.fighter.health : (BASE_HP * wave.hp * foe.mount.fighter.health) / 100);
      Object.assign(foe, { boss, y: 0, vx: 0, vz: 0, hp: foe.maxHp, state: 'wait', timer: WAIT + i * 0.9, cooldown: 0, speed: 0, hurtCooldown: 0, side: angle < 0 ? -1 : 1 });
      foe.yaw = Math.atan2(player.x - foe.x, player.z - foe.z);
      foe.mount.group.visible = true;
      foe.mount.root.scale.setScalar(foe.size);
      foe.mount.rider.root.position.set(0, 0, 0);
      foe.mount.rider.root.rotation.set(0, 0, 0);
    });
  }

  // Returns whether the blow landed. A foe ignores blows for a moment after each one.
  function hurt(foe, damage, kind) {
    if (!fighting(foe) || foe.hurtCooldown > 0) return false;
    foe.hurtCooldown = HIT_COOLDOWN;
    foe.hp = Math.max(0, foe.hp - Math.round(damage));
    if (!foe.boss) foe.speed *= 0.55;
    if (foe.state === 'wait') foe.timer = 0;
    if (foe.hp > 0) {
      // a blade that lands first breaks the rival's attack; a star does not
      if (kind !== 'star' && foe.state === 'windup' && !foe.boss) { foe.state = 'ride'; foe.cooldown = COOLDOWN / 2; }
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
    const sin = Math.sin(rider.yaw), cos = Math.cos(rider.yaw);
    const ahead = -(dx * sin + dz * cos), left = -(dx * cos - dz * sin); // where the rival is, as the player sees it
    if (foe.state === 'ride' && ahead < -1.5 && dist > 5) {
      foe.state = 'flank';
      foe.side = left < 0 ? -1 : 1;
    } else if (foe.state === 'flank' && ahead > FLANK_AHEAD * 0.6) {
      foe.state = 'ride';
    }

    const top = TOP_SPEED * foe.mount.fighter.speed * (inWater(foe.x, foe.z) ? WADE : 1);
    let wanted, target;
    if (foe.state === 'wait') {
      wanted = Math.atan2(dx, dz);
      target = 0;
    } else if (foe.state === 'flank') {
      const reach = FLANK_AHEAD + rider.speed * 0.9;
      wanted = Math.atan2(dx + sin * reach + cos * foe.side * FLANK_SIDE, dz + cos * reach - sin * foe.side * FLANK_SIDE);
      target = top * FLANK_SPEED;
    } else if (foe.state === 'retreat') {
      wanted = Math.atan2(-dx, -dz) + foe.side * 0.8;
      target = top;
    } else {
      // aim beside the player and a little ahead of where they are going
      const lead = Math.min(0.9, dist / 22) * rider.speed;
      wanted = Math.atan2(dx + sin * lead + cos * foe.side * 1.7, dz + cos * lead - sin * foe.side * 1.7);
      target = dist > DUEL_FROM ? top : clamp(DUEL_SPEED + (dist - ATTACK_RANGE) * 0.5, 2, top);
      if (ahead < 1.5) target = clamp(rider.speed + (dist - 1.6) * 1.4, 1.2, top * 1.15); // alongside: keep pace
    }
    const turn = clamp(wrapAngle(wanted - foe.yaw), -1, 1);
    foe.yaw += turn * TURN_RATE * dt;
    foe.motion.turn = damp(foe.motion.turn, foe.state === 'wait' ? 0 : turn, 5, dt);
    foe.speed += clamp(target - foe.speed, -10 * dt, 8 * dt);
    const ox = foe.x, oz = foe.z;
    foe.x += Math.sin(foe.yaw) * foe.speed * dt;
    foe.z += Math.cos(foe.yaw) * foe.speed * dt;
    // give way to the player and to other rivals
    for (const other of [rider, ...list]) {
      if (other === foe || (other !== rider && !fighting(other))) continue;
      const sx = foe.x - other.x, sz = foe.z - other.z, d = Math.hypot(sx, sz), gap = SPACING * foe.size;
      if (d < gap && d > 1e-4) { foe.x += (sx / d) * (gap - d); foe.z += (sz / d) * (gap - d); }
    }
    const bump = world.collide(foe, RADIUS);
    if (bump > 0.3) {
      // turn away from whatever is in the way
      foe.speed *= 1 - bump * Math.min(1, 5 * dt);
      foe.yaw += foe.side * 2.6 * dt;
    }
    foe.vx = (foe.x - ox) / dt;
    foe.vz = (foe.z - oz) / dt;
    const now = Math.hypot(rider.x - foe.x, rider.z - foe.z);
    foe.closing = damp(foe.closing ?? 0, (foe.lastDist ?? now) > now ? (foe.lastDist - now) / dt : 0, 10, dt);
    foe.lastDist = now;
    return now;
  }

  function think(foe, dist, dt) {
    foe.cooldown -= dt;
    foe.timer -= dt;
    if (foe.state === 'wait') {
      // rears up and calls out before charging, so the player sees where it is
      foe.motion.rear = smoothstep(0.9, 0.6, foe.timer) * smoothstep(0, 0.3, foe.timer);
      if (foe.timer <= 0) { foe.state = 'ride'; foe.motion.rear = 0; }
      return;
    }
    // start the swing early when closing fast, so the blow lands as the horses meet
    const reach = Math.max(ATTACK_RANGE * foe.size, Math.min(16, foe.closing * (WINDUP + SWING)));
    if (foe.state === 'ride' && dist < reach && foe.cooldown <= 0 && gate <= 0) {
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
    foe.mount.root.scale.setScalar(foe.size * (1 - smoothstep(0.75, 1, u)));
    if (foe.timer <= 0) {
      foe.state = 'off';
      foe.mount.group.visible = false;
      foe.motion.rear = 0;
    }
  }

  // active: rivals only move and fight during a battle
  function update(dt, time, player, active) {
    rider = player;
    gate -= dt;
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
      foe.bar.position.set(foe.x, foe.ground + HEAD_HEIGHT * foe.size, foe.z);
      foe.bar.quaternion.copy(camera.quaternion);
      foe.fill.scale.x = Math.max(0.001, (foe.hp / foe.maxHp) * BAR_WIDTH);
      foe.mark.visible = foe.state === 'windup';
    }
  }

  // Clears the field.
  function reset() {
    for (const foe of list) {
      foe.state = 'off';
      foe.mount.group.visible = false;
      foe.motion.rear = 0;
    }
    gate = 0;
  }

  return { list, get active() { return list.filter(fighting); }, spawnWave, hurt, update, faceCamera, reset };
}
