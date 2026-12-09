// Sound on the hill is mostly quiet. Stones knock: a short click through a few stone-like resonances,
// lower and with more thud for a heavy stone, louder the harder it lands. Now and then a golden
// plover calls, the plaintive falling whistle that is the sound of high Scottish moorland. No wind
// bed; the quiet between is the point. The context sleeps when the tab is hidden.

export class Sound {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private on = false;
  private plover = 0;
  private lastKnock = 0;

  get enabled(): boolean {
    return this.on;
  }

  /** Must be called from a user gesture. */
  enable(): void {
    if (!this.ctx) {
      const Ctx = window.AudioContext;
      if (!Ctx) return;
      this.ctx = new Ctx();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.7;
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -10;
      comp.ratio.value = 4;
      this.master.connect(comp).connect(this.ctx.destination);
      const len = Math.floor(this.ctx.sampleRate * 0.25);
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      document.addEventListener('visibilitychange', () => {
        if (!this.ctx) return;
        if (document.hidden) void this.ctx.suspend();
        else if (this.on) void this.ctx.resume();
      });
    }
    this.on = true;
    void this.ctx.resume();
    this.schedulePlover(8000 + Math.random() * 10000);
  }

  disable(): void {
    this.on = false;
    clearTimeout(this.plover);
    if (this.ctx) void this.ctx.suspend();
  }

  /** A stone meeting stone or ground. speed in m/s, mass in kg per metre of depth. */
  knock(speed: number, mass: number, soft = false): void {
    const ctx = this.ctx;
    if (!this.on || !ctx || !this.master || !this.noise || speed < 0.12) return;
    const now = ctx.currentTime;
    if (now - this.lastKnock < 0.025) return;
    this.lastKnock = now;
    const level = Math.min(1, Math.pow(speed / 1.6, 0.8)) * (soft ? 0.35 : 1);
    const size = Math.min(1, Math.sqrt(mass) / 9);
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 0.9 + Math.random() * 0.2;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, now);
    env.gain.linearRampToValueAtTime(level * 0.55, now + 0.002);
    env.gain.exponentialRampToValueAtTime(0.0008, now + 0.05 + size * 0.05);
    src.connect(env);
    const base = 2600 - size * 1500 + Math.random() * 300;
    for (const [mult, q, g] of [
      [1, 9, 1],
      [1.63, 12, 0.6],
      [2.41, 14, 0.35],
    ]) {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = base * mult;
      bp.Q.value = q;
      const gg = ctx.createGain();
      gg.gain.value = g * 2.4;
      env.connect(bp).connect(gg).connect(this.master);
    }
    // The weight of it.
    const thud = ctx.createOscillator();
    thud.frequency.setValueAtTime(150 - size * 70, now);
    thud.frequency.exponentialRampToValueAtTime(60, now + 0.08);
    const tg = ctx.createGain();
    tg.gain.setValueAtTime(level * 0.35 * (0.3 + size), now);
    tg.gain.exponentialRampToValueAtTime(0.0005, now + 0.09);
    thud.connect(tg).connect(this.master);
    src.start(now);
    src.stop(now + 0.15);
    thud.start(now);
    thud.stop(now + 0.1);
  }

  private schedulePlover(ms: number): void {
    clearTimeout(this.plover);
    this.plover = window.setTimeout(() => {
      if (this.on && !document.hidden) this.ploverCall();
      this.schedulePlover(22000 + Math.random() * 38000);
    }, ms);
  }

  /** A golden plover's call: a pure whistle sliding down, sometimes twice. */
  ploverCall(): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const pan = ctx.createStereoPanner();
    pan.pan.value = Math.random() * 1.4 - 0.7;
    const far = ctx.createGain();
    far.gain.value = 0.08 + Math.random() * 0.05;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 5200;
    far.connect(lp).connect(pan).connect(this.master);
    const calls = Math.random() < 0.4 ? 2 : 1;
    for (let k = 0; k < calls; k++) {
      const t = ctx.currentTime + 0.05 + k * (0.9 + Math.random() * 0.3);
      const o = ctx.createOscillator();
      o.type = 'sine';
      const f0 = 2750 + Math.random() * 150;
      o.frequency.setValueAtTime(f0 * 0.93, t);
      o.frequency.linearRampToValueAtTime(f0, t + 0.06);
      o.frequency.exponentialRampToValueAtTime(f0 * 0.8, t + 0.42);
      const vib = ctx.createOscillator();
      vib.frequency.value = 28;
      const vg = ctx.createGain();
      vg.gain.value = 18;
      vib.connect(vg).connect(o.frequency);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(1, t + 0.05);
      g.gain.setValueAtTime(1, t + 0.28);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.46);
      o.connect(g).connect(far);
      o.start(t);
      o.stop(t + 0.5);
      vib.start(t);
      vib.stop(t + 0.5);
    }
  }
}
