// The dog's ear on /come-bye/: listen to the microphone, follow the pitch of a whistle, cut it into notes,
// and tell the shapes apart. A rising note is come bye, a falling one away to me, a long level note lie
// down, a run of short pips walk up, two level notes steady, a rise then a pip come in here, and a rise
// and fall that'll do. Only the shape matters, so any whistle in any key will do. Nothing is recorded
// and nothing leaves the page.

import type { Command } from './_dog';

interface Note {
  t0: number;
  t1: number;
  /** Pitch track in semitones (relative to A4) and the time of each sample. */
  p: number[];
}

const LOW = 650;
const HIGH = 4600;

export function classify(notes: Note[]): Command | null {
  const use = notes.filter((n) => n.t1 - n.t0 >= 0.045 && n.p.length >= 2);
  if (!use.length) return null;
  const feat = use.map((n) => {
    const k = Math.max(1, Math.floor(n.p.length / 5));
    const head = median(n.p.slice(0, k));
    const tail = median(n.p.slice(-k));
    const peak = Math.max(...n.p);
    return { dur: n.t1 - n.t0, rise: tail - head, arch: peak - Math.max(head, tail) };
  });
  if (feat.length === 1) {
    const f = feat[0];
    if (f.dur < 0.12) return null;
    if (f.arch > 2.5 && f.dur > 0.28) return 'thatlldo';
    if (f.rise > 2.5) return 'comebye';
    if (f.rise < -2.5) return 'away';
    if (f.dur >= 0.32) return 'liedown';
    return null;
  }
  if (feat.length >= 3 && feat.every((f) => f.dur < 0.26)) return 'walkup';
  if (feat.length === 2) {
    const [a, b] = feat;
    if (a.rise > 2.5 && b.dur < 0.22) return 'shed';
    if (a.dur >= 0.17 && b.dur >= 0.17 && Math.abs(a.rise) < 2.5 && Math.abs(b.rise) < 2.5) return 'steady';
    if (a.dur < 0.22 && b.dur < 0.22) return 'walkup';
  }
  return null;
}

function median(a: number[]): number {
  const s = a.slice().sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
}

export class Ear {
  on = false;
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private src: AudioNode | null = null;
  private analyser: AnalyserNode | null = null;
  private buf: Float32Array<ArrayBuffer> = new Float32Array(0);
  private timer = 0;
  private notes: Note[] = [];
  private cur: Note | null = null;
  private voicedRun = 0;
  private silentRun = 0;
  private lastEnd = 0;
  private trace: (number | null)[] = [];
  private g: CanvasRenderingContext2D | null;
  private heard: { cmd: Command | null; at: number } = { cmd: null, at: 0 };
  /** The page's own whistle is sounding until this context time; ignore what the mic hears then. */
  busyUntil: () => number = () => 0;

  constructor(
    private canvas: HTMLCanvasElement,
    private onCommand: (cmd: Command) => void,
  ) {
    this.g = canvas.getContext('2d');
  }

  async start(ctx: AudioContext | null): Promise<boolean> {
    if (!ctx || !navigator.mediaDevices?.getUserMedia) return false;
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false },
      });
    } catch {
      return false;
    }
    this.listenTo(ctx, ctx.createMediaStreamSource(this.stream));
    return true;
  }

  /** Listen to any node: the microphone, or (for testing) the page's own whistle. */
  listenTo(ctx: AudioContext, node: AudioNode): void {
    this.stopListening();
    this.ctx = ctx;
    this.src = node;
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0;
    node.connect(this.analyser);
    this.buf = new Float32Array(this.analyser.frequencyBinCount);
    this.on = true;
    this.timer = window.setInterval(() => this.poll(), 16);
  }

  /** A node the page can play into for a loopback test. */
  input(): AudioNode | null {
    return this.analyser;
  }

  private stopListening(): void {
    window.clearInterval(this.timer);
    try {
      this.src?.disconnect(this.analyser!);
    } catch {
      /* already gone */
    }
    this.analyser = null;
    this.src = null;
  }

  stop(): void {
    this.stopListening();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.on = false;
    this.notes = [];
    this.cur = null;
    this.trace = [];
    this.draw();
  }

  private poll(): void {
    const an = this.analyser;
    const ctx = this.ctx;
    if (!an || !ctx) return;
    const now = ctx.currentTime;
    an.getFloatFrequencyData(this.buf);
    const binHz = ctx.sampleRate / an.fftSize;
    const lo = Math.floor(LOW / binHz);
    const hi = Math.min(this.buf.length - 2, Math.ceil(HIGH / binHz));
    let best = lo;
    for (let i = lo; i <= hi; i++) if (this.buf[i] > this.buf[best]) best = i;
    const peak = this.buf[best];
    // How far the peak stands above its surroundings: a whistle is one clean line.
    let side = 0;
    let sn = 0;
    for (let k = 8; k <= 24; k++) {
      if (best - k >= lo) {
        side += this.buf[best - k];
        sn++;
      }
      if (best + k <= hi) {
        side += this.buf[best + k];
        sn++;
      }
    }
    side /= sn || 1;
    const busy = now < this.busyUntil();
    const voiced = !busy && peak > -72 && peak - side > 24;
    let pitch: number | null = null;
    if (voiced) {
      const a = this.buf[best - 1];
      const b = this.buf[best];
      const c = this.buf[best + 1];
      const d = a - 2 * b + c;
      const off = d !== 0 ? (0.5 * (a - c)) / d : 0;
      const f = (best + off) * binHz;
      pitch = 12 * Math.log2(f / 440);
    }
    this.trace.push(pitch);
    if (this.trace.length > 90) this.trace.shift();

    if (pitch !== null) {
      this.voicedRun++;
      this.silentRun = 0;
      if (!this.cur && this.voicedRun >= 2) this.cur = { t0: now - 0.016, t1: now, p: [] };
      if (this.cur) {
        this.cur.p.push(pitch);
        this.cur.t1 = now;
      }
    } else {
      this.voicedRun = 0;
      this.silentRun++;
      if (this.cur && this.silentRun >= 3) {
        this.notes.push(this.cur);
        this.lastEnd = this.cur.t1;
        this.cur = null;
      }
    }
    if (!this.cur && this.notes.length && now - this.lastEnd > 0.3) {
      const cmd = classify(this.notes);
      this.notes = [];
      this.heard = { cmd, at: now };
      if (cmd) this.onCommand(cmd);
    }
    this.draw();
  }

  private draw(): void {
    const g = this.g;
    if (!g) return;
    const w = this.canvas.width;
    const h = this.canvas.height;
    g.clearRect(0, 0, w, h);
    g.strokeStyle = 'rgba(242, 234, 214, 0.25)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(0, h - 0.5);
    g.lineTo(w, h - 0.5);
    g.stroke();
    g.strokeStyle = '#f2b44a';
    g.lineWidth = 2.5;
    g.lineCap = 'round';
    g.beginPath();
    let pen = false;
    const n = this.trace.length;
    for (let i = 0; i < n; i++) {
      const p = this.trace[i];
      const x = w - (n - 1 - i) * (w / 90);
      if (p === null) {
        pen = false;
        continue;
      }
      // Two octaves of headroom, centred on a typical whistle.
      const y = h - ((p - 6) / 30) * h;
      if (!pen) g.moveTo(x, Math.max(2, Math.min(h - 2, y)));
      else g.lineTo(x, Math.max(2, Math.min(h - 2, y)));
      pen = true;
    }
    g.stroke();
    if (this.ctx && this.heard.at && this.ctx.currentTime - this.heard.at < 1.2 && !this.heard.cmd) {
      g.fillStyle = 'rgba(242, 234, 214, 0.8)';
      g.font = '600 20px Georgia, serif';
      g.textAlign = 'left';
      g.fillText('?', 4, h - 9);
    }
  }
}
