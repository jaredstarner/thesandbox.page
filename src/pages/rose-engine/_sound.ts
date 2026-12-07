// The bench's few sounds, all short: the ratchet that advances the cutter, the
// dividing plate's detent, the kiln door, enamel pinging as it cools, and the
// stone. Nothing sustained plays between them; the workshop is quiet.

export class Sound {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  enabled = true;

  /** Start the context from a user gesture. */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 4;
    const out = ctx.createGain();
    out.gain.value = 0.5;
    out.connect(comp).connect(ctx.destination);
    const len = Math.floor(ctx.sampleRate * 0.5);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.ctx = ctx;
    this.out = out;
    this.noise = buf;
  }

  suspend(): void {
    if (this.ctx && this.ctx.state === 'running') void this.ctx.suspend();
  }

  resume(): void {
    if (this.ctx && this.enabled && this.ctx.state === 'suspended') void this.ctx.resume();
  }

  private ready(): AudioContext | null {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return null;
    return this.ctx;
  }

  private burst(t: number, freq: number, q: number, dur: number, level: number, type: BiquadFilterType = 'bandpass') {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 0.9 + Math.random() * 0.2;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.out!);
    src.start(t, Math.random() * 0.3, dur + 0.02);
  }

  private tone(t: number, freq: number, dur: number, level: number, type: OscillatorType = 'sine') {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.out!);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  /** The ratchet that feeds the cutter on by one pitch: click, clack. */
  ratchet(level = 1): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime + 0.01;
    this.burst(t, 3400, 6, 0.018, 0.22 * level);
    this.tone(t, 190, 0.03, 0.08 * level, 'triangle');
    this.burst(t + 0.075, 2300, 5, 0.025, 0.28 * level);
    this.tone(t + 0.075, 140, 0.04, 0.1 * level, 'triangle');
  }

  /** The dividing plate's pin dropping into the next hole. */
  detent(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime + 0.01;
    this.burst(t, 4200, 8, 0.012, 0.09);
    this.tone(t, 2600, 0.025, 0.02);
  }

  kilnDoor(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime + 0.01;
    this.burst(t, 260, 1.2, 0.22, 0.5, 'lowpass');
    this.burst(t + 0.03, 1200, 2, 0.06, 0.12);
  }

  /** Enamel pinging as the glass and metal cool at different rates. */
  ping(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime + 0.01;
    const f = 2400 + Math.random() * 3600;
    const lv = 0.03 + Math.random() * 0.05;
    const dur = 0.35 + Math.random() * 0.6;
    this.tone(t, f, dur, lv);
    this.tone(t, f * 2.76, dur * 0.4, lv * 0.35);
  }

  /** A pass of the stone, or of the polishing buff. */
  stroke(bright = false): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime + 0.01;
    const ctxs = this.ctx!;
    const src = ctxs.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = ctxs.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(bright ? 2600 : 1300, t);
    f.frequency.linearRampToValueAtTime(bright ? 3400 : 1700, t + 0.28);
    f.Q.value = 1.4;
    const g = ctxs.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(bright ? 0.05 : 0.09, t + 0.08);
    g.gain.linearRampToValueAtTime(0.0001, t + 0.3);
    src.connect(f).connect(g).connect(this.out!);
    src.start(t);
    src.stop(t + 0.32);
  }
}
