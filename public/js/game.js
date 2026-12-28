const COUNTDOWN = 3;
const COMBO_WINDOW = 6, COMBO_STEP = 0.5, MAX_MULTIPLIER = 5;
const BEST_KEY = 'ninjaRider.best';
const OVERLAYS = ['menu', 'paused', 'over']; // element ids, named after the state that shows them

// localStorage can be missing or blocked (private windows); the game just forgets the record then.
function loadBest() {
  try { return Number(localStorage.getItem(BEST_KEY)) || 0; } catch { return 0; }
}
function saveBest(value) {
  try { localStorage.setItem(BEST_KEY, String(value)); } catch { /* not persisted */ }
}

const formatTime = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds) % 60).padStart(2, '0')}`;
export const formatScore = (value) => value.toLocaleString('en-US');
const multiplierFor = (combo) => Math.min(MAX_MULTIPLIER, 1 + Math.max(0, combo) * COMBO_STEP);

// The state of one battle, its score, and the menu / countdown / pause / results screens.
// What happens inside the battle is decided in battle.js.
// hooks: { onStart(), onEnd(result), onMenu(), banner(text, kind) }
export function createGame(audio, hooks) {
  const $ = (id) => document.getElementById(id);
  const fresh = () => ({ score: 0, played: 0, combo: 0, comboTime: 0, countdown: COUNTDOWN });
  const freshStats = () => ({ knockouts: 0, waves: 0, dodges: 0, orbs: 0, bestCombo: 0 });
  const game = { state: 'menu', best: loadBest(), ...fresh(), stats: freshStats() };

  function setState(state) {
    game.state = state;
    document.body.dataset.state = state;
    for (const name of OVERLAYS) $(name).hidden = name !== state;
    // every screen opens with its main button chosen, so Enter or Space goes on
    ({ menu: $('startBtn'), paused: $('resumeBtn'), over: $('againBtn') })[state]?.focus({ preventScroll: true });
  }

  function render() {
    $('score').textContent = formatScore(game.score);
    $('comboNow').hidden = game.combo < 2;
    $('comboNow').textContent = `Combo ×${multiplierFor(game.combo)}`;
  }

  function start() {
    audio.unlock();
    Object.assign(game, fresh(), { stats: freshStats() });
    hooks.onStart();
    setState('countdown');
    render();
    hooks.banner(String(COUNTDOWN), 'count');
    audio.countdown(false);
    audio.setIntensity(1);
  }

  // won: every wave is beaten; otherwise the player's health ran out
  function finish(won) {
    const record = game.score > game.best, { stats } = game;
    if (record) {
      game.best = game.score;
      saveBest(game.best);
    }
    $('overTitle').textContent = won ? 'Victory!' : 'Defeated';
    $('overText').textContent = won ? 'The warlord has fallen. The valley is free.'
      : `${stats.waves < stats.totalWaves ? `You beat ${stats.waves} of ${stats.totalWaves} waves.` : 'You beat every wave, but the warlord won.'} Jump when you see the red ! to dodge.`;
    $('over').classList.toggle('won', won);
    $('finalScore').textContent = formatScore(game.score);
    $('finalBest').textContent = $('menuBest').textContent = formatScore(game.best);
    $('newBest').hidden = !record;
    $('statKos').textContent = stats.knockouts;
    $('statWaves').textContent = `${Math.min(stats.waves, stats.totalWaves)}/${stats.totalWaves}`;
    $('statDodges').textContent = stats.dodges;
    $('statCombo').textContent = `×${multiplierFor(stats.bestCombo - 1)}`;
    $('statTime').textContent = formatTime(game.played);
    setState('over');
    audio.setIntensity(0);
    if (won) audio.record(); else audio.over();
    hooks.onEnd({
      score: game.score, duration: Math.round(game.played), knockouts: stats.knockouts,
      targets: 0, gold: 0, hurdles: 0, orbs: stats.orbs, bestCombo: multiplierFor(stats.bestCombo - 1),
    });
  }

  function toMenu() {
    setState('menu');
    audio.setIntensity(0);
    hooks.onMenu();
  }

  function pause() { if (game.state === 'playing') setState('paused'); }
  function resume() { if (game.state === 'paused') setState('playing'); }

  // Adds `base` points scaled by the current combo and extends the combo.
  function award(base) {
    const mult = multiplierFor(game.combo), points = Math.round((base * mult) / 10) * 10;
    game.score += points;
    game.combo++;
    game.comboTime = COMBO_WINDOW;
    game.stats.bestCombo = Math.max(game.stats.bestCombo, game.combo);
    render();
    return { points, mult };
  }

  function breakCombo() {
    game.combo = 0;
    game.comboTime = 0;
    render();
  }

  function updateCountdown(dt) {
    const before = Math.ceil(game.countdown);
    game.countdown -= dt;
    const after = Math.ceil(game.countdown);
    if (after === before) return;
    if (after > 0) {
      hooks.banner(String(after), 'count');
      audio.countdown(false);
    } else {
      audio.countdown(true);
      setState('playing');
    }
  }

  function update(dt) {
    if (game.state === 'countdown') return updateCountdown(dt);
    if (game.state !== 'playing') return;
    game.played += dt;
    if (game.comboTime > 0) {
      game.comboTime -= dt;
      if (game.comboTime <= 0) breakCombo();
    }
  }

  $('resumeBtn').addEventListener('click', resume);
  $('pauseBtn').addEventListener('click', pause);
  $('menuBest').textContent = formatScore(game.best);
  setState('menu');
  render();

  return {
    get state() { return game.state; },
    get played() { return game.played; },
    stats: () => game.stats,
    start, finish, toMenu, pause, resume, award, breakCombo, update,
  };
}
