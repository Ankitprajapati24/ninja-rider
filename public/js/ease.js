// Small number helpers with no three.js in them, so they also run in tests and on the server.
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (lo, hi, v) => {
  const t = clamp((v - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
};
// frame-rate independent approach of `current` toward `target`
export const damp = (current, target, rate, dt) => lerp(current, target, 1 - Math.exp(-rate * dt));
