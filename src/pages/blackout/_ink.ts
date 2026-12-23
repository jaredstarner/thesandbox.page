// Felt-tip ink and pencil, drawn on a canvas over each story. The ink is a
// chisel-tip marker run along a line of type: slanted ends, edges that waver a
// little, a pool where the nib landed, dry streaks along the stroke, and a
// thinner tail where it lifted. Two passes go darker, and the print shows
// through only faintly, where a streak ran dry.

export interface Rect {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/** Small seeded generator, so a stroke looks the same every time it is drawn. */
export function rng(seed: number) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const mix = (a: number, b: number) => (Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ (b * 0xc2b2ae35)) >>> 0;

/** Smooth 1D noise from a few seeded sines. */
function wave(r: () => number) {
  const f = [r() * 0.09 + 0.03, r() * 0.25 + 0.12, r() * 0.6 + 0.4];
  const p = [r() * 6.28, r() * 6.28, r() * 6.28];
  return (x: number) =>
    0.55 * Math.sin(x * f[0] + p[0]) + 0.3 * Math.sin(x * f[1] + p[1]) + 0.15 * Math.sin(x * f[2] + p[2]);
}

const INK = [22, 21, 27];

/**
 * One pass of the marker over a run of type. dir is the way the hand moved;
 * upto (0 to 1) draws only the part laid down so far.
 */
export function drawBar(
  target: CanvasRenderingContext2D,
  run: Rect,
  seed: number,
  dir: 1 | -1,
  scale: number,
  upto = 1,
) {
  // Type taller than the nib takes several overlapping passes, back and forth.
  const tall = run.y1 - run.y0;
  if (tall > 34) {
    const n = Math.ceil(tall / 24);
    const ph = tall / n;
    for (let i = 0; i < n; i++) {
      const sub = { x0: run.x0, x1: run.x1, y0: run.y0 + i * ph, y1: run.y0 + (i + 1) * ph };
      onePass(target, sub, mix(seed, i + 1), (i % 2 ? -dir : dir) as 1 | -1, scale, upto);
    }
    return;
  }
  onePass(target, run, seed, dir, scale, upto);
}

function onePass(target: CanvasRenderingContext2D, run: Rect, seed: number, dir: 1 | -1, scale: number, upto: number) {
  // Paint in a scratch canvas, where pale streaks can thin this pass's ink
  // without thinning the ink already under it, then lay the pass down.
  const h0 = run.y1 - run.y0;
  const m = Math.max(8, h0 * 0.6);
  const bx = Math.floor(run.x0 - m - h0 * 0.5);
  const by = Math.floor(run.y0 - m);
  const bw = Math.ceil(run.x1 - run.x0 + 2 * m + h0);
  const bh = Math.ceil(h0 + 2 * m);
  const sw = Math.ceil(bw * scale);
  const sh = Math.ceil(bh * scale);
  if (scratch.width < sw) scratch.width = sw;
  if (scratch.height < sh) scratch.height = sh;
  const ctx = sctx();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, sw, sh);
  ctx.globalCompositeOperation = 'source-over';
  ctx.setTransform(scale, 0, 0, scale, -bx * scale, -by * scale);
  paintBar(ctx, run, seed, dir, upto);
  target.drawImage(scratch, 0, 0, sw, sh, bx, by, sw / scale, sh / scale);
}

const scratch = document.createElement('canvas');
let scratchCtx: CanvasRenderingContext2D | null = null;
const sctx = () => {
  scratchCtx ??= scratch.getContext('2d');
  if (!scratchCtx) throw new Error('no 2d canvas');
  return scratchCtx;
};

function paintBar(ctx: CanvasRenderingContext2D, run: Rect, seed: number, dir: 1 | -1, upto: number) {
  const r = rng(seed);
  const h = run.y1 - run.y0;
  // A little taller than the type, so ascenders and descenders go under too.
  const top = run.y0 - h * 0.13;
  const bot = run.y1 + h * 0.09;
  const pad = Math.max(2.5, h * 0.14);
  let a = run.x0 - pad * (0.7 + r() * 0.6);
  let b = run.x1 + pad * (0.7 + r() * 0.6);
  const full = upto >= 1;
  if (!full) {
    const len = (b - a) * Math.max(0, upto);
    if (dir > 0) b = a + len;
    else a = b - len;
  }
  if (b - a < 1) return;
  const k = h * (0.16 + r() * 0.08);
  const amp = Math.max(0.45, h * 0.035);
  const tilt = (r() - 0.5) * h * 0.07;
  const wt = wave(r);
  const wb = wave(r);
  const span = Math.max(1, run.x1 - run.x0 + 2 * pad);
  const yAt = (x: number) => tilt * ((x - run.x0) / span - 0.5);

  ctx.save();
  ctx.beginPath();
  const step = 9;
  ctx.moveTo(a + k, top + yAt(a) + wt(a) * amp);
  for (let x = a + k + step; x < b + k; x += step) ctx.lineTo(x, top + yAt(x) + wt(x) * amp);
  ctx.lineTo(b + k, top + yAt(b) + wt(b) * amp);
  // Right end: the chisel edge, slightly bowed.
  ctx.quadraticCurveTo(b + k * 0.15 + amp, (top + bot) / 2 + yAt(b), b - k, bot + yAt(b) + wb(b) * amp);
  for (let x = b - k - step; x > a - k; x -= step) ctx.lineTo(x, bot + yAt(x) + wb(x) * amp);
  ctx.lineTo(a - k, bot + yAt(a) + wb(a) * amp);
  ctx.quadraticCurveTo(a - k * 0.15 - amp, (top + bot) / 2 + yAt(a), a + k, top + yAt(a) + wt(a) * amp);
  ctx.closePath();

  const alpha = 0.975 + r() * 0.02;
  ctx.fillStyle = `rgba(${INK[0]},${INK[1]},${INK[2]},${alpha})`;
  ctx.fill();
  ctx.clip();

  // Where the nib landed, the ink pooled.
  const sx = dir > 0 ? a + h * 0.25 : b - h * 0.25;
  const pool = ctx.createRadialGradient(sx, (top + bot) / 2, 0, sx, (top + bot) / 2, h * 0.9);
  pool.addColorStop(0, 'rgba(6,6,10,0.42)');
  pool.addColorStop(1, 'rgba(6,6,10,0)');
  ctx.fillStyle = pool;
  ctx.fillRect(sx - h, top - h, h * 2, h * 3);

  // Dry streaks along the stroke: some paler, a few darker.
  const n = 3 + Math.floor(h / 6);
  for (let s = 0; s < n; s++) {
    const y = top + (bot - top) * (0.08 + r() * 0.84);
    const pale = r() < 0.62;
    ctx.globalCompositeOperation = pale ? 'destination-out' : 'source-over';
    ctx.lineWidth = 0.5 + r() * (h > 30 ? 2.2 : 1.1);
    const g = ctx.createLinearGradient(a, 0, b, 0);
    const base = pale ? 0.03 + r() * 0.05 : 0.1 + r() * 0.14;
    const c = pale ? '0,0,0' : '6,6,10';
    const stops = 4;
    for (let q = 0; q <= stops; q++) g.addColorStop(q / stops, `rgba(${c},${(base * (0.3 + r() * 0.9)).toFixed(3)})`);
    ctx.strokeStyle = g;
    ctx.beginPath();
    const drift = (r() - 0.5) * 1.6;
    ctx.moveTo(a - k, y + yAt(a));
    ctx.quadraticCurveTo((a + b) / 2, y + drift + yAt((a + b) / 2), b + k, y + yAt(b));
    ctx.stroke();
  }

  // The tail thins where the nib lifted off.
  if (full) {
    ctx.globalCompositeOperation = 'destination-out';
    const len = Math.min((b - a) * 0.4, h * 1.1);
    const ex = dir > 0 ? b + k : a - k;
    const sx2 = dir > 0 ? ex - len : ex + len;
    const tail = ctx.createLinearGradient(sx2, 0, ex, 0);
    tail.addColorStop(0, 'rgba(0,0,0,0)');
    tail.addColorStop(1, `rgba(0,0,0,${(0.16 + r() * 0.14).toFixed(3)})`);
    ctx.fillStyle = tail;
    ctx.fillRect(Math.min(sx2, ex), top - h, len, h * 3);
  }
  ctx.restore();
}

/** A pencil loop drawn round a word or phrase, overshooting where it closes. */
export function drawLoop(ctx: CanvasRenderingContext2D, run: Rect, seed: number) {
  const r = rng(seed);
  const h = run.y1 - run.y0;
  const cx = (run.x0 + run.x1) / 2 + (r() - 0.5) * 2;
  const cy = (run.y0 + run.y1) / 2 + (r() - 0.5) * 1.5;
  const rx = (run.x1 - run.x0) / 2 + Math.max(6, h * 0.42);
  const ry = h / 2 + Math.max(3.5, h * 0.2);
  const t0 = r() * Math.PI * 2;
  const sweep = Math.PI * 2 + 0.35 + r() * 0.45;
  const lean = (r() - 0.5) * 0.08;
  const wob = wave(r);
  const pts: [number, number, number][] = [];
  const steps = Math.ceil(sweep / 0.04);
  for (let s = 0; s <= steps; s++) {
    const t = (s / steps) * sweep;
    const th = t0 + t;
    const grow = 1 + 0.07 * (t / sweep) + 0.025 * wob(t * 30);
    const x = Math.cos(th) * rx * grow;
    const y = Math.sin(th) * ry * grow;
    pts.push([cx + x - y * lean, cy + y + x * lean, s / steps]);
  }
  ctx.save();
  ctx.lineCap = 'round';
  for (let pass = 0; pass < 2; pass++) {
    const off = pass * 0.45;
    for (let s = 1; s < pts.length; s++) {
      const [x0, y0] = pts[s - 1];
      const [x1, y1, f] = pts[s];
      // Pressure: light at the start and the lift, firm in between.
      const press = Math.sin(Math.PI * Math.min(1, f * 1.15)) * 0.8 + 0.25;
      ctx.lineWidth = (pass ? 0.7 : 1.25) * (0.75 + press * 0.55);
      ctx.strokeStyle = `rgba(62,62,70,${((pass ? 0.28 : 0.72) * (0.55 + press * 0.45)).toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(x0 + off, y0 + off * 0.6);
      ctx.lineTo(x1 + off, y1 + off * 0.6);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** A story's ink: a committed layer, and the visible canvas that adds what is being drawn now. */
export class Layer {
  readonly canvas: HTMLCanvasElement;
  readonly base: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  readonly bctx: CanvasRenderingContext2D;
  scale = 1;
  w = 0;
  h = 0;

  constructor(host: HTMLElement) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'ink';
    this.canvas.setAttribute('aria-hidden', 'true');
    host.append(this.canvas);
    this.base = document.createElement('canvas');
    const c = this.canvas.getContext('2d');
    const b = this.base.getContext('2d');
    if (!c || !b) throw new Error('no 2d canvas');
    this.ctx = c;
    this.bctx = b;
  }

  resize(w: number, h: number) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    // Keep the backing store within what any GPU will take.
    this.scale = Math.min(dpr, 8000 / Math.max(1, h), 8000 / Math.max(1, w));
    this.w = w;
    this.h = h;
    for (const c of [this.canvas, this.base]) {
      c.width = Math.max(1, Math.round(w * this.scale));
      c.height = Math.max(1, Math.round(h * this.scale));
    }
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
  }

  /** Start drawing committed marks. */
  beginBase() {
    this.bctx.setTransform(1, 0, 0, 1, 0, 0);
    this.bctx.clearRect(0, 0, this.base.width, this.base.height);
    this.bctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    return this.bctx;
  }

  /** Copy the committed layer up, ready for live marks on top. */
  present() {
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.ctx.drawImage(this.base, 0, 0);
    this.ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    return this.ctx;
  }
}
