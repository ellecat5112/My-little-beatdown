/**
 * The announcer: a tiny formant speech synthesizer tuned for a young,
 * scratchy baby-dragon voice (high pitch, bright formants, a little rasp and
 * crackle). Everything is generated with WebAudio; no recordings are used.
 *
 * Pipeline:
 *   text  --dictionary / letter rules-->  ARPAbet phonemes ("R AW1 N D")
 *         --plan()-->  timed segments (formant targets, voicing, noise, pitch)
 *         --Voice.speak()-->  WebAudio automation on one shared graph:
 *
 *     sawtooth (pitch + vibrato + jitter) --> rasp AM --> shaper --+
 *     noise --> aspiration ----------------------------------------+--> F1/F2/F3 band-pass --+
 *     noise --> frication band-pass ----------------------------------------------------------+--> out
 *
 * `plan()` is pure so tests can check the timeline without an AudioContext.
 */

// ---------------------------------------------------------------- phonemes

interface Phone {
  /** Formants in Hz (adult reference; scaled by the voice). */
  f: [number, number, number];
  /** Optional glide target (diphthongs, glides). */
  to?: [number, number, number];
  /** Voicing amplitude 0..1. */
  v: number;
  /** Frication noise amplitude and centre frequency. */
  n?: number;
  nf?: number;
  /** Aspiration noise through the formants (h, released stops). */
  asp?: number;
  /** Base duration in ms. */
  ms: number;
  /** Stop consonant: closure, then a burst at `nf`. */
  stop?: boolean;
  vowel?: boolean;
}

const V = (f1: number, f2: number, f3: number, ms = 110, to?: [number, number, number]): Phone => ({ f: [f1, f2, f3], to, v: 1, ms, vowel: true });

export const PHONES: Record<string, Phone> = {
  IY: V(270, 2290, 3010),
  IH: V(390, 1990, 2550, 90),
  EH: V(530, 1840, 2480),
  AE: V(660, 1720, 2410, 130),
  AH: V(620, 1220, 2550, 90),
  AA: V(730, 1090, 2440, 130),
  AO: V(570, 840, 2410, 130),
  UH: V(440, 1020, 2240, 90),
  UW: V(300, 870, 2240, 120),
  ER: V(490, 1350, 1690, 120),
  EY: V(480, 1900, 2500, 160, [300, 2250, 2900]),
  AY: V(720, 1150, 2450, 180, [330, 2100, 2800]),
  AW: V(720, 1150, 2450, 180, [350, 850, 2300]),
  OW: V(520, 900, 2400, 160, [330, 800, 2250]),
  OY: V(560, 850, 2400, 180, [330, 2100, 2800]),
  M: { f: [280, 1100, 2300], v: 0.5, ms: 70 },
  N: { f: [280, 1700, 2600], v: 0.5, ms: 60 },
  NG: { f: [280, 2200, 2700], v: 0.5, ms: 70 },
  L: { f: [360, 1000, 2700], v: 0.7, ms: 60 },
  R: { f: [420, 1300, 1600], v: 0.7, ms: 65 },
  W: { f: [300, 700, 2200], v: 0.7, ms: 55 },
  Y: { f: [260, 2100, 3000], v: 0.7, ms: 50 },
  HH: { f: [500, 1500, 2500], v: 0, asp: 0.6, ms: 60 },
  F: { f: [400, 1300, 2400], v: 0, n: 0.25, nf: 4500, ms: 90 },
  V: { f: [300, 1300, 2400], v: 0.45, n: 0.15, nf: 4000, ms: 70 },
  TH: { f: [400, 1400, 2500], v: 0, n: 0.2, nf: 5500, ms: 80 },
  DH: { f: [300, 1400, 2500], v: 0.5, n: 0.1, nf: 5000, ms: 50 },
  S: { f: [400, 1700, 2600], v: 0, n: 0.6, nf: 6500, ms: 100 },
  Z: { f: [300, 1700, 2600], v: 0.45, n: 0.4, nf: 6000, ms: 80 },
  SH: { f: [400, 1900, 2500], v: 0, n: 0.6, nf: 3000, ms: 100 },
  ZH: { f: [300, 1900, 2500], v: 0.45, n: 0.4, nf: 3000, ms: 80 },
  P: { f: [300, 900, 2200], v: 0, n: 0.35, nf: 1500, asp: 0.45, ms: 85, stop: true },
  B: { f: [250, 900, 2200], v: 0.25, n: 0.25, nf: 1500, ms: 70, stop: true },
  T: { f: [300, 1700, 2600], v: 0, n: 0.5, nf: 4500, asp: 0.45, ms: 85, stop: true },
  D: { f: [250, 1700, 2600], v: 0.25, n: 0.35, nf: 4000, ms: 65, stop: true },
  K: { f: [300, 2000, 2600], v: 0, n: 0.45, nf: 2500, asp: 0.5, ms: 90, stop: true },
  G: { f: [250, 2000, 2600], v: 0.25, n: 0.3, nf: 2500, ms: 70, stop: true },
  CH: { f: [300, 1900, 2500], v: 0, n: 0.6, nf: 3200, ms: 110, stop: true },
  JH: { f: [250, 1900, 2500], v: 0.3, n: 0.45, nf: 3000, ms: 90, stop: true },
};

// -------------------------------------------------------------- dictionary

/** ARPAbet for every word the announcer says (stress 1 = accented syllable). */
export const WORDS: Record<string, string> = {
  round: 'R AW1 N D', one: 'W AH1 N', two: 'T UW1', three: 'TH R IY1', four: 'F AO1 R', five: 'F AY1 V',
  final: 'F AY1 N AH0 L', fight: 'F AY1 T', get: 'G EH1 T', ready: 'R EH1 D IY0', everypony: 'EH1 V R IY0 P OW1 N IY0',
  ko: 'K EY1 OW1', win: 'W IH1 N', pick: 'P IH1 K', perfect: 'P ER1 F IH0 K T', times: 'T AY1 M Z', up: 'AH1 P', wins: 'W IH1 N Z', draw: 'D R AO1',
  whoa: 'W OW1', awesome: 'AO1 S AH0 M', my: 'M AY1', little: 'L IH1 T AH0 L', beatdown: 'B IY1 T D AW2 N',
  hooves: 'HH UW1 V Z', lets: 'L EH1 T S', go: 'G OW1', choose: 'CH UW1 Z', your: 'Y AO1 R', pony: 'P OW1 N IY0',
  double: 'D AH1 B AH0 L', wait: 'W EY1 T', thats: 'DH AE1 T S', me: 'M IY1', and: 'AE1 N D', the: 'DH AH0',
  winner: 'W IH1 N ER0', is: 'IH1 Z', what: 'W AH1 T', a: 'AH0', comeback: 'K AH1 M B AE2 K', no: 'N OW1',
  way: 'W EY1', friendship: 'F R EH1 N D SH IH0 P', power: 'P AW1 ER0', time: 'T AY1 M', match: 'M AE1 CH',
  point: 'P OY1 N T', game: 'G EY1 M', over: 'OW1 V ER0', welcome: 'W EH1 L K AH0 M', to: 'T UW0', of: 'AH0 V',
  // the roster
  twilight: 'T W AY1 L AY2 T', sparkle: 'S P AA1 R K AH0 L', rainbow: 'R EY1 N B OW2', dash: 'D AE1 SH',
  pinkie: 'P IH1 NG K IY0', pie: 'P AY1', applejack: 'AE1 P AH0 L JH AE2 K', rarity: 'R EH1 R IH0 T IY0',
  fluttershy: 'F L AH1 T ER0 SH AY2', spike: 'S P AY1 K', honeybolt: 'HH AH1 N IY0 B OW2 L T',
  crescent: 'K R EH1 S AH0 N T', star: 'S T AA1 R', starlight: 'S T AA1 R L AY2 T', glimmer: 'G L IH1 M ER0',
  trixie: 'T R IH1 K S IY0', lightning: 'L AY1 T N IH0 NG', dust: 'D AH1 S T', derpy: 'D ER1 P IY0',
  pipp: 'P IH1 P', petals: 'P EH1 T AH0 L Z', izzy: 'IH1 Z IY0', moonbow: 'M UW1 N B OW2',
};

/** Rough letter-to-sound fallback for names the dictionary doesn't know (add-on characters). */
export function guessPhonemes(word: string): string {
  const w = word.toLowerCase().replace(/[^a-z]/g, '');
  const out: string[] = [];
  const rules: Array<[RegExp, string]> = [
    [/^tch/, 'CH'], [/^sh/, 'SH'], [/^ch/, 'CH'], [/^th/, 'TH'], [/^ph/, 'F'], [/^ck/, 'K'], [/^ng/, 'NG'], [/^qu/, 'K W'],
    [/^wh/, 'W'], [/^ee/, 'IY1'], [/^ea/, 'IY1'], [/^oo/, 'UW1'], [/^ou/, 'AW1'], [/^ow/, 'OW1'], [/^ai/, 'EY1'],
    [/^ay/, 'EY1'], [/^oi/, 'OY1'], [/^oy/, 'OY1'], [/^ie/, 'IY1'], [/^igh/, 'AY1'], [/^ar/, 'AA1 R'], [/^er/, 'ER1'],
    [/^ir/, 'ER1'], [/^ur/, 'ER1'], [/^or/, 'AO1 R'], [/^y$/, 'IY0'], [/^e$/, ''],
    [/^a/, 'AE1'], [/^e/, 'EH1'], [/^i/, 'IH1'], [/^o/, 'AA1'], [/^u/, 'AH1'], [/^y/, 'Y'],
    [/^b/, 'B'], [/^c(?=[eiy])/, 'S'], [/^c/, 'K'], [/^d/, 'D'], [/^f/, 'F'], [/^g/, 'G'], [/^h/, 'HH'], [/^j/, 'JH'],
    [/^k/, 'K'], [/^l/, 'L'], [/^m/, 'M'], [/^n/, 'N'], [/^p/, 'P'], [/^r/, 'R'], [/^s/, 'S'], [/^t/, 'T'], [/^v/, 'V'],
    [/^w/, 'W'], [/^x/, 'K S'], [/^z/, 'Z'],
  ];
  let i = 0;
  let prev = '';
  while (i < w.length) {
    const rest = w.slice(i);
    const rule = rules.find(([re]) => re.test(rest));
    if (!rule) {
      i++;
      continue;
    }
    const m = rest.match(rule[0])![0];
    // Skip doubled consonants ("pipp" -> P IH P).
    if (rule[1] && rule[1] !== prev) out.push(rule[1]);
    prev = rule[1];
    i += Math.max(1, m.length);
  }
  // Only the first vowel keeps the accent.
  let seen = false;
  return out
    .join(' ')
    .split(' ')
    .filter(Boolean)
    .map((p) => {
      if (!/1$/.test(p)) return p;
      if (seen) return p.replace(/1$/, '0');
      seen = true;
      return p;
    })
    .join(' ');
}

/**
 * Text -> phoneme string. Words are looked up in the dictionary (or guessed),
 * punctuation becomes pauses: "," and "..." short and long, "!" marks an
 * excited line.
 */
export function toPhonemes(text: string, extra: Record<string, string> = {}): string {
  const tokens = text.toLowerCase().replace(/\.\.\./g, ' … ').replace(/[.]/g, '').match(/[a-z']+|[,!?…]/g) ?? [];
  const out: string[] = [];
  for (const t of tokens) {
    if (t === ',') out.push('|');
    else if (t === '…') out.push('||');
    else if (t === '!' || t === '?') out.push('!');
    else {
      const key = t.replace(/'/g, '');
      out.push(extra[key] ?? WORDS[key] ?? guessPhonemes(key));
    }
  }
  return out.join(' ');
}

// -------------------------------------------------------------------- plan

export interface Segment {
  /** Start time and duration in seconds (relative to the line). */
  t: number;
  d: number;
  f: [number, number, number];
  to: [number, number, number];
  voice: number;
  noise: number;
  noiseHz: number;
  asp: number;
  /** Pitch in Hz at the start and end of the segment. */
  p0: number;
  p1: number;
  stop: boolean;
  phone: string;
}

export interface VoiceStyle {
  /** Base pitch in Hz. */
  pitch: number;
  /** Formant scale (shorter vocal tract = brighter, younger). */
  formant: number;
  /** Speaking rate multiplier (higher = faster). */
  rate: number;
}

/** A young, excitable little dragon. */
export const DRAGON_VOICE: VoiceStyle = { pitch: 265, formant: 1.17, rate: 1.05 };

export function plan(phonemes: string, style: VoiceStyle = DRAGON_VOICE): Segment[] {
  const toks = phonemes.split(/\s+/).filter(Boolean);
  // Each "!" makes the last accented vowel before it leap up and fall.
  const leap = new Set<number>();
  // Phrase boundaries reset the pitch declination.
  const phraseStart: number[] = [];
  let start = 0;
  toks.forEach((tok, i) => {
    phraseStart[i] = start;
    if (tok === '!') {
      for (let k = i - 1; k >= start; k--) {
        if (/1$/.test(toks[k]!)) {
          leap.add(k);
          break;
        }
      }
    }
    if (tok === '!' || tok === '||') start = i + 1;
  });
  const phraseEnd = (i: number) => {
    let k = i;
    while (k < toks.length && toks[k] !== '!' && toks[k] !== '||') k++;
    return k;
  };
  const segs: Segment[] = [];
  let t = 0;
  const sc = (f: [number, number, number]): [number, number, number] => [f[0] * style.formant, f[1] * style.formant, f[2] * style.formant];
  toks.forEach((tok, i) => {
    if (tok === '!') return;
    if (tok === '|' || tok === '||') {
      t += (tok === '|' ? 0.14 : 0.32) / style.rate;
      return;
    }
    const stress = Number(tok.match(/[0-2]$/)?.[0] ?? -1);
    const name = tok.replace(/[0-2]$/, '');
    const ph = PHONES[name];
    if (!ph) return;
    let ms = ph.ms;
    if (ph.vowel) ms *= stress === 1 ? 1.35 : stress === 0 ? 0.75 : 1;
    if (leap.has(i)) ms *= 1.4;
    const d = ms / 1000 / style.rate;
    // Declining pitch over each phrase; accents bump it up.
    const ps = phraseStart[i]!;
    const pos = (i - ps) / Math.max(1, phraseEnd(i) - ps);
    let p = style.pitch * (1.1 - 0.25 * pos);
    if (stress === 1) p *= 1.18;
    if (stress === 2) p *= 1.06;
    let p1 = p * 0.97;
    if (leap.has(i)) {
      // Jump above the phrase's top pitch, then fall: "FIIIGHT!"
      p = style.pitch * 1.1 * 1.18 * 1.22;
      p1 = p * 0.78;
    }
    segs.push({
      t, d, f: sc(ph.f), to: sc(ph.to ?? ph.f), voice: ph.v, noise: ph.n ?? 0, noiseHz: ph.nf ?? 4000,
      asp: ph.asp ?? 0, p0: p, p1, stop: !!ph.stop, phone: tok,
    });
    t += d;
  });
  return segs;
}

export function planDuration(segs: Segment[]): number {
  const last = segs[segs.length - 1];
  return last ? last.t + last.d : 0;
}

// --------------------------------------------------------------- the voice

/** One reusable synth graph; lines are queued so they never overlap. */
export class Voice {
  private src: OscillatorNode;
  private vib: OscillatorNode;
  private voiced: GainNode;
  private aspG: GainNode;
  private fricG: GainNode;
  private fric: BiquadFilterNode;
  private formants: BiquadFilterNode[] = [];
  private out: GainNode;
  private busyUntil = 0;
  private style: VoiceStyle;

  constructor(private ac: BaseAudioContext, dest: AudioNode, noise: AudioBuffer, style: VoiceStyle = DRAGON_VOICE) {
    this.style = style;
    const t = ac.currentTime;
    // Glottal source: bright sawtooth with vibrato.
    this.src = ac.createOscillator();
    this.src.type = 'sawtooth';
    this.src.frequency.value = style.pitch;
    this.vib = ac.createOscillator();
    this.vib.frequency.value = 6.2;
    const vibDepth = ac.createGain();
    vibDepth.gain.value = 5;
    this.vib.connect(vibDepth).connect(this.src.frequency);
    // Rasp: amplitude-modulate the source with low-passed noise (dragon crackle).
    const raspAm = ac.createGain();
    raspAm.gain.value = 0.8;
    const n1 = ac.createBufferSource();
    n1.buffer = noise;
    n1.loop = true;
    const raspLp = ac.createBiquadFilter();
    raspLp.type = 'lowpass';
    raspLp.frequency.value = 180;
    const raspDepth = ac.createGain();
    raspDepth.gain.value = 0.55;
    n1.connect(raspLp).connect(raspDepth).connect(raspAm.gain);
    const shaper = ac.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < curve.length; i++) {
      const x = (i / (curve.length - 1)) * 2 - 1;
      curve[i] = Math.tanh(x * 2.2) / Math.tanh(2.2);
    }
    shaper.curve = curve;
    this.voiced = ac.createGain();
    this.voiced.gain.value = 0;
    this.src.connect(raspAm).connect(shaper).connect(this.voiced);
    // Aspiration noise goes through the formants as well.
    const n2 = ac.createBufferSource();
    n2.buffer = noise;
    n2.loop = true;
    this.aspG = ac.createGain();
    this.aspG.gain.value = 0;
    n2.connect(this.aspG);
    // Frication bypasses the formants.
    const n3 = ac.createBufferSource();
    n3.buffer = noise;
    n3.loop = true;
    this.fric = ac.createBiquadFilter();
    this.fric.type = 'bandpass';
    this.fric.Q.value = 1.6;
    this.fricG = ac.createGain();
    this.fricG.gain.value = 0;
    n3.connect(this.fric).connect(this.fricG);

    this.out = ac.createGain();
    this.out.gain.value = 1;
    // Presence boost: a scratchy, forward cartoon voice.
    const presence = ac.createBiquadFilter();
    presence.type = 'peaking';
    presence.frequency.value = 2800;
    presence.gain.value = 5;
    presence.Q.value = 0.9;
    const hp = ac.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 140;
    // Limiter so excited lines never clip.
    const limit = ac.createDynamicsCompressor();
    limit.threshold.value = -14;
    limit.knee.value = 6;
    limit.ratio.value = 12;
    limit.attack.value = 0.003;
    limit.release.value = 0.12;
    const trim = ac.createGain();
    trim.gain.value = 0.9;
    this.out.connect(hp).connect(presence).connect(limit).connect(trim).connect(dest);
    const gains = [1.0, 0.7, 0.32];
    for (let k = 0; k < 3; k++) {
      const bp = ac.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = [700, 1300, 2600][k]!;
      bp.Q.value = [5, 9, 12][k]!;
      const g = ac.createGain();
      g.gain.value = gains[k]! * 1.7;
      this.voiced.connect(bp);
      this.aspG.connect(bp);
      bp.connect(g).connect(this.out);
      this.formants.push(bp);
    }
    this.fricG.connect(this.out);
    for (const s of [this.src, this.vib, n1, n2, n3]) s.start(t);
  }

  /** Seconds until the queue is free. */
  get busyFor(): number {
    return Math.max(0, this.busyUntil - this.ac.currentTime);
  }

  /** Cancel anything queued (e.g. leaving a match mid-line). */
  hush(): void {
    const t = this.ac.currentTime;
    for (const p of [this.voiced.gain, this.aspG.gain, this.fricG.gain]) {
      p.cancelScheduledValues(t);
      p.setTargetAtTime(0, t, 0.02);
    }
    this.busyUntil = t;
  }

  /**
   * Speak a phoneme string. `queue` waits for the previous line; otherwise the
   * current line is cut off. Returns the line's length in seconds.
   */
  speak(phonemes: string, opts: { queue?: boolean; pitch?: number; delay?: number } = {}): number {
    const style = opts.pitch ? { ...this.style, pitch: opts.pitch } : this.style;
    const segs = plan(phonemes, style);
    if (!segs.length) return 0;
    const now = this.ac.currentTime + 0.03 + (opts.delay ?? 0);
    if (!opts.queue) this.hush();
    const t0 = opts.queue ? Math.max(now, this.busyUntil + 0.08) : now;
    const glide = 0.025;
    const VG = 0.55;
    const at = (p: AudioParam, v: number, t: number) => p.linearRampToValueAtTime(v, t);
    const freqs = this.formants.map((f) => f.frequency);
    const gains = [this.voiced.gain, this.aspG.gain, this.fricG.gain];
    for (const p of [...freqs, ...gains, this.src.frequency, this.fric.frequency]) {
      p.cancelScheduledValues(t0);
      p.setValueAtTime(p.value, t0);
    }
    for (const g of gains) g.setValueAtTime(0, t0);
    let prevEnd = t0;
    for (const s of segs) {
      const a = t0 + s.t;
      const b = a + s.d;
      if (a - prevEnd > 0.05) {
        // Pause: fade everything out.
        for (const g of gains) at(g, 0, prevEnd + 0.03);
        for (const g of gains) g.setValueAtTime(0, a);
      }
      const ramp = Math.min(glide, s.d * 0.4);
      freqs.forEach((f, k) => {
        at(f, s.f[k]!, a + ramp);
        at(f, s.to[k]!, b);
      });
      this.src.frequency.setValueAtTime(s.p0, a);
      this.src.frequency.linearRampToValueAtTime(s.p1, b);
      this.fric.frequency.setValueAtTime(s.noiseHz, a);
      if (s.stop) {
        // Closure (silence or voice bar), burst, then aspiration.
        const close = a + s.d * 0.5;
        const burst = close + s.d * 0.2;
        at(gains[0]!, s.voice * 0.25 * VG, a + 0.01);
        at(gains[1]!, 0, a + 0.01);
        at(gains[2]!, 0, a + 0.01);
        gains[2]!.setValueAtTime(s.noise, close);
        gains[2]!.linearRampToValueAtTime(0, burst);
        gains[1]!.setValueAtTime(s.asp * 0.5, burst);
        at(gains[1]!, 0, b);
        at(gains[0]!, s.voice * VG, b);
      } else {
        at(gains[0]!, s.voice * VG, a + ramp);
        at(gains[1]!, s.asp * 0.5, a + ramp);
        at(gains[2]!, s.noise, a + ramp);
        at(gains[0]!, s.voice * VG, b - 0.005);
      }
      prevEnd = b;
    }
    for (const g of gains) at(g, 0, prevEnd + 0.05);
    this.busyUntil = prevEnd + 0.05;
    return this.busyUntil - t0;
  }

  dispose(): void {
    this.out.disconnect();
  }
}
