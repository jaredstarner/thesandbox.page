// Sounds of a club race, all synthesised: the committee boat's air horn
// (heard late and quieter the further away you are), the boom coming across,
// the sail flogging while it luffs, a hull knock, and a capsize splash.
// Nothing plays between events.

export class Sound {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private nextFlog = 0;
  enabled = true;

  /** Call from a user gesture. */
  start(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const AC =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    const out = ctx.createGain();
    out.gain.value = this.enabled ? 0.8 : 0;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    out.connect(comp).connect(ctx.destination);
    const len = ctx.sampleRate * 1.5;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let seed = 12345;
    for (let i = 0; i < len; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      d[i] = (seed / 0x7fffffff) * 2 - 1;
    }
    this.ctx = ctx;
    this.out = out;
    this.noise = buf;
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    if (this.out && this.ctx) this.out.gain.setTargetAtTime(on ? 0.8 : 0, this.ctx.currentTime, 0.05);
  }

  suspend(): void {
    void this.ctx?.suspend();
  }
  resume(): void {
    if (this.enabled) void this.ctx?.resume();
  }

  private get live(): boolean {
    return !!this.ctx && !!this.out && this.enabled && this.ctx.state === 'running';
  }

  /** The committee boat's horn, from `dist` metres away. */
  horn(long: boolean, dist: number): void {
    if (!this.live) return;
    const ctx = this.ctx!;
    const t0 = ctx.currentTime + Math.min(0.6, dist / 343);
    const dur = long ? 2.1 : 0.75;
    const level = 0.22 / (1 + dist / 60);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(level, t0 + 0.04);
    g.gain.setValueAtTime(level, t0 + dur - 0.12);
    g.gain.linearRampToValueAtTime(0, t0 + dur);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2400 - Math.min(1600, dist * 6);
    lp.Q.value = 0.8;
    const body = ctx.createBiquadFilter();
    body.type = 'peaking';
    body.frequency.value = 900;
    body.gain.value = 6;
    lp.connect(body).connect(g).connect(this.out!);
    for (const f of [412, 415.5, 824.5]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(f * 0.97, t0);
      o.frequency.linearRampToValueAtTime(f, t0 + 0.08);
      const og = ctx.createGain();
      og.gain.value = f > 800 ? 0.25 : 0.5;
      o.connect(og).connect(lp);
      o.start(t0);
      o.stop(t0 + dur + 0.05);
    }
  }

  /** The boom swinging across and fetching up on the sheet. */
  boom(strength: number): void {
    if (!this.live) return;
    const ctx = this.ctx!;
    const t0 = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(140, t0);
    o.frequency.exponentialRampToValueAtTime(60, t0 + 0.18);
    const g = ctx.createGain();
    const lvl = 0.12 + 0.3 * Math.min(1, strength);
    g.gain.setValueAtTime(lvl, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.28);
    o.connect(g).connect(this.out!);
    o.start(t0);
    o.stop(t0 + 0.3);
    this.burst(t0, 0.05, 1800, 2, 0.08 + 0.12 * strength);
  }

  knock(): void {
    if (!this.live) return;
    const ctx = this.ctx!;
    const t0 = ctx.currentTime;
    for (const [f, a] of [
      [180, 0.25],
      [410, 0.12],
    ]) {
      const o = ctx.createOscillator();
      o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.setValueAtTime(a, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.16);
      o.connect(g).connect(this.out!);
      o.start(t0);
      o.stop(t0 + 0.18);
    }
  }

  splash(): void {
    if (!this.live) return;
    const ctx = this.ctx!;
    const t0 = ctx.currentTime;
    this.burst(t0, 1.2, 700, 0.7, 0.35);
    this.burst(t0 + 0.08, 0.5, 2600, 1.2, 0.12);
  }

  /** Called every frame with how hard the sail is flogging (0..1). */
  flog(level: number, aws: number): void {
    if (!this.live || level < 0.08) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    if (this.nextFlog < now) this.nextFlog = now;
    // Schedule cracks a little ahead, faster in more wind.
    while (this.nextFlog < now + 0.12) {
      const rate = 5 + Math.min(10, aws * 1.2);
      const t0 = this.nextFlog;
      this.burst(
        t0,
        0.045 + Math.random() * 0.03,
        900 + Math.random() * 700,
        1.4,
        0.09 * level * Math.min(1.4, aws / 5),
      );
      this.nextFlog += (1 / rate) * (0.7 + Math.random() * 0.6);
    }
  }

  private burst(t0: number, dur: number, freq: number, q: number, level: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = freq;
    bp.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(level, t0 + Math.min(0.012, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
    src.connect(bp).connect(g).connect(this.out!);
    src.start(t0, Math.random() * 1.2, dur + 0.05);
    src.stop(t0 + dur + 0.06);
  }
}
