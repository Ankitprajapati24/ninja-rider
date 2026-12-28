// The story of one battle: a short training for a new player, then four waves and the final battle, each announced,
// with a moment to breathe between them. One clear goal at a time is shown at the top of the screen.
const REST = 3.2, FIRST_REST = 1.2, CLEARED = 1.6;

// from: where each rival first appears, in radians from straight ahead (+ is left). Never behind.
export const WAVES = [
  { title: 'A lone rider', from: [0], hp: 0.8 },
  { title: 'Two riders', from: [0.55, -0.55], hp: 0.9 },
  { title: 'Riders on both sides', from: [1.2, -1.2, 0], hp: 1 },
  { title: 'The elite guard', from: [0.35, -0.35, 1.3], hp: 1.2 },
  { title: 'The warlord', from: [0, 0.9, -0.9], hp: 1, boss: true },
];

// Each step teaches one thing and waits until the player has done it.
// on: the event that completes it; count: how many times (or metres, for 'ride')
const LESSONS = [
  { on: 'ride', count: 30, title: 'Ride', keys: 'Hold Shift to gallop (W is slower). A and D, or ← →, to turn.', touch: 'Drag your left thumb. Further is faster.' },
  { on: 'jump', count: 1, title: 'Jump', keys: 'Press Space to jump.', touch: 'Tap Jump.' },
  { on: 'star', count: 1, title: 'Throw a star', keys: 'Ride toward the target and press G.', touch: 'Ride toward the target and tap Star.', target: true },
  { on: 'slash', count: 1, title: 'Use your sword', keys: 'Ride right up to the target and press F.', touch: 'Ride right up to the target and tap Slash.', target: true },
  { on: 'wait', count: 4, title: 'Remember', keys: 'When a rival shows a red ! press Space to dodge.', touch: 'When a rival shows a red ! tap Jump to dodge.' },
];

// hooks: { banner(text, kind), objective(title, detail, left, total), progress(now, total), onCleared(wave), onWin(), spawn(wave), target(on), foesLeft() }
export function createBattle(audio, touch, hooks) {
  let phase = 'idle', wave = 0, timer = 0, lesson = 0, progress = 0;

  function showLesson() {
    const step = LESSONS[lesson];
    progress = 0;
    hooks.target(Boolean(step.target));
    hooks.objective(`Training ${lesson + 1}/${LESSONS.length}: ${step.title}`, touch ? step.touch : step.keys);
  }

  // four waves, then the final battle
  const name = () => (WAVES[wave].boss ? 'Final battle' : `Wave ${wave + 1} of ${WAVES.length - 1}`);

  function rest(seconds) {
    phase = 'rest';
    hooks.progress(wave, WAVES.length);
    timer = seconds;
    hooks.objective(name(), wave === 0 ? 'Start! Beat 4 waves, then the warlord to win.' : `Get ready: ${WAVES[wave].title.toLowerCase()}.`);
  }

  function startWave() {
    const next = WAVES[wave];
    phase = 'fight';
    hooks.spawn(next);
    hooks.banner(next.boss ? 'The warlord!' : `Wave ${wave + 1}`, next.boss ? 'warn' : 'wave');
    audio.horn();
    if (next.boss) audio.setIntensity(2);
  }

  function endTraining() {
    hooks.target(false);
    hooks.banner('Now fight!', 'wave');
    rest(REST);
  }

  return {
    get phase() { return phase; },
    begin(training) {
      wave = lesson = 0;
      hooks.target(false);
      if (!training) return rest(FIRST_REST);
      phase = 'training';
      hooks.progress(-1, WAVES.length);
      showLesson();
    },
    stop() {
      phase = 'idle';
      hooks.target(false);
    },
    skip() { if (phase === 'training') endTraining(); },

    // Something the player just did: 'ride' (metres), 'jump', 'star', 'slash'.
    did(event, amount = 1) {
      if (phase !== 'training' || LESSONS[lesson].on !== event) return;
      progress += amount;
      if (progress < LESSONS[lesson].count) return;
      audio.clear();
      if (++lesson < LESSONS.length) showLesson(); else endTraining();
    },

    update(dt) {
      if (phase === 'training') return this.did('wait', dt);
      if (phase === 'rest') {
        timer -= dt;
        if (timer <= 0) startWave();
      } else if (phase === 'fight') {
        const left = hooks.foesLeft(), next = WAVES[wave];
        hooks.objective(name(), next.boss ? 'Defeat the warlord and his guards' : 'Defeat every rider', left, next.from.length);
        if (left > 0) return;
        phase = 'cleared';
        timer = CLEARED;
        hooks.onCleared(wave + 1);
      } else if (phase === 'cleared') {
        timer -= dt;
        if (timer > 0) return;
        if (++wave < WAVES.length) return rest(REST);
        phase = 'idle';
        hooks.onWin();
      }
    },
  };
}
