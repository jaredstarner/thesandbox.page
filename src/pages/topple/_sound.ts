// /topple/: what the gym sounds like. Every strike is a short click of
// plastic on plastic and every domino that reaches the floor a duller tock,
// each rendered once at load as a handful of decaying resonances, then played
// back varied in pitch, panned to where it happened, and sent into the hall's
// reverb. Thousands of them in a row make the patter of a falling field.

interface Voice {
  buf: AudioBuffer;
  base: number;
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);

async function render(
  rate: number,
  dur: number,
  modes: [number, number, number][],
  transient: number,
  seed: number,
): Promise<AudioBuffer> {
  const len = Math.ceil(dur * rate);
  const buf = new AudioBuffer({ numberOfChannels: 1, length: len, sampleRate: rate });
  const data = buf.getChannelData(0);
  let s = seed;
  const noise = () => {
    s = (s * 16807) % 2147483647;
    return (s / 2147483647) * 2 - 1;
  };
  for (const [f, amp, decay] of modes) {
    const ph = noise() * Math.PI;
    for (let k = 0; k < len; k++) {
      const t = k / rate;
      data[k] += amp * Math.sin(2 * Math.PI * f * t + ph) * Math.exp(-t / decay);
    }
  }
  // A one-millisecond contact transient, high-passed by differencing.
  let prev = 0;
  const tl = Math.ceil(0.0012 * rate);
  for (let k = 0; k < tl; k++) {
    const n = noise();
    data[k] += (n - prev) * transient * (1 - k / tl);
    prev = n;
  }
  // Soft attack so no click of our own creeps in.
  for (let k = 0; k < 24 && k < len; k++) data[k] *= k / 24;
  let peak = 0;
  for (let k = 0; k < len; k++) peak = Math.max(peak, Math.abs(data[k]));
  if (peak > 0) for (let k = 0; k < len; k++) data[k] /= peak;
  return buf;
}

function hallImpulse(ctx: AudioContext, seconds: number): AudioBuffer {
  const rate = ctx.sampleRate;
  const len = Math.ceil(seconds * rate);
  const ir = ctx.createBuffer(2, len, rate);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    let lp = 0;
    for (let k = 0; k < len; k++) {
      const t = k / rate;
      // Early reflections off the floor, walls, and bleachers, then a smooth tail.
      const env = Math.exp(-t / (seconds * 0.24));
      const n = Math.random() * 2 - 1;
      lp += (n - lp) * (0.22 + 0.5 * Math.exp(-t * 3));
      d[k] = lp * env;
    }
    for (const [at, g] of [
      [0.011, 0.6],
      [0.023, 0.45],
      [0.037, 0.35],
      [0.052, 0.3],
    ]) {
      const k = Math.floor((at + ch * 0.002) * rate);
      if (k < len) d[k] += g;
    }
  }
  return ir;
}

export class Sound {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private bus: GainNode | null = null;
  private clicks: Voice[] = [];
  private tocks: Voice[] = [];
  private ticks: Voice[] = [];
  private ready = false;
  private budget = 0;
  muted = false;
  slow = false;

  /** Start audio; call from a user gesture. */
  async start() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') await this.ctx.resume();
      return;
    }
    const AC = window.AudioContext;
    if (!AC) return;
    const ctx = new AC({ latencyHint: 'interactive' });
    this.ctx = ctx;
    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : 0.7;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 10;
    comp.ratio.value = 5;
    comp.attack.value = 0.002;
    comp.release.value = 0.18;
    const bus = ctx.createGain();
    const verb = ctx.createConvolver();
    verb.buffer = hallImpulse(ctx, 2.2);
    const send = ctx.createGain();
    send.gain.value = 0.32;
    const tone = ctx.createBiquadFilter();
    tone.type = 'highshelf';
    tone.frequency.value = 6000;
    tone.gain.value = -4;
    bus.connect(tone);
    tone.connect(comp);
    bus.connect(send);
    send.connect(verb);
    verb.connect(comp);
    comp.connect(master);
    master.connect(ctx.destination);
    this.master = master;
    this.bus = bus;
    const rate = ctx.sampleRate;
    const jobs: Promise<void>[] = [];
    for (let v = 0; v < 6; v++) {
      const m = rand(0.92, 1.08);
      jobs.push(
        render(
          rate,
          0.09,
          [
            [2350 * m, 1, 0.012],
            [3820 * m * rand(0.97, 1.03), 0.7, 0.009],
            [5240 * m * rand(0.96, 1.04), 0.45, 0.006],
            [7400 * m, 0.25, 0.004],
            [1180 * m, 0.22, 0.016],
          ],
          0.55,
          101 + v * 7,
        ).then((buf) => void this.clicks.push({ buf, base: 1 })),
      );
      jobs.push(
        render(
          rate,
          0.16,
          [
            [880 * m, 1, 0.02],
            [1520 * m, 0.7, 0.014],
            [2610 * m, 0.45, 0.009],
            [190 * m, 0.55, 0.035],
            [4100 * m, 0.2, 0.005],
          ],
          0.4,
          211 + v * 11,
        ).then((buf) => void this.tocks.push({ buf, base: 1 })),
      );
    }
    for (let v = 0; v < 3; v++) {
      const m = rand(0.95, 1.05);
      jobs.push(
        render(
          rate,
          0.07,
          [
            [1650 * m, 1, 0.008],
            [2900 * m, 0.5, 0.006],
            [420 * m, 0.4, 0.012],
          ],
          0.25,
          307 + v * 13,
        ).then((buf) => void this.ticks.push({ buf, base: 1 })),
      );
    }
    await Promise.all(jobs);
    this.ready = true;
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.7, this.ctx.currentTime, 0.05);
  }

  suspend() {
    void this.ctx?.suspend();
  }

  resume() {
    if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume();
  }

  /** New frame: refill the voice budget. */
  frame() {
    this.budget = 30;
  }

  private play(set: Voice[], gain: number, pan: number, rate: number, delay = 0) {
    const ctx = this.ctx;
    if (!ctx || !this.ready || !this.bus || this.muted || ctx.state !== 'running') return;
    if (this.budget <= 0) return;
    this.budget--;
    const v = set[Math.floor(Math.random() * set.length)];
    const src = ctx.createBufferSource();
    src.buffer = v.buf;
    src.playbackRate.value = rate * (this.slow ? 0.55 : 1);
    const g = ctx.createGain();
    g.gain.value = gain;
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-0.85, Math.min(0.85, pan));
    src.connect(g);
    g.connect(p);
    p.connect(this.bus);
    src.start(ctx.currentTime + delay);
  }

  /** A domino striking another. */
  hit(speed: number, pan: number, dist: number, crowd = 1) {
    const g = Math.min(1, 0.18 + speed * 0.45) * Math.min(1, 0.55 / (0.25 + dist)) * Math.min(2.2, Math.sqrt(crowd));
    this.play(this.clicks, g * 0.55, pan, rand(0.9, 1.12), Math.random() * 0.012);
  }

  /** A domino reaching the floor. */
  floor(speed: number, pan: number, dist: number, crowd = 1) {
    const g = Math.min(1, 0.2 + speed * 0.4) * Math.min(1, 0.55 / (0.25 + dist)) * Math.min(2, Math.sqrt(crowd));
    this.play(this.tocks, g * 0.5, pan, rand(0.9, 1.1), Math.random() * 0.012);
  }

  /** A domino set down while drawing. */
  place(pan: number) {
    this.play(this.ticks, 0.16, pan, rand(0.92, 1.1));
  }
}
