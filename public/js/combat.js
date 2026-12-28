import * as THREE from 'three';
import { mat, mesh, pivot, damp } from './util.js';
import { heightAt, inWater } from './land.js';

const TARGET_Y = 1.75, HIT_RADIUS = 0.6, SLASH_REACH = 2.7;
const STAR_SPEED = 28, STAR_GRAVITY = 5, STAR_LIFE = 3, AIM_RANGE = 40, AIM_CONE = 0.6;
const TARGET_AHEAD = 20, TARGET_LOST = 45;
const STAR_DAMAGE = 18, SLASH_DAMAGE = 32, FOE_REACH = 3.3, FOE_Y = 2, FOE_RADIUS = 0.95, FOE_BIAS = 0.6;
const STORM_RANGE = 45, STORM_STARS = 10;
const DOWN_TIME = 1.2;
const _aim = new THREE.Vector3();

function targetTexture(light, dark) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  [light, dark, light, dark].forEach((color, i) => {
    g.fillStyle = color;
    g.beginPath();
    g.arc(64, 64, 64 - i * 16, 0, Math.PI * 2);
    g.fill();
  });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function starGeometry() {
  const shape = new THREE.Shape();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2, r = i % 2 ? 0.03 : 0.09;
    if (i === 0) shape.moveTo(Math.cos(a) * r, Math.sin(a) * r); else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.008, bevelEnabled: false });
  geo.translate(0, 0, -0.004);
  geo.rotateX(Math.PI / 2);
  return geo;
}

// onHit({ kind: 'star' | 'slash', x, z }) is for the practice target; rivals report their own hits.
export function createCombat(scene, world, rivals, onHit) {
  const wood = mat(0x6e5236, 0.9);
  const face = mat(0xffffff, 0.9, 0, { map: targetTexture('#fff3da', '#ff2f22'), emissive: 0xffffff,
    emissiveMap: targetTexture('#4a4238', '#ff2f22'), emissiveIntensity: 0.12 });
  const rim = mat(0xc9b27a, 0.8, 0, { emissive: 0xff3a24, emissiveIntensity: 0.15 });
  const discMats = [rim, face, face];
  const postGeo = new THREE.CylinderGeometry(0.06, 0.07, TARGET_Y, 10);
  const discGeo = new THREE.CylinderGeometry(0.5, 0.5, 0.1, 28);
  discGeo.rotateX(Math.PI / 2);

  // one practice target, used in training
  const group = pivot(scene), tilt = pivot(group);
  mesh(postGeo, wood, tilt, 0, TARGET_Y / 2, 0);
  mesh(discGeo, discMats, tilt, 0, TARGET_Y, 0.1);
  const target = { x: 0, z: 0, ground: 0, state: 'off', timer: 0 }, targets = [target];
  group.visible = false;

  // Stands the target up ahead of the rider.
  function place(rider) {
    for (let tries = 0; tries < 60; tries++) {
      const a = rider.yaw + (Math.random() - 0.5) * 0.06 * tries;
      target.x = rider.x + Math.sin(a) * TARGET_AHEAD;
      target.z = rider.z + Math.cos(a) * TARGET_AHEAD;
      if (!inWater(target.x, target.z) && world.isFree(target.x, target.z, 1.6) && !world.blocked(target.x, target.z)) break;
    }
    target.ground = heightAt(target.x, target.z);
    target.state = 'up';
    group.visible = true;
    group.position.set(target.x, target.ground, target.z);
    group.rotation.y = Math.atan2(rider.x - target.x, rider.z - target.z);
    tilt.rotation.x = 0;
    tilt.scale.setScalar(0.01);
  }

  function showTarget(on, rider) {
    if (on && target.state === 'off') place(rider);
    if (!on) {
      target.state = 'off';
      group.visible = false;
    }
  }

  const starGeo = starGeometry();
  const starMat = mat(0x3a3f47, 0.35, 0.9, { envMapIntensity: 1 });
  const stars = [];

  function knock(kind) {
    if (target.state !== 'up') return;
    target.state = 'down';
    target.timer = DOWN_TIME;
    onHit({ kind, x: target.x, z: target.z });
  }

  // `aim` is a world point, or null to throw straight ahead.
  function launch(origin, forward, carry, aim, damage) {
    const vel = new THREE.Vector3();
    if (aim) {
      const time = aim.sub(origin).length() / STAR_SPEED;
      vel.copy(aim).divideScalar(time);
      vel.y += 0.5 * STAR_GRAVITY * time;
    } else {
      vel.copy(forward).multiplyScalar(STAR_SPEED).add(carry);
      vel.y += 2;
    }
    const star = mesh(starGeo, starMat, scene, origin.x, origin.y, origin.z);
    stars.push({ mesh: star, vel, damage, life: STAR_LIFE, stuck: false });
  }

  // where to throw to hit a rival who keeps riding the same way
  function leadFoe(foe, origin) {
    const time = Math.hypot(foe.x - origin.x, foe.z - origin.z) / STAR_SPEED;
    return _aim.set(foe.x + foe.vx * time, foe.ground + FOE_Y, foe.z + foe.vz * time);
  }

  // Throws at the nearest rival or target inside the aim cone, preferring rivals; otherwise straight ahead.
  function throwStar(origin, forward, carry, power) {
    let best = null, bestDist = AIM_RANGE;
    for (const target of targets) {
      if (target.state !== 'up') continue;
      const dx = target.x - origin.x, dz = target.z - origin.z;
      const dist = Math.hypot(dx, dz);
      if (dist < bestDist && dist > 1 && (dx * forward.x + dz * forward.z) / dist > AIM_CONE) { best = target; bestDist = dist; }
    }
    let foe = null;
    for (const f of rivals.active) {
      const dx = f.x - origin.x, dz = f.z - origin.z, dist = Math.hypot(dx, dz);
      if (dist * FOE_BIAS < bestDist && (dist < 3 || (dx * forward.x + dz * forward.z) / dist > AIM_CONE)) { foe = f; bestDist = dist * FOE_BIAS; }
    }
    const aim = foe ? leadFoe(foe, origin) : best ? _aim.set(best.x, best.ground + TARGET_Y, best.z) : null;
    launch(origin, forward, carry, aim, STAR_DAMAGE * power);
  }

  // One star at each of the nearest rivals and targets, all the way round.
  function storm(origin, forward, damage) {
    const near = (o) => Math.hypot(o.x - origin.x, o.z - origin.z);
    const marks = [...rivals.active.map((foe) => ({ foe, dist: near(foe) * FOE_BIAS })),
      ...targets.filter((t) => t.state === 'up').map((target) => ({ target, dist: near(target) }))]
      .filter((m) => m.dist < STORM_RANGE).sort((a, b) => a.dist - b.dist).slice(0, STORM_STARS);
    for (const m of marks) {
      launch(origin, forward, null, m.foe ? leadFoe(m.foe, origin) : _aim.set(m.target.x, m.target.ground + TARGET_Y, m.target.z), damage);
    }
  }

  // Cuts everything within reach of the horse.
  function slashAt(position, { power = 1, reach = 0, damage = SLASH_DAMAGE, kind = 'slash' } = {}) {
    for (const target of targets) {
      if (Math.hypot(target.x - position.x, target.z - position.z) < Math.max(reach, SLASH_REACH)) knock('slash');
    }
    for (const foe of rivals.active) {
      if (Math.hypot(foe.x - position.x, foe.z - position.z) < Math.max(reach, FOE_REACH)) rivals.hurt(foe, damage * power, kind);
    }
  }

  function stepStar(star, dt) {
    const p = star.mesh.position;
    star.vel.y -= STAR_GRAVITY * dt;
    p.addScaledVector(star.vel, dt);
    star.mesh.rotation.y += 32 * dt;
    for (const foe of rivals.active) {
      if (Math.hypot(foe.x - p.x, foe.ground + FOE_Y - p.y, foe.z - p.z) < FOE_RADIUS) {
        rivals.hurt(foe, star.damage, 'star');
        star.life = 0;
        return;
      }
    }
    for (const target of targets) {
      if (target.state !== 'up') continue;
      if (Math.hypot(target.x - p.x, target.ground + TARGET_Y - p.y, target.z - p.z) < HIT_RADIUS) {
        knock('star');
        star.life = 0;
        return;
      }
    }
    if (world.blocked(p.x, p.z) && p.y < heightAt(p.x, p.z) + 4) {
      star.stuck = true; // caught in a trunk or a rock
      return;
    }
    const floor = heightAt(p.x, p.z) + 0.04;
    if (p.y < floor) {
      p.y = floor;
      star.mesh.rotation.x = 1.1;
      star.stuck = true;
    }
  }

  function update(dt, rider) {
    if (target.state !== 'off') {
      const down = target.state === 'down';
      if (down) target.timer -= dt;
      // knocked down, or left behind: stand it up ahead of the rider again
      if ((down && target.timer <= 0) || Math.hypot(target.x - rider.x, target.z - rider.z) > TARGET_LOST) place(rider);
      tilt.rotation.x = damp(tilt.rotation.x, target.state === 'down' ? -1.45 : 0, 9, dt);
      tilt.scale.setScalar(damp(tilt.scale.x, 1, 8, dt));
    }
    for (let i = stars.length - 1; i >= 0; i--) {
      const star = stars[i];
      star.life -= dt;
      // two half steps keep a fast star from tunnelling through a target
      for (let n = 0; n < 2 && !star.stuck && star.life > 0; n++) stepStar(star, dt / 2);
      if (star.life <= 0) {
        scene.remove(star.mesh);
        stars.splice(i, 1);
      }
    }
  }

  function reset() {
    for (const star of stars) scene.remove(star.mesh);
    stars.length = 0;
    showTarget(false);
  }

  return { targets, showTarget, throwStar, storm, slashAt, update, reset };
}
