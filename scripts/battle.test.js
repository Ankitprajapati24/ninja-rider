// Run with `npm test`.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createBattle, WAVES } from '../public/js/battle.js';

function setUp() {
  const log = { goals: [], spawned: [], cleared: [], won: 0, target: false }, field = { foes: 0 };
  const audio = { horn() {}, clear() {}, setIntensity() {} };
  const battle = createBattle(audio, false, {
    banner() {}, progress() {}, objective: (title) => { if (log.goals.at(-1) !== title) log.goals.push(title); },
    spawn: (wave) => { log.spawned.push(wave.title); field.foes = wave.from.length; }, target: (on) => { log.target = on; },
    foesLeft: () => field.foes, onCleared: (n) => log.cleared.push(n), onWin: () => { log.won++; },
  });
  const run = (seconds) => { for (let t = 0; t < seconds; t += 0.1) battle.update(0.1); };
  return { battle, log, field, run };
}

test('beating every wave wins the battle, once', () => {
  const { battle, log, field, run } = setUp();
  battle.begin(false);
  for (const wave of WAVES) {
    run(6);
    assert.equal(log.spawned.at(-1), wave.title);
    run(30); // nothing moves on while enemies are standing
    assert.equal(log.spawned.at(-1), wave.title);
    field.foes = 0;
  }
  run(10);
  assert.deepEqual(log.cleared, [1, 2, 3, 4, 5]);
  assert.equal(log.won, 1);
});

test('training waits for each action, then the first wave starts', () => {
  const { battle, log, run } = setUp();
  battle.begin(true);
  run(60);
  battle.did('slash'); // the wrong action does not skip a step
  assert.deepEqual(log.goals, ['Training 1/5: Ride']);
  battle.did('ride', 40);
  battle.did('jump');
  assert.equal(log.target, true);
  battle.did('star');
  battle.did('slash');
  assert.equal(log.spawned.length, 0);
  run(12);
  assert.equal(log.target, false);
  assert.deepEqual(log.spawned, [WAVES[0].title]);
});

test('no rival first appears behind the player', () => {
  for (const wave of WAVES) for (const angle of wave.from) assert.ok(Math.abs(angle) < Math.PI / 2);
});
