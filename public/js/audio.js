// Recorded music and sounds (CC0, listed in assets/CREDITS.txt), plus a few synthesised chimes.
// The context is created on the first user gesture (browsers refuse to start audio before one),
// and the files load then, so the page itself opens as fast as before.
const MUSIC_KEY = 'ninjaRider.music';
const PATH = 'assets/audio/';
// each sound has several takes; the one just played is never repeated at once
const TAKES = { swing: 4, clash: 4, hoof: 4, hurt: 4, thud: 3, whoosh: 2, victory: 1 };
// seconds of real music in each loop; the files carry a little extra so the seam is exact
const LOOPS = { battle: 108, calm: 96, drums: 12, rain: 28 };
const LOOP_FROM = 0.1;
const CALM = 0.5, BATTLE = 0.55, DRUMS = 0.4, RAIN = 0.16, FADE = 1.2;
const DUCKED = 0.35;

function loadMusicPref() {
  try { return localStorage.getItem(MUSIC_KEY) !== 'off'; } catch { return true; }
}

export function createAudio() {
  let ctx = null, master = null, sfx = null, music = null, duck = null, noiseBuffer = null;
  let muted = false, musicOn = loadMusicPref(), intensity = 0, raining = false;
  const buffers = {}, lastTake = {}, layers = {};

  // master <- limiter <- [duck <- music], sfx, rain
  function unlock() {
    if (!ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      ctx = new AudioCtx();
      const bus = (volume, into) => {
        const gain = ctx.createGain();
        gain.gain.value = volume;
        gain.connect(into);
        return gain;
      };
      master = bus(muted ? 0 : 0.8, ctx.destination);
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -6;
      limiter.ratio.value = 12;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.2;
      limiter.connect(master);
      sfx = bus(0.9, limiter);
      duck = bus(1, limiter);
      music = bus(musicOn ? 1 : 0, duck);
      noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      load(limiter);
    }
    if (ctx.state === 'suspended') ctx.resume();
  }

  // A file that fails to load is simply silent; the game never waits for sound.
  async function fetchBuffer(name) {
    try {
      const response = await fetch(`${PATH}${name}.mp3`);
      if (!response.ok) throw new Error(`${response.status}`);
      return await ctx.decodeAudioData(await response.arrayBuffer());
    } catch (err) {
      console.warn(`Sound "${name}" did not load:`, err.message);
      return null;
    }
  }

  function load(limiter) {
    for (const [name, count] of Object.entries(TAKES)) {
      for (let i = 1; i <= count; i++) fetchBuffer(`${name}-${i}`).then((b) => { if (b) (buffers[name] ??= []).push(b); });
    }
    for (const name of Object.keys(LOOPS)) {
      fetchBuffer(name).then((buffer) => {
        if (!buffer) return;
        const src = ctx.createBufferSource(), gain = ctx.createGain();
        src.buffer = buffer;
        src.loop = true;
        src.loopStart = LOOP_FROM;
        src.loopEnd = LOOP_FROM + LOOPS[name];
        gain.gain.value = 0;
        src.connect(gain).connect(name === 'rain' ? limiter : music);
        src.start(0, LOOP_FROM);
        layers[name] = gain;
        mix();
      });
    }
  }

  // Calm music in the menu, battle music in a round, war drums on top in the final seconds.
  function mix() {
    const want = { calm: intensity === 0 ? CALM : 0, battle: intensity > 0 ? BATTLE : 0, drums: intensity > 1 ? DRUMS : 0, rain: raining ? RAIN : 0 };
    for (const [name, gain] of Object.entries(layers)) gain.gain.setTargetAtTime(want[name], ctx.currentTime, FADE / 3);
  }

  // The music dips under a heavy blow and comes back.
  function dip(depth = DUCKED, seconds = 0.5) {
    if (!ctx) return;
    duck.gain.cancelScheduledValues(ctx.currentTime);
    duck.gain.setTargetAtTime(depth, ctx.currentTime, 0.01);
    duck.gain.setTargetAtTime(1, ctx.currentTime + 0.12, seconds / 3);
  }

  function play(name, { volume = 1, pitch = 1, spread = 0.06, delay = 0 } = {}) {
    const takes = buffers[name];
    if (!takes) return;
    let i = Math.floor(Math.random() * takes.length);
    if (takes.length > 1 && i === lastTake[name]) i = (i + 1) % takes.length;
    lastTake[name] = i;
    const src = ctx.createBufferSource(), gain = ctx.createGain();
    src.buffer = takes[i];
    src.playbackRate.value = pitch * (1 + (Math.random() - 0.5) * 2 * spread);
    gain.gain.value = volume * (0.85 + Math.random() * 0.15);
    src.connect(gain).connect(sfx);
    src.start(ctx.currentTime + delay);
  }

  function envelope(volume, duration, at, bus) {
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.linearRampToValueAtTime(volume, at + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    gain.connect(bus);
    return gain;
  }

  function tone(freq, duration, { type = 'sine', volume = 0.3, to = freq, delay = 0, at, bus = sfx } = {}) {
    if (!ctx) return;
    const start = at ?? ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    osc.frequency.exponentialRampToValueAtTime(to, start + duration);
    osc.connect(envelope(volume, duration, start, bus));
    osc.start(start);
    osc.stop(start + duration + 0.02);
  }

  function noise(duration, { volume = 0.3, freq = 1000, q = 1, delay = 0, at, bus = sfx, type = 'bandpass' } = {}) {
    if (!ctx) return;
    const start = at ?? ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    src.buffer = noiseBuffer;
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;
    src.connect(filter);
    filter.connect(envelope(volume, duration, start, bus));
    src.start(start, Math.random() * 0.5, duration + 0.02);
  }

  return {
    unlock,
    get muted() { return muted; },
    get musicOn() { return musicOn; },
    setMuted(value) {
      muted = value;
      if (master) master.gain.value = muted ? 0 : 0.8;
    },
    setMusic(value) {
      musicOn = value;
      try { localStorage.setItem(MUSIC_KEY, value ? 'on' : 'off'); } catch { /* not remembered */ }
      if (music) music.gain.setTargetAtTime(value ? 1 : 0, ctx.currentTime, 0.15);
    },
    setRain(on) {
      raining = on;
      if (ctx) mix();
    },
    // 0 menu, 1 riding, 2 final seconds
    setIntensity(level) {
      if (level === intensity) return;
      intensity = level;
      if (ctx) mix();
    },

    hoof(strength) { play('hoof', { volume: 0.25 + 0.4 * strength, pitch: 0.95 + 0.1 * strength }); },
    slash() { play('swing', { volume: 0.7 }); },
    throwStar() { play('whoosh', { volume: 0.55, pitch: 1.35 }); },
    hit() { play('thud', { volume: 0.7, pitch: 1.2 }); },
    gold() {
      [880, 1109, 1319, 1760].forEach((f, i) => tone(f, 0.3, { type: 'triangle', volume: 0.22, delay: i * 0.06 }));
    },
    orb() {
      tone(1320, 0.4, { volume: 0.18, delay: 0 });
      tone(1760, 0.5, { volume: 0.15, delay: 0.07 });
      tone(2640, 0.6, { volume: 0.08, delay: 0.14 });
    },
    combo(level) { tone(440 * 2 ** (level / 6), 0.25, { type: 'triangle', volume: 0.2, to: 880 * 2 ** (level / 6) }); },
    jump() { play('whoosh', { volume: 0.4, pitch: 0.8 }); },
    land() {
      play('hoof', { volume: 0.9, pitch: 0.8 });
      play('hoof', { volume: 0.7, pitch: 0.75, delay: 0.05 });
    },
    clear() {
      tone(523, 0.1, { type: 'triangle', volume: 0.25 });
      tone(784, 0.2, { type: 'triangle', volume: 0.25, delay: 0.08 });
    },
    knock() { play('thud', { volume: 0.8, pitch: 0.9 }); },
    hurt() {
      play('thud', { volume: 0.9 });
      play('hurt', { volume: 0.8 });
      dip(0.5, 0.4);
    },
    clash() { play('clash', { volume: 0.75 }); },
    ko() {
      play('clash', { volume: 0.8, pitch: 0.85 });
      play('thud', { volume: 1, pitch: 0.75, delay: 0.04 });
      play('hurt', { volume: 0.7, pitch: 0.85, delay: 0.06 });
      dip();
    },
    rageReady() { [440, 660, 990].forEach((f, i) => tone(f, 0.3, { type: 'sawtooth', volume: 0.08, delay: i * 0.05 })); },
    special() {
      tone(70, 0.9, { type: 'sine', volume: 0.5, to: 32 });
      play('whoosh', { volume: 1, pitch: 0.55 });
      play('swing', { volume: 0.8, pitch: 0.7, delay: 0.08 });
      dip(0.25, 0.9);
    },
    // two low notes, like a war horn far away
    horn() {
      tone(98, 1.1, { type: 'sawtooth', volume: 0.16, to: 104 });
      tone(147, 1.3, { type: 'sawtooth', volume: 0.13, to: 147, delay: 0.35 });
      dip(0.45, 0.8);
    },
    countdown(final) { tone(final ? 988 : 659, final ? 0.5 : 0.15, { type: 'square', volume: 0.12 }); },
    tick() { tone(1000, 0.05, { type: 'square', volume: 0.12 }); },
    over() {
      tone(587, 0.2, { type: 'triangle', volume: 0.25 });
      tone(440, 0.2, { type: 'triangle', volume: 0.25, delay: 0.2 });
      tone(294, 0.5, { type: 'triangle', volume: 0.25, delay: 0.4 });
    },
    record() { play('victory', { volume: 0.9, spread: 0 }); },
  };
}
