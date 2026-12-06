// The machine itself: a buzz and a hiss, ten band filters with a key on each,
// three stop keys that strike short bursts, and a pedal on the buzz's pitch.
// The wrist bar crossfades the buzz into the hiss. Everything after the keys is
// the loudspeaker and the hall it plays into.

import { BANDS, EDGES, PEDAL_REST, pitchFromPedal, type StopKind } from './_bands';
import type { Curve } from './_score';

/** RMS of one band at full pressure, before the loudspeaker. */
const BAND_RMS = 0.11;
/**
 * The buzz falls away above 600 Hz about as a voice does, so a fully pressed key
 * high up sounds like a formant, not a whistle. The hiss stays nearly flat, as
 * breath noise does.
 */
const buzzTilt = (fc: number) => Math.pow(Math.max(fc, 600) / 600, -0.75);
const hissTilt = (fc: number) => 0.55 * Math.pow(Math.max(fc, 600) / 600, -0.1);
const HARMONICS = 96;

type Hold = AudioParam & { cancelAndHoldAtTime?: (t: number) => AudioParam };

/** Freeze a parameter where it is now and drop anything scheduled after. */
export function hold(p: AudioParam, t: number): void {
  const h = p as Hold;
  if (typeof h.cancelAndHoldAtTime === 'function') h.cancelAndHoldAtTime(t);
  else {
    const v = p.value;
    p.cancelScheduledValues(t);
    p.setValueAtTime(v, t);
  }
}

/** Schedule a piecewise-linear curve on a parameter: score time t maps to t0 + t / speed. */
function scheduleCurve(p: AudioParam, c: Curve, t0: number, speed: number, map: (v: number) => number = (v) => v) {
  if (!c.length) return;
  p.setValueAtTime(map(c[0][1]), t0 + c[0][0] / speed);
  for (let i = 1; i < c.length; i++) p.linearRampToValueAtTime(map(c[i][1]), t0 + c[i][0] / speed);
}

interface Section {
  type: BiquadFilterType;
  f: number;
  q: number;
}

/**
 * Each band as a fourth-order Butterworth filter in two biquad sections: flat across
 * the band, falling away steeply outside it. The band-pass pair comes from the
 * low-pass prototype's poles through the band-pass transform, so the two sections
 * are stagger-tuned either side of the centre.
 */
const bandSections = (b: number): Section[] => {
  const lo = EDGES[b];
  const hi = EDGES[b + 1];
  if (b === 0) {
    return [
      { type: 'lowpass', f: hi, q: 0.5412 },
      { type: 'lowpass', f: hi, q: 1.3066 },
    ];
  }
  const fc = Math.sqrt(lo * hi);
  const qbp = fc / (hi - lo);
  const k = 1 / (2 * qbp);
  // z = p k for the prototype pole p = (-1 + j) / sqrt 2; roots of s^2 - 2 z s + 1 = 0 are z +- sqrt(z^2 - 1).
  const zr = -Math.SQRT1_2 * k;
  const zi = Math.SQRT1_2 * k;
  const dr = zr * zr - zi * zi - 1;
  const di = 2 * zr * zi;
  const mag = Math.hypot(dr, di);
  const wr = Math.sqrt((mag + dr) / 2);
  const wi = Math.sign(di || 1) * Math.sqrt((mag - dr) / 2);
  return [
    [zr + wr, zi + wi],
    [zr - wr, zi - wi],
  ].map(([re, im]) => {
    const r = Math.hypot(re, Math.abs(im));
    return { type: 'bandpass' as BiquadFilterType, f: fc * r, q: r / (-2 * re) };
  });
};

export class Engine {
  readonly ctx: AudioContext;
  readonly analyser: AnalyserNode;
  private buzz: OscillatorNode;
  private buzzIn: GainNode;
  private hissIn: GainNode;
  private keys: GainNode[] = [];
  private mix: GainNode;
  private noise: AudioBuffer;
  private burst: Record<StopKind, AudioNode>;
  private master: GainNode;

  constructor() {
    const Ctor: typeof AudioContext =
      window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctor({ latencyHint: 'interactive' });
    this.ctx = ctx;
    const sr = ctx.sampleRate;

    // The buzz: a relaxation oscillator's ramp, every harmonic at 1/n, rolled off above the top band.
    const real = new Float32Array(HARMONICS + 1);
    const imag = new Float32Array(HARMONICS + 1);
    const amp = (n: number, f0: number) => (0.5 / n) * (n * f0 > 7800 ? Math.pow(7800 / (n * f0), 2) : 1);
    for (let n = 1; n <= HARMONICS; n++) imag[n] = amp(n, pitchFromPedal(PEDAL_REST));
    const wave = ctx.createPeriodicWave(real, imag, { disableNormalization: true });
    this.buzz = ctx.createOscillator();
    this.buzz.setPeriodicWave(wave);
    this.buzz.frequency.value = pitchFromPedal(PEDAL_REST);

    // A little unsteadiness in the oscillator: a slow wander and a faint tremble, a few cents each.
    const wobble = ctx.createOscillator();
    wobble.frequency.value = 5.1;
    const wobbleDepth = ctx.createGain();
    wobbleDepth.gain.value = 5;
    wobble.connect(wobbleDepth).connect(this.buzz.detune);
    wobble.start();

    // The hiss: white noise, looped.
    const len = Math.floor(sr * 3);
    this.noise = ctx.createBuffer(1, len, sr);
    const nd = this.noise.getChannelData(0);
    let seed = 1234567;
    for (let i = 0; i < len; i++) {
      seed = (seed * 1103515245 + 12345) >>> 0;
      nd[i] = (seed / 4294967296) * 2 - 1;
    }
    const hiss = ctx.createBufferSource();
    hiss.buffer = this.noise;
    hiss.loop = true;

    const drift = ctx.createBufferSource();
    drift.buffer = this.noise;
    drift.loop = true;
    drift.playbackRate.value = 0.5;
    const driftLp = ctx.createBiquadFilter();
    driftLp.type = 'lowpass';
    driftLp.frequency.value = 2.5;
    const driftDepth = ctx.createGain();
    driftDepth.gain.value = 600;
    drift.connect(driftLp).connect(driftDepth).connect(this.buzz.detune);
    drift.start();

    this.buzzIn = ctx.createGain();
    this.hissIn = ctx.createGain();
    this.buzzIn.gain.value = 1;
    this.hissIn.gain.value = 0;
    this.buzz.connect(this.buzzIn);
    hiss.connect(this.hissIn);

    this.mix = ctx.createGain();
    this.mix.gain.value = 1;

    // Ten bands, each with its own filters for the buzz and for the hiss so both can be set to the same loudness.
    const f0 = pitchFromPedal(PEDAL_REST);
    const grid = 512;
    const freqs = new Float32Array(grid);
    for (let i = 0; i < grid; i++) freqs[i] = ((i + 0.5) / grid) * 12000;
    const harmonicFreqs = new Float32Array(HARMONICS);
    for (let n = 1; n <= HARMONICS; n++) harmonicFreqs[n - 1] = n * f0;

    const response = (fs: BiquadFilterNode[], at: Float32Array<ArrayBuffer>) => {
      const out = new Float32Array(at.length).fill(1);
      const m = new Float32Array(at.length);
      const ph = new Float32Array(at.length);
      for (const f of fs) {
        f.getFrequencyResponse(at, m, ph);
        for (let i = 0; i < at.length; i++) out[i] *= m[i];
      }
      return out;
    };

    for (let b = 0; b < BANDS; b++) {
      const sections = bandSections(b);
      const chain = (src: AudioNode) => {
        const fs = sections.map((sec) => {
          const f = ctx.createBiquadFilter();
          f.type = sec.type;
          f.frequency.value = sec.f;
          f.Q.value = sec.q;
          return f;
        });
        src.connect(fs[0]).connect(fs[1]);
        return fs;
      };
      const bz = chain(this.buzzIn);
      const hs = chain(this.hissIn);

      // Measure each chain's response to set its trim.
      const hb = response(bz, harmonicFreqs);
      let eBuzz = 0;
      for (let n = 1; n <= HARMONICS; n++) {
        const a = amp(n, f0) * hb[n - 1];
        eBuzz += (a * a) / 2;
      }
      const hn = response(hs, freqs);
      let eHiss = 0;
      for (let i = 0; i < grid; i++) eHiss += hn[i] * hn[i];
      eHiss *= ((1 / 3) * (12000 / grid)) / (sr / 2);
      const fc = Math.sqrt(Math.max(EDGES[b], 60) * EDGES[b + 1]);

      const key = ctx.createGain();
      key.gain.value = 0;
      const tb = ctx.createGain();
      tb.gain.value = (BAND_RMS * buzzTilt(fc)) / Math.sqrt(Math.max(eBuzz, 1e-9));
      const th = ctx.createGain();
      th.gain.value = (BAND_RMS * hissTilt(fc)) / Math.sqrt(Math.max(eHiss, 1e-12));
      bz[1].connect(tb).connect(key);
      hs[1].connect(th).connect(key);
      key.connect(this.mix);
      this.keys.push(key);
    }

    // Stop keys: a short burst of noise through the region each stop's release puts its energy in.
    const burstChain = (filters: [BiquadFilterType, number, number][], level: number) => {
      const g = ctx.createGain();
      g.gain.value = level;
      const head = ctx.createGain();
      let tail: AudioNode = head;
      for (const [type, f, q] of filters) {
        const bq = ctx.createBiquadFilter();
        bq.type = type;
        bq.frequency.value = f;
        bq.Q.value = q;
        tail.connect(bq);
        tail = bq;
      }
      tail.connect(g).connect(this.mix);
      return head;
    };
    this.burst = {
      p: burstChain(
        [
          ['lowpass', 1500, 0.7],
          ['highpass', 120, 0.7],
        ],
        0.55,
      ),
      t: burstChain(
        [
          ['highpass', 3300, 0.8],
          ['peaking', 4800, 1.2],
        ],
        0.42,
      ),
      k: burstChain([['bandpass', 2100, 2.2]], 1.05),
    };

    // The loudspeaker and the hall.
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 70;
    hp.Q.value = 0.7;
    const presence = ctx.createBiquadFilter();
    presence.type = 'peaking';
    presence.frequency.value = 2600;
    presence.Q.value = 0.9;
    presence.gain.value = 1.5;
    const top = ctx.createBiquadFilter();
    top.type = 'lowpass';
    top.frequency.value = 8200;
    top.Q.value = 0.6;
    this.mix.connect(hp).connect(presence).connect(top);

    const dry = ctx.createGain();
    dry.gain.value = 0.9;
    const wet = ctx.createGain();
    wet.gain.value = 0.17;
    const hall = ctx.createConvolver();
    hall.buffer = this.hallImpulse(1.3);
    top.connect(dry);
    top.connect(hall).connect(wet);

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 8;
    comp.ratio.value = 4;
    comp.attack.value = 0.004;
    comp.release.value = 0.18;
    dry.connect(comp);
    wet.connect(comp);

    this.analyser = ctx.createAnalyser();
    const fft = Math.pow(2, Math.round(Math.log2((2048 * sr) / 48000)));
    this.analyser.fftSize = Math.min(32768, Math.max(1024, fft));
    this.analyser.smoothingTimeConstant = 0;
    this.analyser.minDecibels = -96;
    this.analyser.maxDecibels = -18;
    dry.connect(this.analyser);

    this.master = ctx.createGain();
    this.master.gain.value = 1;
    comp.connect(this.master).connect(ctx.destination);

    this.buzz.start();
    hiss.start();
  }

  /** A hall's impulse: noise decaying over `secs`, darker as it dies away. */
  private hallImpulse(secs: number): AudioBuffer {
    const sr = this.ctx.sampleRate;
    const len = Math.floor(sr * secs);
    const buf = this.ctx.createBuffer(2, len, sr);
    let seed = 99991;
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        const x = (seed / 4294967296) * 2 - 1;
        const t = i / len;
        const k = 0.5 - 0.42 * t;
        lp += k * (x - lp);
        const pre = i < sr * 0.012 ? 0 : 1;
        d[i] = lp * Math.pow(1 - t, 2.2) * Math.exp(-3.2 * t) * pre;
      }
    }
    return buf;
  }

  get now(): number {
    return this.ctx.currentTime;
  }

  async resume(): Promise<void> {
    if (this.ctx.state !== 'running') await this.ctx.resume();
  }

  /** A live key: ease toward a pressure. */
  setKey(b: number, level: number, at = this.now): void {
    const p = this.keys[b].gain;
    hold(p, at);
    p.setTargetAtTime(level, at, level > 0 ? 0.007 : 0.014);
  }

  setBar(on: number, at = this.now): void {
    hold(this.hissIn.gain, at);
    hold(this.buzzIn.gain, at);
    this.hissIn.gain.setTargetAtTime(on, at, 0.004);
    this.buzzIn.gain.setTargetAtTime(1 - on, at, 0.004);
  }

  setPedal(p: number, at = this.now): void {
    const f = this.buzz.frequency;
    hold(f, at);
    f.setTargetAtTime(pitchFromPedal(p), at, 0.03);
  }

  /** Strike a stop key: a burst a few milliseconds long. */
  strike(kind: StopKind, voiced: boolean, at = this.now): void {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const env = ctx.createGain();
    const peak = voiced ? 0.55 : 1;
    const decay = kind === 'k' ? 0.012 : kind === 't' ? 0.008 : 0.006;
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(peak, at + 0.0015);
    env.gain.setTargetAtTime(0, at + 0.002, decay);
    src.connect(env).connect(this.burst[kind]);
    src.start(at, Math.random() * 2);
    src.stop(at + 0.12);
  }

  /** Play a compiled score's controls from time t0 at a tempo. */
  schedule(
    sc: { bands: Curve[]; bar: Curve; pitch: Curve; stops: { kind: StopKind; at: number; voiced: boolean }[] },
    t0: number,
    speed: number,
    parts: { keys?: boolean; pitch?: boolean } = { keys: true, pitch: true },
  ): void {
    if (parts.keys !== false) {
      sc.bands.forEach((c, b) => {
        hold(this.keys[b].gain, t0);
        scheduleCurve(this.keys[b].gain, c, t0, speed);
      });
      hold(this.hissIn.gain, t0);
      hold(this.buzzIn.gain, t0);
      scheduleCurve(this.hissIn.gain, sc.bar, t0, speed);
      scheduleCurve(this.buzzIn.gain, sc.bar, t0, speed, (v) => 1 - v);
      for (const s of sc.stops) this.strike(s.kind, s.voiced, t0 + s.at / speed);
    }
    if (parts.pitch !== false) {
      hold(this.buzz.frequency, t0);
      scheduleCurve(this.buzz.frequency, sc.pitch, t0, speed);
    }
  }

  /** Drop everything scheduled and let the keys up. */
  release(at = this.now): void {
    for (let b = 0; b < BANDS; b++) this.setKey(b, 0, at);
    this.setBar(0, at);
  }

  stopSchedule(at = this.now): void {
    this.release(at);
    const f = this.buzz.frequency;
    hold(f, at);
  }

  close(): void {
    void this.ctx.close();
  }
}
