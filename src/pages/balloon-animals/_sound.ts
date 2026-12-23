// /balloon-animals/: the noises a twisting balloon makes, synthesized.
//
// Latex squeaks are stick-slip: a rubbery tone whose pitch climbs as the twist
// tightens, chopped by the grip-and-release of the latex against itself. Pumps
// are short breaths of air, bubbles knocking together are hollow thumps, and a
// pop is a crack with a thump under it. Nothing plays between actions.

export class Sound {
  enabled = true;
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private last = new Map<string, number>();
  private hidden = false;

  wake(): void {
    if (!this.ctx) {
      try {
        const ctx = new AudioContext();
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -16;
        comp.ratio.value = 5;
        const out = ctx.createGain();
        out.gain.value = this.enabled ? 0.55 : 0;
        out.connect(comp).connect(ctx.destination);
        const len = Math.floor(ctx.sampleRate * 0.6);
        const buf = ctx.createBuffer(1, len, ctx.sampleRate);
        const d = buf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        this.ctx = ctx;
        this.out = out;
        this.noise = buf;
      } catch {
        return;
      }
    }
    if (this.ctx.state === 'suspended' && !this.hidden) void this.ctx.resume();
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    if (this.out && this.ctx) this.out.gain.setTargetAtTime(on ? 0.55 : 0, this.ctx.currentTime, 0.05);
  }

  setHidden(hidden: boolean): void {
    this.hidden = hidden;
    if (!this.ctx) return;
    if (hidden) void this.ctx.suspend();
    else void this.ctx.resume();
  }

  private ready(key: string, gap: number): AudioContext | null {
    const ctx = this.ctx;
    if (!ctx || !this.out || !this.enabled || ctx.state !== 'running') return null;
    const t = ctx.currentTime;
    if ((this.last.get(key) ?? -1) + gap > t) return null;
    this.last.set(key, t);
    return ctx;
  }

  /** One stick-slip squeak. */
  private squeak(at: number, f0: number, f1: number, dur: number, level: number): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(f0, at);
    osc.frequency.exponentialRampToValueAtTime(f1, at + dur);
    // The latex grips and lets go: a fast tremolo that drifts with the pitch.
    const chop = ctx.createOscillator();
    chop.type = 'square';
    chop.frequency.setValueAtTime(f0 / 14, at);
    chop.frequency.linearRampToValueAtTime(f1 / 11, at + dur);
    const chopDepth = ctx.createGain();
    chopDepth.gain.value = 0.45;
    const amp = ctx.createGain();
    amp.gain.value = 0.55;
    chop.connect(chopDepth).connect(amp.gain);
    const body = ctx.createBiquadFilter();
    body.type = 'bandpass';
    body.frequency.setValueAtTime(f0 * 2.1, at);
    body.frequency.exponentialRampToValueAtTime(f1 * 2.1, at + dur);
    body.Q.value = 4;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 5200;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(level, at + 0.012);
    env.gain.setValueAtTime(level, at + dur * 0.7);
    env.gain.exponentialRampToValueAtTime(0.0005, at + dur);
    osc.connect(amp).connect(body).connect(lp).connect(env).connect(this.out!);
    osc.start(at);
    chop.start(at);
    osc.stop(at + dur + 0.02);
    chop.stop(at + dur + 0.02);
  }

  private thump(at: number, freq: number, dur: number, level: number): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq * 1.6, at);
    osc.frequency.exponentialRampToValueAtTime(freq, at + 0.03);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(level, at + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0005, at + dur);
    osc.connect(env).connect(this.out!);
    osc.start(at);
    osc.stop(at + dur + 0.02);
  }

  private hiss(at: number, dur: number, lo: number, hi: number, level: number, attack = 0.02): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = lo;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = hi;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(level, at + attack);
    env.gain.exponentialRampToValueAtTime(0.0005, at + dur);
    src.connect(hp).connect(lp).connect(env).connect(this.out!);
    src.start(at, Math.random() * 0.2);
    src.stop(at + dur + 0.02);
  }

  /** A stroke of the hand pump; the balloon creaks higher as it fills. */
  pump(fill: number): void {
    const ctx = this.ready('pump', 0.15);
    if (!ctx) return;
    const t = ctx.currentTime + 0.01;
    this.hiss(t, 0.3, 500, 1800, 0.22, 0.06);
    this.thump(t + 0.24, 95, 0.12, 0.25);
    const f = 260 + fill * 420;
    this.squeak(t + 0.08, f, f * 1.25, 0.16, 0.05);
  }

  knot(): void {
    const ctx = this.ready('knot', 0.2);
    if (!ctx) return;
    const t = ctx.currentTime + 0.01;
    this.squeak(t, 520, 760, 0.09, 0.09);
    this.squeak(t + 0.12, 600, 900, 0.1, 0.08);
    this.thump(t + 0.24, 180, 0.08, 0.2);
  }

  /** A twist: three or four turns, each tighter and higher. */
  twist(): void {
    const ctx = this.ready('twist', 0.1);
    if (!ctx) return;
    const t = ctx.currentTime + 0.01;
    const turns = 3 + Math.round(Math.random());
    const base = 640 + Math.random() * 140;
    for (let k = 0; k < turns; k++) {
      const f = base * (1 + k * 0.13);
      this.squeak(t + k * 0.085, f, f * 1.22, 0.075, 0.12 - k * 0.012);
    }
  }

  lock(): void {
    const ctx = this.ready('lock', 0.2);
    if (!ctx) return;
    const t = ctx.currentTime + 0.01;
    this.squeak(t, 480, 610, 0.12, 0.12);
    this.squeak(t + 0.14, 560, 720, 0.12, 0.11);
    this.thump(t + 0.3, 150, 0.14, 0.32);
  }

  /** Bubbles knocking together, or a standing animal landing. */
  bump(speed: number, size: number): void {
    const ctx = this.ready('bump', 0.07);
    if (!ctx) return;
    const level = Math.min(0.35, speed / 900);
    if (level < 0.03) return;
    this.thump(ctx.currentTime + 0.005, 300 / Math.max(1.2, size), 0.13, level);
  }

  /** Bubbles dragged against each other squeal. */
  rub(speed: number): void {
    const ctx = this.ready('rub', 0.16);
    if (!ctx) return;
    const f = 700 + Math.min(900, speed * 3);
    this.squeak(ctx.currentTime + 0.005, f, f * 1.15, 0.11, Math.min(0.1, speed / 900));
  }

  pop(whole: boolean): void {
    const ctx = this.ready('pop', 0.05);
    if (!ctx) return;
    const t = ctx.currentTime + 0.005;
    const level = whole ? 0.9 : 0.65;
    this.hiss(t, 0.11, 900, 9000, level, 0.001);
    this.hiss(t, 0.3, 120, 900, level * 0.4, 0.002);
    this.thump(t, 70, 0.22, level * 0.6);
  }
}
