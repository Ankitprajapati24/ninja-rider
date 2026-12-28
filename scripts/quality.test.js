// Run with `npm test`.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createQuality } from '../public/js/quality.js';

test('effects switch off in order, only when the frame rate stays low', () => {
  const off = [];
  const quality = createQuality([() => off.push('reflections'), () => off.push('blur')]);
  const run = (seconds, fps) => { for (let i = 0; i < seconds * fps; i++) quality.update(1 / fps); };
  run(5, 60);
  quality.update(3); // one long hitch, such as a hidden tab
  assert.deepEqual(off, []);
  run(2.1, 30);
  assert.deepEqual(off, ['reflections']);
  run(10, 30);
  assert.deepEqual(off, ['reflections', 'blur']);
});
