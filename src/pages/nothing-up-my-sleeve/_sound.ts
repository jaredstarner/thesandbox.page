// Card noises, and a few wooden bars struck when something comes out right. Between events the room is quiet.

export class Sound {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private last = 0;
  on = true;
  /** For checks: a meter on the output. */
  meter: AnalyserNode | null = null;

  constructor() {
    try {
      this.on = localStorage.getItem('sleeve-sound') !== 'off';
    } catch {
      // No storage, no memory of the choice.
    }
    const wake = () => {
      if (!this.on) return;
      this.start();
      if (this.ctx?.state === 'suspended') void this.ctx.resume();
    };
    for (const type of ['pointerdown', 'pointerup', 'click', 'keydown'])
      addEventListener(type, wake, { capture: true, passive: true });
    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      if (document.hidden) void this.ctx.suspend();
      else if (this.on) void this.ctx.resume();
    });
  }

  toggle(): boolean {
    this.on = !this.on;
    try {
      localStorage.setItem('sleeve-sound', this.on ? 'on' : 'off');
    } catch {
      // As above.
    }
    if (this.on) {
      this.start();
      void this.ctx?.resume();
      this.snap(0.8);
    } else void this.ctx?.suspend();
    return this.on;
  }

  private start() {
    if (this.ctx) return;
    const ctx = (this.ctx = new AudioContext());
    const squash = ctx.createDynamicsCompressor();
    squash.threshold.value = -16;
    squash.ratio.value = 5;
    this.out = ctx.createGain();
    this.out.gain.value = 0.55;
    this.meter = ctx.createAnalyser();
    this.out.connect(squash).connect(this.meter).connect(ctx.destination);
    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }

  private burst(at: number, ms: number, hz: number, q: number, level: number, type: BiquadFilterType = 'bandpass') {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = hz;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(level, at + Math.min(0.004, ms / 4000));
    g.gain.exponentialRampToValueAtTime(0.0001, at + ms / 1000);
    src.connect(f).connect(g).connect(this.out!);
    src.start(at, Math.random() * 0.8, ms / 1000 + 0.02);
  }

  private tone(at: number, hz: number, ms: number, level: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.frequency.value = hz;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(level, at + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, at + ms / 1000);
    o.connect(g).connect(this.out!);
    o.start(at);
    o.stop(at + ms / 1000 + 0.02);
  }

  private ready(gap = 0): number | null {
    if (!this.on || !this.ctx || this.ctx.state !== 'running') return null;
    const now = this.ctx.currentTime;
    if (gap && now - this.last < gap) return null;
    this.last = now;
    return now;
  }

  /** A card laid down. */
  snap(level = 1) {
    const t = this.ready(0.012);
    if (t === null) return;
    this.burst(t, 26, 2600 + Math.random() * 900, 1.1, 0.34 * level);
    this.tone(t, 150 + Math.random() * 30, 45, 0.12 * level);
  }

  /** One card let go in a riffle. */
  flick() {
    const t = this.ready(0.014);
    if (t === null) return;
    this.burst(t, 12, 3400 + Math.random() * 1600, 0.9, 0.2 + Math.random() * 0.08);
  }

  /** Cards drawn across the cloth. */
  slide(ms = 190) {
    const t = this.ready();
    if (t === null) return;
    this.burst(t, ms, 1500, 0.7, 0.07);
  }

  /** Card stock giving way: a run of small cracks, closer together as it goes. */
  rip(ms = 620) {
    const t = this.ready();
    if (t === null) return;
    for (let i = 0; i < 46; i++) {
      const u = (i / 46) ** 0.85;
      this.burst(t + (u * ms) / 1000 + Math.random() * 0.008, 16 + Math.random() * 16, 1700 + 2200 * u, 0.8, 0.2);
    }
  }

  /** A wooden bar, `step` degrees up a pentatonic scale. */
  bar(step: number, level = 1, after = 0) {
    const t = this.ready();
    if (t === null) return;
    const scale = [0, 2, 4, 7, 9];
    const hz = 196 * 2 ** ((scale[((step % 5) + 5) % 5] + 12 * Math.floor(step / 5)) / 12);
    this.tone(t + after, hz, 620, 0.16 * level);
    this.tone(t + after, hz * 3.93, 110, 0.05 * level);
  }

  /** Something came out right. */
  chord() {
    [0, 2, 3, 5, 7].forEach((s, i) => this.bar(s, 0.85, i * 0.085));
  }

  wax() {
    const t = this.ready();
    if (t === null) return;
    this.burst(t, 40, 900, 1, 0.4);
    this.tone(t, 95, 90, 0.2);
    this.burst(t + 0.05, 24, 2100, 1, 0.16);
  }
}
