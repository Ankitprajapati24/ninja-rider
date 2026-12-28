const SLOW_FRAME = 1 / 45, WINDOW = 2, STALL = 0.25;

// Watches the frame rate and calls the next step in `steps` each time it stays under 45 fps for two
// seconds. Steps are never undone during a visit, so the picture cannot flicker between settings.
export function createQuality(steps) {
  let time = 0, frames = 0, level = 0;
  return {
    get level() { return level; },
    update(delta) {
      if (delta > STALL) { time = frames = 0; return; } // a hidden tab or a loading hitch, not a slow device
      time += delta;
      frames++;
      if (time < WINDOW) return;
      if (time / frames > SLOW_FRAME && level < steps.length) steps[level++]();
      time = frames = 0;
    },
  };
}
