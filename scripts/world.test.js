// Run with `npm test`.
import assert from 'node:assert/strict';
import test from 'node:test';
import { seeded, poisson, perlin } from '../public/js/noise.js';
import { heightAt, WATER_Y } from '../public/js/land.js';
import { reachLeg } from '../public/js/ik.js';

test('Poisson scatter keeps its gap, also across neighbouring squares, and repeats', () => {
  const left = poisson(seeded(1), 48, 6.5), right = poisson(seeded(2), 48, 6.5).map(([x, y]) => [x + 48, y]);
  assert.ok(left.length > 20);
  const all = [...left, ...right];
  all.forEach((a, i) => all.slice(i + 1).forEach((b) => assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) >= 6.5 - 1e-9)));
  assert.deepEqual(poisson(seeded(1), 48, 6.5), left);
});

test('the fighting field is flat, the lake is wet, and the land has no cliffs or seams', () => {
  for (let a = 0; a < 6.3; a += 0.1) assert.equal(heightAt(Math.cos(a) * 59, Math.sin(a) * 59), 0);
  assert.ok(heightAt(94, 30) < WATER_Y - 2);
  for (let x = -900; x < 900; x += 0.5) assert.ok(Math.abs(heightAt(x + 0.5, x * 0.7) - heightAt(x, x * 0.7)) < 1.5, `step at ${x}`);
  assert.ok(Math.abs(perlin(7.999999, 3.2) - perlin(8.000001, 3.2)) < 1e-4);
});

test('a leg reaches exactly as far as the ground asks, and keeps its knee the right way round', () => {
  const end = (a, b) => [-0.53 * Math.cos(a) - 0.35 * Math.cos(a + b), -0.53 * Math.sin(a) - 0.35 * Math.sin(a + b)];
  for (const [a, b] of [[-0.3, 0.6], [0.25, 0.9]]) {
    const [y, z] = end(a, b);
    for (const rise of [0.1, 0.02, -0.02]) {
      const [a2, b2] = reachLeg(0.53, 0.35, a, b, rise), [y2, z2] = end(a2, b2);
      assert.ok(Math.hypot(y2 - y - rise, z2 - z) < 1e-6);
      assert.ok(b2 > 0);
    }
  }
});
