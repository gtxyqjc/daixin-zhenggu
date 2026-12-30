import type { Surface, WarningCue } from '../game/types';
import { createMusic, type Music } from './music';

/**
 * Procedural Web Audio: every sound is synthesized from oscillators and filtered noise, so there are no assets.
 * The context is created on the first user gesture (`unlockAudio`). Graph:
 *   sfx voices -> sfxBus ┐
 *   music -> musicGain -> musicFilter ┴-> master (mute) -> compressor -> destination
 */

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let sfxBus: GainNode | null = null;
let musicGain: GainNode | null = null;
let musicFilter: BiquadFilterNode | null = null;
let noiseBuffer: AudioBuffer | null = null;
let music: Music | null = null;
let enabled = true;
let wantMusic = false;
let masterVolume = 0.85;

const MUSIC_VOLUME = 0.55;

export function isSoundEnabled(): boolean {
  return enabled;
}

/** 0..1 overall level (applied on top of the on/off toggle). */
export function setMasterVolume(v: number): void {
  masterVolume = Math.min(1, Math.max(0, v));
  if (ctx && master && enabled) master.gain.setTargetAtTime(masterVolume, ctx.currentTime, 0.04);
}

export function unlockAudio(): void {
  if (!ctx) {
    const Ctor =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    try {
      ctx = new Ctor({ latencyHint: 'interactive' });
    } catch {
      return;
    }
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 12;
    comp.ratio.value = 4;
    comp.attack.value = 0.003;
    comp.release.value = 0.2;
    comp.connect(ctx.destination);
    master = ctx.createGain();
    master.gain.value = enabled ? masterVolume : 0;
    master.connect(comp);
    sfxBus = ctx.createGain();
    sfxBus.connect(master);
    musicFilter = ctx.createBiquadFilter();
    musicFilter.type = 'lowpass';
    musicFilter.frequency.value = 16000;
    musicFilter.Q.value = 0.8;
    musicFilter.connect(master);
    musicGain = ctx.createGain();
    musicGain.gain.value = MUSIC_VOLUME;
    musicGain.connect(musicFilter);
    noiseBuffer = makeNoise(ctx, 2);
    music = createMusic(ctx, musicGain, noiseBuffer);
    if (wantMusic) music.start();
  }
  if (enabled && ctx.state === 'suspended' && !document.hidden) void ctx.resume();
}

function makeNoise(c: AudioContext, seconds: number): AudioBuffer {
  const buf = c.createBuffer(1, Math.floor(c.sampleRate * seconds), c.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buf;
}

export function setSoundEnabled(on: boolean): void {
  enabled = on;
  if (!ctx || !master) return;
  const now = ctx.currentTime;
  master.gain.cancelScheduledValues(now);
  master.gain.setTargetAtTime(on ? masterVolume : 0, now, 0.04);
  if (on) {
    if (ctx.state === 'suspended') void ctx.resume();
  } else {
    window.setTimeout(() => {
      if (!enabled && ctx?.state === 'running') void ctx.suspend();
    }, 250);
  }
}

/** Page hidden: stop the clock so nothing piles up; resumes on the next `resumeAudio`/gesture. */
export function suspendAudio(): void {
  if (ctx?.state === 'running') void ctx.suspend();
}

export function resumeAudio(): void {
  if (enabled && ctx?.state === 'suspended') void ctx.resume();
}

export function startMusic(): void {
  wantMusic = true;
  music?.start();
}

export function stopMusic(fadeSec = 0.4): void {
  wantMusic = false;
  music?.stop(fadeSec);
}

// -------------------------------------------------------------------------------------------------------------
// Voices
// -------------------------------------------------------------------------------------------------------------

function live(): AudioContext | null {
  return enabled && ctx && ctx.state === 'running' && sfxBus ? ctx : null;
}

const rand = (lo: number, hi: number): number => lo + Math.random() * (hi - lo);
const semi = (base: number, n: number): number => base * Math.pow(2, n / 12);

function envelope(p: AudioParam, t0: number, attack: number, peak: number, dur: number): void {
  p.setValueAtTime(0.0001, t0);
  p.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t0 + attack);
  p.exponentialRampToValueAtTime(0.0001, t0 + Math.max(dur, attack + 0.005));
}

interface ToneOpts {
  type?: OscillatorType;
  vol?: number;
  at?: number;
  /** Glide target frequency. */
  to?: number;
  attack?: number;
  /** Lowpass cutoff (Hz) for buzzier waveforms. */
  cutoff?: number;
  /** Vibrato: [rate Hz, depth Hz]. */
  vibrato?: [number, number];
}

function tone(freq: number, dur: number, o: ToneOpts = {}): void {
  const c = live();
  if (!c || !sfxBus) return;
  const t0 = c.currentTime + (o.at ?? 0);
  const osc = c.createOscillator();
  osc.type = o.type ?? 'sine';
  osc.frequency.setValueAtTime(freq, t0);
  if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t0 + dur);
  const g = c.createGain();
  envelope(g.gain, t0, o.attack ?? 0.005, o.vol ?? 0.15, dur);
  let node: AudioNode = osc;
  if (o.cutoff) {
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = o.cutoff;
    node = node.connect(f);
  }
  node.connect(g).connect(sfxBus);
  if (o.vibrato) {
    const lfo = c.createOscillator();
    const depth = c.createGain();
    lfo.frequency.value = o.vibrato[0];
    depth.gain.value = o.vibrato[1];
    lfo.connect(depth).connect(osc.frequency);
    lfo.start(t0);
    lfo.stop(t0 + dur + 0.05);
  }
  osc.start(t0);
  osc.stop(t0 + dur + 0.05);
}

interface NoiseOpts {
  vol?: number;
  at?: number;
  type?: BiquadFilterType;
  freq?: number;
  /** Filter sweep target. */
  to?: number;
  q?: number;
  attack?: number;
}

function noise(dur: number, o: NoiseOpts = {}): void {
  const c = live();
  if (!c || !sfxBus || !noiseBuffer) return;
  const t0 = c.currentTime + (o.at ?? 0);
  const src = c.createBufferSource();
  src.buffer = noiseBuffer;
  const f = c.createBiquadFilter();
  f.type = o.type ?? 'bandpass';
  f.frequency.setValueAtTime(o.freq ?? 1000, t0);
  if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, t0 + dur);
  f.Q.value = o.q ?? 1;
  const g = c.createGain();
  envelope(g.gain, t0, o.attack ?? 0.003, o.vol ?? 0.15, dur);
  src.connect(f).connect(g).connect(sfxBus);
  src.start(t0, Math.random() * Math.max(0, noiseBuffer.duration - dur - 0.1));
  src.stop(t0 + dur + 0.05);
}

/** Inharmonic struck-metal / glass partials. */
function bell(freq: number, dur: number, vol: number, at = 0): void {
  const partials: [number, number, number][] = [
    [1, 1, 1],
    [2.01, 0.4, 0.7],
    [2.76, 0.45, 0.55],
    [5.4, 0.18, 0.3],
  ];
  for (const [ratio, gain, decay] of partials) tone(freq * ratio, dur * decay, { vol: vol * gain, at, attack: 0.002 });
}

function clank(vol: number, decay: number): void {
  for (const [f, v, d] of [
    [420, 1, 1],
    [1130, 0.6, 0.7],
    [1870, 0.4, 0.5],
    [2950, 0.25, 0.35],
  ] as const) {
    tone(f * rand(0.97, 1.03), decay * d, { type: 'triangle', vol: vol * v, attack: 0.001 });
  }
  noise(0.03, { type: 'highpass', freq: 3000, vol: vol * 0.6 });
}

/** Squeaky office chair: a wobbling sawtooth through a narrow bandpass. */
function creak(at: number): void {
  const c = live();
  if (!c || !sfxBus) return;
  const t0 = c.currentTime + at;
  const osc = c.createOscillator();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(300, t0);
  osc.frequency.linearRampToValueAtTime(250, t0 + 0.12);
  osc.frequency.linearRampToValueAtTime(380, t0 + 0.26);
  osc.frequency.linearRampToValueAtTime(320, t0 + 0.36);
  const f = c.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = 950;
  f.Q.value = 7;
  const g = c.createGain();
  envelope(g.gain, t0, 0.04, 0.22, 0.38);
  osc.connect(f).connect(g).connect(sfxBus);
  osc.start(t0);
  osc.stop(t0 + 0.42);
}

function brass(freq: number, dur: number, vol: number, at: number): void {
  tone(freq, dur, { type: 'sawtooth', vol, at, attack: 0.03, cutoff: 2200 });
  tone(freq * 1.005, dur, { type: 'sawtooth', vol: vol * 0.6, at, attack: 0.03, cutoff: 1400 });
}

// -------------------------------------------------------------------------------------------------------------
// Sound effects
// -------------------------------------------------------------------------------------------------------------

export const sfx = {
  tap(): void {
    tone(620, 0.07, { type: 'triangle', vol: 0.16, to: 940 });
  },
  back(): void {
    tone(720, 0.08, { type: 'triangle', vol: 0.13, to: 460 });
  },
  toggle(on: boolean): void {
    tone(on ? 660 : 560, 0.06, { type: 'triangle', vol: 0.13 });
    tone(on ? 990 : 400, 0.08, { type: 'triangle', vol: 0.13, at: 0.05 });
  },
  deny(): void {
    tone(240, 0.1, { type: 'square', vol: 0.05, to: 170 });
    tone(180, 0.12, { type: 'square', vol: 0.04, at: 0.08, to: 130 });
  },
  pop(): void {
    tone(500, 0.09, { type: 'sine', vol: 0.12, to: 1100 });
  },

  /** New paper ball in hand. */
  crumple(vol = 1): void {
    for (let i = 0; i < 7; i++) {
      noise(rand(0.02, 0.05), { type: 'bandpass', freq: rand(1400, 5200), q: 1.6, vol: rand(0.04, 0.1) * vol, at: i * 0.022 + rand(0, 0.015) });
    }
  },
  whoosh(power: number): void {
    const p = Math.min(1, Math.max(0, power));
    const dur = 0.3 + p * 0.12;
    noise(dur, { type: 'bandpass', freq: 450, to: 1600 + p * 1800, q: 1.3, vol: 0.12 + p * 0.22, attack: 0.05 });
    noise(dur * 0.7, { type: 'highpass', freq: 3500, vol: 0.03 + p * 0.05, attack: 0.04 });
  },
  bounce(surface: Surface, speed: number): void {
    const v = Math.min(1, Math.max(0.15, speed / 7));
    switch (surface) {
      case 'floor':
        tone(rand(90, 110), 0.12, { vol: 0.3 * v, to: 55 });
        noise(0.06, { type: 'lowpass', freq: 500, vol: 0.14 * v });
        break;
      case 'desk':
        tone(rand(250, 290), 0.08, { type: 'triangle', vol: 0.22 * v, to: 170 });
        noise(0.04, { type: 'bandpass', freq: 1300, q: 3, vol: 0.2 * v });
        break;
      case 'glass':
        tone(rand(2550, 2750), 0.28, { vol: 0.11 * v, attack: 0.001 });
        tone(rand(4100, 4300), 0.18, { vol: 0.06 * v, attack: 0.001 });
        noise(0.02, { type: 'highpass', freq: 5000, vol: 0.08 * v });
        break;
      case 'bin':
        clank(0.13 * v, 0.35);
        break;
      case 'character':
        tone(300, 0.12, { vol: 0.22 * v, to: 140 });
        break;
      case 'soft':
        noise(0.12, { type: 'bandpass', freq: 2400, q: 0.8, vol: 0.12 * v });
        break;
      default:
        tone(rand(130, 150), 0.09, { vol: 0.22 * v, to: 90 });
        noise(0.05, { type: 'lowpass', freq: 900, vol: 0.1 * v });
    }
  },
  rim(speed: number): void {
    clank(Math.min(0.24, 0.1 + speed * 0.03), 0.6);
  },
  score(swish: boolean): void {
    noise(0.26, { type: 'bandpass', freq: 6500, to: 1800, q: 0.9, vol: swish ? 0.22 : 0.14, attack: 0.01 });
    tone(170, 0.09, { vol: 0.2, to: 110, at: 0.12 });
    [0, 4, 7].forEach((st, i) => tone(semi(1047, st), 0.18, { type: 'triangle', vol: 0.12, at: 0.16 + i * 0.06 }));
    if (swish) bell(2093, 0.6, 0.06, 0.36);
  },
  bonk(): void {
    tone(820, 0.15, { vol: 0.28, to: 200 });
    noise(0.03, { type: 'bandpass', freq: 1800, q: 4, vol: 0.25 });
    tone(230, 0.4, { type: 'triangle', vol: 0.1, to: 330, at: 0.06, vibrato: [16, 30] });
  },

  rustle(): void {
    for (let i = 0; i < 5; i++) {
      noise(rand(0.03, 0.06), { type: 'highpass', freq: rand(3000, 6000), vol: rand(0.04, 0.08), at: i * 0.03 });
    }
  },
  crunch(loud: boolean): void {
    const vol = loud ? 0.2 : 0.09;
    for (let i = 0; i < (loud ? 5 : 3); i++) {
      noise(rand(0.008, 0.022), { type: 'bandpass', freq: rand(2200, 5200), q: 0.8, vol: vol * rand(0.6, 1), at: i * rand(0.01, 0.02) });
    }
    noise(0.04, { type: 'bandpass', freq: 900, q: 1.5, vol: vol * 0.7 });
  },
  burp(): void {
    tone(95, 0.32, { type: 'sawtooth', vol: 0.16, to: 72, cutoff: 600, vibrato: [24, 8], attack: 0.02 });
  },
  typing(keys: number): void {
    let at = 0;
    for (let i = 0; i < keys; i++) {
      const space = i === keys - 1 && keys > 4;
      noise(space ? 0.025 : 0.012, { type: space ? 'bandpass' : 'highpass', freq: space ? 900 : rand(2400, 3600), vol: space ? 0.14 : rand(0.08, 0.14), at });
      tone(space ? 380 : rand(1500, 2300), 0.015, { type: 'square', vol: 0.012, at });
      at += rand(0.045, 0.085);
    }
  },

  cue(cue: WarningCue): void {
    switch (cue) {
      case 'cough':
        for (const [at, f] of [
          [0, 760],
          [0.21, 640],
        ] as const) {
          noise(0.16, { type: 'bandpass', freq: f, q: 1.3, vol: 0.34, at, attack: 0.006 });
          tone(rand(150, 175), 0.12, { type: 'sawtooth', vol: 0.05, at, to: 120, cutoff: 900 });
        }
        break;
      case 'cupDown':
        tone(150, 0.07, { vol: 0.2, to: 90 });
        tone(2100, 0.14, { vol: 0.1, attack: 0.001, at: 0.005 });
        tone(3350, 0.09, { vol: 0.06, attack: 0.001, at: 0.005 });
        noise(0.015, { type: 'highpass', freq: 3000, vol: 0.1 });
        break;
      case 'chairCreak':
        creak(0);
        creak(0.32);
        break;
      case 'stretch':
        tone(230, 0.75, { type: 'sawtooth', vol: 0.06, to: 140, cutoff: 700, attack: 0.12, vibrato: [5, 6] });
        creak(0.5);
        break;
      case 'ding':
        bell(1318, 0.55, 0.07);
        bell(1760, 0.4, 0.04, 0.08);
        break;
      default:
        tone(170, 0.32, { type: 'triangle', vol: 0.16, to: 250, cutoff: 1300, attack: 0.03 });
        tone(1250, 0.06, { type: 'square', vol: 0.04, at: 0.3 });
    }
  },
  headTurn(): void {
    noise(0.16, { type: 'bandpass', freq: 700, to: 1500, q: 1, vol: 0.05, attack: 0.04 });
  },
  footsteps(leaving: boolean): void {
    for (let i = 0; i < 7; i++) {
      const fade = leaving ? 1 - i / 7 : (i + 1) / 7;
      tone(rand(100, 120), 0.08, { vol: 0.16 * fade, to: 70, at: i * 0.36 });
      noise(0.04, { type: 'lowpass', freq: 600, vol: 0.1 * fade, at: i * 0.36 });
    }
  },
  heartbeat(vol: number, at = 0): void {
    tone(64, 0.13, { vol, to: 46, at });
    tone(56, 0.11, { vol: vol * 0.7, to: 42, at: at + 0.17 });
  },
  spotted(): void {
    tone(1250, 0.07, { type: 'square', vol: 0.06 });
    tone(1250, 0.09, { type: 'square', vol: 0.06, at: 0.1 });
    tone(110, 0.25, { type: 'sawtooth', vol: 0.12, to: 80, cutoff: 600 });
  },
  danger(threshold: number): void {
    const n = threshold >= 0.75 ? 2 : 1;
    for (let i = 0; i < n; i++) tone(880, 0.08, { type: 'square', vol: 0.045, at: i * 0.12, cutoff: 2500 });
  },
  nearMiss(): void {
    tone(520, 0.13, { vol: 0.15, to: 1500, vibrato: [11, 25] });
    tone(1500, 0.36, { vol: 0.14, to: 620, at: 0.12, vibrato: [9, 30] });
    noise(0.7, { type: 'highpass', freq: 6000, vol: 0.06, at: 0.08, attack: 0.15 });
  },
  caught(): void {
    // Record scratch...
    const c = live();
    if (c && sfxBus && noiseBuffer) {
      const t0 = c.currentTime;
      const src = c.createBufferSource();
      src.buffer = noiseBuffer;
      const f = c.createBiquadFilter();
      f.type = 'bandpass';
      f.Q.value = 3;
      f.frequency.setValueAtTime(500, t0);
      f.frequency.exponentialRampToValueAtTime(3200, t0 + 0.1);
      f.frequency.exponentialRampToValueAtTime(600, t0 + 0.2);
      f.frequency.exponentialRampToValueAtTime(2600, t0 + 0.32);
      const g = c.createGain();
      envelope(g.gain, t0, 0.01, 0.4, 0.36);
      src.connect(f).connect(g).connect(sfxBus);
      src.start(t0);
      src.stop(t0 + 0.4);
    }
    tone(700, 0.34, { type: 'sawtooth', vol: 0.05, to: 180, cutoff: 1600 });
    // ...then the dramatic chord: dun, dun, DUN.
    const dim = [130.8, 155.6, 185.0, 233.1];
    [0.42, 0.72, 1.02].forEach((at, i) => {
      const last = i === 2;
      for (const f of dim) brass(last ? f / 1.06 : f, last ? 1.3 : 0.22, last ? 0.07 : 0.06, at);
      tone(last ? 62 : 70, last ? 1 : 0.3, { vol: 0.3, to: 45, at });
    });
  },
  framed(): void {
    tone(660, 0.12, { type: 'triangle', vol: 0.12 });
    tone(495, 0.22, { type: 'triangle', vol: 0.12, at: 0.13, vibrato: [7, 10] });
  },
  task(hidden: boolean): void {
    const base = hidden ? 1175 : 784;
    [0, 5, 9].forEach((st, i) => bell(semi(base, st), 0.7, 0.07, i * 0.08));
    tone(semi(base, 21), 0.4, { vol: 0.04, at: 0.26 });
  },
  allDone(): void {
    [0, 4, 7, 12].forEach((st, i) => tone(semi(523, st), 0.2, { type: 'triangle', vol: 0.13, at: i * 0.09 }));
    bell(2093, 0.8, 0.05, 0.36);
  },
  punch(): void {
    noise(0.05, { type: 'lowpass', freq: 1500, vol: 0.25 });
    tone(190, 0.1, { vol: 0.25, to: 80 });
    noise(0.02, { type: 'highpass', freq: 4000, vol: 0.15, at: 0.09 });
    bell(1568, 0.6, 0.06, 0.12);
  },
  stamp(): void {
    tone(120, 0.18, { vol: 0.35, to: 55 });
    noise(0.08, { type: 'lowpass', freq: 1200, vol: 0.3 });
  },
  tick(): void {
    noise(0.012, { type: 'highpass', freq: 3500, vol: 0.12 });
    tone(2600, 0.02, { type: 'square', vol: 0.015 });
    noise(0.012, { type: 'highpass', freq: 2500, vol: 0.1, at: 0.28 });
    tone(2000, 0.02, { type: 'square', vol: 0.012, at: 0.28 });
    bell(1318, 0.9, 0.035, 0.5);
  },
  lunchBell(): void {
    [659, 523, 587, 392].forEach((f, i) => bell(f, 1.2, 0.07, i * 0.42));
  },
  ding(): void {
    bell(988, 0.8, 0.06);
  },
  star(i: number): void {
    const f = [1047, 1319, 1568][Math.min(2, Math.max(0, i))];
    bell(f, 0.9, 0.09);
    tone(f * 2, 0.25, { type: 'triangle', vol: 0.05, at: 0.02 });
    if (i >= 2) bell(f * 2, 1.2, 0.04, 0.08);
  },
  fanfare(): void {
    const notes: [number, number, number][] = [
      [392, 0, 0.12],
      [523, 0.12, 0.12],
      [659, 0.24, 0.12],
      [784, 0.36, 0.3],
      [659, 0.7, 0.12],
      [784, 0.82, 0.12],
    ];
    for (const [f, at, d] of notes) brass(f, d, 0.06, at);
    for (const f of [523, 659, 784, 1047]) brass(f, 0.9, 0.04, 0.96);
    bell(2093, 1.2, 0.05, 0.96);
  },
  sadTrombone(): void {
    [311, 294, 277].forEach((f, i) => brass(f, 0.42, 0.07, i * 0.48));
    tone(262, 1.2, { type: 'sawtooth', vol: 0.07, at: 1.44, cutoff: 1400, vibrato: [6, 7], attack: 0.03 });
  },
};

// -------------------------------------------------------------------------------------------------------------
// Continuous layers (call every frame)
// -------------------------------------------------------------------------------------------------------------

export interface AudioMood {
  /** Gameplay is running (not paused, not ended). */
  playing: boolean;
  paused: boolean;
  suspicion: number;
  holding: boolean;
  /** 0..1, how much a watcher is looking (1 = someone is looking right now). */
  looking: number;
  slowMo: boolean;
}

let nextBeat = 0;
let crunchTimer = 0;
let lastCutoff = -1;
let lastGain = -1;

export function updateAudio(dt: number, mood: AudioMood): void {
  const c = live();
  if (!c || !musicFilter || !musicGain) return;
  music?.tick();

  const s = mood.playing ? mood.suspicion : 0;
  if (s > 0.12) {
    const bpm = 66 + 96 * s;
    if (nextBeat < c.currentTime) nextBeat = c.currentTime + 0.02;
    if (nextBeat < c.currentTime + 0.1) {
      sfx.heartbeat(0.06 + 0.34 * Math.min(1, (s - 0.12) / 0.7), nextBeat - c.currentTime);
      nextBeat += 60 / bpm;
    }
  } else {
    nextBeat = 0;
  }

  if (mood.playing && mood.holding) {
    crunchTimer -= dt;
    if (crunchTimer <= 0) {
      sfx.crunch(false);
      crunchTimer = rand(0.16, 0.28);
    }
  } else {
    crunchTimer = 0.12;
  }

  const cutoff = mood.paused ? 700 : mood.slowMo ? 1100 : 16000 - 15000 * Math.min(1, mood.looking);
  const gain = MUSIC_VOLUME * (mood.paused ? 0.45 : (1 - 0.45 * mood.looking) * (1 - 0.35 * s));
  if (Math.abs(cutoff - lastCutoff) > 40) {
    musicFilter.frequency.setTargetAtTime(cutoff, c.currentTime, 0.12);
    lastCutoff = cutoff;
  }
  if (Math.abs(gain - lastGain) > 0.01) {
    musicGain.gain.setTargetAtTime(gain, c.currentTime, 0.15);
    lastGain = gain;
  }
}
