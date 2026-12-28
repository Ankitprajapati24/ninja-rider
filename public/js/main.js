import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { clamp, damp, smoothstep } from './util.js';
import { createWorld } from './world.js';
import { createSky } from './sky.js';
import { createWater } from './water.js';
import { createWeather } from './weather.js';
import { rideHeight, inWater } from './land.js';
import { createMount } from './mount.js';
import { createRivals } from './rivals.js';
import { createPost } from './post.js';
import { createQuality } from './quality.js';
import { timeById } from './times.js';
import { FIGHTERS, fighterById } from './fighters.js';
import { takePortraits } from './portraits.js';
import { createCombat } from './combat.js';
import { createBattle, WAVES } from './battle.js';
import { createOrbs } from './orbs.js';
import { createEffects } from './effects.js';
import { createAudio } from './audio.js';
import { createGame } from './game.js';
import { createHud } from './hud.js';
import { createApi } from './api.js';
import { createUi } from './ui.js';

const WALK = 1.7, TROT = 4.3, GALLOP = 12;
const ACCEL = 5, BRAKE = 6.5, JUMP_SPEED = 5.4, GRAVITY = 13, REAR_TIME = 1.9;
const RIDER_RADIUS = 0.55;
const HIT_POINTS = 50, KO_POINTS = 500, BOSS_POINTS = 3000, WAVE_POINTS = 500, DODGE_POINTS = 100;
const MAX_RAGE = 100, RAGE = { slash: 22, star: 12, target: 7, orb: 10, hurt: 9, dodge: 12 };
const STICK_DEAD = 0.2;
const ORB_HEAL = 25, WAVE_HEAL = 0.4, LOW_HEALTH = 0.3, FALL_TIME = 1.6, SPECIAL_TICK = 0.12;
const BASE_FOV = 54, GALLOP_FOV = 64,
  // the camera: behind and just above the right shoulder, further back at a gallop and in a fight
  NEAR_DIST = 4.6, FAR_DIST = 6.3, FIGHT_DIST = 1.1, SHOULDER = 0.75, LOOK_HEIGHT = 2.1, LOOK_AHEAD = 1.5, TILT = 1.46, FIGHT_RANGE = 11,
  MOON_CAP = 40, WADE = 0.5, MAX_PIXELS = 1.1e6, LOBBY_FROM = [2.3, 1.75, 4.7], LOBBY_LOOK = 1.35, LOBBY_LIFT = 0.13, WARM_UP = 3;
const UP = new THREE.Vector3(0, 1, 0);
const ONE_SHOT = { Space: 'jump', KeyR: 'rear', KeyF: 'slash', KeyG: 'throw', KeyE: 'special' };
const SCROLL_KEYS = ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
const TARGET_CHIPS = [0xc9b27a, 0xb3261e, 0xe9dfc8, 0x6e5236];

function start() {
  const phone = window.matchMedia('(pointer: coarse)').matches;
  // smoothing happens in the glow pipeline (post.js), so the canvas itself does not need it
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  let maxRatio = phone ? 1.5 : 2;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  document.body.prepend(renderer.domElement);

  const scene = new THREE.Scene();

  const camera = new THREE.PerspectiveCamera(BASE_FOV, window.innerWidth / window.innerHeight, 0.1, 1200);
  camera.layers.enable(1); // layer 1 holds what the lake should not mirror
  camera.position.set(4.4, 2.9, -6.4);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 1.6, 0);
  controls.enablePan = false;
  controls.enableDamping = true;
  controls.minDistance = 1.5;
  controls.maxDistance = 28;
  controls.maxPolarAngle = Math.PI / 2 - 0.04;
  controls.autoRotateSpeed = 0.7;
  let dragging = false, chaseHold = 0;
  controls.addEventListener('start', () => { dragging = true; });
  controls.addEventListener('end', () => { dragging = false; chaseHold = 1.5; });

  const START = { x: 0, z: 0, y: 0, vy: 0, yaw: 0, speed: 0, turn: 0, rearT: -1, grounded: true, down: 0, rage: 0, ground: 0 };
  const clock = new THREE.Clock();
  const rider = { ...START, hp: 100 };
  const stick = { active: false, x: 0, y: 0 }; // the phone thumb stick, each axis -1..1
  let special = null, hitStop = 0, lift = 0; // lift: the ground height the camera follows, smoothed
  const motion = { stride: 0, rear: 0, tuck: 0, pitch: 0, turn: 0, feet: [0, 0, 0, 0] };
  const forward = new THREE.Vector3(0, 0, 1);
  const handPos = new THREE.Vector3(), offset = new THREE.Vector3(), follow = new THREE.Vector3();
  const bladeBase = new THREE.Vector3(), bladeTip = new THREE.Vector3();
  const keys = new Set();

  // --- world, actors and game rules
  const audio = createAudio();
  const api = createApi();
  const hud = createHud();
  const effects = createEffects(scene, camera);
  const world = createWorld(scene, phone);
  const water = createWater(scene, world.terrain);
  const weather = createWeather(scene);
  const sky = createSky(scene, renderer);
  const rivals = createRivals(scene, world, { onStrikePlayer, onDodge, onHurt: onRivalHurt, onKo: onRivalKo, onSwing: () => audio.slash() });
  const combat = createCombat(scene, world, rivals, onTargetHit);
  const orbs = createOrbs(scene, world, onOrb);
  const mount = createMount(scene, FIGHTERS[0], {
    onStrike: () => combat.slashAt(horse.root.position, { power: mount.fighter.power }),
    onRelease: () => {
      mount.rider.throwHand.getWorldPosition(handPos);
      combat.throwStar(handPos, forward, offset.copy(forward).multiplyScalar(rider.speed), mount.fighter.power);
      audio.throwStar();
    },
  });
  const { horse } = mount;
  const game = createGame(audio, {
    onStart() {
      resetRound();
      game.stats().totalWaves = WAVES.length - 1; // the warlord is counted on his own
      battle.begin(ui.training);
    },
    onMenu: () => {
      resetRound();
      showLobby();
    },
    onEnd: (result) => {
      keys.clear();
      battle.stop();
      ui.roundOver(result);
    },
    banner: hud.banner,
  });
  const ui = createUi({ api, game, audio, onFighter: showFighter, onSkip: () => battle.skip(), onTime: setTime });
  api.visit();

  // In the lobby the chosen fighter sits on the horse, seen from the front, and shows off a swing.
  function showFighter(id) {
    mount.setFighter(fighterById(id));
    if (game.state !== 'menu') return;
    rider.rearT = 0;
    setTimeout(() => { if (game.state === 'menu') mount.rider.slash(); }, 2000);
  }
  function showLobby() {
    controls.target.set(0, LOBBY_LOOK, 0);
    camera.position.set(...LOBBY_FROM);
    if (window.innerWidth < window.innerHeight) camera.position.multiplyScalar(1.4).setY(LOBBY_FROM[1]);
    view.lobby = true;
    resize();
  }

  function setTime(id) {
    const time = timeById(id);
    sky.setTime(time, clock.elapsedTime);
    world.setTime(time);
    weather.setRain(time.rain > 0);
    water.setRain(time.rain > 0);
    audio.setRain(time.rain > 0);
  }

  const post = createPost(renderer, scene, camera, phone);
  const quality = createQuality([
    () => water.setReflections(false),
    () => post.setBlur(false),
    () => world.terrain.thinGrass(),
    () => { maxRatio = renderer.getPixelRatio() * 0.75; resize(); },
    () => post.setBloom(false),
  ]);
  new RGBELoader().load('assets/night-sky.hdr', (night) => {
    // the moon in the photo is bright enough to white out the glow, so cap it (half floats sort like integers)
    const cap = THREE.DataUtils.toHalfFloat(MOON_CAP), one = THREE.DataUtils.toHalfFloat(1), data = night.image.data;
    for (let i = 0; i < data.length; i++) data[i] = Math.min(data[i], i % 4 === 3 ? one : cap);
    sky.setNight(night);
    setTime(ui.time);
    takePortraits(renderer, scene.environment, ui.setPortrait);
  });

  // heights are above the ground at that spot
  const popup = (text, x, y, z, kind) => hud.popup(text, x, y + rideHeight(x, z), z, kind);
  const scoreLabel = ({ points, mult }) => `+${points}${mult > 1 ? ` ×${mult}` : ''}`;

  function onTargetHit(hit) {
    effects.burst(hit.x, 1.75, hit.z, TARGET_CHIPS, 26, 5);
    effects.shake(hit.kind === 'slash' ? 0.25 : 0.12);
    audio.hit();
    battle.did(hit.kind);
  }

  // --- fighting
  function addRage(amount) {
    if (special || rider.rage >= MAX_RAGE) return;
    rider.rage = Math.min(MAX_RAGE, rider.rage + amount);
    if (rider.rage < MAX_RAGE) return;
    hud.banner(mount.fighter.special.name, 'rage');
    audio.rageReady();
  }

  function onRivalHurt(foe, damage, kind) {
    effects.burst(foe.x, 2, foe.z, [0xffd9a0, 0xff7a3a, 0xffffff], 14, 5);
    effects.shake(kind === 'star' ? 0.1 : 0.28);
    if (kind !== 'star') hitStop = 0.06;
    audio.clash();
    if (game.state !== 'playing') return;
    addRage(RAGE[kind] ?? 0);
    game.award(HIT_POINTS);
    popup(`-${damage}`, foe.x, 2.9, foe.z, 'hurt');
  }

  function onRivalKo(foe, kind) {
    effects.burst(foe.x, 2, foe.z, [0xffd75a, 0xff5a2a, 0xffffff], 44, 8);
    effects.ring(foe.x, foe.z, 0xffa040, 5);
    effects.shake(0.45);
    hitStop = 0.12;
    audio.ko();
    if (game.state !== 'playing') return;
    game.stats().knockouts++;
    addRage(RAGE[kind] ?? 0);
    popup(`K.O. ${scoreLabel(game.award(foe.boss ? BOSS_POINTS : KO_POINTS))}`, foe.x, 3.1, foe.z, 'gold');
  }

  function onStrikePlayer(foe, damage) {
    if (game.state !== 'playing' || rider.down > 0 || special) return;
    rider.hp = Math.max(0, rider.hp - damage);
    addRage(RAGE.hurt);
    hud.flash();
    popup(`-${damage}`, rider.x, 3, rider.z, 'miss');
    effects.burst(rider.x, 2, rider.z, [0xff3a2a, 0xffffff], 14, 4);
    effects.shake(0.4);
    audio.hurt();
    if (rider.hp > 0) return;
    rider.down = FALL_TIME; // moveRider ends the battle when this runs out
    rider.rearT = 0;
    hud.banner('Defeated', 'warn');
    effects.ring(rider.x, rider.z, 0xff3a2a, 4);
  }

  function onDodge(foe) {
    if (game.state !== 'playing') return;
    addRage(RAGE.dodge);
    game.stats().dodges++;
    popup(`Dodged! ${scoreLabel(game.award(DODGE_POINTS))}`, foe.x, 3, foe.z, 'orb');
    audio.clear();
  }

  function startSpecial() {
    if (rider.rage < MAX_RAGE || special) return;
    const move = mount.fighter.special;
    rider.rage = 0;
    audio.special();
    effects.shake(0.35);
    effects.ring(rider.x, rider.z, mount.fighter.accent, move.kind === 'slam' ? move.reach : 6);
    if (move.kind === 'storm') {
      mount.rider.throwStar();
      combat.storm(offset.set(rider.x, rider.ground + 2.2, rider.z).clone(), forward, move.damage);
    } else if (move.kind === 'slam') {
      mount.rider.slash();
      effects.puff(rider.x, rider.z, 7, 26, 0xb09c78);
      combat.slashAt(rider, { reach: move.reach, damage: move.damage, kind: 'special' });
    } else {
      special = { move, left: move.time, tick: 0 };
    }
  }

  // dash specials keep cutting for as long as they last
  function updateSpecial(dt) {
    if (!special) return;
    special.left -= dt;
    special.tick -= dt;
    if (special.tick <= 0) {
      special.tick = SPECIAL_TICK;
      if (!mount.rider.busy) mount.rider.slash();
      combat.slashAt(rider, { reach: special.move.reach, damage: special.move.damage, kind: 'special' });
      effects.sparkle(rider.x, 1.6, rider.z, mount.fighter.accent, 8, 4);
    }
    if (special.left <= 0) special = null;
  }

  function onOrb(orb) {
    game.stats().orbs++;
    rider.hp = Math.min(mount.fighter.health, rider.hp + ORB_HEAL);
    popup(`+${ORB_HEAL} health`, orb.x, orb.y + 0.5, orb.z, 'heal');
    effects.sparkle(orb.x, orb.y, orb.z, 0x7dff9a, 24, 4);
    audio.orb();
  }

  // --- the battle: training, waves, winning and losing
  const battle = createBattle(audio, phone, {
    banner: hud.banner,
    objective: hud.objective,
    progress: hud.progress,
    spawn: (wave) => rivals.spawnWave(wave, rider, mount.fighter),
    target: (on) => combat.showTarget(on, rider),
    foesLeft: () => rivals.active.length,
    onCleared(count) {
      game.stats().waves = count;
      const { points } = game.award(WAVE_POINTS);
      rider.hp = Math.min(mount.fighter.health, rider.hp + mount.fighter.health * WAVE_HEAL);
      hud.banner(count < WAVES.length ? `Wave ${count} cleared` : 'The warlord falls!', 'combo');
      popup(`+${points}`, rider.x, 3.2, rider.z, 'gold');
      audio.gold();
    },
    onWin: () => game.finish(true),
  });

  // One hint at a time: the button that matters most right now.
  function showHint() {
    const near = rivals.active.map((f) => ({ f, d: Math.hypot(f.x - rider.x, f.z - rider.z) })).sort((a, b) => a.d - b.d)[0];
    const button = (key, label) => (phone ? label : key);
    if (rivals.active.some((f) => f.state === 'windup')) hud.prompt(button('Space', 'Jump'), 'Dodge now!', 'danger');
    else if (rider.rage >= MAX_RAGE) hud.prompt(button('E', 'Rage'), mount.fighter.special.name, 'rage');
    else if (near && near.d < 4.5 * near.f.size) hud.prompt(button('F', 'Slash'), 'Strike!');
    else if (rider.hp < mount.fighter.health * LOW_HEALTH) hud.prompt('!', 'Low health: ride into a green light');
    else if (near && near.d < 30) hud.prompt(button('G', 'Star'), 'Throw a star');
    else hud.prompt('', '');
  }

  function resetRound() {
    Object.assign(rider, START, { hp: mount.fighter.health });
    special = null;
    keys.clear();
    rivals.reset();
    hud.clear();
    combat.reset();
    orbs.reset(rider);
    lift = 0;
    Object.assign(view, { lead: 0, side: SHOULDER, fight: 0, bias: 0, clear: 1, lobby: false });
    resize();
    world.terrain.refill(0, 0);
    forward.set(0, 0, 1);
    camera.position.set(-SHOULDER, LOOK_HEIGHT + 1, -NEAR_DIST);
    controls.target.set(-SHOULDER, LOOK_HEIGHT, 0);
    chaseHold = 0;
  }
  orbs.reset(rider);

  // --- input: keyboard and the on-screen buttons share one key set
  const held = (...codes) => game.state === 'playing' && codes.some((code) => keys.has(code));
  function press(code) {
    const action = ONE_SHOT[code], ninja = mount.rider;
    if (rider.down > 0) return;
    if (action === 'jump' && rider.grounded && rider.rearT < 0) {
      rider.vy = JUMP_SPEED;
      rider.grounded = false;
      audio.jump();
      battle.did('jump');
    } else if (action === 'rear' && rider.grounded && rider.rearT < 0 && rider.speed < 2.5) {
      rider.rearT = 0;
    } else if (action === 'slash' && !ninja.busy) {
      ninja.slash();
      audio.slash();
    } else if (action === 'throw' && !ninja.busy) {
      ninja.throwStar();
    } else if (action === 'special') {
      startSpecial();
    }
  }

  // the first tap or key anywhere is allowed to start sound
  window.addEventListener('pointerdown', () => audio.unlock(), { once: true });
  window.addEventListener('keydown', (e) => {
    // typing a name or feedback must not steer the horse
    if (ui.dialogOpen || e.target.closest?.('input, textarea, select, [contenteditable]')) return;
    if (SCROLL_KEYS.includes(e.code)) e.preventDefault();
    if (e.repeat) return;
    audio.unlock();
    if (e.code === 'Enter' && game.state === 'over' && !e.target.closest?.('button')) return ui.playAgain();
    if (e.code === 'KeyP' || e.code === 'Escape') return game.state === 'paused' ? game.resume() : game.pause();
    if (e.code === 'KeyM') return ui.toggleMute();
    if (e.code === 'KeyT') return ui.restart();
    if (game.state !== 'playing') return;
    keys.add(e.code);
    lightKey(e.code, true);
    press(e.code);
  });
  // the key list at the bottom lights up the keys being pressed
  function lightKey(code, on) {
    document.querySelector(`#keys [data-key="${code.replace('ShiftRight', 'ShiftLeft')}"]`)?.classList.toggle('down', on);
  }
  window.addEventListener('keyup', (e) => { keys.delete(e.code); lightKey(e.code, false); });
  window.addEventListener('blur', () => {
    for (const code of keys) lightKey(code, false);
    keys.clear();
    game.pause();
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) game.pause(); });
  for (const button of document.querySelectorAll('button[data-key]')) {
    const code = button.dataset.key;
    const release = () => { keys.delete(code); button.classList.remove('down'); };
    button.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (game.state !== 'playing') return;
      button.setPointerCapture(e.pointerId);
      button.classList.add('down');
      keys.add(code);
      press(code);
    });
    button.addEventListener('pointerup', release);
    button.addEventListener('pointercancel', release);
    button.addEventListener('lostpointercapture', release);
    button.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  bindStick(stick, () => game.state === 'playing');

  function moveRider(dt) {
    if (rider.down > 0) {
      rider.down -= dt;
      if (rider.down <= 0) return game.finish(false);
    }
    const rearing = rider.rearT >= 0 || rider.down > 0;
    const boost = special ? special.move.speed : 0;
    let target = 0;
    if (!rearing) {
      if (held('ShiftLeft', 'ShiftRight')) target = GALLOP;
      else if (held('KeyW', 'ArrowUp')) target = TROT;
      else if (held('KeyS', 'ArrowDown')) target = WALK;
      if (stick.active) {
        const push = Math.hypot(stick.x, stick.y);
        target = stick.y > 0.5 ? WALK : push > 0.75 ? GALLOP : push > 0.25 ? TROT : 0;
      }
      target = boost || target * mount.fighter.speed * (inWater(rider.x, rider.z) ? WADE : 1);
    }
    const rate = (boost ? 60 : target > rider.speed ? ACCEL : BRAKE) * dt;
    rider.speed += clamp(target - rider.speed, -rate, rate);

    const steer = rearing ? 0 : stick.active ? clamp(-Math.sign(stick.x) * Math.max(0, Math.abs(stick.x) - STICK_DEAD) * 1.4, -1, 1)
      : (held('KeyA', 'ArrowLeft') ? 1 : 0) - (held('KeyD', 'ArrowRight') ? 1 : 0);
    rider.turn = damp(rider.turn, steer, 6, dt);
    const agility = (rider.grounded ? 1 : 0.35) * (1.5 - 0.5 * smoothstep(0, GALLOP, rider.speed));
    rider.yaw += rider.turn * agility * dt;
    forward.set(Math.sin(rider.yaw), 0, Math.cos(rider.yaw));
    if (rider.speed > 1) battle.did('ride', rider.speed * dt);
    rider.x += forward.x * rider.speed * dt;
    rider.z += forward.z * rider.speed * dt;

    const bump = world.collide(rider, RIDER_RADIUS);
    if (bump > 0.25) {
      // running into a trunk or a rock stops the horse, and is felt at speed
      if (bump > 0.6 && rider.speed > 7 && game.state === 'playing') {
        effects.shake(0.35);
        audio.knock();
      }
      rider.speed *= bump > 0.6 ? Math.exp(-14 * dt) : Math.exp(-3 * dt);
    }

    if (!rider.grounded) {
      rider.vy -= GRAVITY * dt;
      rider.y += rider.vy * dt;
      if (rider.y <= 0) {
        rider.y = 0; rider.vy = 0; rider.grounded = true;
        audio.land();
        effects.puff(rider.x - forward.x * 0.5, rider.z - forward.z * 0.5, 1.2, 7);
        effects.shake(0.08);
      }
    }
    if (rider.rearT >= 0) {
      rider.rearT += dt / REAR_TIME;
      if (rider.rearT >= 1) rider.rearT = -1;
    }
    const u = Math.max(0, rider.rearT);
    motion.rear = smoothstep(0, 0.3, u) * (1 - smoothstep(0.72, 1, u));
    motion.tuck = damp(motion.tuck, rider.grounded ? 0 : clamp(rider.y / 0.6, 0, 1), 12, dt);
    motion.pitch = damp(motion.pitch, rider.grounded ? 0 : clamp(-rider.vy * 0.045, -0.3, 0.3), 10, dt);
    motion.turn = rider.turn;
    // stepping in place while turning on the spot
    motion.stride = Math.max(rider.speed, Math.abs(rider.turn) * 0.9);

    mount.place(rider, -rider.turn * rider.speed * 0.018, motion, dt);
    lift = damp(lift, rider.ground, 9, dt);
  }

  const orbit = new THREE.Spherical(), view = { lobby: false, lead: 0, side: 0, fight: 0, bias: 0, clear: 1 };
  function moveCamera(dt) {
    if (game.state === 'menu') {
      controls.update();
      return;
    }
    const pace = smoothstep(TROT, GALLOP, rider.speed), riding = game.state === 'playing' || game.state === 'countdown';
    // the closest rival pulls the view a little toward it, so a fight stays in frame
    let foe = null, near = FIGHT_RANGE;
    for (const f of rivals.active) {
      const d = Math.hypot(f.x - rider.x, f.z - rider.z);
      if (d < near) { near = d; foe = f; }
    }
    const toward = foe ? Math.atan2(foe.x - rider.x, foe.z - rider.z) - rider.yaw : 0;
    view.bias = damp(view.bias, foe ? clamp(Math.atan2(Math.sin(toward), Math.cos(toward)), -1.2, 1.2) * 0.4 : 0, 2.5, dt);
    view.fight = damp(view.fight, foe ? 1 : 0, 2.5, dt);
    view.lead = damp(view.lead, riding ? LOOK_AHEAD * pace : 0, 3, dt);
    view.side = damp(view.side, riding ? SHOULDER : 0, 4, dt);

    // -x is the rider's right
    follow.set(rider.x + forward.x * view.lead - forward.z * view.side, lift + LOOK_HEIGHT + rider.y * 0.6, rider.z + forward.z * view.lead + forward.x * view.side);
    camera.position.add(offset.copy(follow).sub(controls.target));
    controls.target.copy(follow);
    chaseHold = Math.max(0, chaseHold - dt);
    if (riding && !dragging && chaseHold === 0) {
      orbit.setFromVector3(offset.copy(camera.position).sub(follow));
      orbit.radius /= view.clear; // undo last frame's squeeze past a tree
      const diff = rider.yaw + view.bias + Math.PI - orbit.theta;
      orbit.theta += Math.atan2(Math.sin(diff), Math.cos(diff)) * (1 - Math.exp(-(1.6 + 1.8 * smoothstep(0.8, 6, rider.speed)) * dt));
      orbit.phi = damp(orbit.phi, TILT - 0.06 * view.fight, 3, dt);
      const tall = camera.aspect < 1 ? 1.3 : 1;
      orbit.radius = damp(orbit.radius, (NEAR_DIST + (FAR_DIST - NEAR_DIST) * pace + FIGHT_DIST * view.fight) * tall, 3, dt);
      camera.position.setFromSpherical(orbit).add(follow);
      const clear = Math.max(0.35, world.clearView(follow, camera.position));
      view.clear = clear < view.clear ? clear : damp(view.clear, clear, 3, dt); // in at once, out slowly
      camera.position.sub(follow).multiplyScalar(view.clear).add(follow);
    } else {
      view.clear = 1;
    }
    controls.update();
    // never let a hillside or the lake swallow the camera
    camera.position.y = Math.max(camera.position.y, rideHeight(camera.position.x, camera.position.z) + 1.1);
    // a slightly wider view at a gallop sells the speed
    const fov = damp(camera.fov, BASE_FOV + (GALLOP_FOV - BASE_FOV) * smoothstep(TROT, GALLOP, rider.speed), 3, dt);
    if (Math.abs(fov - camera.fov) > 0.01) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  }

  // big screens are drawn with a fixed number of pixels and scaled up, so they do not run slower
  function resize() {
    const fit = Math.sqrt(MAX_PIXELS / (window.innerWidth * window.innerHeight));
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, maxRatio, fit));
    const w = window.innerWidth, h = window.innerHeight;
    camera.aspect = w / h;
    // in a tall lobby the panels sit below, so the rider moves up and further away
    if (view.lobby && w < h) camera.setViewOffset(w, h, 0, h * LOBBY_LIFT, w, h);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    post.setSize(window.innerWidth, window.innerHeight);
  }
  window.addEventListener('resize', resize);
  showLobby();

  // shadows are redrawn on the frames when the road's reflection is not
  renderer.shadowMap.autoUpdate = false;
  let shadowFrame = 0;
  let time = 0, lastSteps = 0;
  renderer.setAnimationLoop(() => {
    const delta = clock.getDelta(), frame = Math.min(delta, 0.05);
    // a paused game freezes the simulation but the camera can still be orbited;
    // a heavy blow slows everything for an instant so it is felt
    hitStop = Math.max(0, hitStop - frame);
    const dt = game.state === 'paused' ? 0 : hitStop > 0 ? frame * 0.12 : rider.down > 0 ? frame * 0.5 : frame;
    // the first seconds are uneven while the graphics card prepares, so they do not count
    if (game.state === 'playing' && game.played > WARM_UP) quality.update(delta);
    time += dt;
    game.update(dt);
    const playing = game.state === 'playing';
    if (dt > 0) {
      moveRider(dt);
      mount.update(dt, time, motion);
      if (playing) updateSpecial(dt);
      if (playing) battle.update(dt);
      rivals.update(dt, time, rider, playing);
      const ninja = mount.rider;
      ninja.bladeBase.getWorldPosition(bladeBase);
      ninja.bladeTip.getWorldPosition(bladeTip);
      effects.updateTrail(ninja.swinging && !special, bladeBase, bladeTip);
      combat.update(dt, rider);
      orbs.update(dt, time, rider, playing);
      orbs.show(game.state !== 'menu');
      effects.update(dt);
      if (horse.gait.steps !== lastSteps) {
        lastSteps = horse.gait.steps;
        if (rider.grounded) {
          if (playing) audio.hoof(smoothstep(0, GALLOP, rider.speed));
          if (rider.speed > TROT) effects.puff(rider.x - forward.x * 0.7, rider.z - forward.z * 0.7, 0.6, 2, 0xb09c78);
        }
      }
    }
    world.update(dt, time, horse.root.position);
    weather.update(time, camera);
    sky.update(time, camera);
    controls.autoRotate = game.state === 'over';
    effects.removeShake();
    moveCamera(frame);
    effects.applyShake(frame);
    rivals.faceCamera(camera);
    hud.updatePopups(dt, camera);
    if (playing || game.state === 'countdown') {
      hud.drawRadar(rider, orbs.list, rivals.active);
      hud.updateMarkers(rivals.active, rider, camera);
      if (playing) showHint();
      hud.vitals(rider.hp / mount.fighter.health, rider.rage / MAX_RAGE, rider.hp);
      const warlord = rivals.active.find((f) => f.boss);
      hud.boss(warlord ? warlord.hp / warlord.maxHp : null);
    }
    water.update(time, rider.x, rider.z, camera, scene.fog.color, renderer);
    renderer.shadowMap.needsUpdate = shadowFrame++ % 2 === 1;
    post.render(playing ? smoothstep(TROT + 2, GALLOP, rider.speed) : 0, [rider, ...rivals.active]);
  });
  window.__started = true;
}

// The stick appears wherever the left thumb lands: further out is faster, sideways steers.
function bindStick(stick, enabled) {
  const zone = document.getElementById('stickZone'), base = document.getElementById('stick'), knob = document.getElementById('knob');
  const REACH = 56;
  let pointer = null, cx = 0, cy = 0;
  const release = (e) => {
    if (e && e.pointerId !== pointer) return;
    pointer = null;
    Object.assign(stick, { active: false, x: 0, y: 0 });
    base.classList.remove('on');
  };
  const move = (e) => {
    if (e.pointerId !== pointer) return;
    const dx = e.clientX - cx, dy = e.clientY - cy, k = Math.min(1, REACH / (Math.hypot(dx, dy) || 1));
    stick.x = (dx * k) / REACH;
    stick.y = (dy * k) / REACH;
    knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
  };
  zone.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (pointer !== null || !enabled()) return;
    pointer = e.pointerId;
    zone.setPointerCapture(pointer);
    cx = e.clientX;
    cy = e.clientY;
    base.style.left = `${cx}px`;
    base.style.top = `${cy}px`;
    base.classList.add('on');
    stick.active = true;
    move(e);
  });
  zone.addEventListener('pointermove', move);
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) zone.addEventListener(type, release);
  window.addEventListener('blur', () => release());
}

try {
  start();
} catch (err) {
  console.error(err);
  document.getElementById('errorText').textContent = err.message;
  document.getElementById('error').hidden = false;
}
