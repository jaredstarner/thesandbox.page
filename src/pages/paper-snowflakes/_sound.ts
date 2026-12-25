// Short sounds only: scissors, a punch, paper folding, tape. Nothing plays between them.

export class Sound {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  muted = false;

  /** Call from a user gesture. */
  wake() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 3;
    const out = ctx.createGain();
    out.gain.value = this.muted ? 0 : 0.42;
    out.connect(comp).connect(ctx.destination);
    const len = ctx.sampleRate * 1.5;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.ctx = ctx;
    this.out = out;
    this.noise = buf;
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.out && this.ctx) this.out.gain.setTargetAtTime(m ? 0 : 0.42, this.ctx.currentTime, 0.02);
  }

  suspend() {
    if (this.ctx && this.ctx.state === 'running') void this.ctx.suspend();
  }

  private ready() {
    return this.ctx && this.out && this.noise && !this.muted && this.ctx.state === 'running' ? this.ctx : null;
  }

  /** A burst of filtered noise. */
  private burst(at: number, f: number, q: number, dur: number, level: number, type: BiquadFilterType = 'bandpass') {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const filt = ctx.createBiquadFilter();
    filt.type = type;
    filt.frequency.value = f;
    filt.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(level, at + Math.min(0.004, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0008, at + dur);
    src.connect(filt).connect(g).connect(this.out!);
    src.start(at, Math.random() * 1.2, dur + 0.02);
  }

  private ping(at: number, f: number, dur: number, level: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = f;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(level, at + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0005, at + dur);
    o.connect(g).connect(this.out!);
    o.start(at);
    o.stop(at + dur + 0.02);
  }

  /** Scissor blades closing through paper: a scrape, then the tick of the blades meeting. */
  snip(delay = 0, weight = 1) {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime + 0.01 + delay;
    const j = 0.9 + Math.random() * 0.2;
    this.burst(t, 2600 * j, 0.9, 0.07, 0.5 * weight);
    this.burst(t + 0.012, 6200 * j, 1.4, 0.05, 0.32 * weight);
    this.ping(t + 0.055, 3150 * j, 0.035, 0.05 * weight);
    this.ping(t + 0.056, 5230 * j, 0.025, 0.035 * weight);
    this.burst(t + 0.055, 1700, 3, 0.03, 0.18 * weight);
  }

  punch() {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime + 0.01;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(55, t + 0.09);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.5, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0005, t + 0.12);
    o.connect(g).connect(this.out!);
    o.start(t);
    o.stop(t + 0.14);
    this.burst(t, 3800, 0.8, 0.03, 0.45);
    this.ping(t + 0.02, 1860, 0.06, 0.04);
    this.burst(t + 0.09, 900, 1, 0.06, 0.12);
  }

  /** Paper lifting and folding over: a scatter of tiny crackles under a soft swish. */
  fold(dur = 0.5) {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime + 0.01;
    this.burst(t, 900, 0.5, dur, 0.1, 'lowpass');
    const n = 10 + Math.floor(Math.random() * 8);
    for (let i = 0; i < n; i++) {
      const at = t + Math.pow(Math.random(), 0.8) * dur * 0.9;
      this.burst(
        at,
        2000 + Math.random() * 5000,
        2 + Math.random() * 3,
        0.008 + Math.random() * 0.02,
        0.08 + Math.random() * 0.14,
      );
    }
  }

  /** The fold pressed flat under a thumbnail. */
  crease() {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime + 0.01;
    this.burst(t, 320, 0.8, 0.08, 0.35, 'lowpass');
    this.burst(t + 0.02, 3000, 1.5, 0.12, 0.06);
  }

  tape() {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime + 0.01;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const filt = ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.Q.value = 1.2;
    filt.frequency.setValueAtTime(900, t);
    filt.frequency.exponentialRampToValueAtTime(4200, t + 0.2);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    for (let i = 0; i < 12; i++) g.gain.linearRampToValueAtTime(0.05 + Math.random() * 0.12, t + 0.015 * (i + 1));
    g.gain.exponentialRampToValueAtTime(0.0005, t + 0.24);
    src.connect(filt).connect(g).connect(this.out!);
    src.start(t, Math.random(), 0.3);
    this.burst(t + 0.3, 260, 0.8, 0.07, 0.3, 'lowpass');
    this.burst(t + 0.3, 2400, 1.2, 0.05, 0.05);
  }
}
