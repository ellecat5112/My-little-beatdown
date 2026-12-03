/**
 * AudioManager: WebAudio buses (master -> music / sfx), sample playback with a
 * procedural synth fallback for every SFX id, and a tiny chiptune sequencer
 * for music with crossfades between tracks.
 *
 * Rollback safety: the simulation never calls audio directly. It emits
 * `sfx` events tagged (frame, entity, soundId); the game feeds them through
 * the EventFilter first, so a re-simulated frame never replays a sound.
 *
 * The AudioContext is created lazily and resumed on the first user gesture
 * (browser autoplay rules).
 */
import type { SimEvent } from '../sim/types';
import { toPhonemes, Voice } from './voice';

type Wave = OscillatorType | 'noise';

interface Tone {
  wave: Wave;
  /** Start / end frequency in Hz (exponential slide). */
  f0: number;
  f1?: number;
  dur: number;
  vol?: number;
  attack?: number;
  delay?: number;
  /** Low-pass cutoff for noise. */
  cutoff?: number;
}

/** Every SFX is a short list of synthesized tones. */
const SYNTH: Record<string, Tone[]> = {
  ui_move: [{ wave: 'square', f0: 880, dur: 0.04, vol: 0.25 }],
  ui_select: [{ wave: 'square', f0: 660, dur: 0.05, vol: 0.3 }, { wave: 'square', f0: 990, dur: 0.07, vol: 0.3, delay: 0.05 }],
  ui_back: [{ wave: 'square', f0: 520, f1: 300, dur: 0.08, vol: 0.25 }],
  ui_tab: [{ wave: 'triangle', f0: 700, f1: 900, dur: 0.05, vol: 0.3 }],
  lock_in: [
    { wave: 'square', f0: 523, dur: 0.07, vol: 0.3 },
    { wave: 'square', f0: 784, dur: 0.07, vol: 0.3, delay: 0.07 },
    { wave: 'square', f0: 1046, dur: 0.18, vol: 0.3, delay: 0.14 },
    { wave: 'noise', f0: 1, dur: 0.2, vol: 0.2, cutoff: 6000, delay: 0.14 },
  ],
  denied: [{ wave: 'square', f0: 150, dur: 0.08, vol: 0.3 }, { wave: 'square', f0: 120, dur: 0.12, vol: 0.3, delay: 0.09 }],
  unlock: [
    { wave: 'triangle', f0: 523, dur: 0.08, vol: 0.4 },
    { wave: 'triangle', f0: 659, dur: 0.08, vol: 0.4, delay: 0.08 },
    { wave: 'triangle', f0: 784, dur: 0.08, vol: 0.4, delay: 0.16 },
    { wave: 'square', f0: 1046, dur: 0.3, vol: 0.25, delay: 0.24 },
  ],
  gift_claim: [
    { wave: 'triangle', f0: 1046, dur: 0.06, vol: 0.35 },
    { wave: 'triangle', f0: 1318, dur: 0.06, vol: 0.35, delay: 0.07 },
    { wave: 'triangle', f0: 1568, dur: 0.06, vol: 0.35, delay: 0.14 },
    { wave: 'triangle', f0: 2093, dur: 0.25, vol: 0.3, delay: 0.21 },
  ],
  coin: [{ wave: 'square', f0: 988, dur: 0.05, vol: 0.25 }, { wave: 'square', f0: 1318, dur: 0.15, vol: 0.25, delay: 0.05 }],
  hit_light: [{ wave: 'noise', f0: 1, dur: 0.06, vol: 0.5, cutoff: 5000 }, { wave: 'square', f0: 400, f1: 200, dur: 0.05, vol: 0.2 }],
  hit_medium: [{ wave: 'noise', f0: 1, dur: 0.1, vol: 0.6, cutoff: 3500 }, { wave: 'square', f0: 300, f1: 120, dur: 0.08, vol: 0.3 }],
  hit_heavy: [{ wave: 'noise', f0: 1, dur: 0.16, vol: 0.7, cutoff: 2200 }, { wave: 'sawtooth', f0: 220, f1: 60, dur: 0.14, vol: 0.35 }],
  hit_fire: [{ wave: 'noise', f0: 1, dur: 0.22, vol: 0.6, cutoff: 2600 }, { wave: 'sawtooth', f0: 330, f1: 90, dur: 0.16, vol: 0.3 }],
  hit_water: [{ wave: 'sine', f0: 900, f1: 200, dur: 0.14, vol: 0.45 }, { wave: 'noise', f0: 1, dur: 0.1, vol: 0.35, cutoff: 4000 }],
  hit_wind: [{ wave: 'noise', f0: 1, dur: 0.18, vol: 0.45, cutoff: 7000 }, { wave: 'triangle', f0: 1200, f1: 500, dur: 0.1, vol: 0.2 }],
  hit_earth: [{ wave: 'noise', f0: 1, dur: 0.2, vol: 0.7, cutoff: 900 }, { wave: 'sine', f0: 110, f1: 40, dur: 0.2, vol: 0.5 }],
  hit_ice: [{ wave: 'triangle', f0: 2200, f1: 1400, dur: 0.1, vol: 0.35 }, { wave: 'noise', f0: 1, dur: 0.12, vol: 0.35, cutoff: 8000 }],
  counter: [{ wave: 'noise', f0: 1, dur: 0.2, vol: 0.7, cutoff: 3000 }, { wave: 'square', f0: 1200, f1: 600, dur: 0.18, vol: 0.3 }],
  block: [{ wave: 'square', f0: 1800, dur: 0.03, vol: 0.25 }, { wave: 'noise', f0: 1, dur: 0.05, vol: 0.3, cutoff: 6000 }],
  parry: [{ wave: 'triangle', f0: 1760, dur: 0.12, vol: 0.4 }, { wave: 'triangle', f0: 2637, dur: 0.18, vol: 0.3, delay: 0.04 }],
  armor: [{ wave: 'square', f0: 140, dur: 0.1, vol: 0.35 }, { wave: 'noise', f0: 1, dur: 0.08, vol: 0.3, cutoff: 1500 }],
  whiff: [{ wave: 'noise', f0: 1, dur: 0.07, vol: 0.25, cutoff: 2500 }],
  crack: [{ wave: 'noise', f0: 1, dur: 0.05, vol: 0.9, cutoff: 9000 }, { wave: 'square', f0: 2400, f1: 300, dur: 0.06, vol: 0.4 }, { wave: 'sine', f0: 160, f1: 50, dur: 0.18, vol: 0.6, delay: 0.01 }],
  crunch: [{ wave: 'noise', f0: 1, dur: 0.16, vol: 0.7, cutoff: 1800 }, { wave: 'square', f0: 90, f1: 40, dur: 0.14, vol: 0.4 }],
  roar: [{ wave: 'sawtooth', f0: 120, f1: 70, dur: 0.7, vol: 0.5, attack: 0.06 }, { wave: 'noise', f0: 1, dur: 0.7, vol: 0.4, cutoff: 900, attack: 0.08 }, { wave: 'sawtooth', f0: 180, f1: 90, dur: 0.6, vol: 0.25, delay: 0.05 }],
  boom: [{ wave: 'noise', f0: 1, dur: 0.6, vol: 1, cutoff: 700 }, { wave: 'sine', f0: 90, f1: 28, dur: 0.6, vol: 0.9 }, { wave: 'noise', f0: 1, dur: 0.08, vol: 0.8, cutoff: 8000 }],
  splat: [{ wave: 'noise', f0: 1, dur: 0.2, vol: 0.8, cutoff: 1200 }, { wave: 'sine', f0: 200, f1: 60, dur: 0.16, vol: 0.5 }],
  sizzle: [{ wave: 'noise', f0: 1, dur: 0.6, vol: 0.35, cutoff: 9000, attack: 0.05 }, { wave: 'triangle', f0: 3000, f1: 2200, dur: 0.5, vol: 0.12 }],
  shimmer: [{ wave: 'triangle', f0: 1760, dur: 0.3, vol: 0.25 }, { wave: 'triangle', f0: 2637, dur: 0.3, vol: 0.2, delay: 0.06 }, { wave: 'triangle', f0: 3520, dur: 0.4, vol: 0.18, delay: 0.12 }],
  rip: [{ wave: 'noise', f0: 1, dur: 0.25, vol: 0.7, cutoff: 5000 }, { wave: 'sawtooth', f0: 600, f1: 200, dur: 0.2, vol: 0.2 }],
  scream: [{ wave: 'square', f0: 900, f1: 1400, dur: 0.5, vol: 0.18, attack: 0.03 }, { wave: 'triangle', f0: 1800, f1: 2400, dur: 0.5, vol: 0.12 }],
  thud: [{ wave: 'sine', f0: 120, f1: 35, dur: 0.3, vol: 0.9 }, { wave: 'noise', f0: 1, dur: 0.2, vol: 0.6, cutoff: 600 }],
  rumble: [{ wave: 'noise', f0: 1, dur: 0.9, vol: 0.5, cutoff: 400, attack: 0.1 }, { wave: 'sine', f0: 50, f1: 40, dur: 0.9, vol: 0.4, attack: 0.1 }],
  rainboom: [{ wave: 'noise', f0: 1, dur: 0.9, vol: 0.9, cutoff: 3000 }, { wave: 'sine', f0: 70, f1: 25, dur: 0.9, vol: 0.9 }, { wave: 'triangle', f0: 1200, f1: 3000, dur: 0.5, vol: 0.2 }],
  party: [{ wave: 'square', f0: 523, dur: 0.08, vol: 0.18 }, { wave: 'square', f0: 659, dur: 0.08, vol: 0.18, delay: 0.09 }, { wave: 'square', f0: 784, dur: 0.08, vol: 0.18, delay: 0.18 }, { wave: 'square', f0: 1047, dur: 0.18, vol: 0.2, delay: 0.27 }],
  nometer: [{ wave: 'square', f0: 180, dur: 0.07, vol: 0.2 }, { wave: 'square', f0: 140, dur: 0.1, vol: 0.2, delay: 0.08 }],
  dash: [{ wave: 'noise', f0: 1, dur: 0.1, vol: 0.25, cutoff: 3000 }],
  hover: [{ wave: 'triangle', f0: 300, f1: 500, dur: 0.12, vol: 0.15 }],
  jump: [{ wave: 'square', f0: 220, f1: 440, dur: 0.08, vol: 0.18 }],
  land: [{ wave: 'noise', f0: 1, dur: 0.05, vol: 0.25, cutoff: 900 }],
  knockdown: [{ wave: 'noise', f0: 1, dur: 0.18, vol: 0.5, cutoff: 700 }, { wave: 'sine', f0: 90, f1: 40, dur: 0.18, vol: 0.4 }],
  bounce: [{ wave: 'sine', f0: 160, f1: 60, dur: 0.12, vol: 0.45 }, { wave: 'noise', f0: 1, dur: 0.1, vol: 0.35, cutoff: 1200 }],
  throw: [{ wave: 'noise', f0: 1, dur: 0.14, vol: 0.5, cutoff: 1500 }, { wave: 'square', f0: 200, f1: 100, dur: 0.1, vol: 0.25 }],
  tech: [{ wave: 'square', f0: 1400, dur: 0.05, vol: 0.3 }, { wave: 'square', f0: 1400, dur: 0.05, vol: 0.3, delay: 0.07 }],
  special_start: [{ wave: 'sawtooth', f0: 300, f1: 900, dur: 0.12, vol: 0.2 }],
  super: [
    { wave: 'sawtooth', f0: 200, f1: 1600, dur: 0.35, vol: 0.3 },
    { wave: 'noise', f0: 1, dur: 0.35, vol: 0.3, cutoff: 5000 },
  ],
  awakening: [
    { wave: 'sawtooth', f0: 110, f1: 880, dur: 0.6, vol: 0.3 },
    { wave: 'square', f0: 220, f1: 1760, dur: 0.6, vol: 0.15 },
    { wave: 'noise', f0: 1, dur: 0.6, vol: 0.25, cutoff: 3000, attack: 0.2 },
  ],
  projectile: [{ wave: 'square', f0: 600, f1: 300, dur: 0.12, vol: 0.2 }, { wave: 'noise', f0: 1, dur: 0.12, vol: 0.2, cutoff: 4000 }],
  clash: [{ wave: 'square', f0: 2000, f1: 1000, dur: 0.08, vol: 0.3 }, { wave: 'noise', f0: 1, dur: 0.12, vol: 0.4, cutoff: 6000 }],
  hazard_warn: [{ wave: 'square', f0: 880, dur: 0.06, vol: 0.2 }, { wave: 'square', f0: 880, dur: 0.06, vol: 0.2, delay: 0.12 }],
  hazard_fire: [{ wave: 'noise', f0: 1, dur: 0.5, vol: 0.5, cutoff: 1800, attack: 0.05 }],
  interact: [{ wave: 'triangle', f0: 400, f1: 700, dur: 0.08, vol: 0.3 }],
  break: [{ wave: 'noise', f0: 1, dur: 0.25, vol: 0.6, cutoff: 1400 }, { wave: 'square', f0: 180, f1: 70, dur: 0.2, vol: 0.25 }],
  transition: [{ wave: 'noise', f0: 1, dur: 0.8, vol: 0.6, cutoff: 1200 }, { wave: 'sawtooth', f0: 400, f1: 50, dur: 0.8, vol: 0.3 }],
  round_start: [{ wave: 'square', f0: 440, dur: 0.1, vol: 0.3 }, { wave: 'square', f0: 880, dur: 0.25, vol: 0.3, delay: 0.12 }],
  ko: [
    { wave: 'noise', f0: 1, dur: 0.6, vol: 0.7, cutoff: 2000 },
    { wave: 'sawtooth', f0: 400, f1: 50, dur: 0.8, vol: 0.4 },
  ],
  timeover: [{ wave: 'square', f0: 660, dur: 0.15, vol: 0.3 }, { wave: 'square', f0: 440, dur: 0.3, vol: 0.3, delay: 0.16 }],
  // ---- pony sounds
  magic: [
    { wave: 'triangle', f0: 880, f1: 1760, dur: 0.18, vol: 0.25 },
    { wave: 'sine', f0: 1320, f1: 2640, dur: 0.22, vol: 0.18, delay: 0.04 },
    { wave: 'noise', f0: 1, dur: 0.2, vol: 0.12, cutoff: 9000, attack: 0.05 },
  ],
  hit_magic: [
    { wave: 'noise', f0: 1, dur: 0.1, vol: 0.45, cutoff: 6000 },
    { wave: 'triangle', f0: 1600, f1: 700, dur: 0.14, vol: 0.3 },
    { wave: 'sine', f0: 2400, dur: 0.1, vol: 0.15, delay: 0.03 },
  ],
  whoosh: [{ wave: 'noise', f0: 1, dur: 0.22, vol: 0.4, cutoff: 2500, attack: 0.08 }],
  boing: [{ wave: 'sine', f0: 180, f1: 520, dur: 0.18, vol: 0.45 }, { wave: 'triangle', f0: 260, f1: 700, dur: 0.12, vol: 0.2, delay: 0.05 }],
  pop: [{ wave: 'sine', f0: 900, f1: 220, dur: 0.06, vol: 0.5 }, { wave: 'noise', f0: 1, dur: 0.05, vol: 0.35, cutoff: 7000 }],
  chomp: [
    { wave: 'square', f0: 220, f1: 110, dur: 0.06, vol: 0.35 },
    { wave: 'noise', f0: 1, dur: 0.05, vol: 0.35, cutoff: 1800 },
    { wave: 'square', f0: 240, f1: 100, dur: 0.06, vol: 0.35, delay: 0.1 },
  ],
  bark: [{ wave: 'sawtooth', f0: 520, f1: 300, dur: 0.08, vol: 0.35 }, { wave: 'sawtooth', f0: 560, f1: 320, dur: 0.1, vol: 0.35, delay: 0.14 }],
  stare: [
    { wave: 'sine', f0: 110, f1: 90, dur: 0.6, vol: 0.4, attack: 0.1 },
    { wave: 'triangle', f0: 1760, f1: 1700, dur: 0.6, vol: 0.08, attack: 0.2 },
  ],
  zap: [{ wave: 'sawtooth', f0: 1800, f1: 200, dur: 0.12, vol: 0.3 }, { wave: 'noise', f0: 1, dur: 0.15, vol: 0.45, cutoff: 8000 }],
  fire: [{ wave: 'noise', f0: 1, dur: 0.35, vol: 0.5, cutoff: 1600, attack: 0.04 }, { wave: 'sawtooth', f0: 140, f1: 80, dur: 0.3, vol: 0.2 }],
  achievement: [
    { wave: 'triangle', f0: 784, dur: 0.08, vol: 0.35 },
    { wave: 'triangle', f0: 1046, dur: 0.08, vol: 0.35, delay: 0.09 },
    { wave: 'triangle', f0: 1318, dur: 0.25, vol: 0.35, delay: 0.18 },
  ],
};

// --------------------------------------------------------------- music

export type TrackId = 'menu' | 'select' | 'match' | 'final' | 'results' | 'none';

interface TrackDef {
  bpm: number;
  /** Bass notes per 16th step (MIDI or 0 = rest), one bar of 16. */
  bars: Array<{ bass: number[]; lead: number[]; drums: string }>;
  leadWave: OscillatorType;
  bassWave: OscillatorType;
}

// Drum lane: k = kick, s = snare, h = hat, . = rest (16 steps)
const TRACKS: Record<Exclude<TrackId, 'none'>, TrackDef> = {
  menu: {
    bpm: 112, leadWave: 'square', bassWave: 'triangle',
    bars: [
      { bass: [45, 0, 0, 45, 0, 0, 52, 0, 45, 0, 0, 45, 0, 0, 50, 0], lead: [69, 0, 72, 0, 76, 0, 74, 72, 69, 0, 0, 0, 67, 0, 69, 0], drums: 'k.h.s.h.k.h.s.hh' },
      { bass: [41, 0, 0, 41, 0, 0, 48, 0, 43, 0, 0, 43, 0, 0, 50, 0], lead: [65, 0, 69, 0, 72, 0, 71, 69, 67, 0, 71, 0, 74, 0, 0, 0], drums: 'k.h.s.h.k.k.s.h.' },
    ],
  },
  select: {
    bpm: 128, leadWave: 'square', bassWave: 'square',
    bars: [
      { bass: [40, 0, 40, 0, 47, 0, 40, 0, 43, 0, 43, 0, 45, 0, 47, 0], lead: [76, 0, 0, 79, 0, 0, 83, 0, 81, 0, 79, 0, 76, 0, 74, 0], drums: 'k.hhs.hhk.hhs.hh' },
      { bass: [36, 0, 36, 0, 43, 0, 36, 0, 38, 0, 38, 0, 43, 0, 45, 0], lead: [72, 0, 0, 76, 0, 0, 79, 0, 78, 0, 76, 0, 74, 0, 71, 0], drums: 'k.hhs.hhk.khs.hs' },
    ],
  },
  match: {
    bpm: 148, leadWave: 'square', bassWave: 'sawtooth',
    bars: [
      { bass: [38, 38, 0, 38, 50, 0, 38, 0, 38, 38, 0, 41, 0, 43, 0, 45], lead: [74, 0, 77, 0, 81, 0, 79, 77, 74, 0, 72, 0, 74, 0, 0, 0], drums: 'k.hsk.hsk.hsk.ss' },
      { bass: [34, 34, 0, 34, 46, 0, 34, 0, 36, 36, 0, 36, 48, 0, 36, 0], lead: [70, 0, 74, 0, 77, 0, 76, 74, 72, 0, 76, 0, 79, 0, 81, 0], drums: 'k.hsk.hsk.hsk.hs' },
    ],
  },
  final: {
    bpm: 168, leadWave: 'sawtooth', bassWave: 'sawtooth',
    bars: [
      { bass: [33, 33, 45, 33, 33, 45, 33, 44, 33, 33, 45, 33, 43, 0, 41, 0], lead: [81, 0, 80, 81, 0, 84, 0, 81, 79, 0, 77, 0, 76, 77, 79, 0], drums: 'kkhskkhskkhskkss' },
    ],
  },
  results: {
    bpm: 96, leadWave: 'triangle', bassWave: 'triangle',
    bars: [
      { bass: [48, 0, 0, 0, 55, 0, 0, 0, 53, 0, 0, 0, 55, 0, 0, 0], lead: [72, 0, 76, 0, 79, 0, 84, 0, 81, 0, 79, 0, 76, 0, 0, 0], drums: 'k...s...k...s...' },
    ],
  },
};

const midiHz = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

class MusicChannel {
  readonly gain: GainNode;
  private nextTime = 0;
  private step = 0;
  constructor(private ac: AudioContext, out: AudioNode, private noise: AudioBuffer, readonly track: Exclude<TrackId, 'none'>) {
    this.gain = ac.createGain();
    this.gain.gain.value = 0;
    this.gain.connect(out);
    this.nextTime = ac.currentTime + 0.05;
  }

  /** Schedule notes up to `horizon` seconds ahead. */
  pump(horizon: number): void {
    const def = TRACKS[this.track];
    const stepDur = 60 / def.bpm / 4;
    while (this.nextTime < this.ac.currentTime + horizon) {
      const bar = def.bars[Math.floor(this.step / 16) % def.bars.length]!;
      const i = this.step % 16;
      const t = this.nextTime;
      const b = bar.bass[i] ?? 0;
      if (b) this.note(def.bassWave, midiHz(b), t, stepDur * 1.6, 0.18);
      const l = bar.lead[i] ?? 0;
      if (l) this.note(def.leadWave, midiHz(l), t, stepDur * 1.8, 0.09);
      const d = bar.drums[i];
      if (d === 'k') this.kick(t);
      else if (d === 's') this.hit(t, 0.12, 1800, 0.18);
      else if (d === 'h') this.hit(t, 0.03, 9000, 0.06);
      this.nextTime += stepDur;
      this.step++;
    }
  }

  private note(wave: OscillatorType, hz: number, t: number, dur: number, vol: number): void {
    const o = this.ac.createOscillator();
    const g = this.ac.createGain();
    o.type = wave;
    o.frequency.value = hz;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    o.connect(g).connect(this.gain);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private kick(t: number): void {
    const o = this.ac.createOscillator();
    const g = this.ac.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(40, t + 0.12);
    g.gain.setValueAtTime(0.5, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
    o.connect(g).connect(this.gain);
    o.start(t);
    o.stop(t + 0.16);
  }

  private hit(t: number, dur: number, cutoff: number, vol: number): void {
    const s = this.ac.createBufferSource();
    s.buffer = this.noise;
    const f = this.ac.createBiquadFilter();
    f.type = cutoff > 5000 ? 'highpass' : 'bandpass';
    f.frequency.value = cutoff;
    const g = this.ac.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f).connect(g).connect(this.gain);
    s.start(t);
    s.stop(t + dur + 0.01);
  }

  stop(at: number): void {
    setTimeout(() => this.gain.disconnect(), Math.max(0, (at - this.ac.currentTime) * 1000 + 100));
  }
}

export interface AudioVolumes {
  master: number; // 0-100
  music: number;
  sfx: number;
  synthSfx: boolean;
  voice?: number;
  announcer?: boolean;
}

export class AudioManager {
  private ac: AudioContext | null = null;
  private master!: GainNode;
  private musicBus!: GainNode;
  private sfxBus!: GainNode;
  private voiceBus!: GainNode;
  private voice: Voice | null = null;
  private pendingLine: { text: string; extra: Record<string, string> } | null = null;
  private noise!: AudioBuffer;
  private samples = new Map<string, AudioBuffer>();
  private pendingSamples = new Map<string, string>();
  private channel: MusicChannel | null = null;
  private fading: MusicChannel[] = [];
  private wanted: TrackId = 'none';
  private timer: ReturnType<typeof setInterval> | null = null;
  private vol: AudioVolumes = { master: 80, music: 60, sfx: 80, synthSfx: true, voice: 85, announcer: true };
  private muted = false;
  /** Limit identical sounds per presentation frame (avoids 8-player stacking). */
  private recent = new Map<string, number>();
  readonly unsupported = typeof AudioContext === 'undefined';

  /** Call from any user gesture; safe to call repeatedly. */
  unlock(): void {
    if (this.unsupported) return;
    if (!this.ac) this.init();
    if (this.ac && this.ac.state === 'suspended') void this.ac.resume();
  }

  private init(): void {
    const ac = new AudioContext({ latencyHint: 'interactive' });
    this.ac = ac;
    this.master = ac.createGain();
    this.musicBus = ac.createGain();
    this.sfxBus = ac.createGain();
    this.voiceBus = ac.createGain();
    this.musicBus.connect(this.master);
    this.sfxBus.connect(this.master);
    this.voiceBus.connect(this.master);
    this.master.connect(ac.destination);
    const len = ac.sampleRate;
    this.noise = ac.createBuffer(1, len, ac.sampleRate);
    const d = this.noise.getChannelData(0);
    let seed = 12345;
    for (let i = 0; i < len; i++) {
      seed = (seed * 1103515245 + 12345) >>> 0;
      d[i] = (seed / 0xffffffff) * 2 - 1;
    }
    this.applyVolumes();
    for (const [id, url] of this.pendingSamples) void this.loadSample(id, url);
    this.pendingSamples.clear();
    this.timer = setInterval(() => this.pump(), 50);
    if (this.pendingLine) {
      // A line requested before the first gesture (the title call).
      const l = this.pendingLine;
      this.pendingLine = null;
      setTimeout(() => this.say(l.text, { extra: l.extra }), 150);
    }
    if (this.wanted !== 'none') {
      const w = this.wanted;
      this.wanted = 'none';
      this.playMusic(w);
    }
  }

  setVolumes(v: AudioVolumes): void {
    this.vol = { ...v };
    this.applyVolumes();
  }

  /** Mute while the window is unfocused (setting "muteUnfocused"). */
  setMuted(m: boolean): void {
    this.muted = m;
    this.applyVolumes();
  }

  private applyVolumes(): void {
    if (!this.ac) return;
    const t = this.ac.currentTime;
    const curve = (v: number) => (v <= 0 ? 0 : Math.pow(v / 100, 2));
    this.master.gain.setTargetAtTime(this.muted ? 0 : curve(this.vol.master), t, 0.03);
    this.musicBus.gain.setTargetAtTime(curve(this.vol.music) * 0.6, t, 0.03);
    this.sfxBus.gain.setTargetAtTime(curve(this.vol.sfx), t, 0.03);
    this.voiceBus.gain.setTargetAtTime(curve(this.vol.voice ?? 85) * 0.9, t, 0.03);
  }

  /** Register a sample file (core or addon). Falls back to synth until decoded. */
  registerSample(id: string, url: string): void {
    if (!this.ac) {
      this.pendingSamples.set(id, url);
      return;
    }
    void this.loadSample(id, url);
  }

  private async loadSample(id: string, url: string): Promise<void> {
    try {
      const res = await fetch(url);
      const buf = await res.arrayBuffer();
      this.samples.set(id, await this.ac!.decodeAudioData(buf));
    } catch (err) {
      console.warn(`[audio] could not load sample ${id} (${url}); using synth`, err);
    }
  }

  get knownSounds(): string[] {
    return [...new Set([...Object.keys(SYNTH), ...this.samples.keys()])].sort();
  }

  /** Play a UI / one-shot sound immediately. `pan` in -1..1. */
  play(id: string, pan = 0, volume = 1): void {
    if (!this.ac || this.ac.state !== 'running') return;
    const now = performance.now();
    const last = this.recent.get(id) ?? 0;
    if (now - last < 30) return;
    this.recent.set(id, now);
    const out = this.ac.createStereoPanner();
    out.pan.value = Math.max(-1, Math.min(1, pan));
    out.connect(this.sfxBus);
    const sample = this.samples.get(id);
    if (sample) {
      const s = this.ac.createBufferSource();
      s.buffer = sample;
      const g = this.ac.createGain();
      g.gain.value = volume;
      s.connect(g).connect(out);
      s.start();
      s.onended = () => out.disconnect();
      return;
    }
    if (!this.vol.synthSfx) return;
    const recipe = SYNTH[id] ?? (id.startsWith('hit_') ? SYNTH['hit_medium'] : null);
    if (!recipe) return;
    let end = 0;
    for (const tone of recipe) end = Math.max(end, this.tone(tone, out, volume));
    setTimeout(() => out.disconnect(), (end + 0.1) * 1000);
  }

  private tone(t: Tone, out: AudioNode, volume: number): number {
    const ac = this.ac!;
    const start = ac.currentTime + (t.delay ?? 0);
    const end = start + t.dur;
    const g = ac.createGain();
    const v = (t.vol ?? 0.3) * volume;
    const atk = t.attack ?? 0.004;
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, v), start + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, end);
    g.connect(out);
    if (t.wave === 'noise') {
      const s = ac.createBufferSource();
      s.buffer = this.noise;
      s.loop = true;
      const f = ac.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = t.cutoff ?? 4000;
      s.connect(f).connect(g);
      s.start(start, Math.random() * 0.5);
      s.stop(end + 0.01);
    } else {
      const o = ac.createOscillator();
      o.type = t.wave;
      o.frequency.setValueAtTime(t.f0, start);
      if (t.f1) o.frequency.exponentialRampToValueAtTime(Math.max(20, t.f1), end);
      o.connect(g);
      o.start(start);
      o.stop(end + 0.01);
    }
    return (t.delay ?? 0) + t.dur;
  }

  /**
   * Present simulation events (already de-duplicated by the EventFilter).
   * `toPan` maps a stage x (px) to stereo pan.
   */
  handleEvents(events: readonly SimEvent[], toPan: (x: number) => number): void {
    for (const e of events) {
      if (e.kind === 'sfx') this.play(e.id, toPan(e.x));
      else if (e.kind === 'round') {
        if (e.id === 'fight') this.play('round_start');
        else if (e.id === 'timeover') this.play('timeover');
      }
    }
  }

  /**
   * The announcer. `text` is plain English (looked up in the voice's
   * dictionary); `extra` adds pronunciations (e.g. add-on character names).
   * `queue` waits for the current line, otherwise it is interrupted.
   * `early` lines (the title call) are kept until audio is unlocked.
   */
  say(text: string, opts: { queue?: boolean; extra?: Record<string, string>; ifIdle?: boolean; early?: boolean } = {}): void {
    if (this.vol.announcer === false || this.unsupported) return;
    if (!this.ac || this.ac.state !== 'running') {
      if (opts.early) this.pendingLine = { text, extra: opts.extra ?? {} };
      return;
    }
    if (!this.voice) this.voice = new Voice(this.ac, this.voiceBus, this.noise);
    if (opts.ifIdle && this.voice.busyFor > 0) return;
    this.voice.speak(toPhonemes(text, opts.extra), { queue: opts.queue });
  }

  /** Stop the announcer mid-line (leaving a match). */
  hushVoice(): void {
    this.voice?.hush();
    this.pendingLine = null;
  }

  /** Crossfade to another music track (seconds). */
  playMusic(track: TrackId, fade = 1.2): void {
    if (track === this.wanted) return;
    this.wanted = track;
    if (!this.ac) return;
    const t = this.ac.currentTime;
    if (this.channel) {
      const old = this.channel;
      old.gain.gain.cancelScheduledValues(t);
      old.gain.gain.setValueAtTime(old.gain.gain.value, t);
      old.gain.gain.linearRampToValueAtTime(0, t + fade);
      old.stop(t + fade);
      this.fading.push(old);
      setTimeout(() => (this.fading = this.fading.filter((c) => c !== old)), fade * 1000 + 200);
      this.channel = null;
    }
    if (track === 'none') return;
    const ch = new MusicChannel(this.ac, this.musicBus, this.noise, track);
    ch.gain.gain.setValueAtTime(0, t);
    ch.gain.gain.linearRampToValueAtTime(1, t + fade);
    this.channel = ch;
  }

  get currentTrack(): TrackId {
    return this.wanted;
  }

  private pump(): void {
    if (!this.ac || this.ac.state !== 'running') return;
    this.channel?.pump(0.25);
    for (const f of this.fading) f.pump(0.25);
  }

  dispose(): void {
    if (this.timer) clearInterval(this.timer);
    void this.ac?.close();
    this.ac = null;
  }
}
