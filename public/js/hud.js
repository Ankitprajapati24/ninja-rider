import * as THREE from 'three';

const MARKER_FROM = 9, EDGE = 0.86;
const RADAR_RANGE = 60, POPUP_LIFE = 1.1, POPUP_RISE = 1.4, BANNER_TIME = 1100;
const _v = new THREE.Vector3();

// Floating score text over the world, a centre-screen banner, and a heading-up radar.
export function createHud() {
  const layer = document.getElementById('popups');
  const canvas = document.getElementById('radar');
  const g = canvas.getContext('2d');
  const size = canvas.clientWidth || 120;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = canvas.height = size * dpr;
  const popups = [];
  const bannerEl = document.getElementById('banner');
  let bannerTimer = 0;

  // Big centred text for the countdown, combo levels and warnings. Restarting the CSS animation
  // needs a reflow between removing and re-adding the class.
  function banner(text, kind = '') {
    bannerEl.textContent = text;
    bannerEl.className = 'inked';
    void bannerEl.offsetWidth;
    bannerEl.className = `inked show ${kind}`;
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => { bannerEl.className = 'inked'; }, BANNER_TIME);
  }

  function popup(text, x, y, z, kind = '') {
    const el = document.createElement('div');
    el.className = `popup ${kind}`;
    el.textContent = text;
    layer.appendChild(el);
    popups.push({ el, pos: new THREE.Vector3(x, y, z), age: 0 });
  }

  function clear() {
    for (const p of popups) p.el.remove();
    popups.length = 0;
  }

  function updatePopups(dt, camera) {
    for (let i = popups.length - 1; i >= 0; i--) {
      const p = popups[i];
      p.age += dt;
      if (p.age >= POPUP_LIFE) {
        p.el.remove();
        popups.splice(i, 1);
        continue;
      }
      const k = p.age / POPUP_LIFE;
      _v.copy(p.pos);
      _v.y += k * POPUP_RISE;
      _v.project(camera);
      const visible = _v.z < 1 && Math.abs(_v.x) < 1.1 && Math.abs(_v.y) < 1.1;
      p.el.style.opacity = visible ? String(1 - k * k) : '0';
      p.el.style.transform = `translate(-50%, -50%) translate(${((_v.x + 1) / 2) * window.innerWidth}px, ${((1 - _v.y) / 2) * window.innerHeight}px)`;
    }
  }

  // Rider-relative position on the radar; anything out of range sits on the rim.
  function plot(x, z, rider, sin, cos) {
    const dx = x - rider.x, dz = z - rider.z;
    let ahead = dx * sin + dz * cos, left = dx * cos - dz * sin;
    const dist = Math.hypot(ahead, left);
    if (dist > RADAR_RANGE) { ahead *= RADAR_RANGE / dist; left *= RADAR_RANGE / dist; }
    const scale = (size / 2 - 8) / RADAR_RANGE;
    return [size / 2 - left * scale, size / 2 - ahead * scale];
  }

  function drawRadar(rider, orbs, foes) {
    const sin = Math.sin(rider.yaw), cos = Math.cos(rider.yaw), c = size / 2;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, size, size);
    g.fillStyle = 'rgba(21, 17, 14, 0.72)';
    g.strokeStyle = 'rgba(244, 234, 216, 0.25)';
    g.lineWidth = 1;
    g.beginPath();
    g.arc(c, c, c - 1, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    g.beginPath();
    g.arc(c, c, (c - 8) / 2, 0, Math.PI * 2);
    g.stroke();

    g.fillStyle = '#8fd96a';
    for (const o of orbs) {
      if (!o.active) continue;
      const [px, py] = plot(o.x, o.z, rider, sin, cos);
      g.beginPath();
      g.arc(px, py, 2.5, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = '#ff6a4d';
    for (const f of foes) {
      const [px, py] = plot(f.x, f.z, rider, sin, cos);
      g.save();
      g.translate(px, py);
      g.rotate(Math.PI / 4);
      const half = f.boss ? 6.5 : 4.5;
      g.fillRect(-half, -half, half * 2, half * 2);
      g.restore();
    }
    g.fillStyle = '#f4ead8';
    g.beginPath();
    g.moveTo(c, c - 7);
    g.lineTo(c + 5, c + 5);
    g.lineTo(c - 5, c + 5);
    g.closePath();
    g.fill();
  }

  const hpFill = document.getElementById('hpFill'), rageFill = document.getElementById('rageFill');
  const hurtEl = document.getElementById('hurt');
  const shown = { hp: -1, rage: -1 };
  // both 0..1
  const hudEl = document.getElementById('hud'), hpText = document.getElementById('hpText');
  function vitals(hp, rage, points) {
    const h = Math.round(hp * 100), r = Math.round(rage * 100);
    if (h !== shown.hp) { shown.hp = h; hpFill.style.width = `${h}%`; hpText.textContent = Math.ceil(points); hudEl.classList.toggle('low', h <= 30); }
    if (r !== shown.rage) { shown.rage = r; rageFill.style.width = `${r}%`; document.body.classList.toggle('rage-full', r >= 100); }
  }

  // red edges for a moment when the player is hit
  function flash() {
    hurtEl.className = '';
    void hurtEl.offsetWidth;
    hurtEl.className = 'show';
  }

  // --- what to do now, at the top of the screen
  const goal = document.getElementById('objective'), goalTitle = document.getElementById('goalTitle'), goalText = document.getElementById('goalText'), pips = document.getElementById('pips');
  let shownGoal = '';
  function objective(title, text, left = 0, total = 0) {
    const key = `${title}|${text}|${left}|${total}`;
    if (key === shownGoal) return;
    shownGoal = key;
    goalTitle.textContent = title;
    goalTitle.classList.toggle('training', title.startsWith('Training'));
    goalText.textContent = text;
    pips.innerHTML = Array.from({ length: total }, (_, i) => `<svg class="icon ${i < left ? 'up' : 'down'}" aria-hidden="true"><use href="#i-rider"/></svg>`).join('');
    pips.setAttribute('aria-label', total ? `${left} of ${total} enemies left` : '');
    goal.classList.remove('pop');
    void goal.offsetWidth;
    goal.classList.add('pop');
  }

  // --- the warlord's health takes the place of the goal while he is on the field; pass null to hide it
  const bossEl = document.getElementById('boss'), bossFill = document.getElementById('bossFill');
  let shownBoss = null;
  function boss(health) {
    const value = health === null ? null : Math.ceil(health * 100);
    if (value === shownBoss) return;
    shownBoss = value;
    bossEl.hidden = value === null;
    document.body.classList.toggle('boss-fight', value !== null);
    if (value !== null) bossFill.style.width = `${value}%`;
  }

  // --- the whole battle from start to finish; now is the wave being fought, or -1 during training
  const road = document.getElementById('road');
  function progress(now, total) {
    road.replaceChildren(...Array.from({ length: total }, (_, i) => Object.assign(document.createElement('li'), {
      className: i < now ? 'done' : i === now ? 'now' : '' })));
    [...road.children].forEach((li, i) => { li.dataset.n = i < total - 1 ? String(i + 1) : 'Warlord'; });
  }

  // --- a short hint for this very moment: which button to press
  const promptEl = document.getElementById('prompt'), promptKey = document.getElementById('promptKey'), promptText = document.getElementById('promptText');
  let shownPrompt = '';
  function prompt(button, text, kind = '') {
    const key = `${button}|${text}`;
    if (key === shownPrompt) return;
    shownPrompt = key;
    promptEl.hidden = !text;
    promptEl.className = `ingame inked ${kind}`;
    promptKey.textContent = button;
    promptText.textContent = text;
  }

  // --- a marker on every enemy that is far away, or an arrow at the edge when it is out of view
  const markers = document.getElementById('markers'), marks = [];
  function updateMarkers(foes, rider, camera) {
    while (marks.length < foes.length) {
      const el = document.createElement('div');
      el.append(document.createElement('i'), document.createElement('span'));
      markers.append(el);
      marks.push(el);
    }
    marks.forEach((el, i) => {
      const foe = foes[i], dist = foe ? Math.hypot(foe.x - rider.x, foe.z - rider.z) : 0;
      if (!foe) { el.hidden = true; return; }
      _v.set(foe.x, foe.ground + 3.9 * foe.size, foe.z).project(camera);
      const behind = _v.z > 1, inView = !behind && Math.abs(_v.x) < 0.95 && Math.abs(_v.y) < 0.95;
      el.hidden = inView && dist < MARKER_FROM;
      if (el.hidden) return;
      let x = _v.x, y = _v.y;
      if (!inView) {
        if (behind) { x = -x; y = -Math.abs(y) - 0.2; }
        const k = EDGE / Math.max(Math.abs(x), Math.abs(y), 1e-3);
        x *= k;
        y = Math.max(-0.45, Math.min(0.6, y * k)); // clear of the panels and the thumbs
      }
      el.className = `${inView ? 'far' : 'edge'}${foe.boss ? ' boss' : ''}`;
      el.style.transform = `translate(-50%, -50%) translate(${((x + 1) / 2) * window.innerWidth}px, ${((1 - y) / 2) * window.innerHeight}px)`;
      el.firstChild.style.transform = inView ? '' : `rotate(${Math.atan2(x, y)}rad)`;
      const text = `${Math.round(dist)} m`;
      if (el.lastChild.textContent !== text) el.lastChild.textContent = text;
    });
  }

  return { objective, progress, boss, prompt, updateMarkers, vitals, flash, popup, banner, clear, updatePopups, drawRadar };
}
