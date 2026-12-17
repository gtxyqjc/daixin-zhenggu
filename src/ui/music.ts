/**
 * Procedural background loop: a cheeky swing groove in C (I - VI7 - ii7 - V7), bouncy staccato bass on the beats,
 * plucked chord stabs on the offbeats, finger snaps, a soft shaker and a marimba tune every other pass.
 * Notes are scheduled slightly ahead of `AudioContext.currentTime` from `tick()` (called every frame).
 */

export interface Music {
  readonly playing: boolean;
  start(): void;
  stop(fadeSec?: number): void;
  tick(): void;
}

const BPM = 116;
const BEAT = 60 / BPM;
/** Share of a beat taken by the first eighth note (0.5 = straight, 0.67 = hard swing). */
const SWING = 0.6;
const LOOKAHEAD = 0.2;

interface Chord {
  root: number;
  stab: [number, number, number];
}

const CHORDS: Chord[] = [
  { root: 48, stab: [64, 67, 69] }, // C6
  { root: 45, stab: [61, 64, 67] }, // A7
  { root: 50, stab: [60, 65, 69] }, // Dm7
  { root: 43, stab: [59, 62, 65] }, // G7
];

const _ = null;
/** 8 bars x 8 eighth notes, MIDI note numbers. */
const MELODY: (number | null)[] = [
  76, _, 79, _, 81, 79, 76, _,
  73, _, 76, _, 79, _, 76, _,
  77, _, 81, _, 84, 81, 77, _,
  79, 77, 74, 71, 67, _, _, _,
  84, _, 81, _, 79, _, 76, 79,
  81, _, 79, _, 76, _, 73, _,
  74, 77, 81, _, 79, 77, _, 74,
  71, _, 74, _, 79, _, _, _,
];

const midiHz = (n: number): number => 440 * Math.pow(2, (n - 69) / 12);

export function createMusic(ctx: AudioContext, out: AudioNode, noise: AudioBuffer): Music {
  const bus = ctx.createGain();
  bus.gain.value = 0;
  bus.connect(out);

  let playing = false;
  let step = 0;
  let nextTime = 0;

  function env(g: GainNode, t: number, peak: number, dur: number, attack = 0.004): void {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  }

  function voice(freq: number, t: number, dur: number, peak: number, type: OscillatorType, cutoff: number): void {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = cutoff;
    const g = ctx.createGain();
    env(g, t, peak, dur);
    osc.connect(filter).connect(g).connect(bus);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  function bass(note: number, t: number): void {
    voice(midiHz(note), t, 0.2, 0.2, 'triangle', 900);
    voice(midiHz(note - 12), t, 0.14, 0.12, 'sine', 400);
  }

  function stab(notes: readonly number[], t: number, accent: boolean): void {
    for (const n of notes) voice(midiHz(n), t, accent ? 0.13 : 0.09, accent ? 0.035 : 0.025, 'square', 1700);
  }

  function marimba(note: number, t: number): void {
    const f = midiHz(note);
    voice(f, t, 0.32, 0.09, 'sine', 6000);
    voice(f * 4, t, 0.06, 0.025, 'sine', 8000);
  }

  function hiss(t: number, dur: number, peak: number, type: BiquadFilterType, freq: number, q: number): void {
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const g = ctx.createGain();
    env(g, t, peak, dur, 0.002);
    src.connect(filter).connect(g).connect(bus);
    src.start(t, Math.random() * (noise.duration - dur - 0.05));
    src.stop(t + dur + 0.02);
  }

  function kick(t: number): void {
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(120, t);
    osc.frequency.exponentialRampToValueAtTime(48, t + 0.12);
    const g = ctx.createGain();
    env(g, t, 0.22, 0.14);
    osc.connect(g).connect(bus);
    osc.start(t);
    osc.stop(t + 0.16);
  }

  function schedule(s: number, t: number): void {
    const pos = s % 8;
    const bar = Math.floor(s / 8) % 8;
    const pass = Math.floor(s / 64);
    const chord = CHORDS[bar % 4];
    const next = CHORDS[(bar + 1) % 4];

    if (pos === 0) bass(chord.root, t);
    else if (pos === 2) bass(chord.root + 7, t);
    else if (pos === 4) bass(chord.root + 12, t);
    else if (pos === 6) bass(bar % 2 === 1 ? next.root + (next.root > chord.root ? -1 : 1) : chord.root + 7, t);
    if (pos % 2 === 1) stab(chord.stab, t, pos === 3 || pos === 7);

    if (pos === 0 || pos === 4) kick(t);
    if (pos === 2 || pos === 6) hiss(t, 0.05, 0.09, 'bandpass', 2400, 2.2);
    hiss(t, 0.03, pos % 2 === 1 ? 0.035 : 0.018, 'highpass', 7000, 0.7);

    const note = MELODY[bar * 8 + pos];
    if (pass % 3 !== 0 && note !== null) marimba(note, t);
  }

  return {
    get playing() {
      return playing;
    },
    start() {
      const now = ctx.currentTime;
      bus.gain.cancelScheduledValues(now);
      bus.gain.setTargetAtTime(1, now, 0.15);
      if (playing) return;
      playing = true;
      step = 0;
      nextTime = now + 0.08;
    },
    stop(fadeSec = 0.4) {
      const now = ctx.currentTime;
      bus.gain.cancelScheduledValues(now);
      bus.gain.setTargetAtTime(0, now, Math.max(0.01, fadeSec / 3));
      playing = false;
    },
    tick() {
      if (!playing) return;
      const now = ctx.currentTime;
      // After a stall (tab switch, suspended context) skip ahead instead of bursting the backlog.
      if (nextTime < now - 0.1) nextTime = now + 0.05;
      while (nextTime < now + LOOKAHEAD) {
        schedule(step, nextTime);
        nextTime += BEAT * (step % 2 === 0 ? SWING : 1 - SWING);
        step++;
      }
    },
  };
}
