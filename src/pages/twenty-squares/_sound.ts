// Sounds made on the spot with Web Audio: bone dice knocking on wood, shell
// pieces set down on shell, and a plucked lyre string (Karplus-Strong) for a
// rosette and for the end of a game. Nothing plays between events.

type Ctx = AudioContext;

// One octave of a seven-note scale on D, for the lyre.
const SCALE = [0, 2, 3, 5, 7, 9, 10];
const ROOT = 146.83;

export class Sound {
  private ctx: Ctx | null = null;
  private out: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private plucks = new Map<number, AudioBuffer>();
  on = true;

  /** Call from a user gesture. */
  wake() {
    if (!this.ctx) {
      const ctx = new AudioContext();
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.ratio.value = 4;
      const out = ctx.createGain();
      out.gain.value = 0.55;
      out.connect(comp).connect(ctx.destination);
      this.ctx = ctx;
      this.out = out;
      const len = Math.floor(ctx.sampleRate * 0.25);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.noise = buf;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  private ready(): Ctx | null {
    if (!this.on || !this.ctx || this.ctx.state !== 'running') return null;
    return this.ctx;
  }

  /** A struck body: a short noise burst into a few decaying resonances, and a low thump. */
  private knock(modes: [number, number, number][], gain: number, thump: number, when = 0) {
    const ctx = this.ready();
    if (!ctx || !this.out || !this.noise) return;
    const t = ctx.currentTime + when;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 0.9 + Math.random() * 0.2;
    const burst = ctx.createGain();
    burst.gain.setValueAtTime(gain, t);
    burst.gain.exponentialRampToValueAtTime(0.0001, t + 0.006);
    src.connect(burst);
    for (const [f, q, level] of modes) {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = f * (0.96 + Math.random() * 0.08);
      bp.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = level;
      burst.connect(bp).connect(g).connect(this.out);
    }
    src.start(t);
    src.stop(t + 0.2);
    if (thump > 0) {
      const osc = ctx.createOscillator();
      osc.frequency.setValueAtTime(190, t);
      osc.frequency.exponentialRampToValueAtTime(80, t + 0.05);
      const g = ctx.createGain();
      g.gain.setValueAtTime(thump * gain, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
      osc.connect(g).connect(this.out);
      osc.start(t);
      osc.stop(t + 0.08);
    }
  }

  /** A die landing on the cloth over the table. */
  dieHit(strength: number) {
    this.knock(
      [
        [1350, 9, 1.1],
        [2650, 12, 0.7],
        [4300, 14, 0.4],
      ],
      0.42 * strength,
      0.5,
    );
  }

  /** A piece passing over a square. */
  tick() {
    this.knock(
      [
        [2900, 14, 0.5],
        [5200, 16, 0.25],
      ],
      2.2,
      0,
    );
  }

  /** A piece set down, on the board or on a stack. */
  place(hard = false) {
    this.knock(
      [
        [1850, 10, 1],
        [3400, 13, 0.6],
        [5600, 15, 0.3],
      ],
      hard ? 0.95 : 0.8,
      hard ? 0.8 : 0.45,
    );
  }

  /** A piece knocked off: a sharp clack, then a slide. */
  strike() {
    this.place(true);
    const ctx = this.ready();
    if (!ctx || !this.out || !this.noise) return;
    const t = ctx.currentTime + 0.03;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2400;
    bp.Q.value = 0.8;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.08, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    src.connect(bp).connect(g).connect(this.out);
    src.start(t);
    src.stop(t + 0.2);
  }

  private pluckBuffer(freq: number): AudioBuffer {
    const ctx = this.ctx!;
    const key = Math.round(freq * 100);
    const hit = this.plucks.get(key);
    if (hit) return hit;
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * 2.6);
    const buf = ctx.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    const period = sr / freq;
    // The two-tap average delays by half a sample, so read back period - 0.5.
    const delay = period - 0.5;
    const seed = Math.ceil(period) + 2;
    // Excite with softened noise, as a finger pluck rounds the string's shape.
    let prev = 0;
    for (let i = 0; i < seed; i++) {
      prev = prev * 0.55 + (Math.random() * 2 - 1) * 0.45;
      d[i] = prev;
    }
    const decay = 0.9968;
    for (let i = seed; i < len; i++) {
      const j = i - delay;
      const j0 = Math.floor(j);
      const f = j - j0;
      const a = d[j0] * (1 - f) + d[j0 + 1] * f;
      const b = d[j0 - 1] * (1 - f) + d[j0] * f;
      d[i] = decay * 0.5 * (a + b);
    }
    let peak = 0;
    for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(d[i]));
    if (peak > 0) for (let i = 0; i < len; i++) d[i] /= peak;
    this.plucks.set(key, buf);
    return buf;
  }

  /** One lyre string, `degree` steps up the scale. */
  pluck(degree: number, when = 0, level = 0.6) {
    const ctx = this.ready();
    if (!ctx || !this.out) return;
    const octave = Math.floor(degree / SCALE.length);
    const step = SCALE[degree - octave * SCALE.length] + 12 * octave;
    const freq = ROOT * 2 ** (step / 12);
    const src = ctx.createBufferSource();
    src.buffer = this.pluckBuffer(freq);
    // A wooden soundbox: a broad body resonance and a gentle top cut.
    const body = ctx.createBiquadFilter();
    body.type = 'peaking';
    body.frequency.value = 320;
    body.Q.value = 1.1;
    body.gain.value = 5;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 3200;
    const g = ctx.createGain();
    const t = ctx.currentTime + when;
    g.gain.setValueAtTime(level, t);
    g.gain.setTargetAtTime(0.0001, t + 1.6, 0.35);
    src.connect(body).connect(lp).connect(g).connect(this.out);
    src.start(t);
    src.stop(t + 2.6);
  }

  rosette(count: number) {
    this.pluck(4 + (count % 5));
  }

  won() {
    [0, 2, 4, 7, 9].forEach((d, i) => this.pluck(d, i * 0.17, 0.5));
    this.pluck(11, 5 * 0.17 + 0.1, 0.56);
  }

  lost() {
    this.pluck(4, 0, 0.5);
    this.pluck(1, 0.42, 0.5);
    this.pluck(-3, 0.84, 0.54);
  }

  /** Stops whatever is ringing, for a hidden tab or the sound switch. */
  hush() {
    if (this.ctx && this.ctx.state === 'running') void this.ctx.suspend();
  }

  resume() {
    if (this.on && this.ctx && this.ctx.state === 'suspended') void this.ctx.resume();
  }
}
