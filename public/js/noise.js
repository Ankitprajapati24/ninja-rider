// Repeatable randomness: the same seed always gives the same landscape.
export function seeded(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PERM = new Uint8Array(512);
{
  const rand = seeded(2026), order = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  for (let i = 0; i < 512; i++) PERM[i] = order[i & 255];
}
const GRAD_X = new Float64Array(16).map((_, i) => Math.cos((i / 16) * Math.PI * 2));
const GRAD_Y = new Float64Array(16).map((_, i) => Math.sin((i / 16) * Math.PI * 2));
const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);

// Perlin noise: smooth hills and valleys between about -0.7 and 0.7.
export function perlin(x, y) {
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0, xi = x0 & 255, yi = y0 & 255;
  const corner = (dx, dy) => {
    const g = PERM[PERM[xi + dx] + yi + dy] & 15;
    return GRAD_X[g] * (fx - dx) + GRAD_Y[g] * (fy - dy);
  };
  const u = fade(fx), v = fade(fy);
  const a = corner(0, 0), b = corner(1, 0), c = corner(0, 1), d = corner(1, 1);
  const top = a + (b - a) * u, bottom = c + (d - c) * u;
  return top + (bottom - top) * v;
}

// Several layers of Perlin noise, each finer and fainter than the last.
export function fbm(x, y, octaves) {
  let sum = 0, size = 1;
  for (let i = 0; i < octaves; i++, size /= 2, x = x * 2 + 17.3, y = y * 2 - 9.1) sum += perlin(x, y) * size;
  return sum;
}

// Poisson scatter (Bridson): random points in a square that are never closer than `gap`.
// Points keep half a gap from the border, so neighbouring squares never clash.
export function poisson(rand, size, gap, tries = 12) {
  const low = gap / 2, high = size - gap / 2, cell = gap / Math.SQRT2, cols = Math.ceil(size / cell);
  const grid = new Array(cols * cols), points = [], open = [];
  const add = (x, y) => {
    const p = [x, y];
    points.push(p);
    open.push(p);
    grid[Math.floor(y / cell) * cols + Math.floor(x / cell)] = p;
  };
  const clear = (x, y) => {
    const cx = Math.floor(x / cell), cy = Math.floor(y / cell);
    for (let j = Math.max(0, cy - 2); j <= Math.min(cols - 1, cy + 2); j++) {
      for (let i = Math.max(0, cx - 2); i <= Math.min(cols - 1, cx + 2); i++) {
        const p = grid[j * cols + i];
        if (p && Math.hypot(p[0] - x, p[1] - y) < gap) return false;
      }
    }
    return true;
  };
  add(low + rand() * (high - low), low + rand() * (high - low));
  while (open.length) {
    const i = Math.floor(rand() * open.length), [ox, oy] = open[i];
    let placed = false;
    for (let t = 0; t < tries && !placed; t++) {
      const a = rand() * Math.PI * 2, d = gap * (1 + rand());
      const x = ox + Math.cos(a) * d, y = oy + Math.sin(a) * d;
      if (x < low || y < low || x > high || y > high || !clear(x, y)) continue;
      add(x, y);
      placed = true;
    }
    if (!placed) open.splice(i, 1);
  }
  return points;
}
