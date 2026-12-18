// The lake's voice. Almost everything here is a bending wave in the plate: the
// song under the blades, the knock of a stone, the long falling cry of a crack.
import { arrivals, toneFor } from './_plate';

const REVERB = 3.4;
const LEVEL = 1.35;

export class Sound {
  private ctx: AudioContext | null = null;
  private out!: GainNode;
  private muffle!: BiquadFilterNode;
  private room!: GainNode;
  private pans: StereoPannerNode[] = [];
  private song!: { oscs: OscillatorNode[]; level: GainNode; breath: GainNode };
  private noise!: AudioBuffer;
  private nextPing = 0;
  private hum = 0;
  muted = false;

  /** Call from a click or a key press. */
  wake() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended' && !document.hidden) void this.ctx.resume();
      return;
    }
    const Context = window.AudioContext;
    if (!Context) return;
    const ctx = (this.ctx = new Context({ latencyHint: 'interactive' }));
    this.out = ctx.createGain();
    this.out.gain.value = this.muted ? 0 : LEVEL;
    this.muffle = ctx.createBiquadFilter();
    this.muffle.type = 'lowpass';
    this.muffle.frequency.value = 18000;
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -14;
    limit.ratio.value = 5;
    limit.attack.value = 0.004;
    limit.release.value = 0.22;
    this.muffle.connect(limit).connect(this.out).connect(ctx.destination);

    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const grit = this.noise.getChannelData(0);
    for (let i = 0; i < grit.length; i++) grit[i] = Math.random() * 2 - 1;

    // Open ice, then the forest wall: little at first, a slap from the trees, a long dark tail.
    const size = Math.floor(ctx.sampleRate * REVERB);
    const tail = ctx.createBuffer(2, size, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = tail.getChannelData(ch);
      let low = 0;
      for (let i = 0; i < size; i++) {
        const t = i / ctx.sampleRate;
        const slap =
          Math.exp(-(((t - 0.31 - ch * 0.05) / 0.035) ** 2)) * 0.9 + Math.exp(-(((t - 0.74) / 0.07) ** 2)) * 0.5;
        const level = (0.12 * Math.exp(-t * 9) + slap + 0.35 * Math.min(t * 2.5, 1)) * Math.exp(-t * 1.75);
        low += ((Math.random() * 2 - 1) * level - low) * (0.5 * Math.exp(-t * 1.1) + 0.05);
        data[i] = low;
      }
    }
    const hall = ctx.createConvolver();
    hall.buffer = tail;
    this.room = ctx.createGain();
    this.room.gain.value = 0.8;
    this.room.connect(hall).connect(this.muffle);
    this.pans = [-0.65, -0.25, 0.25, 0.65].map((p) => {
      const pan = ctx.createStereoPanner();
      pan.pan.value = p;
      pan.connect(this.muffle);
      pan.connect(this.room);
      return pan;
    });

    // The held note: three sines leaning on one another, like a wet finger on a glass.
    const level = ctx.createGain();
    level.gain.value = 0;
    const breath = ctx.createGain();
    level.connect(breath);
    breath.connect(this.muffle);
    breath.connect(this.room);
    const oscs = [1, 1.0045, 2.003].map((ratio, i) => {
      const osc = ctx.createOscillator();
      osc.frequency.value = 350 * ratio;
      const gain = ctx.createGain();
      gain.gain.value = [0.55, 0.45, 0.1][i];
      osc.connect(gain).connect(level);
      osc.start();
      return osc;
    });
    this.song = { oscs, level, breath };
  }

  get awake(): boolean {
    return this.ctx?.state === 'running';
  }

  /** For checks: the last node before the speakers. */
  get output(): AudioNode | null {
    return this.ctx ? this.out : null;
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (this.ctx) this.out.gain.setTargetAtTime(muted ? 0 : LEVEL, this.ctx.currentTime, 0.05);
  }

  /** Stop the clock when the tab is out of sight. */
  setHidden(hidden: boolean) {
    if (!this.ctx) return;
    if (hidden) void this.ctx.suspend();
    else void this.ctx.resume();
  }

  /** Under water everything above 300 Hz goes. */
  setUnder(under: boolean) {
    if (!this.ctx) return;
    this.muffle.frequency.setTargetAtTime(under ? 280 : 18000, this.ctx.currentTime, under ? 0.02 : 0.25);
  }

  private ping(hz: number, level: number, length: number, pan: number, delay = 0) {
    const ctx = this.ctx!;
    const at = ctx.currentTime + 0.01 + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    // A near crack is already spread out a little: the top of it arrives first.
    osc.frequency.setValueAtTime(Math.min(hz * 5, 9000), at);
    osc.frequency.exponentialRampToValueAtTime(hz * 1.25, at + 0.016);
    osc.frequency.exponentialRampToValueAtTime(hz, at + 0.05);
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(level, at + 0.002);
    gain.gain.exponentialRampToValueAtTime(level * 0.4, at + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    osc.connect(gain).connect(this.pans[pan]);
    osc.start(at);
    osc.stop(at + length + 0.02);
    osc.onended = () => gain.disconnect();
  }

  /** Every frame while skating. `ice` in cm, `snow` 0..1. */
  skate(ice: number, speed: number, push: boolean, snow: number) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const hz = toneFor(ice);
    const pace = Math.min(speed / 8, 1);
    this.song.oscs.forEach((osc, i) => osc.frequency.setTargetAtTime(hz * [1, 1.0045, 2.003][i], now, 0.06));
    // The ear hears high notes louder, so thin ice needs less.
    const level = speed < 0.4 ? 0 : (0.02 + 0.075 * pace) * (1 - 0.85 * snow) * Math.min(1, 420 / hz + 0.25);
    this.song.level.gain.setTargetAtTime(level, now, 0.14);
    this.hum += (Math.random() - 0.5) * 0.35 - this.hum * 0.06;
    this.song.breath.gain.setTargetAtTime(Math.min(Math.max(1 + this.hum, 0.45), 1.5), now, 0.09);
    if (speed > 0.5 && now > this.nextPing) {
      const loud = Math.random() ** 2;
      this.ping(
        hz * (1 + (Math.random() - 0.5) * 0.012),
        (0.02 + 0.075 * loud) * (0.4 + 0.6 * pace) * (1 - 0.9 * snow),
        0.18 + 0.4 * Math.random(),
        Math.floor(Math.random() * 4),
      );
      this.nextPing = now - Math.log(1 - Math.random() * 0.98) / (2.2 + 8 * pace + (push ? 3 : 0));
    }
  }

  /** Let the song die away. */
  rest() {
    if (this.ctx) this.song.level.gain.setTargetAtTime(0, this.ctx.currentTime, 0.35);
  }

  private burst(opts: {
    at: number;
    hz: number;
    q: number;
    level: number;
    length: number;
    pan: number;
    attack?: number;
  }) {
    const ctx = this.ctx!;
    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = opts.hz;
    band.Q.value = opts.q;
    const gain = ctx.createGain();
    const at = ctx.currentTime + opts.at;
    const up = opts.attack ?? 0.004;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(opts.level, at + up);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + opts.length);
    source.connect(band).connect(gain).connect(this.pans[opts.pan]);
    source.start(at, Math.random() * 0.5, opts.length + 0.05);
    source.onended = () => gain.disconnect();
  }

  /** One push of the skate: an edge biting, and the plate answering. */
  stroke(ice: number, left: boolean, snow: number) {
    if (!this.awake) return;
    const pan = left ? 1 : 2;
    this.burst({
      at: 0,
      hz: 3100 - 1700 * snow,
      q: 1.1,
      level: 0.055 + 0.05 * snow,
      length: 0.2 + 0.1 * snow,
      pan,
      attack: 0.07,
    });
    if (snow > 0.6) return;
    const hz = toneFor(ice);
    for (let i = 0; i < 3; i++) this.ping(hz, 0.07 / (i + 1), 0.5, (pan + i) % 4, i * 0.035 + Math.random() * 0.02);
  }

  /** The held edge of a hard stop. */
  scrape(speed: number) {
    if (this.awake)
      this.burst({ at: 0, hz: 1900, q: 0.8, level: 0.02 + 0.012 * speed, length: 0.16, pan: 1, attack: 0.03 });
  }

  /**
   * A crack or a knock heard from `r` metres off through ice `ice` cm thick.
   * The pitches are laid out in the order the plate delivers them.
   */
  crack(r: number, ice: number, level: number, pan: number, delay = 0) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const path = arrivals(r, Math.max(ice, 1), 9000, r > 120 ? 90 : 160);
    if (path.length < 3) return;
    const hz = toneFor(ice);
    const first = path[0].t;
    const fall = path[path.length - 1].t - first;
    const ring = Math.min(0.35 + r / 260, 1.5);
    const rate = ctx.sampleRate;
    const buffer = ctx.createBuffer(1, Math.ceil((fall + ring + 0.1) * rate), rate);
    const data = buffer.getChannelData(0);
    let phase = 0;
    let bell = 0;
    let i = 0;
    for (let n = 0; n < data.length; n++) {
      const t = n / rate;
      while (i < path.length - 2 && path[i + 1].t - first < t) i++;
      const a = path[i];
      const b = path[i + 1];
      const u = Math.min(Math.max((t - (a.t - first)) / (b.t - a.t), 0), 1);
      const f = a.f * (b.f / a.f) ** u;
      phase += (2 * Math.PI * f) / rate;
      bell += (2 * Math.PI * hz) / rate;
      // Distance takes the top off; the sweep swells as it nears the singing note and then sinks.
      const air = Math.exp((-f / 9000) * (0.4 + r / 130));
      const near = Math.exp(-((Math.log2(f / hz) / 2.2) ** 2));
      const sweep =
        t < fall ? Math.sin(phase) * air * (0.25 + 0.75 * near) * Math.min(t * 900, 1) * (1 - t / fall) ** 0.35 : 0;
      const sung = Math.sin(bell) * 0.5 * Math.exp((-t / ring) * 5) * Math.min(t / Math.max(fall * 0.3, 0.004), 1);
      data[n] = sweep + sung;
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const gain = ctx.createGain();
    gain.gain.value = level;
    const side = ctx.createStereoPanner();
    side.pan.value = Math.min(Math.max(pan, -1), 1);
    source.connect(gain).connect(side);
    side.connect(this.muffle);
    side.connect(this.room);
    source.start(ctx.currentTime + 0.01 + delay);
    source.onended = () => side.disconnect();
  }

  /** The whole sheet giving a jolt: a crack with the weight of the lake under it. */
  boom(r: number, ice: number, pan: number) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    this.crack(r, ice, 0.34, pan);
    const at = ctx.currentTime + 0.02;
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(86, at);
    osc.frequency.exponentialRampToValueAtTime(38, at + 0.9);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(0.3, at + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 1.6);
    osc.connect(gain);
    gain.connect(this.muffle);
    gain.connect(this.room);
    osc.start(at);
    osc.stop(at + 1.7);
    osc.onended = () => gain.disconnect();
  }

  /** Small cracks at your feet. */
  tick(ice: number, level: number) {
    if (!this.awake) return;
    const pan = Math.floor(Math.random() * 4);
    this.burst({ at: 0, hz: 5200, q: 2, level: level * 0.5, length: 0.03, pan, attack: 0.001 });
    this.ping(toneFor(ice), level, 0.28, pan);
  }

  splash() {
    if (!this.awake) return;
    this.burst({ at: 0, hz: 320, q: 0.5, level: 0.9, length: 0.7, pan: 1, attack: 0.01 });
    this.burst({ at: 0.06, hz: 900, q: 0.6, level: 0.4, length: 0.5, pan: 2, attack: 0.02 });
    for (let i = 0; i < 16; i++) this.bubble(0.35 + i * 0.09 + Math.random() * 0.12);
  }

  /** A stone going into open water. */
  plop(delay: number) {
    if (!this.awake) return;
    this.burst({ at: delay, hz: 620, q: 1.2, level: 0.22, length: 0.16, pan: 2 });
    this.bubble(delay + 0.05, 0.16);
  }

  private bubble(delay: number, level = 0.1) {
    const ctx = this.ctx!;
    const at = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const f = 190 + Math.random() * 260;
    osc.frequency.setValueAtTime(f, at);
    osc.frequency.exponentialRampToValueAtTime(f * 1.9, at + 0.07);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(level, at + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.1);
    osc.connect(gain).connect(this.pans[Math.floor(Math.random() * 4)]);
    osc.start(at);
    osc.stop(at + 0.12);
    osc.onended = () => gain.disconnect();
  }

  /** Ice claws going in. */
  claw() {
    if (!this.awake) return;
    this.burst({ at: 0, hz: 2600, q: 1.5, level: 0.28, length: 0.07, pan: 2, attack: 0.001 });
    this.burst({ at: 0.09, hz: 1300, q: 0.8, level: 0.1, length: 0.28, pan: 1, attack: 0.06 });
    this.ping(toneFor(5), 0.1, 0.4, 1);
  }

  /** An eagle owl in the wood. */
  owl(pan: number) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const side = ctx.createStereoPanner();
    side.pan.value = pan;
    side.connect(this.room);
    for (const [delay, length, level] of [
      [0, 0.42, 0.06],
      [0.56, 0.3, 0.026],
    ]) {
      const at = ctx.currentTime + 0.05 + delay;
      const osc = ctx.createOscillator();
      osc.frequency.setValueAtTime(262, at);
      osc.frequency.linearRampToValueAtTime(284, at + length * 0.35);
      osc.frequency.linearRampToValueAtTime(248, at + length);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(level, at + 0.07);
      gain.gain.setValueAtTime(level, at + length * 0.6);
      gain.gain.linearRampToValueAtTime(0, at + length);
      osc.connect(gain).connect(side);
      osc.start(at);
      osc.stop(at + length + 0.02);
    }
    setTimeout(() => side.disconnect(), 6000);
  }

  /** A crossing sung back: pitch follows the ice along the way. Returns a stop function. */
  playback(ice: number[], seconds: number): () => void {
    const ctx = this.ctx;
    if (!ctx || ice.length < 2) return () => {};
    void ctx.resume();
    const at = ctx.currentTime + 0.08;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(0.13, at + 0.25);
    gain.gain.setValueAtTime(0.13, at + seconds - 0.5);
    gain.gain.linearRampToValueAtTime(0, at + seconds);
    gain.connect(this.muffle);
    gain.connect(this.room);
    const curve = (k: number) => Float32Array.from(ice, (cm) => toneFor(cm) * k);
    const oscs = [1, 1.0045, 2.003].map((k, i) => {
      const osc = ctx.createOscillator();
      const own = ctx.createGain();
      own.gain.value = [0.55, 0.45, 0.12][i];
      osc.frequency.setValueCurveAtTime(curve(k), at, seconds);
      osc.connect(own).connect(gain);
      osc.start(at);
      osc.stop(at + seconds + 0.05);
      return osc;
    });
    oscs[0].onended = () => gain.disconnect();
    return () => {
      gain.gain.cancelScheduledValues(ctx.currentTime);
      gain.gain.setTargetAtTime(0, ctx.currentTime, 0.06);
      for (const osc of oscs) osc.stop(ctx.currentTime + 0.4);
    };
  }

  /** One note, for the explainer. */
  note(ice: number) {
    if (!this.awake) return;
    const hz = toneFor(ice);
    this.ping(hz, 0.16, 0.9, 1);
    this.ping(hz * 1.003, 0.12, 1.1, 2, 0.02);
  }
}
