// /fire-flowers/: what the embankment hears. Sound crosses the river at 343
// m/s, so every lift and burst arrives seconds after its light, softer and
// duller the farther it came, and rolls back off the town across the water.

import type { Size } from './_shell';
import type { SoundEvent } from './_sim';

const C = 343;

export class Sound {
  private ctx: AudioContext | null = null;
  private dry!: GainNode;
  private wet!: GainNode;
  private noise!: AudioBuffer;
  private muted = false;
  private eye: [number, number, number];

  constructor(eye: [number, number, number]) {
    this.eye = eye;
  }

  get ready(): boolean {
    return this.ctx !== null && this.ctx.state === 'running';
  }

  /** Start on a gesture; later calls resume it. */
  unlock(): void {
    if (this.muted) return;
    if (!this.ctx) {
      const AC = window.AudioContext;
      if (!AC) return;
      const ctx = new AC();
      this.ctx = ctx;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.knee.value = 8;
      comp.ratio.value = 5;
      comp.attack.value = 0.003;
      comp.release.value = 0.25;
      const master = ctx.createGain();
      master.gain.value = 0.75;
      comp.connect(master).connect(ctx.destination);
      this.dry = ctx.createGain();
      this.dry.gain.value = 1;
      this.dry.connect(comp);
      const verb = ctx.createConvolver();
      verb.buffer = this.impulse(ctx);
      this.wet = ctx.createGain();
      this.wet.gain.value = 0.55;
      this.wet.connect(verb).connect(comp);
      this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (!this.ctx) return;
    if (m) void this.ctx.suspend();
    else void this.ctx.resume();
  }

  pause(): void {
    if (this.ctx && this.ctx.state === 'running') void this.ctx.suspend();
  }

  resume(): void {
    if (this.ctx && !this.muted && this.ctx.state === 'suspended') void this.ctx.resume();
  }

  /** The river valley: a few slaps back off the far bank, then a long soft tail. */
  private impulse(ctx: AudioContext): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * 3.6);
    const b = ctx.createBuffer(2, len, ctx.sampleRate);
    const echoes = [
      [0.42, 0.5],
      [0.95, 0.34],
      [1.6, 0.2],
      [2.3, 0.11],
    ];
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / ctx.sampleRate;
        const n = Math.random() * 2 - 1;
        lp += (n - lp) * 0.08;
        let v = lp * Math.exp(-t / 0.9) * 0.6;
        for (const [at, a] of echoes) {
          const dt = t - at - ch * 0.013;
          if (dt > 0 && dt < 0.25) v += lp * a * Math.exp(-dt / 0.06) * 2.2;
        }
        d[i] = v * Math.min(1, t / 0.03);
      }
    }
    return b;
  }

  private route(x: number, dist: number): { out: AudioNode; send: GainNode; panner: StereoPannerNode } {
    const ctx = this.ctx!;
    const panner = ctx.createStereoPanner();
    panner.pan.value = Math.max(-0.8, Math.min(0.8, (x - this.eye[0]) / 260));
    const level = ctx.createGain();
    level.gain.value = Math.min(1.4, 720 / dist);
    panner.connect(level).connect(this.dry);
    const send = ctx.createGain();
    send.gain.value = 0.6;
    level.connect(send).connect(this.wet);
    return { out: panner, send, panner };
  }

  play(events: SoundEvent[]): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    for (const e of events) {
      const dist = Math.hypot(e.x - this.eye[0], e.y - this.eye[1], e.z - this.eye[2]);
      const at = this.ctx.currentTime + dist / C;
      if (e.kind === 'boom') this.boom(e, dist, at);
      else if (e.kind === 'lift') this.lift(e, dist, at);
      else if (e.kind === 'crackle') this.crackle(e, dist, at);
      else if (e.kind === 'pop') this.pop(e, dist, at);
      else if (e.kind === 'whistle') this.whistle(e, dist, at);
      else if (e.kind === 'sizzle') this.sizzle(e, dist, at);
    }
  }

  private burst(dest: AudioNode, at: number, fc: number, peak: number, tau: number, q = 0.7): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 0.9 + Math.random() * 0.2;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = fc;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(peak, at + 0.006);
    g.gain.setTargetAtTime(0, at + 0.006, tau);
    src.connect(f).connect(g).connect(dest);
    src.start(at, Math.random() * 1.2);
    src.stop(at + tau * 7 + 0.1);
  }

  private thump(dest: AudioNode, at: number, f0: number, f1: number, peak: number, tau: number): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(f0, at);
    o.frequency.exponentialRampToValueAtTime(f1, at + tau * 2);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(peak, at + 0.008);
    g.gain.setTargetAtTime(0, at + 0.008, tau);
    o.connect(g).connect(dest);
    o.start(at);
    o.stop(at + tau * 7 + 0.1);
  }

  private dull(dist: number): number {
    // Air takes the top off a sound the farther it travels.
    return Math.exp(-(dist - 700) / 2600);
  }

  private boom(e: SoundEvent, dist: number, at: number): void {
    const s = sizeScale(e.size);
    const { out } = this.route(e.x, dist);
    const k = this.dull(dist);
    this.burst(out, at, (900 - 520 * s) * k, 0.55 + 0.45 * s, 0.22 + 0.4 * s);
    this.burst(out, at + 0.01, 160 * k, 0.45 + 0.5 * s, 0.5 + 0.9 * s, 1.2);
    this.thump(out, at, 70 - 25 * s, 30, 0.5 + 0.5 * s, 0.12 + 0.2 * s);
  }

  private lift(e: SoundEvent, dist: number, at: number): void {
    const s = sizeScale(e.size);
    const { out } = this.route(e.x, dist);
    this.thump(out, at, 110 - 40 * s, 45, 0.28 + 0.3 * s, 0.07 + 0.06 * s);
    this.burst(out, at, 1100 * this.dull(dist), 0.25 + 0.2 * s, 0.05 + 0.04 * s);
  }

  private pop(e: SoundEvent, dist: number, at: number): void {
    const { out } = this.route(e.x, dist);
    const n = Math.min(8, Math.max(1, Math.round(e.count / 6)));
    for (let i = 0; i < n; i++)
      this.burst(out, at + Math.random() * 0.12, 1600 * this.dull(dist), 0.14, 0.035 + Math.random() * 0.03);
  }

  private crackle(e: SoundEvent, dist: number, at: number): void {
    const ctx = this.ctx!;
    const n = Math.min(600, e.count);
    const len = Math.floor(ctx.sampleRate * (e.dur + 0.05));
    const b = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = b.getChannelData(0);
    const sr = ctx.sampleRate;
    for (let i = 0; i < n; i++) {
      // Most pops come early, a few straggle.
      const t = Math.random() * Math.random() * e.dur;
      const start = Math.floor(t * sr);
      const amp = 0.25 + Math.random() * 0.75;
      const tau = (0.4 + Math.random() * 0.9) / 1000;
      const m = Math.min(len - start, Math.floor(tau * sr * 8));
      for (let j = 0; j < m; j++) d[start + j] += (Math.random() * 2 - 1) * amp * Math.exp(-j / (tau * sr));
    }
    const src = ctx.createBufferSource();
    src.buffer = b;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 7000 * this.dull(dist);
    const g = ctx.createGain();
    g.gain.value = Math.min(0.5, 0.06 + n / 900);
    const { out } = this.route(e.x, dist);
    src.connect(f).connect(g).connect(out);
    src.start(at);
  }

  private whistle(e: SoundEvent, dist: number, at: number): void {
    const ctx = this.ctx!;
    const { out } = this.route(e.x, dist);
    const o = ctx.createOscillator();
    o.type = 'sine';
    const f0 = 950 + Math.random() * 150;
    o.frequency.setValueAtTime(f0, at);
    o.frequency.exponentialRampToValueAtTime(f0 * 2.1, at + e.dur);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 6.5;
    const lg = ctx.createGain();
    lg.gain.value = 18;
    lfo.connect(lg).connect(o.frequency);
    const h = ctx.createOscillator();
    h.type = 'sine';
    h.frequency.setValueAtTime(f0 * 2, at);
    h.frequency.exponentialRampToValueAtTime(f0 * 4.2, at + e.dur);
    const hg = ctx.createGain();
    hg.gain.value = 0.12;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(0.09, at + 0.15);
    g.gain.setValueAtTime(0.09, at + e.dur * 0.85);
    g.gain.linearRampToValueAtTime(0, at + e.dur);
    o.connect(g);
    h.connect(hg).connect(g);
    g.connect(out);
    for (const x of [o, lfo, h]) {
      x.start(at);
      x.stop(at + e.dur + 0.05);
    }
  }

  /** Willow and glitter: a long soft spatter, made of clicks, not hiss. */
  private sizzle(e: SoundEvent, dist: number, at: number): void {
    const ctx = this.ctx!;
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * (e.dur + 0.3));
    const b = ctx.createBuffer(1, len, sr);
    const d = b.getChannelData(0);
    const rate = 70;
    const n = Math.floor(rate * e.dur);
    for (let i = 0; i < n; i++) {
      const t = Math.random() * e.dur;
      const env = Math.exp(-t / (e.dur * 0.55));
      const start = Math.floor(t * sr);
      const amp = (0.2 + Math.random() * 0.8) * env;
      const tau = (0.3 + Math.random() * 0.6) / 1000;
      const m = Math.min(len - start, Math.floor(tau * sr * 8));
      for (let j = 0; j < m; j++) d[start + j] += (Math.random() * 2 - 1) * amp * Math.exp(-j / (tau * sr));
    }
    const src = ctx.createBufferSource();
    src.buffer = b;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 4200 * this.dull(dist);
    const g = ctx.createGain();
    g.gain.value = 0.09;
    const { out } = this.route(e.x, dist);
    src.connect(f).connect(g).connect(out);
    src.start(at + 0.3);
  }
}

function sizeScale(size: Size): number {
  return size === 10 ? 1 : size === 5 ? 0.55 : 0.2;
}
