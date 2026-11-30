// The essay's figures. Each draws on a dark plate in CSS pixels.

import {
  LAMBDAS,
  bowAngle,
  decode,
  deviation,
  encode,
  geometricBins,
  intoGamut,
  nWater,
  rainbowImpact,
  sampleProfile,
  sunSpectrum,
  traceRay,
  viewAngle,
  wavelengthColour,
  type Profile,
} from './_optics';
import {
  clamp,
  diameterToSlider,
  fitCanvas,
  fontFamily,
  formatDiameter,
  profileFor,
  rng,
  sliderToDiameter,
  throttleFrame,
} from './_util';

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;
const N_MID = nWater(550);

const INK = '#c6cfd6';
const SOFT = '#7d8a95';
const FAINT = 'rgba(198,207,214,0.12)';
const SUN = '#f4e7c6';

type RGB = [number, number, number];

/** A linear colour to a CSS colour, scaled so its brightest channel is 1. */
function cssLinear(c: RGB, alpha = 1, scale?: number): string {
  const m = scale ?? Math.max(c[0], c[1], c[2], 1e-6);
  return `rgba(${encode(c[0] / m)},${encode(c[1] / m)},${encode(c[2] / m)},${alpha})`;
}

function lamColour(l: number, alpha = 1): string {
  return cssLinear(wavelengthColour(l), alpha);
}

abstract class Figure {
  fig: HTMLElement;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  size: { w: number; h: number; dpr: number };
  sans: string;
  redraw: () => void;

  constructor(fig: HTMLElement, height: (w: number) => number) {
    this.fig = fig;
    const canvas = fig.querySelector('canvas');
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) throw new Error('figure canvas');
    this.canvas = canvas;
    this.ctx = ctx;
    this.sans = fontFamily(fig, '--font-ftd-sans', 'Arial, sans-serif');
    this.redraw = throttleFrame(() => this.paint());
    this.size = { w: 0, h: 0, dpr: 1 };
    this.size = fitCanvas(canvas, height, () => this.paint());
  }

  paint(): void {
    const { w, h, dpr } = this.size;
    if (!w) return;
    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    this.draw(ctx, w, h);
  }

  abstract draw(ctx: CanvasRenderingContext2D, w: number, h: number): void;

  font(px: number, weight = 400): string {
    return `${weight} ${px}px ${this.sans}`;
  }

  label(
    text: string,
    x: number,
    y: number,
    opts: { size?: number; colour?: string; align?: CanvasTextAlign; weight?: number } = {},
  ): void {
    const ctx = this.ctx;
    ctx.font = this.font(opts.size ?? 12, opts.weight ?? 400);
    ctx.fillStyle = opts.colour ?? SOFT;
    ctx.textAlign = opts.align ?? 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y);
  }

  /** Pointer position in CSS pixels. */
  at(e: PointerEvent): [number, number] {
    const r = this.canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  /** Call `fn` on press and drag. */
  onDrag(fn: (x: number, y: number, first: boolean) => void, onHover?: (x: number, y: number) => void): void {
    let down = false;
    this.canvas.addEventListener('pointerdown', (e) => {
      down = true;
      this.canvas.setPointerCapture(e.pointerId);
      const [x, y] = this.at(e);
      fn(x, y, true);
    });
    this.canvas.addEventListener('pointermove', (e) => {
      const [x, y] = this.at(e);
      if (down) fn(x, y, false);
      else onHover?.(x, y);
    });
    const up = () => {
      down = false;
    };
    this.canvas.addEventListener('pointerup', up);
    this.canvas.addEventListener('pointercancel', up);
  }
}

/** Draw a drop of water of radius r at (cx, cy). */
function drawDrop(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
  const g = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.35, r * 0.1, cx, cy, r);
  g.addColorStop(0, 'rgba(150,190,220,0.10)');
  g.addColorStop(0.8, 'rgba(120,165,205,0.14)');
  g.addColorStop(1, 'rgba(140,185,220,0.26)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(190,220,240,0.55)';
  ctx.lineWidth = 1.25;
  ctx.stroke();
}

function arrowHead(ctx: CanvasRenderingContext2D, x: number, y: number, dx: number, dy: number, size: number): void {
  const l = Math.hypot(dx, dy) || 1;
  const ux = dx / l;
  const uy = dy / l;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x - ux * size - uy * size * 0.45, y - uy * size + ux * size * 0.45);
  ctx.lineTo(x - ux * size + uy * size * 0.45, y - uy * size - ux * size * 0.45);
  ctx.closePath();
  ctx.fill();
}

/** Clip a line from (x0, y0) along (dx, dy) to the rectangle; returns the far end. */
function toEdge(x0: number, y0: number, dx: number, dy: number, w: number, h: number): [number, number] {
  let t = Infinity;
  if (dx > 0) t = Math.min(t, (w - x0) / dx);
  if (dx < 0) t = Math.min(t, -x0 / dx);
  if (dy > 0) t = Math.min(t, (h - y0) / dy);
  if (dy < 0) t = Math.min(t, -y0 / dy);
  if (!isFinite(t)) t = 0;
  return [x0 + dx * t, y0 + dy * t];
}

// ---------------------------------------------------------------------------
// Fig. 1: one ray through one drop.

export class DropFigure extends Figure {
  h = 0.86;
  k = 1;
  readout: HTMLElement | null;

  constructor(fig: HTMLElement) {
    super(fig, (w) => (w >= 700 ? w * 0.5 : w * 1.0));
    this.readout = fig.querySelector('.readout');
    this.canvas.tabIndex = 0;
    this.canvas.setAttribute(
      'aria-label',
      'A ray traced through a drop. Drag, or use the arrow keys, to move the ray.',
    );
    this.onDrag((_x, y) => {
      const { cy, r } = this.geom();
      this.h = clamp((cy - y) / r, -0.995, 0.995);
      this.redraw();
    });
    this.canvas.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        this.h = clamp(this.h + (e.key === 'ArrowUp' ? 0.01 : -0.01), -0.995, 0.995);
        this.redraw();
      }
    });
    fig.querySelectorAll<HTMLButtonElement>('[data-k]').forEach((b) =>
      b.addEventListener('click', () => {
        this.k = Number(b.dataset.k);
        fig.querySelectorAll('[data-k]').forEach((o) => o.setAttribute('aria-checked', String(o === b)));
        if (this.k === 2 && Math.abs(this.h) < 0.9) this.h = 0.95 * Math.sign(this.h || 1);
        if (this.k === 1 && Math.abs(this.h) > 0.93) this.h = 0.86 * Math.sign(this.h || 1);
        this.redraw();
      }),
    );
    this.paint();
  }

  geom(): { cx: number; cy: number; r: number } {
    const { w, h } = this.size;
    const narrow = w < 700;
    return { cx: w * (narrow ? 0.56 : 0.57), cy: h * 0.5, r: Math.min(h * 0.34, w * (narrow ? 0.3 : 0.22)) };
  }

  draw(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const { cx, cy, r } = this.geom();
    const X = (x: number) => cx + x * r;
    const Y = (y: number) => cy - y * r;
    // The rest of the sunbeam, faint.
    ctx.strokeStyle = 'rgba(244,231,198,0.07)';
    ctx.lineWidth = 1;
    for (let i = -9; i <= 9; i++) {
      const y = i / 10;
      const xe = -Math.sqrt(1 - y * y);
      ctx.beginPath();
      ctx.moveTo(0, Y(y));
      ctx.lineTo(X(xe), Y(y));
      ctx.stroke();
    }
    this.label('Sunlight', 14, 18, { colour: SOFT });
    drawDrop(ctx, cx, cy, r);
    // Trace.
    const segs = traceRay(this.h, N_MID, this.k, (w + h) / r);
    let main = segs[0];
    ctx.lineCap = 'round';
    for (const s of segs) {
      const isMain = s.kind === 'out' && s.order === this.k;
      if (isMain) main = s;
      let alpha: number;
      let width: number;
      if (s.kind === 'in') {
        alpha = 0.95;
        width = 2.2;
      } else if (s.kind === 'inside') {
        alpha = 0.35 + 0.6 * Math.sqrt(s.power);
        width = 2;
      } else if (isMain) {
        alpha = 0.95;
        width = 2.4;
      } else {
        alpha = clamp(Math.sqrt(s.power) * 0.75, 0.08, 0.6);
        width = 1.2;
      }
      const [x0, y0] = [X(s.x0), Y(s.y0)];
      let [x1, y1] = [X(s.x1), Y(s.y1)];
      if (s.kind === 'out' || s.kind === 'glint') [x1, y1] = toEdge(x0, y0, x1 - x0, y1 - y0, w, h);
      if (s.kind === 'in') [x1, y1] = [X(s.x1), Y(s.y1)];
      ctx.strokeStyle = `rgba(244,231,198,${alpha})`;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(s.kind === 'in' ? 0 : x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
      if (s.kind === 'in') {
        ctx.fillStyle = `rgba(244,231,198,${alpha})`;
        arrowHead(ctx, X(s.x1) - r * 0.12, y1, 1, 0, 9);
      }
      if (isMain) {
        ctx.fillStyle = SUN;
        const mx = x0 + (x1 - x0) * 0.55;
        const my = y0 + (y1 - y0) * 0.55;
        arrowHead(ctx, mx, my, x1 - x0, y1 - y0, 10);
      }
    }
    // The angle between the returning ray and the sunlight.
    const ex = X(main.x0);
    const ey = Y(main.y0);
    const dx = X(main.x1) - ex;
    const dy = Y(main.y1) - ey;
    const theta = Math.acos(clamp(-dx / Math.hypot(dx, dy), -1, 1));
    const ar = Math.min(80, r * 0.7);
    ctx.setLineDash([3, 4]);
    ctx.strokeStyle = 'rgba(198,207,214,0.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(ex, ey);
    ctx.lineTo(ex - ar * 1.5, ey);
    ctx.stroke();
    ctx.setLineDash([]);
    const a1 = Math.PI;
    const a2 = Math.atan2(dy, dx);
    ctx.strokeStyle = INK;
    ctx.beginPath();
    ctx.arc(ex, ey, ar, Math.min(a1, a2 < 0 ? a2 + Math.PI * 2 : a2), Math.max(a1, a2 < 0 ? a2 + Math.PI * 2 : a2));
    ctx.stroke();
    const mid = (a1 + (a2 < 0 ? a2 + Math.PI * 2 : a2)) / 2;
    this.label(`${(theta * DEG).toFixed(1)}°`, ex + Math.cos(mid) * (ar + 22), ey + Math.sin(mid) * (ar + 14), {
      colour: INK,
      size: 14,
      weight: 600,
      align: 'center',
    });
    if (this.readout) {
      const pct = main.power * 100;
      this.readout.textContent = `This ray comes back at ${(theta * DEG).toFixed(1)}° to the sunlight, carrying ${pct.toFixed(1)}% of the light that went in.`;
    }
  }
}

// ---------------------------------------------------------------------------
// Fig. 2: a beam of rays and the angle each returns at.

export class PileFigure extends Figure {
  rays = 40;
  hover = -1;
  hist: number[];

  constructor(fig: HTMLElement) {
    super(fig, (w) => (w >= 700 ? w * 0.44 : w * 1.55));
    // Rays per degree of returning angle, from a dense even beam.
    this.hist = new Array(50).fill(0);
    const N = 6000;
    for (let i = 0; i < N; i++) {
      const th = viewAngle(deviation(1, N_MID, (i + 0.5) / N)) * DEG;
      const b = Math.floor(th);
      if (b >= 0 && b < 50) this.hist[b]++;
    }
    this.onDrag(
      (x, y) => this.pick(x, y),
      (x, y) => this.pick(x, y),
    );
    this.canvas.addEventListener('pointerleave', () => {
      this.hover = -1;
      this.redraw();
    });
    this.paint();
  }

  layout(): { drop: { cx: number; cy: number; r: number }; plot: { x: number; y: number; w: number; h: number } } {
    const { w, h } = this.size;
    if (w >= 700) {
      const r = Math.min(h * 0.36, w * 0.17);
      return { drop: { cx: w * 0.3, cy: h * 0.48, r }, plot: { x: w * 0.56, y: h * 0.12, w: w * 0.32, h: h * 0.7 } };
    }
    const r = Math.min(w * 0.3, h * 0.17);
    return { drop: { cx: w * 0.62, cy: h * 0.25, r }, plot: { x: w * 0.16, y: h * 0.56, w: w * 0.62, h: h * 0.34 } };
  }

  pick(x: number, y: number): void {
    const { drop, plot } = this.layout();
    let hh = -1;
    if (x >= plot.x && x <= plot.x + plot.w && y >= plot.y - 10 && y <= plot.y + plot.h + 10)
      hh = (x - plot.x) / plot.w;
    else if (Math.hypot(x - drop.cx, y - drop.cy) < drop.r * 1.3) hh = (drop.cy - y) / drop.r;
    const idx = hh >= 0 && hh <= 1 ? Math.min(this.rays - 1, Math.floor(hh * this.rays)) : -1;
    if (idx !== this.hover) {
      this.hover = idx;
      this.redraw();
    }
  }

  rayColour(t: number, alpha: number): string {
    // Blue at the centre of the drop to amber at its edge.
    const a: RGB = [0.18, 0.42, 0.95];
    const b: RGB = [1.0, 0.62, 0.18];
    const c: RGB = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    return cssLinear(c, alpha);
  }

  draw(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const { drop, plot } = this.layout();
    const { cx, cy, r } = drop;
    const X = (x: number) => cx + x * r;
    const Y = (y: number) => cy - y * r;
    const wide = w >= 700;
    drawDrop(ctx, cx, cy, r);
    ctx.lineCap = 'round';
    const thetaR = viewAngle(deviation(1, N_MID, rainbowImpact(1, N_MID)));
    for (let i = 0; i < this.rays; i++) {
      const hh = (i + 0.5) / this.rays;
      const segs = traceRay(hh, N_MID, 1, 10);
      const on = this.hover === i;
      const dim = this.hover >= 0 && !on;
      for (const s of segs) {
        if (s.kind === 'glint' || (s.kind === 'out' && s.order !== 1)) continue;
        const [x0, y0] = [X(s.x0), Y(s.y0)];
        let [x1, y1] = [X(s.x1), Y(s.y1)];
        if (s.kind === 'out') [x1, y1] = toEdge(x0, y0, x1 - x0, y1 - y0, wide ? w * 0.52 : w, wide ? h : h * 0.5);
        ctx.strokeStyle = on ? '#ffffff' : this.rayColour(hh, dim ? 0.12 : s.kind === 'out' ? 0.55 : 0.4);
        ctx.lineWidth = on ? 2 : 1;
        ctx.beginPath();
        ctx.moveTo(s.kind === 'in' ? X(-1.6) : x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
      }
    }
    // The plot.
    const px = (hh: number) => plot.x + hh * plot.w;
    const py = (deg: number) => plot.y + plot.h - (deg / 50) * plot.h;
    ctx.strokeStyle = FAINT;
    ctx.lineWidth = 1;
    for (const d of [0, 10, 20, 30, 40, 50]) {
      ctx.beginPath();
      ctx.moveTo(plot.x, py(d));
      ctx.lineTo(plot.x + plot.w, py(d));
      ctx.stroke();
      this.label(`${d}°`, plot.x - 8, py(d), { align: 'right', size: 11 });
    }
    this.label('centre', plot.x, plot.y + plot.h + 16, { size: 11 });
    this.label('edge', plot.x + plot.w, plot.y + plot.h + 16, { size: 11, align: 'right' });
    this.label('where the ray goes in', plot.x + plot.w / 2, plot.y + plot.h + 34, { size: 11, align: 'center' });
    this.label('angle it comes back at', plot.x, plot.y - 18, { size: 11 });
    // The rainbow angle.
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = 'rgba(244,231,198,0.5)';
    ctx.beginPath();
    ctx.moveTo(plot.x, py(thetaR * DEG));
    ctx.lineTo(plot.x + plot.w, py(thetaR * DEG));
    ctx.stroke();
    ctx.setLineDash([]);
    // The curve.
    for (let i = 0; i < 200; i++) {
      const a = i / 200;
      const b = (i + 1) / 200;
      ctx.strokeStyle = this.rayColour(a, 0.95);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(px(a), py(viewAngle(deviation(1, N_MID, Math.max(a, 1e-4))) * DEG));
      ctx.lineTo(px(b), py(viewAngle(deviation(1, N_MID, Math.min(b, 0.9999))) * DEG));
      ctx.stroke();
    }
    for (let i = 0; i < this.rays; i++) {
      const hh = (i + 0.5) / this.rays;
      const th = viewAngle(deviation(1, N_MID, hh)) * DEG;
      ctx.fillStyle = this.hover === i ? '#fff' : this.rayColour(hh, 1);
      ctx.beginPath();
      ctx.arc(px(hh), py(th), this.hover === i ? 4.5 : 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
    // How many rays come back at each angle.
    const hx = plot.x + plot.w + 14;
    const hw = Math.min(w - hx - 12, plot.w * 0.32);
    const max = Math.max(...this.hist);
    for (let b = 0; b < 50; b++) {
      const len = (this.hist[b] / max) * hw;
      if (!len) continue;
      ctx.fillStyle = b === Math.floor(thetaR * DEG) ? 'rgba(244,231,198,0.85)' : 'rgba(198,207,214,0.35)';
      ctx.fillRect(hx, py(b + 1) + 0.5, len, py(b) - py(b + 1) - 1);
    }
    this.label(w >= 700 ? 'rays per degree' : 'rays', hx, plot.y - 18, { size: 11 });
    this.label(`${(thetaR * DEG).toFixed(1)}°`, hx + hw * 0.55, py(thetaR * DEG) - 14, {
      colour: SUN,
      size: 12,
      weight: 600,
    });
    if (this.hover >= 0) {
      const hh = (this.hover + 0.5) / this.rays;
      const th = viewAngle(deviation(1, N_MID, hh)) * DEG;
      this.label(`${th.toFixed(1)}°`, px(hh) + 8, py(th) + 14, { colour: '#fff', size: 12, weight: 600 });
    }
  }
}

// ---------------------------------------------------------------------------
// Fig. 3: colour by colour near the rainbow angle.

const SEVEN = [410, 450, 490, 530, 570, 610, 660];
const C_FROM = 37;
const C_BIN = 0.02;
const C_BINS = 350;

function discBlur(src: Float64Array, binDeg: number, channels = 1): Float64Array {
  const R = 0.2665;
  const half = Math.ceil(R / binDeg);
  const w: number[] = [];
  let sum = 0;
  for (let i = -half; i <= half; i++) {
    const u = (i * binDeg) / R;
    const v = u * u < 1 ? Math.sqrt(1 - u * u) : 0;
    w.push(v);
    sum += v;
  }
  const n = src.length / channels;
  const out = new Float64Array(src.length);
  for (let j = 0; j < n; j++)
    for (let c = 0; c < channels; c++) {
      let acc = 0;
      for (let i = -half; i <= half; i++) {
        const q = clamp(j + i, 0, n - 1);
        acc += src[q * channels + c] * w[i + half];
      }
      out[j * channels + c] = acc / sum;
    }
  return out;
}

export class ColourFigure extends Figure {
  disc = true;
  curves: { point: Float64Array; disc: Float64Array }[];
  strip: { point: Float64Array; disc: Float64Array };

  constructor(fig: HTMLElement) {
    super(fig, (w) => (w >= 700 ? w * 0.46 : w * 1.0));
    this.curves = SEVEN.map((l) => {
      const point = geometricBins(1, l, C_FROM, C_BIN, C_BINS, 60000);
      return { point, disc: discBlur(point, C_BIN) };
    });
    // The colour you see: every wavelength added up.
    const spec = sunSpectrum();
    const acc = new Float64Array(C_BINS * 3);
    LAMBDAS.forEach((l, li) => {
      const bins = geometricBins(1, l, C_FROM, C_BIN, C_BINS, 16000);
      for (let b = 0; b < C_BINS; b++) for (let c = 0; c < 3; c++) acc[b * 3 + c] += bins[b] * spec.rgb[li * 3 + c];
    });
    this.strip = { point: acc, disc: discBlur(acc, C_BIN, 3) };
    fig.querySelectorAll<HTMLButtonElement>('[data-sun]').forEach((b) =>
      b.addEventListener('click', () => {
        this.disc = b.dataset.sun === 'disc';
        fig.querySelectorAll('[data-sun]').forEach((o) => o.setAttribute('aria-checked', String(o === b)));
        this.redraw();
      }),
    );
    this.paint();
  }

  draw(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const narrow = w < 700;
    const pad = { l: narrow ? 16 : 48, r: narrow ? 16 : 40, t: 34, b: narrow ? 120 : 112 };
    const plot = { x: pad.l, y: pad.t, w: w - pad.l - pad.r, h: h - pad.t - pad.b };
    const lo = narrow ? 39.6 : 38.6;
    const hi = narrow ? 43.2 : 43.6;
    const X = (deg: number) => plot.x + ((deg - lo) / (hi - lo)) * plot.w;
    // Scale to the brightest blurred peak so the point sun's spikes run off the top.
    let peak = 0;
    for (const c of this.curves) for (const v of c.disc) peak = Math.max(peak, v);
    const Yv = (v: number) => plot.y + plot.h - Math.min(1.08, v / (peak * 1.12)) * plot.h;
    // Grid.
    ctx.strokeStyle = FAINT;
    ctx.lineWidth = 1;
    for (let d = Math.ceil(lo); d <= hi; d++) {
      ctx.beginPath();
      ctx.moveTo(X(d), plot.y);
      ctx.lineTo(X(d), plot.y + plot.h);
      ctx.stroke();
      this.label(`${d}°`, X(d), plot.y + plot.h + 14, { size: 11, align: 'center' });
    }
    this.label('brightness', plot.x, plot.y - 16, { size: 11 });
    ctx.save();
    ctx.beginPath();
    ctx.rect(plot.x, 0, plot.w, plot.y + plot.h);
    ctx.clip();
    ctx.globalCompositeOperation = 'lighter';
    this.curves.forEach((c, i) => {
      const data = this.disc ? c.disc : c.point;
      ctx.strokeStyle = lamColour(SEVEN[i], 0.9);
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      let started = false;
      for (let b = 0; b < C_BINS; b++) {
        const deg = C_FROM + (b + 0.5) * C_BIN;
        if (deg < lo - 0.1 || deg > hi + 0.1) continue;
        const x = X(deg);
        const y = Yv(data[b]);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else ctx.lineTo(x, y);
      }
      ctx.stroke();
    });
    ctx.restore();
    // Wavelength key, in nanometres.
    const keyY = plot.y - 16;
    if (!narrow) this.label('nm', plot.x + plot.w - SEVEN.length * 46 - 8, keyY, { size: 10, align: 'right' });
    SEVEN.forEach((l, i) => {
      if (narrow) return;
      const kx = plot.x + plot.w - (SEVEN.length - i) * 46;
      ctx.fillStyle = lamColour(l);
      ctx.fillRect(kx, keyY - 1, 12, 3);
      this.label(`${l}`, kx + 15, keyY, { size: 10 });
    });
    // What you see.
    const sy = plot.y + plot.h + 34;
    const sh = narrow ? 40 : 34;
    const src = this.disc ? this.strip.disc : this.strip.point;
    let maxY = 0;
    for (let b = 0; b < C_BINS; b++)
      maxY = Math.max(
        maxY,
        0.2126 * this.strip.disc[b * 3] + 0.7152 * this.strip.disc[b * 3 + 1] + 0.0722 * this.strip.disc[b * 3 + 2],
      );
    const gain = 0.85 / maxY;
    const bg = decode(26);
    for (let px = Math.floor(plot.x); px < plot.x + plot.w; px++) {
      const deg = lo + ((px + 0.5 - plot.x) / plot.w) * (hi - lo);
      const b = clamp(Math.floor((deg - C_FROM) / C_BIN), 0, C_BINS - 1);
      const c = intoGamut(src[b * 3] * gain, src[b * 3 + 1] * gain, src[b * 3 + 2] * gain);
      ctx.fillStyle = `rgb(${encode(bg + c[0])},${encode(bg + c[1])},${encode(bg + c[2])})`;
      ctx.fillRect(px, sy, 1.5, sh);
    }
    this.label('what you see', plot.x, sy + sh + 14, { size: 11 });
    this.label('angle from the antisolar point', plot.x + plot.w, sy + sh + 14, { size: 11, align: 'right' });
    // Red and violet limits.
    for (const [l, name] of [
      [700, 'red'],
      [400, 'violet'],
    ] as const) {
      const d = bowAngle(1, l) * DEG;
      if (d < lo || d > hi) continue;
      ctx.setLineDash([2, 4]);
      ctx.strokeStyle = lamColour(l, 0.7);
      ctx.beginPath();
      ctx.moveTo(X(d), plot.y + 6);
      ctx.lineTo(X(d), sy + sh);
      ctx.stroke();
      ctx.setLineDash([]);
      this.label(`${name} ${d.toFixed(1)}°`, X(d) + (l === 700 ? 6 : -6), plot.y + 10, {
        size: 11,
        colour: lamColour(l),
        align: l === 700 ? 'left' : 'right',
      });
    }
  }
}

// ---------------------------------------------------------------------------
// Fig. 4: the cone, seen from the side.

export class ConeFigure extends Figure {
  sun = 20;
  drops: [number, number][];
  out: HTMLOutputElement | null;

  constructor(fig: HTMLElement) {
    super(fig, (w) => (w >= 700 ? w * 0.5 : w * 1.0));
    const r = rng(11);
    this.drops = [];
    for (let i = 0; i < 2600; i++) this.drops.push([r(), r()]);
    const input = fig.querySelector<HTMLInputElement>('input[type=range]');
    this.out = fig.querySelector('output');
    input?.addEventListener('input', () => {
      this.sun = Number(input.value);
      if (this.out) this.out.value = `${this.sun.toFixed(0)}°`;
      this.redraw();
    });
    this.paint();
  }

  draw(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const narrow = w < 700;
    const groundY = h * 0.84;
    const ex = w * (narrow ? 0.1 : 0.12);
    const figH = Math.min(h * 0.2, 84);
    const ey = groundY - figH * 0.92;
    const s = this.sun * RAD;
    const red = bowAngle(1, 700);
    const violet = bowAngle(1, 400);
    // Ground.
    ctx.fillStyle = '#1b231c';
    ctx.fillRect(0, groundY, w, h - groundY);
    ctx.strokeStyle = 'rgba(160,185,140,0.4)';
    ctx.beginPath();
    ctx.moveTo(0, groundY);
    ctx.lineTo(w, groundY);
    ctx.stroke();
    // Rain, hanging from the cloud base.
    const rx0 = w * (narrow ? 0.42 : 0.46);
    const rx1 = w * 0.97;
    const ry0 = h * 0.06;
    const curtain = ctx.createLinearGradient(rx0 - w * 0.06, 0, rx0 + w * 0.08, 0);
    curtain.addColorStop(0, 'rgba(120,135,150,0)');
    curtain.addColorStop(1, 'rgba(120,135,150,0.07)');
    ctx.save();
    ctx.filter = 'blur(10px)';
    ctx.fillStyle = curtain;
    ctx.fillRect(rx0 - w * 0.06, ry0, rx1 - rx0 + w * 0.09, groundY - ry0 + 20);
    ctx.restore();
    // Sunlight, above the ground only.
    const dx = Math.cos(s);
    const dy = Math.sin(s);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, w, groundY);
    ctx.clip();
    ctx.strokeStyle = 'rgba(244,231,198,0.1)';
    for (let i = -6; i <= 14; i++) {
      const ox = i * (w / 10);
      ctx.beginPath();
      ctx.moveTo(ox - dx * w, -dy * w);
      ctx.lineTo(ox + dx * w * 2, dy * w * 2);
      ctx.stroke();
    }
    ctx.restore();
    this.label('sunlight', 16, 18, { colour: SOFT, size: 12 });
    const dir = Math.atan2(dy, dx); // antisolar direction, screen coordinates (y down)
    const lit: { x: number; y: number; c: string }[] = [];
    for (const [u, v] of this.drops) {
      const x = rx0 + u * (rx1 - rx0);
      const y = ry0 + v * (groundY - ry0 - 4);
      const a = Math.atan2(y - ey, x - ex);
      const th = Math.abs(a - dir);
      if (th > red + 0.3 * RAD) {
        ctx.fillStyle = 'rgba(160,175,190,0.16)';
        ctx.fillRect(x, y, 1.2, 2.2);
        continue;
      }
      if (th < violet - 0.3 * RAD) {
        ctx.fillStyle = 'rgba(210,215,225,0.32)';
        ctx.fillRect(x, y, 1.2, 2.2);
        continue;
      }
      // Map the angle across the bow to a wavelength.
      const t = clamp((th - violet) / (red - violet), 0, 1);
      const l = 400 + t * 300;
      lit.push({ x, y, c: lamColour(l) });
    }
    ctx.globalCompositeOperation = 'lighter';
    for (const d of lit) {
      ctx.fillStyle = d.c;
      ctx.beginPath();
      ctx.arc(d.x, d.y + 1, 2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
    // The antisolar line and the cone's edges.
    const line = (ang: number, colour: string, dash: number[], width = 1) => {
      ctx.setLineDash(dash);
      ctx.strokeStyle = colour;
      ctx.lineWidth = width;
      const [x1, y1] = toEdge(ex, ey, Math.cos(ang), Math.sin(ang), w, groundY);
      ctx.beginPath();
      ctx.moveTo(ex, ey);
      ctx.lineTo(x1, y1);
      ctx.stroke();
      ctx.setLineDash([]);
      return [x1, y1] as const;
    };
    const [ax, ay] = line(dir, 'rgba(198,207,214,0.5)', [3, 4]);
    const nearEye = ax < ex + w * 0.3;
    this.label('to the antisolar point', nearEye ? ax + 8 : ax - 6, ay - 12, {
      size: 11,
      align: nearEye ? 'left' : 'right',
    });
    line(dir - red, lamColour(700, 0.85), [], 1.2);
    line(dir - violet, lamColour(400, 0.85), [], 1.2);
    line(dir + red, lamColour(700, 0.35), [2, 4]);
    line(dir + violet, lamColour(400, 0.35), [2, 4]);
    // Three sample rays: sun to drop to eye.
    if (lit.length) {
      const picks = [lit[0], lit[Math.floor(lit.length / 2)], lit[lit.length - 1]];
      for (const p of picks) {
        ctx.strokeStyle = 'rgba(244,231,198,0.35)';
        ctx.beginPath();
        ctx.moveTo(p.x - dx * w, p.y - dy * w);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
        ctx.strokeStyle = p.c;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(ex, ey);
        ctx.stroke();
      }
    }
    // The observer, with the angle marked.
    ctx.fillStyle = '#0b0e11';
    ctx.strokeStyle = 'rgba(198,207,214,0.8)';
    ctx.lineWidth = 1.2;
    const u = figH;
    const body = new Path2D();
    body.moveTo(ex - u * 0.13, ey + u * 0.15);
    body.quadraticCurveTo(ex - u * 0.1, ey + u * 0.08, ex, ey + u * 0.08);
    body.quadraticCurveTo(ex + u * 0.1, ey + u * 0.08, ex + u * 0.13, ey + u * 0.15);
    body.lineTo(ex + u * 0.11, groundY - u * 0.44);
    body.lineTo(ex + u * 0.08, groundY);
    body.lineTo(ex + u * 0.015, groundY);
    body.lineTo(ex, groundY - u * 0.36);
    body.lineTo(ex - u * 0.015, groundY);
    body.lineTo(ex - u * 0.08, groundY);
    body.lineTo(ex - u * 0.11, groundY - u * 0.44);
    body.closePath();
    ctx.fill(body);
    ctx.stroke(body);
    ctx.beginPath();
    ctx.arc(ex, ey, u * 0.09, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    const arcR = Math.min(90, w * 0.12);
    ctx.strokeStyle = 'rgba(244,231,198,0.7)';
    ctx.beginPath();
    ctx.arc(ex, ey, arcR, dir - red, dir);
    ctx.stroke();
    this.label(
      `${(red * DEG).toFixed(0)}°`,
      ex + Math.cos(dir - red / 2) * (arcR + 16),
      ey + Math.sin(dir - red / 2) * (arcR + 12),
      {
        colour: SUN,
        size: 12,
        weight: 600,
        align: 'center',
      },
    );
    if (this.sun > red * DEG) {
      this.label('Above 42° the whole bow lies below the horizon.', w - 16, groundY + (h - groundY) / 2, {
        colour: INK,
        size: 13,
        align: 'right',
      });
    } else {
      this.label('red from the higher drops, violet from the lower', w - 16, groundY + (h - groundY) / 2, {
        colour: SOFT,
        size: 12,
        align: 'right',
      });
    }
  }
}

// ---------------------------------------------------------------------------
// Sky panels shared by Figs. 5 to 7.

/** Storm-cloud background, linear, by height. */
function stormAt(t: number): RGB {
  const top: RGB = [decode(22), decode(27), decode(33)];
  const low: RGB = [decode(52), decode(58), decode(64)];
  return [top[0] + (low[0] - top[0]) * t, top[1] + (low[1] - top[1]) * t, top[2] + (low[2] - top[2]) * t];
}

// ---------------------------------------------------------------------------
// Fig. 5: brightness by angle, order by order.

export class BandsFigure extends Figure {
  on: [boolean, boolean, boolean] = [true, true, true];
  parts: Profile[];

  constructor(fig: HTMLElement) {
    super(fig, (w) => (w >= 700 ? w * 0.42 : w * 0.95));
    this.parts = [0, 1, 2].map((k) => profileFor(1, [k === 0, k === 1, k === 2]));
    fig.querySelectorAll<HTMLButtonElement>('[data-order]').forEach((b) =>
      b.addEventListener('click', () => {
        const k = Number(b.dataset.order);
        this.on[k] = !this.on[k];
        b.setAttribute('aria-pressed', String(this.on[k]));
        this.redraw();
      }),
    );
    this.paint();
  }

  draw(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const narrow = w < 700;
    const pad = { l: narrow ? 16 : 48, r: narrow ? 16 : 40, t: 30, b: narrow ? 92 : 88 };
    const plot = { x: pad.l, y: pad.t, w: w - pad.l - pad.r, h: h - pad.t - pad.b };
    const maxDeg = 62;
    const X = (deg: number) => plot.x + (deg / maxDeg) * plot.w;
    const lum = (p: Profile, j: number) => {
      const o = j * 3;
      return 0.2126 * (p.s[o] + p.p[o]) + 0.7152 * (p.s[o + 1] + p.p[o + 1]) + 0.0722 * (p.s[o + 2] + p.p[o + 2]);
    };
    const step = this.parts[0].step;
    const jMax = Math.round((maxDeg * RAD) / step);
    let peak = 0;
    for (let j = 0; j <= jMax; j++)
      peak = Math.max(peak, lum(this.parts[0], j) + lum(this.parts[1], j) + lum(this.parts[2], j));
    const Y = (v: number) => plot.y + plot.h - (v / (peak * 1.08)) * plot.h;
    ctx.strokeStyle = FAINT;
    ctx.lineWidth = 1;
    for (let d = 0; d <= maxDeg; d += 10) {
      ctx.beginPath();
      ctx.moveTo(X(d), plot.y);
      ctx.lineTo(X(d), plot.y + plot.h);
      ctx.stroke();
      this.label(`${d}°`, X(d), plot.y + plot.h + 14, { size: 11, align: 'center' });
    }
    // Stacked areas, surface glint at the bottom.
    const fills = ['rgba(150,160,170,0.55)', 'rgba(238,196,120,0.6)', 'rgba(120,170,235,0.6)'];
    const base = new Float64Array(jMax + 1);
    for (let k = 0; k < 3; k++) {
      if (!this.on[k]) continue;
      ctx.fillStyle = fills[k];
      ctx.beginPath();
      for (let j = 0; j <= jMax; j += 2) ctx.lineTo(X(j * step * DEG), Y(base[j] + lum(this.parts[k], j)));
      for (let j = jMax - (jMax % 2); j >= 0; j -= 2) ctx.lineTo(X(j * step * DEG), Y(base[j]));
      ctx.closePath();
      ctx.fill();
      for (let j = 0; j <= jMax; j++) base[j] += lum(this.parts[k], j);
    }
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    for (let j = 0; j <= jMax; j += 2) ctx.lineTo(X(j * step * DEG), Y(base[j]));
    ctx.stroke();
    // Key.
    const names = ['off the surface', 'one reflection', 'two reflections'];
    names.forEach((n, k) => {
      const kx = plot.x + (narrow ? 0 : 8) + k * (narrow ? plot.w / 3 : 130);
      ctx.fillStyle = this.on[k] ? fills[k] : 'rgba(255,255,255,0.08)';
      ctx.fillRect(kx, plot.y - 20, 10, 10);
      this.label(n, kx + 15, plot.y - 15, { size: 11, colour: this.on[k] ? INK : SOFT });
    });
    if (this.on[1] && this.on[2] && !narrow) {
      this.label('Alexander’s dark band', X(46.4), Y(peak * 0.3), { size: 11, colour: INK, align: 'center' });
      ctx.strokeStyle = 'rgba(198,207,214,0.5)';
      ctx.beginPath();
      ctx.moveTo(X(46.4), Y(peak * 0.26));
      ctx.lineTo(X(46.4), Y(peak * 0.06));
      ctx.stroke();
    }
    // The colour of the sky.
    const sy = plot.y + plot.h + 30;
    const sh = narrow ? 30 : 28;
    const tmp = new Float32Array(6);
    for (let px = Math.floor(plot.x); px < plot.x + plot.w; px++) {
      const th = ((px + 0.5 - plot.x) / plot.w) * maxDeg * RAD;
      const c: RGB = [...stormAt(0.8)];
      for (let k = 0; k < 3; k++) {
        if (!this.on[k]) continue;
        sampleProfile(this.parts[k], th, tmp);
        for (let ch = 0; ch < 3; ch++) c[ch] += (tmp[ch] + tmp[3 + ch]) * 0.42;
      }
      ctx.fillStyle = `rgb(${encode(c[0])},${encode(c[1])},${encode(c[2])})`;
      ctx.fillRect(px, sy, 1.5, sh);
    }
    this.label('the rain at each angle from the antisolar point', plot.x, sy + sh + 14, { size: 11 });
  }
}

// ---------------------------------------------------------------------------
// Fig. 6: drop size.

export class SizeFigure extends Figure {
  d = 0.5;
  profile: Profile;
  out: HTMLOutputElement | null;
  input: HTMLInputElement | null;

  constructor(fig: HTMLElement) {
    super(fig, (w) => (w >= 700 ? w * 0.56 : w * 1.15));
    this.profile = profileFor(this.d);
    this.input = fig.querySelector('input[type=range]');
    this.out = fig.querySelector('output');
    if (this.input) this.input.value = String(Math.round(diameterToSlider(this.d)));
    const set = (d: number) => {
      this.d = d;
      if (this.out) this.out.value = formatDiameter(d);
      this.profile = profileFor(d);
      this.redraw();
    };
    this.input?.addEventListener('input', () => set(sliderToDiameter(Number(this.input?.value))));
    fig.querySelectorAll<HTMLButtonElement>('[data-d]').forEach((b) =>
      b.addEventListener('click', () => {
        const d = Number(b.dataset.d);
        if (this.input) this.input.value = String(Math.round(diameterToSlider(d)));
        set(d);
      }),
    );
    if (this.out) this.out.value = formatDiameter(this.d);
    this.paint();
  }

  draw(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const narrow = w < 700;
    const skyH = Math.round(h * (narrow ? 0.56 : 0.62));
    const lo = 33;
    const hi = 57;
    const ppd = skyH / (hi - lo);
    const cx = w / 2;
    const cy = skyH + lo * ppd;
    // The sky, pixel by pixel.
    const { dpr } = this.size;
    const bw = Math.round(w * dpr);
    const bh = Math.round(skyH * dpr);
    const img = ctx.createImageData(bw, bh);
    const tmp = new Float32Array(6);
    const gain = 0.4;
    for (let y = 0; y < bh; y++) {
      const bg = stormAt(y / bh);
      const yy = y / dpr - cy;
      for (let x = 0; x < bw; x++) {
        const xx = x / dpr - cx;
        const th = (Math.hypot(xx, yy) / ppd) * RAD;
        sampleProfile(this.profile, th, tmp);
        const o = (y * bw + x) * 4;
        img.data[o] = encode(bg[0] + (tmp[0] + tmp[3]) * gain);
        img.data[o + 1] = encode(bg[1] + (tmp[1] + tmp[4]) * gain);
        img.data[o + 2] = encode(bg[2] + (tmp[2] + tmp[5]) * gain);
        img.data[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    // Peak marker.
    if (isFinite(this.profile.peak)) {
      const pd = this.profile.peak * DEG;
      this.label(`brightest at ${pd.toFixed(1)}°`, 14, skyH - 14, { colour: INK, size: 12 });
    }
    // Brightness across the bow, down the middle.
    const gy = skyH + 40;
    const gh = h - gy - 30;
    const X = (deg: number) => 16 + ((deg - lo) / (hi - lo)) * (w - 32);
    const step = this.profile.step;
    const j0 = Math.round((lo * RAD) / step);
    const j1 = Math.round((hi * RAD) / step);
    let peak = 0;
    for (let j = j0; j <= j1; j++)
      for (let c = 0; c < 3; c++) peak = Math.max(peak, this.profile.s[j * 3 + c] + this.profile.p[j * 3 + c]);
    const Y = (v: number) => gy + gh - (v / (peak * 1.05)) * gh;
    ctx.strokeStyle = FAINT;
    ctx.lineWidth = 1;
    for (let d = 35; d <= 55; d += 5) {
      ctx.beginPath();
      ctx.moveTo(X(d), gy);
      ctx.lineTo(X(d), gy + gh);
      ctx.stroke();
      this.label(`${d}°`, X(d), gy + gh + 14, { size: 11, align: 'center' });
    }
    ctx.globalCompositeOperation = 'lighter';
    const cols = ['rgba(255,80,70,0.95)', 'rgba(90,230,110,0.95)', 'rgba(90,140,255,0.95)'];
    for (let c = 0; c < 3; c++) {
      ctx.strokeStyle = cols[c];
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let j = j0; j <= j1; j += 2) {
        const deg = j * step * DEG;
        ctx.lineTo(X(deg), Y(this.profile.s[j * 3 + c] + this.profile.p[j * 3 + c]));
      }
      ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
    this.label('red, green, and blue light across the bow', 16, skyH + 18, { size: 11 });
  }
}

// ---------------------------------------------------------------------------
// Fig. 7: a polarising filter over the bow.

export class PolarFigure extends Figure {
  profile: Profile;
  fx = -1;
  fy = -1;
  axis = Math.PI / 2;
  base: ImageData | null = null;
  baseKey = '';
  mode: 'move' | 'turn' | null = null;
  grab: [number, number] = [0, 0];

  constructor(fig: HTMLElement) {
    super(fig, (w) => (w >= 700 ? w * 0.52 : w * 0.95));
    this.profile = profileFor(1);
    this.canvas.style.cursor = 'grab';
    this.canvas.addEventListener('pointerdown', (e) => {
      const [x, y] = this.at(e);
      const g = this.geom();
      const hx = g.fx + Math.cos(this.axis) * (g.fr + 14);
      const hy = g.fy - Math.sin(this.axis) * (g.fr + 14);
      const hx2 = g.fx - Math.cos(this.axis) * (g.fr + 14);
      const hy2 = g.fy + Math.sin(this.axis) * (g.fr + 14);
      if (Math.hypot(x - hx, y - hy) < 22 || Math.hypot(x - hx2, y - hy2) < 22) this.mode = 'turn';
      else if (Math.hypot(x - g.fx, y - g.fy) < g.fr) {
        this.mode = 'move';
        this.grab = [x - g.fx, y - g.fy];
      } else return;
      this.canvas.setPointerCapture(e.pointerId);
      this.canvas.style.cursor = 'grabbing';
    });
    this.canvas.addEventListener('pointermove', (e) => {
      const [x, y] = this.at(e);
      const g = this.geom();
      if (this.mode === 'move') {
        this.fx = clamp((x - this.grab[0]) / this.size.w, 0.05, 0.95);
        this.fy = clamp((y - this.grab[1]) / this.size.h, 0.05, 0.95);
        this.redraw();
      } else if (this.mode === 'turn') {
        this.axis = Math.atan2(g.fy - y, x - g.fx);
        this.redraw();
      }
    });
    const up = () => {
      this.mode = null;
      this.canvas.style.cursor = 'grab';
    };
    this.canvas.addEventListener('pointerup', up);
    this.canvas.addEventListener('pointercancel', up);
    this.canvas.tabIndex = 0;
    this.canvas.setAttribute('aria-label', 'A rainbow with a polarising filter over it. Arrow keys turn the filter.');
    this.canvas.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        this.axis += e.key === 'ArrowLeft' ? 0.06 : -0.06;
        this.redraw();
      }
    });
    this.paint();
  }

  geom(): { cx: number; cy: number; ppd: number; fx: number; fy: number; fr: number } {
    const { w, h } = this.size;
    // On a phone the bows run off the sides rather than shrink.
    const ppd = w < 700 ? (h * 0.93) / 54 : Math.min((h * 0.93) / 54, (w * 0.49) / 54);
    if (this.fx < 0) {
      // Start over the top of the first bow, turned to put it out.
      this.fx = 0.5;
      this.fy = (h - bowAngle(1, 560) * DEG * ppd) / h;
    }
    return {
      cx: w / 2,
      cy: h * 1.0,
      ppd,
      fx: this.fx * w,
      fy: this.fy * h,
      fr: Math.min(w, h) * (w < 700 ? 0.19 : 0.17),
    };
  }

  pixel(
    x: number,
    y: number,
    g: { cx: number; cy: number; ppd: number },
    out: Uint8ClampedArray,
    o: number,
    filter: boolean,
    tmp: Float32Array,
    bg: RGB,
  ): void {
    const dx = x - g.cx;
    const dy = y - g.cy;
    const r = Math.hypot(dx, dy);
    sampleProfile(this.profile, (r / g.ppd) * RAD, tmp);
    const gain = 0.32;
    let R: number;
    let G: number;
    let B: number;
    if (!filter) {
      R = bg[0] + (tmp[0] + tmp[3]) * gain;
      G = bg[1] + (tmp[1] + tmp[4]) * gain;
      B = bg[2] + (tmp[2] + tmp[5]) * gain;
    } else {
      // p vibrates along the radius (in the scattering plane), s across it, along the bow.
      const radial = Math.atan2(-dy, dx);
      const c = Math.cos(this.axis - radial);
      const tp = c * c;
      const ts = 1 - tp;
      const glass = 0.9;
      R = (bg[0] * 0.5 + (tmp[0] * ts + tmp[3] * tp) * gain) * glass;
      G = (bg[1] * 0.5 + (tmp[1] * ts + tmp[4] * tp) * gain) * glass;
      B = (bg[2] * 0.5 + (tmp[2] * ts + tmp[5] * tp) * gain) * glass * 0.98;
    }
    out[o] = encode(R);
    out[o + 1] = encode(G);
    out[o + 2] = encode(B);
    out[o + 3] = 255;
  }

  draw(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const { dpr } = this.size;
    const g = this.geom();
    const bw = Math.round(w * dpr);
    const bh = Math.round(h * dpr);
    const tmp = new Float32Array(6);
    const key = `${bw}x${bh}`;
    if (!this.base || this.baseKey !== key) {
      const img = ctx.createImageData(bw, bh);
      for (let y = 0; y < bh; y++) {
        const bg = stormAt(y / bh);
        for (let x = 0; x < bw; x++) this.pixel(x / dpr, y / dpr, g, img.data, (y * bw + x) * 4, false, tmp, bg);
      }
      this.base = img;
      this.baseKey = key;
    }
    // Copy the plain sky, then redo the pixels under the filter.
    const img = new ImageData(new Uint8ClampedArray(this.base.data), bw, bh);
    const fr = g.fr * dpr;
    const fx = g.fx * dpr;
    const fy = g.fy * dpr;
    for (let y = Math.max(0, Math.floor(fy - fr)); y < Math.min(bh, Math.ceil(fy + fr)); y++) {
      const bg = stormAt(y / bh);
      for (let x = Math.max(0, Math.floor(fx - fr)); x < Math.min(bw, Math.ceil(fx + fr)); x++) {
        if (Math.hypot(x - fx, y - fy) > fr) continue;
        this.pixel(x / dpr, y / dpr, g, img.data, (y * bw + x) * 4, true, tmp, bg);
      }
    }
    ctx.putImageData(img, 0, 0);
    // The filter's mount.
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#0b0e11';
    ctx.beginPath();
    ctx.arc(g.fx, g.fy, g.fr + 3, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(198,207,214,0.55)';
    ctx.beginPath();
    ctx.arc(g.fx, g.fy, g.fr + 6, 0, Math.PI * 2);
    ctx.stroke();
    // A glint on the glass.
    ctx.strokeStyle = 'rgba(255,255,255,0.10)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(g.fx, g.fy, g.fr * 0.82, Math.PI * 1.08, Math.PI * 1.42);
    ctx.stroke();
    // Axis marks and handles.
    const ux = Math.cos(this.axis);
    const uy = -Math.sin(this.axis);
    ctx.strokeStyle = 'rgba(244,231,198,0.8)';
    ctx.lineWidth = 1.5;
    for (const sgn of [1, -1]) {
      ctx.beginPath();
      ctx.moveTo(g.fx + ux * sgn * (g.fr - 12), g.fy + uy * sgn * (g.fr - 12));
      ctx.lineTo(g.fx + ux * sgn * (g.fr + 6), g.fy + uy * sgn * (g.fr + 6));
      ctx.stroke();
      ctx.fillStyle = '#e9dcb8';
      ctx.beginPath();
      ctx.arc(g.fx + ux * sgn * (g.fr + 14), g.fy + uy * sgn * (g.fr + 14), 6, 0, Math.PI * 2);
      ctx.fill();
    }
    this.label('drag to move · handles turn it', 14, 18, { size: 11, colour: SOFT });
  }
}
