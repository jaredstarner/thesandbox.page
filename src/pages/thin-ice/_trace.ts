// The song written down as it is sung: pitch against distance. Left of the mark is
// ice already crossed; right of it, what the last stones said about the ice ahead.

const LOW = 240;
const HIGH = 1500;
const BEHIND = 110;
const AHEAD = 95;

interface Mark {
  at: number;
  /** 0 for open water. */
  hz: number;
  shows: number;
}

export class Trace {
  private line: { at: number; hz: number }[] = [];
  private marks: Mark[] = [];
  private ctx: CanvasRenderingContext2D;

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
  }

  clear() {
    this.line = [];
    this.marks = [];
  }

  /** The skater was moved; what was ahead no longer is. */
  jump(at: number) {
    this.marks = this.marks.filter((m) => m.at < at);
    this.line.push({ at, hz: 0 });
  }

  mark(at: number, hz: number, shows: number) {
    this.marks.push({ at, hz, shows });
  }

  draw(at: number, hz: number, clock: number, speed: number) {
    const { canvas, ctx } = this;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(w * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const last = this.line[this.line.length - 1];
    if (!last || at - last.at > 0.8) this.line.push({ at, hz });
    while (this.line.length && this.line[0].at < at - BEHIND) this.line.shift();
    this.marks = this.marks.filter((m) => m.at > at - BEHIND);

    const now = (w * BEHIND) / (BEHIND + AHEAD);
    const x = (d: number) => now + ((d - at) * w) / (BEHIND + AHEAD);
    const y = (f: number) => {
      const t = Math.log(Math.min(Math.max(f, LOW), HIGH) / LOW) / Math.log(HIGH / LOW);
      return h - 7 - t * (h - 14);
    };
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgb(233 238 240 / 0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(now, 2);
    ctx.lineTo(now, h - 2);
    ctx.stroke();

    const fade = ctx.createLinearGradient(0, 0, now, 0);
    fade.addColorStop(0, 'rgb(200 226 234 / 0)');
    fade.addColorStop(0.5, 'rgb(200 226 234 / 0.55)');
    fade.addColorStop(1, 'rgb(240 248 250 / 1)');
    ctx.strokeStyle = fade;
    ctx.lineWidth = 2;
    ctx.beginPath();
    let pen = false;
    for (const p of this.line) {
      if (!p.hz) {
        pen = false;
        continue;
      }
      if (pen) ctx.lineTo(x(p.at), y(p.hz));
      else ctx.moveTo(x(p.at), y(p.hz));
      pen = true;
    }
    if (pen) ctx.lineTo(now, y(hz));
    ctx.stroke();

    for (const m of this.marks) {
      const age = clock - m.shows;
      if (age < 0) continue;
      const px = x(m.at);
      const pop = 1 + 2.4 * Math.exp(-age * 7);
      ctx.globalAlpha = m.at < at ? 0.35 : 1;
      if (m.hz) {
        ctx.fillStyle = '#f0b36a';
        ctx.beginPath();
        ctx.arc(px, y(m.hz), 2.6 * pop, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Open water: the stone went in.
        ctx.strokeStyle = '#f0b36a';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(px - 4, 5);
        ctx.lineTo(px + 4, 13);
        ctx.moveTo(px + 4, 5);
        ctx.lineTo(px - 4, 13);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(now, y(hz), speed > 0.4 ? 4 : 3, 0, Math.PI * 2);
    ctx.fill();
  }
}
