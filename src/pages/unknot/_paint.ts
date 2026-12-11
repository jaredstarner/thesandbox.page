// Drawing: the walnut bench (painted once per size), the rope on it (every frame), and the ink
// diagram on the card.
//
// The rope is drawn in layers by height: strands on the bench, strands lying across one, across
// two, and so on. Within a layer no two strands overlap, so each layer's runs are stroked as whole
// polylines, which keeps the joints clean; between layers a run ends in a butt cap that overlaps its
// neighbour by half a segment. Before each layer goes down, its shadow is cast on everything below.

import type { Diagram } from './_diagram';
import { R, SEG, type Rope } from './_rope';
import { rng } from './_tangles';

/** Light comes from the upper left, a lamp above and in front of the bench. */
const LIGHT_X = -0.6;
const LIGHT_Y = -0.8;

const PITCH = 1.9 * R;

interface Dye {
  rim: string;
  body: string;
  shade: string;
  lit: string;
}

const COTTON: Dye = { rim: '#6f6556', body: '#e4dccb', shade: '#a99f8c', lit: '#fffaf0' };

/** Natural dyes: madder, indigo, weld, then a green, logwood, walnut, and a madder-weld orange. */
export const DYE_INKS = ['#b2402e', '#2c4d84', '#d4a125', '#3d7745', '#6a3e77', '#7a4f2c', '#cf6a2a'];

const DYES: Dye[] = DYE_INKS.map((ink) => ({
  rim: mix(ink, '#120c08', 0.55),
  body: mix(ink, '#efe6d6', 0.18),
  shade: mix(ink, '#120c08', 0.3),
  lit: mix(ink, '#fff8ea', 0.55),
}));

function hexToRgb(h: string): [number, number, number] {
  const v = parseInt(h.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

function mix(a: string, b: string, t: number): string {
  const [ar, ag, ab] = hexToRgb(a);
  const [br, bg, bb] = hexToRgb(b);
  const c = (x: number, y: number) => Math.round(x + (y - x) * t);
  return `rgb(${c(ar, br)}, ${c(ag, bg)}, ${c(ab, bb)})`;
}

/** The bench: oiled walnut planks under a warm lamp, painted once per canvas size. */
export function paintBench(
  w: number,
  h: number,
  dpr: number,
  unit: number,
  seed: number,
  lampX: number,
  lampY: number,
): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * dpr));
  c.height = Math.max(1, Math.round(h * dpr));
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  g.scale(dpr, dpr);
  const rand = rng(seed);
  const plank = Math.max(110, 168 * unit);
  const tones = ['#3a271a', '#34231a', '#3e2a1c', '#31211a', '#382619'];
  let top = -rand() * plank * 0.5;
  let p = 0;
  while (top < h) {
    const bottom = top + plank * (0.85 + rand() * 0.3);
    const tone = tones[p % tones.length];
    const grad = g.createLinearGradient(0, top, 0, bottom);
    grad.addColorStop(0, mix(tone, '#120b06', 0.25));
    grad.addColorStop(0.15, tone);
    grad.addColorStop(0.7, mix(tone, '#4a3220', 0.25));
    grad.addColorStop(1, mix(tone, '#120b06', 0.3));
    g.fillStyle = grad;
    g.fillRect(0, top, w, bottom - top);

    // Grain: long lines that run with the plank, sharing a slow wave, each with its own wobble.
    const fc = 0.0012 + rand() * 0.0016;
    const pc = rand() * Math.PI * 2;
    const ac = (2 + rand() * 7) * Math.max(0.6, unit);
    const lines = Math.round((bottom - top) / 1.8);
    for (let k = 0; k < lines; k++) {
      const y0 = top + rand() * (bottom - top);
      const a = (0.5 + rand() * 2.5) * Math.max(0.6, unit);
      const f = 0.004 + rand() * 0.01;
      const ph = rand() * Math.PI * 2;
      const dark = rand() < 0.72;
      const alpha = dark ? 0.05 + rand() * 0.22 : 0.03 + rand() * 0.07;
      g.strokeStyle = dark ? `rgba(16, 9, 4, ${alpha})` : `rgba(150, 102, 60, ${alpha})`;
      g.lineWidth = 0.4 + rand() * (dark ? 1.6 : 1.1);
      g.beginPath();
      const start = -rand() * 200;
      const len = w * (0.3 + rand() * 0.9);
      for (let x = start; x <= start + len + 20; x += 14) {
        const y = y0 + ac * Math.sin(x * fc + pc) + a * Math.sin(x * f + ph);
        if (x === start) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.stroke();
    }
    // Pores: short dark flecks along the grain.
    const pores = Math.round(((bottom - top) * w) / 260);
    g.fillStyle = 'rgba(10, 6, 3, 0.28)';
    for (let k = 0; k < pores; k++) {
      const x = rand() * w;
      const y = top + rand() * (bottom - top);
      const y2 = y + ac * Math.sin(x * fc + pc);
      g.fillRect(x, y2, 1.5 + rand() * 5, 0.7 + rand() * 0.5);
    }
    // The seam between planks.
    g.fillStyle = 'rgba(6, 3, 1, 0.85)';
    g.fillRect(0, bottom - 1.5, w, 1.5);
    g.fillStyle = 'rgba(255, 214, 170, 0.07)';
    g.fillRect(0, bottom, w, 1);
    top = bottom;
    p++;
  }

  // A fine tooth over everything, so flat areas don't band.
  const tile = document.createElement('canvas');
  tile.width = tile.height = 128;
  const tg = tile.getContext('2d') as CanvasRenderingContext2D;
  const img = tg.createImageData(128, 128);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = rand() * 255;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = 14;
  }
  tg.putImageData(img, 0, 0);
  const pat = g.createPattern(tile, 'repeat');
  if (pat) {
    g.fillStyle = pat;
    g.fillRect(0, 0, w, h);
  }

  // A pool of warm lamplight over the work, a little above and left of it, and the bench falling
  // away into the dark of the room beyond.
  const m = Math.max(w, h);
  const lx = lampX - m * 0.04;
  const ly = lampY - m * 0.05;
  const lamp = g.createRadialGradient(lx, ly, 0, lx, ly, m * 0.62);
  lamp.addColorStop(0, 'rgba(255, 200, 140, 0.26)');
  lamp.addColorStop(0.35, 'rgba(255, 184, 116, 0.12)');
  lamp.addColorStop(1, 'rgba(255, 170, 100, 0)');
  g.fillStyle = lamp;
  g.fillRect(0, 0, w, h);
  const vig = g.createRadialGradient(lx, ly, m * 0.2, lx, ly, m * 0.82);
  vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vig.addColorStop(0.55, 'rgba(0, 0, 0, 0.22)');
  vig.addColorStop(1, 'rgba(0, 0, 0, 0.72)');
  g.fillStyle = vig;
  g.fillRect(0, 0, w, h);
  return c;
}

function layerOf(z: number): number {
  if (z < 2 * R) return 0;
  return Math.min(9, 1 + Math.floor((z - 2 * R) / (2 * R)));
}

interface Run {
  layer: number;
  dye: number;
  /** Segment indices, in order round the loop. */
  segs: number[];
  closed: boolean;
}

function runsOf(rope: Rope, dyeOf: ((seg: number) => number) | null): Run[] {
  const { n, z } = rope;
  const layer = new Int8Array(n);
  const dye = new Int8Array(n);
  for (let i = 0; i < n; i++) {
    const j = i + 1 === n ? 0 : i + 1;
    layer[i] = layerOf((z[i] + z[j]) / 2);
    dye[i] = dyeOf ? dyeOf(i) : -1;
  }
  const key = (i: number) => layer[i] * 64 + dye[i];
  let start = -1;
  for (let i = 0; i < n; i++) {
    if (key(i) !== key((i - 1 + n) % n)) {
      start = i;
      break;
    }
  }
  if (start < 0) {
    const segs: number[] = [];
    for (let i = 0; i < n; i++) segs.push(i);
    return [{ layer: layer[0], dye: dye[0], segs, closed: true }];
  }
  const runs: Run[] = [];
  let cur: Run | null = null;
  for (let k = 0; k < n; k++) {
    const i = (start + k) % n;
    if (!cur || key(i) !== key(cur.segs[cur.segs.length - 1])) {
      cur = { layer: layer[i], dye: dye[i], segs: [], closed: false };
      runs.push(cur);
    }
    cur.segs.push(i);
  }
  return runs;
}

interface RunPoints {
  x: number[];
  y: number[];
  z: number[];
  /** Normals from the whole rope's tangent, so neighbouring runs shade alike where they meet. */
  nx: number[];
  ny: number[];
}

/** Vertices of a run: its particles, reaching half a segment into the neighbours when open. */
function runPoints(rope: Rope, run: Run): RunPoints {
  const { n, x, y, z } = rope;
  const out: RunPoints = { x: [], y: [], z: [], nx: [], ny: [] };
  const push = (px: number, py: number, pz: number, tx: number, ty: number) => {
    const l = Math.hypot(tx, ty) || 1;
    out.x.push(px);
    out.y.push(py);
    out.z.push(pz);
    out.nx.push(-ty / l);
    out.ny.push(tx / l);
  };
  const vertex = (i: number) => {
    const a = (i - 1 + n) % n;
    const b = (i + 1) % n;
    push(x[i], y[i], z[i], x[b] - x[a], y[b] - y[a]);
  };
  const midpoint = (a: number, b: number) => {
    push((x[a] + x[b]) / 2, (y[a] + y[b]) / 2, (z[a] + z[b]) / 2, x[b] - x[a], y[b] - y[a]);
  };
  const first = run.segs[0];
  if (!run.closed) midpoint((first - 1 + n) % n, first);
  for (const s of run.segs) vertex(s);
  if (run.closed) return out;
  const end = (run.segs[run.segs.length - 1] + 1) % n;
  vertex(end);
  midpoint(end, (end + 1) % n);
  return out;
}

function polyline(ctx: CanvasRenderingContext2D, xs: number[], ys: number[], closed: boolean): void {
  ctx.beginPath();
  ctx.moveTo(xs[0], ys[0]);
  for (let k = 1; k < xs.length; k++) ctx.lineTo(xs[k], ys[k]);
  if (closed) ctx.closePath();
}

function offsetLine(ctx: CanvasRenderingContext2D, p: RunPoints, amount: (k: number) => number, closed: boolean): void {
  ctx.beginPath();
  for (let k = 0; k < p.x.length; k++) {
    const a = amount(k);
    const X = p.x[k] + p.nx[k] * a;
    const Y = p.y[k] + p.ny[k] * a;
    if (k === 0) ctx.moveTo(X, Y);
    else ctx.lineTo(X, Y);
  }
  if (closed) ctx.closePath();
}

export interface RopeStyle {
  /** Dye index for a segment, or null to leave the cotton undyed. */
  dyeOf: ((seg: number) => number) | null;
}

/**
 * Draws the rope in world millimetres. Shadows go through a half-size offscreen layer, drawn
 * opaque and then laid down once, softened, so overlapping strokes never darken twice and a strand
 * rising off the bench has no hard edge to its shadow.
 */
export class RopePainter {
  private shade = document.createElement('canvas');
  private sctx = this.shade.getContext('2d') as CanvasRenderingContext2D;
  private pw = 0;
  private ph = 0;
  private filters = 'filter' in CanvasRenderingContext2D.prototype;

  draw(ctx: CanvasRenderingContext2D, rope: Rope, style: RopeStyle, dpr: number, unit: number): void {
    const W = ctx.canvas.width;
    const H = ctx.canvas.height;
    const sw = Math.max(1, Math.ceil(W / 2));
    const sh = Math.max(1, Math.ceil(H / 2));
    if (sw !== this.pw || sh !== this.ph) {
      this.shade.width = this.pw = sw;
      this.shade.height = this.ph = sh;
    }
    const runs = runsOf(rope, style.dyeOf);
    let top = 0;
    for (const r of runs) top = Math.max(top, r.layer);
    const pts = runs.map((r) => runPoints(rope, r));
    const k = dpr * unit;

    for (let L = 0; L <= top; L++) {
      // This layer's shadow, cast on the bench and every strand below it.
      const s = this.sctx;
      s.setTransform(1, 0, 0, 1, 0, 0);
      s.clearRect(0, 0, sw, sh);
      s.setTransform(k / 2, 0, 0, k / 2, 0, 0);
      s.lineJoin = 'round';
      s.lineCap = 'round';
      s.strokeStyle = '#000';
      let zmax = R;
      let any = false;
      for (let r = 0; r < runs.length; r++) {
        if (runs[r].layer !== L) continue;
        const p = pts[r];
        // A strand lying across others rises from the bench and comes down again. Its shadow
        // starts where it is clear of the strand below, not at the layer's edge, or it would fall
        // on its own lower length there and draw a hard step across the rope.
        let v0 = 0;
        let v1 = p.x.length - 1;
        if (L > 0 && !runs[r].closed) {
          while (v0 <= v1 && p.z[v0] < 2.6 * R) v0++;
          while (v1 >= v0 && p.z[v1] < 2.6 * R) v1--;
        }
        if (v1 < v0) continue;
        any = true;
        s.beginPath();
        for (let v = v0; v <= v1; v++) {
          const lift = Math.max(0, p.z[v] - R * 0.45);
          zmax = Math.max(zmax, p.z[v]);
          const X = p.x[v] - LIGHT_X * lift * 0.55;
          const Y = p.y[v] - LIGHT_Y * lift * 0.55;
          if (v === v0) s.moveTo(X, Y);
          else s.lineTo(X, Y);
        }
        if (runs[r].closed) s.closePath();
        s.lineWidth = 2 * R * (1.02 + Math.max(0, zmax - R) * 0.015);
        s.stroke();
      }
      if (!any) continue;
      const height = Math.max(0, zmax - R);
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = L === 0 ? 0.5 : Math.max(0.3, 0.48 - height * 0.004);
      const blur = (1.2 + height * 0.09) * unit * dpr;
      if (this.filters) ctx.filter = `blur(${blur.toFixed(1)}px)`;
      ctx.drawImage(this.shade, 0, 0, sw, sh, 0, 0, sw * 2, sh * 2);
      ctx.restore();

      ctx.lineJoin = 'round';
      for (let r = 0; r < runs.length; r++) {
        const run = runs[r];
        if (run.layer !== L) continue;
        const p = pts[r];
        const dye = run.dye >= 0 ? DYES[run.dye % DYES.length] : COTTON;
        let zs = 0;
        for (const v of p.z) zs += v;
        const ws = 1 + Math.max(0, zs / p.z.length - R) * 0.012;
        ctx.lineCap = run.closed ? 'round' : 'butt';

        polyline(ctx, p.x, p.y, run.closed);
        ctx.strokeStyle = dye.rim;
        ctx.lineWidth = 2 * R * ws;
        ctx.stroke();
        ctx.strokeStyle = dye.body;
        ctx.lineWidth = 1.7 * R * ws;
        ctx.stroke();

        // Roundness: shade on the side away from the lamp, light on the side toward it.
        const lit = (v: number) => p.nx[v] * LIGHT_X + p.ny[v] * LIGHT_Y;
        offsetLine(ctx, p, (v) => -lit(v) * 0.52 * R * ws, run.closed);
        ctx.strokeStyle = dye.shade;
        ctx.globalAlpha = 0.5;
        ctx.lineWidth = 0.6 * R * ws;
        ctx.stroke();
        offsetLine(ctx, p, (v) => lit(v) * 0.28 * R * ws, run.closed);
        ctx.strokeStyle = dye.lit;
        ctx.globalAlpha = 0.55;
        ctx.lineWidth = 0.5 * R * ws;
        ctx.stroke();
        ctx.globalAlpha = 1;

        strands(ctx, rope, run, ws);
        if (run.segs.includes(0) || run.segs.includes(1)) whipping(ctx, rope, run, ws);
      }
    }
    ctx.lineCap = 'butt';
  }
}

/** Point and unit tangent at a position along the rope, in particles. */
function frame(rope: Rope, pos: number): [number, number, number, number] {
  const n = rope.n;
  const fl = Math.floor(pos);
  const i = ((fl % n) + n) % n;
  const j = (i + 1) % n;
  const f = pos - fl;
  const dx = rope.x[j] - rope.x[i];
  const dy = rope.y[j] - rope.y[i];
  const l = Math.hypot(dx, dy) || 1;
  return [rope.x[i] + dx * f, rope.y[i] + dy * f, dx / l, dy / l];
}

/**
 * The lay of the rope. Three strands wound in a helix show from above as curved grooves: steep
 * where the rope turns away at its edges and slanting across the crown, each strand a rounded
 * ridge between two grooves with the lamp catching its top.
 */
function strands(ctx: CanvasRenderingContext2D, rope: Rope, run: Run, ws: number): void {
  const along = (3 * PITCH) / (2 * Math.PI) / SEG;
  const us = [-0.93, -0.75, -0.45, -0.15, 0.15, 0.45, 0.75, 0.93];
  const dark = new Path2D();
  const light = new Path2D();
  const curve = (path: Path2D, centre: number, reach: number) => {
    for (let q = 0; q < us.length; q++) {
      const u = us[q];
      const [x, y, tx, ty] = frame(rope, centre + along * Math.asin(u));
      const X = x - ty * u * R * ws * reach;
      const Y = y + tx * u * R * ws * reach;
      if (q === 0) path.moveTo(X, Y);
      else path.lineTo(X, Y);
    }
  };
  const first = run.segs[0];
  const count = run.segs.length;
  // An open run's body reaches half a segment past its ends, over the neighbouring run; carry the
  // grooves that far too, so a strand crossing over keeps its lay all the way.
  const reach = run.closed ? 0 : 1.6 * SEG;
  const s0 = first * SEG - reach;
  const s1 = (first + count) * SEG + reach;
  for (let k = Math.ceil(s0 / PITCH); k * PITCH < s1; k++) {
    const c = (k * PITCH) / SEG;
    curve(dark, c, 0.98);
    curve(light, c + (0.5 * PITCH) / SEG, 0.8);
  }
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(46, 32, 18, 0.5)';
  ctx.lineWidth = 0.22 * R;
  ctx.stroke(dark);
  ctx.strokeStyle = 'rgba(255, 251, 240, 0.28)';
  ctx.lineWidth = 0.42 * R;
  ctx.stroke(light);
  ctx.lineCap = run.closed ? 'round' : 'butt';
}

/** Where the rope's two ends were spliced into a loop, a band of tarred whipping twine. */
function whipping(ctx: CanvasRenderingContext2D, rope: Rope, run: Run, ws: number): void {
  const { n, x, y } = rope;
  const a = 0;
  const b = 2 % n;
  if (!run.segs.includes(0) && !run.segs.includes(1)) return;
  ctx.lineCap = 'butt';
  ctx.beginPath();
  ctx.moveTo(x[a], y[a]);
  ctx.lineTo(x[1], y[1]);
  ctx.lineTo(x[b], y[b]);
  ctx.strokeStyle = '#3b2a1b';
  ctx.lineWidth = 2.08 * R * ws;
  ctx.stroke();
  ctx.strokeStyle = '#7a5a3a';
  ctx.lineWidth = 1.72 * R * ws;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(214, 178, 132, 0.45)';
  ctx.lineWidth = 0.5 * R * ws;
  ctx.stroke();
  // Turns of twine across the band.
  const turns = 11;
  ctx.strokeStyle = 'rgba(42, 27, 14, 0.55)';
  ctx.lineWidth = 0.12 * R;
  ctx.beginPath();
  for (let k = 0; k <= turns; k++) {
    const t = (k / turns) * 2;
    const i = Math.min(1, Math.floor(t));
    const f = t - i;
    const j = i + 1;
    const cx = x[i] + (x[j] - x[i]) * f;
    const cy = y[i] + (y[j] - y[i]) * f;
    const dx = x[j] - x[i];
    const dy = y[j] - y[i];
    const l = Math.hypot(dx, dy) || 1;
    const nx = -dy / l;
    const ny = dx / l;
    ctx.moveTo(cx - nx * R * ws, cy - ny * R * ws);
    ctx.lineTo(cx + nx * R * ws, cy + ny * R * ws);
  }
  ctx.stroke();
  ctx.lineCap = run.closed ? 'round' : 'butt';
}

export interface Fit {
  cx: number;
  cy: number;
  span: number;
}

/** Ease the card's framing of the rope toward where the rope is now. */
export function refit(rope: Rope, fit: Fit | null, aspect: number): Fit {
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (let i = 0; i < rope.n; i++) {
    x0 = Math.min(x0, rope.x[i]);
    x1 = Math.max(x1, rope.x[i]);
    y0 = Math.min(y0, rope.y[i]);
    y1 = Math.max(y1, rope.y[i]);
  }
  const target = { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, span: Math.max(x1 - x0, (y1 - y0) * aspect, 8 * R) };
  if (!fit) return target;
  const k = 0.18;
  return {
    cx: fit.cx + (target.cx - fit.cx) * k,
    cy: fit.cy + (target.cy - fit.cy) * k,
    span: fit.span + (target.span - fit.span) * k,
  };
}

/** Position along the rope, in particles, to a point. */
function at(rope: Rope, pos: number): [number, number] {
  const n = rope.n;
  const i = Math.floor(pos) % n;
  const j = (i + 1) % n;
  const f = pos - Math.floor(pos);
  return [rope.x[i] + (rope.x[j] - rope.x[i]) * f, rope.y[i] + (rope.y[j] - rope.y[i]) * f];
}

/**
 * The knot diagram in ink, as the tables draw it: one line, broken wherever it passes under.
 * With colours, each arc is inked in its dye.
 */
export function drawDiagram(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  rope: Rope,
  d: Diagram,
  fit: Fit,
  colours: Int16Array | null,
): void {
  ctx.clearRect(0, 0, w, h);
  const pad = Math.max(14, w * 0.09);
  const scale = (w - 2 * pad) / fit.span;
  const tx = (X: number) => w / 2 + (X - fit.cx) * scale;
  const ty = (Y: number) => h / 2 + (Y - fit.cy) * scale;
  const n = rope.n;
  const ink = '#1d2230';
  const lw = Math.max(1.6, Math.min(2.6, w / 130));
  const gap = lw * 3.4;
  const inkOf = (seg: number) => (colours ? DYE_INKS[colours[d.arcOfSegment[seg]] % DYE_INKS.length] : ink);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Smooth the polyline through segment midpoints.
  const mid = (i: number): [number, number] => {
    const j = (i + 1) % n;
    return [tx((rope.x[i] + rope.x[j]) / 2), ty((rope.y[i] + rope.y[j]) / 2)];
  };
  const stroke = (from: number, to: number, colour: string, width: number) => {
    ctx.beginPath();
    const [sx, sy] = mid(((from % n) + n) % n);
    ctx.moveTo(sx, sy);
    for (let k = from + 1; k <= to; k++) {
      const i = ((k % n) + n) % n;
      const [mx, my] = mid(i);
      ctx.quadraticCurveTo(tx(rope.x[i]), ty(rope.y[i]), mx, my);
    }
    ctx.strokeStyle = colour;
    ctx.lineWidth = width;
    ctx.stroke();
  };
  if (!colours) {
    stroke(0, n, ink, lw);
  } else {
    let s = 0;
    while (s < n) {
      let e = s;
      while (e + 1 < n && d.arcOfSegment[e + 1] === d.arcOfSegment[s]) e++;
      stroke(s - 1, e + 1, inkOf(s), lw);
      s = e + 1;
    }
  }

  // Each crossing: clear a gap through the strand below, then ink the strand on top across it.
  const paper = 'rgba(253, 249, 240, 1)';
  for (const c of d.crossings) {
    const a = c.over - 1.6 * (R / SEG);
    const b = c.over + 1.6 * (R / SEG);
    const steps = 8;
    const xs: number[] = [];
    const ys: number[] = [];
    for (let k = 0; k <= steps; k++) {
      const [X, Y] = at(rope, (((a + ((b - a) * k) / steps) % n) + n) % n);
      xs.push(tx(X));
      ys.push(ty(Y));
    }
    ctx.beginPath();
    ctx.moveTo(xs[0], ys[0]);
    for (let k = 1; k < xs.length; k++) ctx.lineTo(xs[k], ys[k]);
    ctx.lineCap = 'butt';
    ctx.strokeStyle = paper;
    ctx.lineWidth = gap;
    ctx.stroke();
    ctx.lineCap = 'round';
    ctx.strokeStyle = inkOf(Math.floor(c.over) % n);
    ctx.lineWidth = lw;
    ctx.stroke();
  }
}
