import { clamp } from './ease.js';

// Inverse kinematics. A leg is an upper and a lower bone that swing in one plane; given where the
// animation put its end, find the two angles that move that end up or down by `rise` metres.
export function reachLeg(upper, lower, a, b, rise) {
  const y = -upper * Math.cos(a) - lower * Math.cos(a + b) + rise, z = -upper * Math.sin(a) - lower * Math.sin(a + b);
  const dist = clamp(Math.hypot(y, z), Math.abs(upper - lower) + 0.02, (upper + lower) * 0.999);
  const bend = Math.acos(clamp((dist * dist - upper * upper - lower * lower) / (2 * upper * lower), -1, 1)) * (b < 0 ? -1 : 1);
  const aim = Math.atan2(-z, -y) - Math.atan2(lower * Math.sin(bend), upper + lower * Math.cos(bend));
  return [aim, bend];
}
