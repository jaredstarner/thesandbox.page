// Fire sounds from short grains only: the strike and flare of a match,
// crackles and pops whose density follows how much paper is alight, and
// breath while you blow. Nothing plays while nothing burns.

export class Sound {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private enabled = true;
  private noise: AudioBuffer | null = null;
  private grains: AudioBuffer[] = [];
  private acc = 0;
  private breath: { src: AudioBufferSourceNode; gain: GainNode } | null = null;

  setEnabled(on: boolean) {
    this.enabled = on;
    if (this.ctx && this.out) this.out.gain.setTargetAtTime(on ? 0.7 : 0, this.ctx.currentTime, 0.05);
    if (!on) this.blow(0);
  }

  unlock() {
    if (!this.enabled) return;
    if (!this.ctx) {
      const AC =
        window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -18;
      comp.ratio.value = 4;
      const out = ctx.createGain();
      out.gain.value = 0.7;
      out.connect(comp).connect(ctx.destination);
      this.ctx = ctx;
      this.out = out;
      this.build();
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  suspend() {
    if (this.ctx && this.ctx.state === 'running') void this.ctx.suspend();
  }

  resume() {
    if (this.ctx && this.ctx.state === 'suspended' && this.enabled) void this.ctx.resume();
  }

  private build() {
    const ctx = this.ctx;
    if (!ctx) return;
    const sr = ctx.sampleRate;
    const noise = ctx.createBuffer(1, sr * 2, sr);
    const nd = noise.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    this.noise = noise;
    // Crackle grains: one to four sharp ticks inside a few milliseconds,
    // each a burst of noise with a fast exponential tail.
    for (let g = 0; g < 14; g++) {
      const len = Math.round(sr * (0.012 + Math.random() * 0.03));
      const buf = ctx.createBuffer(1, len, sr);
      const d = buf.getChannelData(0);
      const ticks = 1 + Math.floor(Math.random() * 4);
      for (let t = 0; t < ticks; t++) {
        const at = Math.floor(Math.random() * len * 0.5);
        const tau = sr * (0.0006 + Math.random() * (g < 4 ? 0.006 : 0.0022));
        const amp = (t === 0 ? 1 : 0.35 + Math.random() * 0.5) * (Math.random() < 0.5 ? -1 : 1);
        for (let i = at; i < len; i++) d[i] += amp * Math.exp(-(i - at) / tau) * (Math.random() * 2 - 1);
      }
      // Fade the tail so no grain ends on a click of its own.
      const fade = Math.min(len, Math.round(sr * 0.003));
      for (let i = 0; i < fade; i++) d[len - 1 - i] *= i / fade;
      this.grains.push(buf);
    }
  }

  private burst(opts: {
    at: number;
    dur: number;
    type: BiquadFilterType;
    freq: number;
    freqEnd?: number;
    q: number;
    gain: number;
    attack: number;
  }) {
    const ctx = this.ctx;
    if (!ctx || !this.out || !this.noise) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = opts.type;
    filter.frequency.setValueAtTime(opts.freq, opts.at);
    if (opts.freqEnd) filter.frequency.exponentialRampToValueAtTime(opts.freqEnd, opts.at + opts.dur);
    filter.Q.value = opts.q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, opts.at);
    g.gain.linearRampToValueAtTime(opts.gain, opts.at + opts.attack);
    g.gain.exponentialRampToValueAtTime(0.0001, opts.at + opts.dur);
    src.connect(filter).connect(g).connect(this.out);
    src.start(opts.at, Math.random() * 1.5);
    src.stop(opts.at + opts.dur + 0.05);
  }

  strike() {
    this.unlock();
    const ctx = this.ctx;
    if (!ctx || !this.enabled) return;
    const t = ctx.currentTime + 0.01;
    // The scrape along the box, then the head flaring.
    this.burst({ at: t, dur: 0.11, type: 'bandpass', freq: 3200, freqEnd: 1800, q: 0.8, gain: 0.32, attack: 0.004 });
    this.burst({ at: t + 0.07, dur: 0.06, type: 'highpass', freq: 2500, q: 0.6, gain: 0.25, attack: 0.002 });
    this.burst({ at: t + 0.1, dur: 0.6, type: 'lowpass', freq: 1400, freqEnd: 380, q: 0.4, gain: 0.22, attack: 0.04 });
    for (let i = 0; i < 5; i++) this.crackle(t + 0.12 + Math.random() * 0.35, 0.5);
  }

  matchOut() {
    const ctx = this.ctx;
    if (!ctx || !this.enabled) return;
    const t = ctx.currentTime + 0.005;
    this.burst({ at: t, dur: 0.22, type: 'bandpass', freq: 700, freqEnd: 300, q: 0.7, gain: 0.12, attack: 0.03 });
  }

  private crackle(at: number, level: number) {
    const ctx = this.ctx;
    if (!ctx || !this.out || this.grains.length === 0) return;
    const pop = Math.random() < 0.08;
    const src = ctx.createBufferSource();
    src.buffer = this.grains[Math.floor(Math.random() * this.grains.length)];
    src.playbackRate.value = pop ? 0.45 + Math.random() * 0.3 : 0.7 + Math.random() * 0.9;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = pop ? 500 + Math.random() * 700 : 1400 + Math.random() * 4600;
    filter.Q.value = pop ? 1.6 : 0.7 + Math.random() * 0.9;
    const g = ctx.createGain();
    g.gain.value = level * (pop ? 1.1 : 0.12 + Math.random() * 0.36);
    const pan = ctx.createStereoPanner();
    pan.pan.value = (Math.random() - 0.5) * 0.9;
    src.connect(filter).connect(g).connect(pan).connect(this.out);
    src.start(at);
  }

  /** A burnt piece tearing loose: a soft papery rush, louder for a bigger piece. */
  drop(size: number) {
    const ctx = this.ctx;
    if (!ctx || !this.enabled || ctx.state !== 'running') return;
    const t = ctx.currentTime + 0.01;
    const dur = 0.18 + size * 0.25;
    this.burst({
      at: t,
      dur,
      type: 'bandpass',
      freq: 2200,
      freqEnd: 900,
      q: 0.6,
      gain: 0.05 + size * 0.1,
      attack: 0.02,
    });
    for (let i = 0; i < 2 + size * 6; i++) this.crackle(t + Math.random() * 0.2, 0.8);
  }

  /** Called every frame with the flaming and smouldering share of the sheet. */
  fire(burning: number, smoulder: number, dt: number) {
    const ctx = this.ctx;
    if (!ctx || !this.enabled || ctx.state !== 'running') return;
    if (burning <= 0 && smoulder <= 0) {
      this.acc = 0;
      return;
    }
    const rate = Math.min(90, 1100 * burning + 60 * smoulder);
    const level = Math.min(1, 0.45 + 30 * burning);
    this.acc += rate * dt;
    const now = ctx.currentTime;
    while (this.acc >= 1) {
      this.acc -= 1;
      this.crackle(now + 0.02 + Math.random() * Math.max(dt, 0.016), level);
    }
  }

  blow(strength: number) {
    const ctx = this.ctx;
    if (!ctx || !this.out || !this.noise) return;
    if (strength <= 0.01 || !this.enabled) {
      if (this.breath) {
        const b = this.breath;
        b.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.06);
        b.src.stop(ctx.currentTime + 0.4);
        this.breath = null;
      }
      return;
    }
    if (!this.breath) {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 650;
      bp.Q.value = 0.5;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1800;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(bp).connect(lp).connect(gain).connect(this.out);
      src.start();
      this.breath = { src, gain };
    }
    this.breath.gain.gain.setTargetAtTime(0.16 * strength, ctx.currentTime, 0.05);
  }
}
