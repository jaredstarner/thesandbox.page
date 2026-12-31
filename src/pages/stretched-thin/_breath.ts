// Blowing into a microphone sounds like wind on it: loud, broadband, and heavy in the low end, where speech
// and music keep most of their energy in the middle. This listens for that and turns it into how hard you
// are blowing, 0 to 1. The microphone is only analysed here, on this page; nothing is recorded or sent.

export class Breath {
  private analyser: AnalyserNode | null = null;
  private stream: MediaStream | null = null;
  private source: AudioNode | null = null;
  private time = new Float32Array(1024);
  private freq = new Float32Array(512);
  private floor = 0.004;
  level = 0;

  /** Listen to the microphone. Resolves false if the visitor or the browser says no. */
  async start(ctx: AudioContext): Promise<boolean> {
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
    } catch {
      return false;
    }
    this.listen(ctx, ctx.createMediaStreamSource(this.stream));
    return true;
  }

  /** Listen to any node: the microphone, or a test signal. */
  listen(ctx: AudioContext, node: AudioNode): void {
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.analyser.smoothingTimeConstant = 0;
    node.connect(this.analyser);
    this.source = node;
  }

  stop(): void {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.source?.disconnect();
    this.stream = null;
    this.source = null;
    this.analyser = null;
    this.level = 0;
  }

  get active(): boolean {
    return !!this.analyser;
  }

  /** Read the latest block; call once a frame. */
  update(dt: number): number {
    const a = this.analyser;
    if (!a) return 0;
    a.getFloatTimeDomainData(this.time);
    let s = 0;
    for (let i = 0; i < this.time.length; i++) s += this.time[i] * this.time[i];
    const rms = Math.sqrt(s / this.time.length);
    a.getFloatFrequencyData(this.freq);
    const binHz = a.context.sampleRate / a.fftSize;
    let low = 0;
    let all = 0;
    for (let i = 1; i < this.freq.length; i++) {
      const p = Math.pow(10, this.freq[i] / 10);
      all += p;
      if (i * binHz < 500) low += p;
    }
    const lowShare = all > 0 ? low / all : 0;
    // A slow-following noise floor, so a noisy room doesn't count as blowing.
    if (rms < this.floor * 3) this.floor += (rms - this.floor) * Math.min(1, dt * 0.5);
    const over = (rms - this.floor * 2.5) / 0.12;
    const target = lowShare > 0.4 ? Math.max(0, Math.min(1, over)) : 0;
    this.level += (target - this.level) * Math.min(1, dt * (target > this.level ? 14 : 5));
    return this.level;
  }
}
