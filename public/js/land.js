import { perlin, fbm } from './noise.js';
import { smoothstep, lerp, clamp } from './ease.js';

// The shape of the world as plain numbers, shared by drawing, riding and fighting.
// The fighting field in the middle stays flat, as it always was; hills begin beyond it.
export const WATER_Y = -0.9;
const FIELD = 60, HILLS_FROM = 140;
const LAKE = { x: 94, z: 30, inner: 20, outer: 37, depth: -5 };
const SWIM_DEPTH = 1.0; // a horse floats rather than walking along the bottom

export function heightAt(x, z) {
  const far = Math.hypot(x, z);
  if (far <= FIELD) return 0;
  const lake = Math.hypot(x - LAKE.x, z - LAKE.z);
  const hills = fbm(x / 95, z / 95, 4) * 13;
  const ridge = 1 - Math.abs(perlin(x / 210 + 40, z / 210 - 13)) * 2;
  const peaks = smoothstep(150, 330, far) * Math.max(0, ridge) ** 3 * 34;
  let h = (hills + peaks) * smoothstep(FIELD, HILLS_FROM, far);
  if (lake < LAKE.outer) h = lerp(h, LAKE.depth, 1 - smoothstep(LAKE.inner, LAKE.outer, lake));
  return h;
}

// Height a rider stands at: the ground, or the water once it is deep enough to swim.
export const rideHeight = (x, z) => Math.max(heightAt(x, z), WATER_Y - SWIM_DEPTH);
export const inWater = (x, z) => heightAt(x, z) < WATER_Y - 0.25;
export const slopeClamp = (rise) => clamp(rise, -0.55, 0.55);
