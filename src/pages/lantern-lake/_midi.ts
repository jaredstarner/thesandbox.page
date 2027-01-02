// The ring's MIDI files, played the way most home computers played them in
// 1999: through a two-operator FM chip on the sound card. Each voice here is a
// pair of oscillators, one bending the other's pitch; drums are short bursts.
// Songs are written in a Music Macro Language dialect (see _songs.ts).

export interface Inst {
  ratio: number;
  /** Modulation index at the start of the note, and where it settles. */
  index: number;
  indexEnd?: number;
  indexTime?: number;
  a: number;
  d: number;
  s: number;
  r: number;
  gain: number;
  wave?: OscillatorType;
  /** Cents between two detuned carriers, for reeds and ensembles. */
  detune?: number;
  vibrato?: number;
}

export const INSTRUMENTS: Record<string, Inst> = {
  piano: { ratio: 1, index: 2.6, indexEnd: 0.5, indexTime: 0.35, a: 0.003, d: 0.9, s: 0.12, r: 0.25, gain: 0.5 },
  bells: { ratio: 3.5, index: 3, indexEnd: 0.1, indexTime: 0.25, a: 0.002, d: 1.1, s: 0, r: 0.9, gain: 0.3 },
  organ: { ratio: 2, index: 0.9, a: 0.01, d: 0.1, s: 0.9, r: 0.06, gain: 0.22 },
  strings: { ratio: 1, index: 1.3, a: 0.22, d: 0.3, s: 0.85, r: 0.45, gain: 0.16, detune: 7, vibrato: 4 },
  brass: { ratio: 1, index: 0.3, indexEnd: 3, indexTime: 0.05, a: 0.04, d: 0.2, s: 0.8, r: 0.12, gain: 0.26 },
  bass: { ratio: 1, index: 1.8, indexEnd: 0.5, indexTime: 0.2, a: 0.005, d: 0.5, s: 0.45, r: 0.1, gain: 0.55 },
  accordion: { ratio: 1, index: 1.7, a: 0.02, d: 0.1, s: 0.85, r: 0.08, gain: 0.2, detune: 9 },
  guitar: { ratio: 1, index: 5, indexEnd: 2.2, indexTime: 0.3, a: 0.003, d: 0.6, s: 0.65, r: 0.07, gain: 0.2 },
  lead: { ratio: 1, index: 0, a: 0.005, d: 0.2, s: 0.6, r: 0.08, gain: 0.12, wave: 'square' },
  flute: { ratio: 1, index: 0.35, a: 0.06, d: 0.2, s: 0.8, r: 0.12, gain: 0.32, vibrato: 6 },
  tuba: { ratio: 1, index: 1.1, indexEnd: 0.6, indexTime: 0.15, a: 0.02, d: 0.3, s: 0.6, r: 0.1, gain: 0.5 },
  pad: { ratio: 2.005, index: 1.6, a: 0.6, d: 0.5, s: 0.8, r: 1.1, gain: 0.13, detune: 10, vibrato: 3 },
  glock: { ratio: 5.4, index: 2, indexEnd: 0, indexTime: 0.15, a: 0.001, d: 0.7, s: 0, r: 0.6, gain: 0.22 },
};

export interface Track {
  inst: string;
  mml: string;
  /** Track volume, 0 to 1. */
  vol?: number;
  /** A drum track uses k, s, h, o, x (kick, snare, hat, open hat, crash). */
  drums?: boolean;
  /** Distortion and a low-pass, for the electric guitar. */
  drive?: boolean;
}

export interface Song {
  tempo: number;
  tracks: Track[];
}

interface Ev {
  t: number;
  dur: number;
  midi: number;
  vel: number;
  drum?: string;
}

const NOTE: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };

/** Parse one MML track into events, in beats (a quarter note is one beat). */
export function parse(mml: string, drums = false): { events: Ev[]; length: number } {
  const src = mml.toLowerCase().replace(/[|\s]/g, '');
  const events: Ev[] = [];
  let i = 0;
  let t = 0;
  let oct = 4;
  let len = 4;
  let vol = 12;
  const num = () => {
    let s = '';
    while (i < src.length && /[0-9]/.test(src[i])) s += src[i++];
    return s ? Number(s) : NaN;
  };
  const duration = () => {
    const n = num();
    let beats = 4 / (Number.isNaN(n) ? len : n);
    let add = beats / 2;
    while (src[i] === '.') {
      beats += add;
      add /= 2;
      i++;
    }
    return beats;
  };
  const pitch = (ch: string, o: number) => {
    let m = NOTE[ch] + (o + 1) * 12;
    while (src[i] === '+' || src[i] === '#' || src[i] === '-') m += src[i++] === '-' ? -1 : 1;
    return m;
  };
  while (i < src.length) {
    const c = src[i++];
    if (c === 'o') oct = num();
    else if (c === '>') oct++;
    else if (c === '<') oct--;
    else if (c === 'l') len = num();
    else if (c === 'v') vol = num();
    else if (c === 't') num();
    else if (c === 'r') t += duration();
    else if (c === '[' && !drums) {
      const notes: number[] = [];
      let o = oct;
      while (i < src.length && src[i] !== ']') {
        const ch = src[i++];
        if (ch === '>') o++;
        else if (ch === '<') o--;
        else if (ch in NOTE) notes.push(pitch(ch, o));
      }
      i++;
      const d = duration();
      for (const m of notes) events.push({ t, dur: d, midi: m, vel: vol / 15 });
      t += d;
    } else if (drums && 'kshox'.includes(c)) {
      const d = duration();
      events.push({ t, dur: d, midi: 0, vel: vol / 15, drum: c });
      t += d;
    } else if (!drums && c in NOTE) {
      const m = pitch(c, oct);
      const d = duration();
      events.push({ t, dur: d, midi: m, vel: vol / 15 });
      t += d;
    }
  }
  return { events, length: t };
}

const freq = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

interface Bus {
  input: AudioNode;
  inst: Inst | null;
}

export class Player {
  private ctx: AudioContext;
  private master: GainNode;
  private noise: AudioBuffer;
  private timer = 0;
  private live = new Set<AudioScheduledSourceNode>();
  private buses: Bus[] = [];
  private tracks: { events: Ev[]; drums: boolean }[] = [];
  private lengthSec = 0;
  private spb = 0.5;
  private startAt = 0;
  private cursor: number[] = [];
  private loop = 0;
  playing = false;

  constructor(ctx: AudioContext) {
    this.ctx = ctx;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 4;
    comp.attack.value = 0.005;
    comp.release.value = 0.2;
    this.master = ctx.createGain();
    this.master.gain.value = 0.55;
    this.master.connect(comp).connect(ctx.destination);
    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    let seed = 1;
    for (let j = 0; j < data.length; j++) {
      seed = (seed * 16807) % 2147483647;
      data[j] = (seed / 2147483647) * 2 - 1;
    }
  }

  get progress(): number {
    if (!this.playing || !this.lengthSec) return 0;
    const t = (this.ctx.currentTime - this.startAt) % this.lengthSec;
    return Math.max(0, t / this.lengthSec);
  }

  play(song: Song): void {
    this.stop();
    this.spb = 60 / song.tempo;
    this.buses = [];
    this.tracks = [];
    let beats = 0;
    for (const tr of song.tracks) {
      const parsed = parse(tr.mml, tr.drums);
      beats = Math.max(beats, parsed.length);
      this.tracks.push({ events: parsed.events.sort((a, b) => a.t - b.t), drums: !!tr.drums });
      const vol = this.ctx.createGain();
      vol.gain.value = tr.vol ?? 1;
      vol.connect(this.master);
      let input: AudioNode = vol;
      if (tr.drive) {
        const shaper = this.ctx.createWaveShaper();
        const curve = new Float32Array(1024);
        for (let j = 0; j < curve.length; j++) {
          const x = (j / (curve.length - 1)) * 2 - 1;
          curve[j] = Math.tanh(x * 6) * 0.8;
        }
        shaper.curve = curve;
        const lp = this.ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 2800;
        shaper.connect(lp).connect(vol);
        input = shaper;
      }
      this.buses.push({ input, inst: tr.drums ? null : (INSTRUMENTS[tr.inst] ?? INSTRUMENTS.piano) });
    }
    this.lengthSec = beats * this.spb;
    this.startAt = this.ctx.currentTime + 0.12;
    this.cursor = this.tracks.map(() => 0);
    this.loop = 0;
    this.playing = true;
    this.master.gain.cancelScheduledValues(this.ctx.currentTime);
    this.master.gain.setValueAtTime(0.55, this.ctx.currentTime);
    this.timer = window.setInterval(() => this.schedule(), 30);
    this.schedule();
  }

  stop(): void {
    window.clearInterval(this.timer);
    this.playing = false;
    const now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setTargetAtTime(0, now, 0.03);
    for (const n of this.live) {
      try {
        n.stop(now + 0.15);
      } catch {
        /* already stopped */
      }
    }
    this.live.clear();
  }

  private schedule(): void {
    const now = this.ctx.currentTime;
    const horizon = now + 0.3;
    for (let pass = 0; pass < 4; pass++) {
      const base = this.startAt + this.loop * this.lengthSec;
      let pending = false;
      this.tracks.forEach((tr, k) => {
        while (this.cursor[k] < tr.events.length) {
          const e = tr.events[this.cursor[k]];
          const when = base + e.t * this.spb;
          if (when > horizon) {
            pending = true;
            break;
          }
          if (when >= now - 0.05) this.voice(k, e, Math.max(when, now));
          this.cursor[k]++;
        }
      });
      if (pending) return;
      // Every note of this pass is scheduled; start the next pass once it is near.
      if (base + this.lengthSec > horizon) return;
      this.loop++;
      this.cursor = this.tracks.map(() => 0);
    }
  }

  private track(n: AudioScheduledSourceNode): void {
    this.live.add(n);
    n.onended = () => this.live.delete(n);
  }

  private voice(k: number, e: Ev, when: number): void {
    const bus = this.buses[k];
    if (e.drum) return this.drum(bus.input, e, when);
    const inst = bus.inst;
    if (!inst) return;
    const ctx = this.ctx;
    const f = freq(e.midi);
    const held = Math.max(0.05, e.dur * this.spb * 0.92);
    const end = Math.max(when + held, when + inst.a + 0.01);
    const amp = ctx.createGain();
    const peak = inst.gain * (0.4 + 0.6 * e.vel);
    amp.gain.setValueAtTime(0, when);
    amp.gain.linearRampToValueAtTime(peak, when + inst.a);
    amp.gain.setTargetAtTime(peak * inst.s, when + inst.a, Math.max(0.01, inst.d / 3));
    amp.gain.setTargetAtTime(0, end, Math.max(0.01, inst.r / 3));
    amp.connect(bus.input);
    const stopAt = end + inst.r * 2 + 0.05;
    const carriers = inst.detune ? [-inst.detune / 2, inst.detune / 2] : [0];
    for (const cents of carriers) {
      const car = ctx.createOscillator();
      car.type = inst.wave ?? 'sine';
      car.frequency.value = f;
      car.detune.value = cents;
      const level = ctx.createGain();
      level.gain.value = 1 / carriers.length;
      car.connect(level).connect(amp);
      if (inst.index > 0 || (inst.indexEnd ?? 0) > 0) {
        const mod = ctx.createOscillator();
        mod.frequency.value = f * inst.ratio;
        const depth = ctx.createGain();
        const fm = f * inst.ratio;
        depth.gain.setValueAtTime(inst.index * fm, when);
        if (inst.indexEnd !== undefined)
          depth.gain.setTargetAtTime(inst.indexEnd * fm, when, Math.max(0.01, (inst.indexTime ?? 0.2) / 3));
        mod.connect(depth).connect(car.frequency);
        mod.start(when);
        mod.stop(stopAt);
        this.track(mod);
      }
      if (inst.vibrato) {
        const lfo = ctx.createOscillator();
        lfo.frequency.value = 5.2;
        const lg = ctx.createGain();
        lg.gain.value = inst.vibrato;
        lfo.connect(lg).connect(car.detune);
        lfo.start(when);
        lfo.stop(stopAt);
        this.track(lfo);
      }
      car.start(when);
      car.stop(stopAt);
      this.track(car);
    }
  }

  private drum(out: AudioNode, e: Ev, when: number): void {
    const ctx = this.ctx;
    const v = 0.5 + 0.5 * e.vel;
    const burst = (type: BiquadFilterType, fq: number, q: number, level: number, decay: number) => {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      const filt = ctx.createBiquadFilter();
      filt.type = type;
      filt.frequency.value = fq;
      filt.Q.value = q;
      const g = ctx.createGain();
      g.gain.setValueAtTime(level * v, when);
      g.gain.exponentialRampToValueAtTime(0.0005, when + decay);
      src.connect(filt).connect(g).connect(out);
      src.start(when, Math.random() * 0.5);
      src.stop(when + decay + 0.02);
      this.track(src);
    };
    const tone = (f0: number, f1: number, level: number, decay: number, type: OscillatorType = 'sine') => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(f0, when);
      o.frequency.exponentialRampToValueAtTime(f1, when + decay * 0.5);
      const g = ctx.createGain();
      g.gain.setValueAtTime(level * v, when);
      g.gain.exponentialRampToValueAtTime(0.0005, when + decay);
      o.connect(g).connect(out);
      o.start(when);
      o.stop(when + decay + 0.02);
      this.track(o);
    };
    if (e.drum === 'k') tone(150, 42, 0.9, 0.32);
    else if (e.drum === 's') {
      burst('bandpass', 1900, 0.7, 0.55, 0.15);
      tone(190, 160, 0.35, 0.08, 'triangle');
    } else if (e.drum === 'h') burst('highpass', 7200, 0.7, 0.2, 0.04);
    else if (e.drum === 'o') burst('highpass', 6500, 0.7, 0.18, 0.22);
    else if (e.drum === 'x') burst('highpass', 4200, 0.5, 0.22, 0.9);
  }
}
