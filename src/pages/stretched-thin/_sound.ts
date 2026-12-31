// The studio's few sounds, all synthesised: the tick of a film bursting, the frame going into the mix and
// the drips as it comes out, and your breath while you blow. Silence otherwise: the room is quiet.

export class Sound {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private breath: { src: AudioBufferSourceNode; gain: GainNode; filter: BiquadFilterNode } | null = null;
  on = true;

  /** Create the context; call from a user gesture. */
  wake(): void {
    if (!this.ctx) {
      const Ctx = window.AudioContext;
      if (!Ctx) return;
      this.ctx = new Ctx();
      this.out = this.ctx.createGain();
      this.out.gain.value = this.on ? 0.8 : 0;
      this.out.connect(this.ctx.destination);
      const len = Math.floor(this.ctx.sampleRate * 1.5);
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  get context(): AudioContext | null {
    return this.ctx;
  }

  setOn(on: boolean): void {
    this.on = on;
    if (this.ctx && this.out) this.out.gain.setTargetAtTime(on ? 0.8 : 0, this.ctx.currentTime, 0.05);
  }

  private ready(): boolean {
    return !!this.ctx && !!this.out && this.ctx.state === 'running' && this.on;
  }

  private burst(t: number, dur: number, freq: number, q: number, level: number, type: BiquadFilterType): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.out!);
    src.start(t, Math.random() * 1.2, dur + 0.05);
  }

  private tone(t: number, f0: number, f1: number, dur: number, level: number): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.out!);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  /** A film bursting: a dry tick, brighter for small films. `size` is the film's span in metres. */
  pop(size: number): void {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime + 0.005;
    const s = Math.min(1, size / 0.1);
    this.burst(t, 0.018 + 0.02 * s, 4200 - 1800 * s, 0.9, 0.22 + 0.2 * s, 'highpass');
    this.burst(t, 0.03, 1400 - 500 * s, 1.4, 0.08 * s, 'bandpass');
  }

  /** The frame going into the bubble mix. */
  plunge(): void {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime + 0.005;
    this.tone(t, 260, 120, 0.16, 0.12);
    this.burst(t, 0.12, 900, 0.8, 0.05, 'lowpass');
  }

  /** Drips running off as the frame comes out. */
  drips(): void {
    if (!this.ready()) return;
    const now = this.ctx!.currentTime;
    for (let i = 0; i < 5; i++) {
      const t = now + 0.15 + i * (0.12 + Math.random() * 0.22);
      const f = 900 + Math.random() * 700;
      this.tone(t, f, f * 1.6, 0.05, 0.045 * (1 - i * 0.15));
    }
  }

  /** Your breath on the film while the Blow button is held: level 0..1. */
  breathe(level: number): void {
    if (!this.ctx || !this.out) return;
    const ctx = this.ctx;
    if (!this.breath && level > 0.01 && this.ready()) {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 700;
      filter.Q.value = 0.6;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(filter).connect(gain).connect(this.out);
      src.start();
      this.breath = { src, gain, filter };
    }
    if (!this.breath) return;
    const t = ctx.currentTime;
    this.breath.gain.gain.setTargetAtTime(this.on ? level * 0.05 : 0, t, 0.06);
    this.breath.filter.frequency.setTargetAtTime(500 + level * 700, t, 0.1);
    if (level <= 0.01 && this.breath.gain.gain.value < 0.002) {
      this.breath.src.stop();
      this.breath = null;
    }
  }

  /** Stop everything sustained (the page went to the background). */
  hush(): void {
    if (this.breath) {
      this.breath.src.stop();
      this.breath = null;
    }
  }
}
