// Sound for /come-bye/, all synthesised: the handler's whistle for each command, a skylark high over the
// hill, a curlew now and then, the ewes bleating when they are pushed, the judge's pencil, and a ripple of
// applause from the bank at the end of a finished run. No continuous noise bed: between whistles the hill
// is quiet but for the birds.

import type { Command } from './_dog';
import type { Trial } from './_trial';

/** Whistle shapes: [time s, frequency Hz] breakpoints per note. */
export const WHISTLES: Record<Command, [number, number][][]> = {
  comebye: [
    [
      [0, 1500],
      [0.36, 2650],
      [0.44, 2560],
    ],
  ],
  away: [
    [
      [0, 2650],
      [0.08, 2600],
      [0.44, 1500],
    ],
  ],
  walkup: [
    [
      [0, 2150],
      [0.07, 2250],
    ],
    [
      [0.13, 2150],
      [0.2, 2250],
    ],
    [
      [0.26, 2150],
      [0.33, 2250],
    ],
  ],
  liedown: [
    [
      [0, 2380],
      [0.62, 2400],
      [0.75, 2250],
    ],
  ],
  steady: [
    [
      [0, 1900],
      [0.3, 1910],
    ],
    [
      [0.43, 1900],
      [0.73, 1880],
    ],
  ],
  shed: [
    [
      [0, 1600],
      [0.28, 2600],
    ],
    [
      [0.36, 2650],
      [0.43, 2650],
    ],
  ],
  thatlldo: [
    [
      [0, 1500],
      [0.3, 2700],
      [0.62, 1500],
    ],
  ],
};

export class Sound {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private amb: GainNode | null = null;
  private muted = false;
  private ducked = false;
  private started = false;
  private nextLark = 4;
  private nextCurlew = 25;
  private nextBleat = 3;
  private noise: AudioBuffer | null = null;
  /** Context time until which the page's own whistle is sounding. */
  busyUntil = 0;

  context(): AudioContext | null {
    return this.ctx;
  }

  unlock(): void {
    if (!this.ctx) {
      try {
        this.ctx = new AudioContext();
      } catch {
        return;
      }
      const ctx = this.ctx;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.ratio.value = 3;
      comp.connect(ctx.destination);
      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.55;
      this.master.connect(comp);
      this.amb = ctx.createGain();
      this.amb.gain.value = 0;
      this.amb.connect(this.master);
      const len = Math.floor(ctx.sampleRate * 1.2);
      this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const ch = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  start(): void {
    if (!this.ctx || !this.amb) return;
    this.started = true;
    const t = this.ctx.currentTime;
    this.amb.gain.cancelScheduledValues(t);
    this.amb.gain.setTargetAtTime(this.ducked ? 0 : 1, t, 1.5);
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.55, this.ctx.currentTime, 0.05);
  }

  /** While the microphone listens, the birds go quiet so they can't be taken for whistles. */
  duck(on: boolean): void {
    this.ducked = on;
    if (this.ctx && this.amb) this.amb.gain.setTargetAtTime(on || !this.started ? 0 : 1, this.ctx.currentTime, 0.4);
  }

  suspend(): void {
    if (this.ctx && this.ctx.state === 'running') void this.ctx.suspend();
  }

  resume(): void {
    if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume();
  }

  endRun(): void {
    if (!this.ctx || !this.amb) return;
    this.started = false;
    this.amb.gain.setTargetAtTime(0.35, this.ctx.currentTime + 4, 3);
  }

  /** The handler's whistle. `dest` lets the page feed its own whistle to the microphone listener for tests. */
  whistle(cmd: Command, dest?: AudioNode): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const t0 = ctx.currentTime + 0.01;
    const out = ctx.createGain();
    out.gain.value = 0.2;
    out.connect(dest ?? this.master);
    let end = t0;
    for (const note of WHISTLES[cmd]) {
      const start = t0 + note[0][0];
      const stop = t0 + note[note.length - 1][0];
      end = Math.max(end, stop);
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(note[0][1], start);
      for (let i = 1; i < note.length; i++) osc.frequency.linearRampToValueAtTime(note[i][1], t0 + note[i][0]);
      // A shepherd's whistle wavers a little.
      const vib = ctx.createOscillator();
      vib.frequency.value = 5.5 + Math.random();
      const vibGain = ctx.createGain();
      vibGain.gain.value = 14;
      vib.connect(vibGain).connect(osc.frequency);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0, start);
      env.gain.linearRampToValueAtTime(1, start + 0.012);
      env.gain.setValueAtTime(1, Math.max(start + 0.013, stop - 0.025));
      env.gain.linearRampToValueAtTime(0, stop);
      // A faint octave above gives the metal its edge.
      const h2 = ctx.createOscillator();
      h2.type = 'sine';
      h2.frequency.setValueAtTime(note[0][1] * 2, start);
      for (let i = 1; i < note.length; i++) h2.frequency.linearRampToValueAtTime(note[i][1] * 2, t0 + note[i][0]);
      const h2g = ctx.createGain();
      h2g.gain.value = 0.05;
      osc.connect(env);
      h2.connect(h2g).connect(env);
      env.connect(out);
      for (const o of [osc, vib, h2]) {
        o.start(start);
        o.stop(stop + 0.05);
      }
      // A breath at the start of each note.
      this.burst(start, 0.03, 2400, 3, 0.05, out);
    }
    this.busyUntil = end + 0.15;
  }

  /** A short filtered noise burst: breath, pencil, clap. */
  private burst(t: number, dur: number, freq: number, q: number, level: number, dest?: AudioNode): void {
    const ctx = this.ctx;
    if (!ctx || !this.noise || !this.master) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(level, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src
      .connect(f)
      .connect(g)
      .connect(dest ?? this.master);
    src.start(t, Math.random() * 0.8);
    src.stop(t + dur + 0.02);
  }

  pencil(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + 0.05;
    for (let i = 0; i < 4; i++)
      this.burst(t + i * 0.07 + Math.random() * 0.02, 0.05, 3200 + Math.random() * 1500, 2.5, 0.025);
  }

  /** A skylark's phrase: fast, high, liquid chirps tumbling over each other. */
  private lark(level: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.amb) return;
    const t0 = ctx.currentTime + 0.05;
    const out = ctx.createGain();
    out.gain.value = level;
    const pan = ctx.createStereoPanner();
    pan.pan.value = Math.random() * 1.2 - 0.6;
    out.connect(pan).connect(this.amb);
    let t = t0;
    const len = 2.5 + Math.random() * 4;
    let base = 3200 + Math.random() * 900;
    while (t < t0 + len) {
      const kind = Math.random();
      const dur = kind < 0.6 ? 0.035 + Math.random() * 0.05 : 0.09 + Math.random() * 0.12;
      const osc = ctx.createOscillator();
      const f0 = base * (0.85 + Math.random() * 0.4);
      osc.frequency.setValueAtTime(f0, t);
      osc.frequency.exponentialRampToValueAtTime(f0 * (kind < 0.5 ? 1.25 : 0.8), t + dur);
      const fm = ctx.createOscillator();
      fm.frequency.value = 30 + Math.random() * 60;
      const fmg = ctx.createGain();
      fmg.gain.value = kind > 0.8 ? f0 * 0.06 : 0;
      fm.connect(fmg).connect(osc.frequency);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(1, t + 0.008);
      env.gain.exponentialRampToValueAtTime(0.001, t + dur);
      osc.connect(env).connect(out);
      osc.start(t);
      fm.start(t);
      osc.stop(t + dur + 0.02);
      fm.stop(t + dur + 0.02);
      t += dur + 0.012 + Math.random() * 0.04;
      if (Math.random() < 0.08) base = 3000 + Math.random() * 1200;
    }
  }

  /** A curlew from across the valley: a slow rising whistle that breaks into a bubbling trill. */
  private curlew(level: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.amb) return;
    const t0 = ctx.currentTime + 0.05;
    const out = ctx.createGain();
    out.gain.value = level;
    const pan = ctx.createStereoPanner();
    pan.pan.value = Math.random() < 0.5 ? -0.5 : 0.5;
    out.connect(pan).connect(this.amb);
    const calls = 2 + Math.floor(Math.random() * 2);
    let t = t0;
    for (let i = 0; i < calls; i++) {
      const osc = ctx.createOscillator();
      osc.frequency.setValueAtTime(1500, t);
      osc.frequency.exponentialRampToValueAtTime(2250, t + 0.55);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(1, t + 0.15);
      env.gain.setValueAtTime(1, t + 0.45);
      env.gain.exponentialRampToValueAtTime(0.001, t + 0.62);
      osc.connect(env).connect(out);
      osc.start(t);
      osc.stop(t + 0.65);
      t += 0.8;
    }
    // The bubbling song.
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(1700, t);
    osc.frequency.exponentialRampToValueAtTime(2500, t + 1.6);
    const trem = ctx.createOscillator();
    trem.frequency.setValueAtTime(9, t);
    trem.frequency.linearRampToValueAtTime(16, t + 1.6);
    const tg = ctx.createGain();
    tg.gain.value = 160;
    trem.connect(tg).connect(osc.frequency);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(0.9, t + 0.3);
    env.gain.setValueAtTime(0.9, t + 1.3);
    env.gain.exponentialRampToValueAtTime(0.001, t + 2.1);
    osc.connect(env).connect(out);
    osc.start(t);
    trem.start(t);
    osc.stop(t + 2.2);
    trem.stop(t + 2.2);
  }

  /** A ewe's bleat, softened by distance: a buzzy voice with a quavering pitch through two formants. */
  private bleat(dist: number, low: boolean): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const t = ctx.currentTime + 0.03;
    const dur = 0.45 + Math.random() * 0.35;
    const f0 = (low ? 170 : 230) + Math.random() * 70;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(f0 * 1.08, t);
    osc.frequency.linearRampToValueAtTime(f0, t + 0.12);
    osc.frequency.linearRampToValueAtTime(f0 * 0.92, t + dur);
    const vib = ctx.createOscillator();
    vib.frequency.value = 7 + Math.random() * 2;
    const vg = ctx.createGain();
    vg.gain.value = f0 * 0.05;
    vib.connect(vg).connect(osc.frequency);
    const f1 = ctx.createBiquadFilter();
    f1.type = 'bandpass';
    f1.frequency.value = 750;
    f1.Q.value = 5;
    const f2 = ctx.createBiquadFilter();
    f2.type = 'bandpass';
    f2.frequency.value = 1850;
    f2.Q.value = 7;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = Math.max(900, 5200 - dist * 18);
    const env = ctx.createGain();
    const level = 0.22 / (1 + dist / 22);
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(level, t + 0.05);
    env.gain.setValueAtTime(level, t + dur - 0.12);
    env.gain.linearRampToValueAtTime(0, t + dur);
    const pan = ctx.createStereoPanner();
    pan.pan.value = Math.random() * 0.8 - 0.4;
    osc.connect(f1).connect(lp);
    osc.connect(f2).connect(lp);
    lp.connect(env).connect(pan).connect(this.master);
    osc.start(t);
    vib.start(t);
    osc.stop(t + dur + 0.05);
    vib.stop(t + dur + 0.05);
  }

  /** Applause from the bank: a scatter of single claps that thickens and dies away. */
  private applause(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t0 = ctx.currentTime + 0.3;
    for (let i = 0; i < 70; i++) {
      const u = Math.random();
      const t = t0 + Math.pow(u, 1.6) * 3.2;
      this.burst(t, 0.03 + Math.random() * 0.02, 1100 + Math.random() * 1500, 1.4, 0.05 * (1 - u * 0.7));
    }
  }

  update(trial: Trial, dt: number): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || !this.started) return;
    this.nextLark -= dt;
    this.nextCurlew -= dt;
    this.nextBleat -= dt;
    if (this.nextLark <= 0) {
      if (!this.ducked) this.lark(0.035 + Math.random() * 0.025);
      this.nextLark = 7 + Math.random() * 14;
    }
    if (this.nextCurlew <= 0) {
      if (!this.ducked) this.curlew(0.03);
      this.nextCurlew = 45 + Math.random() * 60;
    }
    if (this.nextBleat <= 0) {
      const list = trial.active;
      let fear = 0;
      for (const s of list) fear = Math.max(fear, s.fear);
      const c = trial.flock.centre(list.length ? list : trial.flock.sheep);
      const d = Math.hypot(c.x - 10, c.y + 25);
      if (list.length && Math.random() < 0.25 + fear * 0.6) this.bleat(d, Math.random() < 0.4);
      else if (Math.random() < 0.3) this.bleat(Math.hypot(-15 - 10, 193 + 25), true);
      this.nextBleat = 4 + Math.random() * 9 - fear * 3;
    }
  }

  /** Called with the end of a run. */
  finish(complete: boolean): void {
    if (complete) this.applause();
  }
}
