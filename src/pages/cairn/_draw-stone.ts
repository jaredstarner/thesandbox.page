// Painting a stone. Each rock type has one seamless texture tile, made once: speckled granite,
// foliated schist with mica glints, sugary quartzite with hairline cracks, banded gneiss, bedded
// sandstone, fine dolerite. A stone is its outline filled with its colour, the tile laid over it in
// overlay mode (turned with the stone, so grain follows the rock), lichen, then light from the sun's
// side in soft-light, a bevel on the edge, and snow lodged on faces that point up.

import { rng, type Kind, type Stone, type Pt } from './_shape';

export interface View {
  /** Device pixels per metre. */
  s: number;
  /** Screen position of the world origin, device pixels; y grows downward on screen. */
  ox: number;
  oy: number;
}

export interface Light {
  /** The direction light travels, on screen (x right, y down), unit length. */
  dx: number;
  dy: number;
  hi: string;
  lo: string;
  /** Shadow colour under stones. */
  shade: string;
}

export interface Pose {
  x: number;
  y: number;
  a: number;
}

export interface DrawOptions {
  shadow?: boolean;
  alpha?: number;
  /** Snow on upward faces, 0 to 1. */
  snow?: number;
  /** A ring round the stone, for the one you are looking at. */
  ring?: string | null;
}

const T = 512;
/** Tile pixels per metre: one tile covers half a metre of rock. */
const TILE_PER_M = 1024;

const tiles = new Map<Kind, HTMLCanvasElement>();
const patterns = new WeakMap<CanvasRenderingContext2D, Map<Kind, CanvasPattern>>();

function wrapEach(x: number, y: number, m: number, f: (x: number, y: number) => void): void {
  for (const dx of [-T, 0, T]) {
    for (const dy of [-T, 0, T]) {
      const px = x + dx;
      const py = y + dy;
      if (px < -m || px > T + m || py < -m || py > T + m) continue;
      f(px, py);
    }
  }
}

function mottle(g: CanvasRenderingContext2D, r: () => number, n: number, r0: number, r1: number, amp: number) {
  for (let i = 0; i < n; i++) {
    const x = r() * T;
    const y = r() * T;
    const rad = r0 + r() * (r1 - r0);
    const v = Math.round(128 + (r() * 2 - 1) * amp);
    wrapEach(x, y, rad, (px, py) => {
      const grd = g.createRadialGradient(px, py, 0, px, py, rad);
      grd.addColorStop(0, `rgba(${v},${v},${v},0.55)`);
      grd.addColorStop(1, `rgba(${v},${v},${v},0)`);
      g.fillStyle = grd;
      g.fillRect(px - rad, py - rad, rad * 2, rad * 2);
    });
  }
}

function dots(
  g: CanvasRenderingContext2D,
  r: () => number,
  n: number,
  colours: [string, number][],
  r0: number,
  r1: number,
) {
  for (let i = 0; i < n; i++) {
    let roll = r();
    let col = colours[0][0];
    for (const [c, w] of colours) {
      roll -= w;
      if (roll <= 0) {
        col = c;
        break;
      }
    }
    const x = r() * T;
    const y = r() * T;
    const rad = r0 + r() * (r1 - r0);
    const stretch = 0.6 + r() * 0.8;
    const turn = r() * Math.PI;
    g.fillStyle = col;
    wrapEach(x, y, rad * 2, (px, py) => {
      g.beginPath();
      g.ellipse(px, py, rad * stretch, rad / stretch, turn, 0, Math.PI * 2);
      g.fill();
    });
  }
}

function waveLine(
  g: CanvasRenderingContext2D,
  y0: number,
  amp: number,
  k: number,
  ph: number,
  k2: number,
  ph2: number,
) {
  g.beginPath();
  for (let x = 0; x <= T; x += 4) {
    const y =
      y0 + amp * Math.sin((x / T) * Math.PI * 2 * k + ph) + amp * 0.35 * Math.sin((x / T) * Math.PI * 2 * k2 + ph2);
    if (x === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
}

function makeTile(kind: Kind): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = T;
  c.height = T;
  const g = c.getContext('2d')!;
  const r = rng({ granite: 11, schist: 23, quartzite: 37, gneiss: 41, sandstone: 53, dolerite: 67 }[kind] * 7919 + 101);
  g.fillStyle = '#808080';
  g.fillRect(0, 0, T, T);
  if (kind === 'granite') {
    mottle(g, r, 60, 20, 80, 22);
    dots(
      g,
      r,
      3600,
      [
        ['rgba(36,34,34,0.85)', 0.46],
        ['rgba(225,225,222,0.75)', 0.32],
        ['rgba(206,150,132,0.7)', 0.22],
      ],
      0.9,
      3.4,
    );
  } else if (kind === 'schist') {
    mottle(g, r, 40, 30, 90, 16);
    for (let i = 0; i < 110; i++) {
      const y0 = r() * T;
      const amp = 1.5 + r() * 6;
      const k = 1 + Math.floor(r() * 3);
      const k2 = 3 + Math.floor(r() * 4);
      const ph = r() * 6.28;
      const ph2 = r() * 6.28;
      const light = r() < 0.5;
      g.strokeStyle = light ? `rgba(190,192,190,${0.25 + r() * 0.35})` : `rgba(60,62,60,${0.25 + r() * 0.4})`;
      g.lineWidth = 0.5 + r() * 2.2;
      for (const dy of [-T, 0, T]) {
        if (y0 + dy < -12 || y0 + dy > T + 12) continue;
        waveLine(g, y0 + dy, amp, k, ph, k2, ph2);
        g.stroke();
      }
    }
    dots(g, r, 1100, [['rgba(245,245,240,0.8)', 1]], 0.45, 1.1);
  } else if (kind === 'quartzite') {
    mottle(g, r, 50, 40, 120, 12);
    dots(
      g,
      r,
      7000,
      [
        ['rgba(150,150,150,0.45)', 0.5],
        ['rgba(108,108,108,0.4)', 0.5],
      ],
      0.6,
      1.4,
    );
    for (let i = 0; i < 4; i++) {
      const x = r() * T;
      const y = r() * T;
      const rad = 30 + r() * 60;
      wrapEach(x, y, rad, (px, py) => {
        const grd = g.createRadialGradient(px, py, 0, px, py, rad);
        grd.addColorStop(0, 'rgba(170,110,60,0.35)');
        grd.addColorStop(1, 'rgba(170,110,60,0)');
        g.fillStyle = grd;
        g.fillRect(px - rad, py - rad, rad * 2, rad * 2);
      });
    }
    g.strokeStyle = 'rgba(60,58,56,0.5)';
    for (let i = 0; i < 9; i++) {
      let x = r() * T;
      let y = r() * T;
      let dir = r() * Math.PI * 2;
      g.lineWidth = 0.7 + r() * 0.9;
      g.beginPath();
      g.moveTo(x, y);
      const steps = 10 + Math.floor(r() * 30);
      for (let j = 0; j < steps; j++) {
        dir += (r() - 0.5) * 0.9;
        x += Math.cos(dir) * 6;
        y += Math.sin(dir) * 6;
        g.lineTo(x, y);
      }
      g.stroke();
    }
  } else if (kind === 'gneiss') {
    mottle(g, r, 30, 30, 90, 14);
    let y = 0;
    while (y < T) {
      const th = 4 + r() * 34;
      const roll = r();
      if (roll < 0.62) {
        const dark = roll < 0.32;
        const k = 1 + Math.floor(r() * 2);
        const amp = 3 + r() * 9;
        const ph = r() * 6.28;
        g.fillStyle = dark ? `rgba(46,44,42,${0.4 + r() * 0.25})` : `rgba(210,208,204,${0.35 + r() * 0.3})`;
        g.beginPath();
        for (let x = 0; x <= T; x += 4) {
          const yy = y + amp * Math.sin((x / T) * Math.PI * 2 * k + ph);
          if (x === 0) g.moveTo(x, yy);
          else g.lineTo(x, yy);
        }
        for (let x = T; x >= 0; x -= 4) {
          const yy = y + th + amp * Math.sin((x / T) * Math.PI * 2 * k + ph + 0.4);
          g.lineTo(x, yy);
        }
        g.closePath();
        g.fill();
      }
      y += th;
    }
    dots(
      g,
      r,
      1800,
      [
        ['rgba(30,30,30,0.6)', 0.5],
        ['rgba(230,230,226,0.55)', 0.5],
      ],
      0.6,
      2,
    );
  } else if (kind === 'sandstone') {
    let y = 0;
    while (y < T) {
      const th = 3 + r() * 16;
      const v = Math.round(128 + (r() * 2 - 1) * 26);
      g.fillStyle = `rgba(${v},${v},${v},0.55)`;
      g.fillRect(0, y, T, th);
      y += th;
    }
    mottle(g, r, 40, 30, 100, 14);
    dots(
      g,
      r,
      6000,
      [
        ['rgba(160,160,160,0.35)', 0.5],
        ['rgba(96,96,96,0.35)', 0.5],
      ],
      0.5,
      1.2,
    );
    dots(g, r, 220, [['rgba(70,40,26,0.55)', 1]], 1, 3.2);
  } else {
    mottle(g, r, 50, 30, 100, 16);
    dots(
      g,
      r,
      8000,
      [
        ['rgba(40,40,40,0.6)', 0.55],
        ['rgba(170,170,168,0.55)', 0.45],
      ],
      0.5,
      1.3,
    );
  }
  return c;
}

function patternFor(ctx: CanvasRenderingContext2D, kind: Kind): CanvasPattern {
  let m = patterns.get(ctx);
  if (!m) {
    m = new Map();
    patterns.set(ctx, m);
  }
  let p = m.get(kind);
  if (!p) {
    let tile = tiles.get(kind);
    if (!tile) {
      tile = makeTile(kind);
      tiles.set(kind, tile);
    }
    p = ctx.createPattern(tile, 'repeat')!;
    m.set(kind, p);
  }
  return p;
}

/** The stone's corners on screen. */
export function screenPoints(stone: Stone, pose: Pose, v: View): Pt[] {
  const c = Math.cos(pose.a);
  const s = Math.sin(pose.a);
  return stone.verts.map(([x, y]) => {
    const wx = pose.x + x * c - y * s;
    const wy = pose.y + x * s + y * c;
    return [v.ox + wx * v.s, v.oy - wy * v.s] as Pt;
  });
}

export function roundedPath(pts: Pt[], radius: number): Path2D {
  const p = new Path2D();
  const n = pts.length;
  const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const start = mid(pts[n - 1], pts[0]);
  p.moveTo(start[0], start[1]);
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const prev = pts[(i + n - 1) % n];
    const next = pts[(i + 1) % n];
    const e = Math.min(Math.hypot(a[0] - prev[0], a[1] - prev[1]), Math.hypot(next[0] - a[0], next[1] - a[1]));
    p.arcTo(a[0], a[1], next[0], next[1], Math.min(radius, e * 0.32));
  }
  p.closePath();
  return p;
}

export function stonePath(stone: Stone, pose: Pose, v: View): Path2D {
  return roundedPath(screenPoints(stone, pose, v), 0.014 * v.s);
}

const LICHEN = {
  map: { fill: 'rgba(176,182,104,0.78)', edge: 'rgba(40,38,30,0.6)' },
  crust: { fill: 'rgba(214,211,198,0.62)', edge: null },
  orange: { fill: 'rgba(204,146,70,0.72)', edge: null },
};

export function drawStone(
  ctx: CanvasRenderingContext2D,
  stone: Stone,
  pose: Pose,
  v: View,
  light: Light,
  opts: DrawOptions = {},
): Path2D {
  const pts = screenPoints(stone, pose, v);
  const path = roundedPath(pts, 0.014 * v.s);
  const cx = v.ox + pose.x * v.s;
  const cy = v.oy - pose.y * v.s;
  const R = stone.r * v.s;
  ctx.save();
  ctx.globalAlpha = opts.alpha ?? 1;

  // Body colour, with a soft shadow on whatever lies beneath and away from the light.
  if (opts.shadow !== false) {
    ctx.shadowColor = light.shade;
    ctx.shadowBlur = Math.max(2, 0.03 * v.s);
    ctx.shadowOffsetX = light.dx * 0.012 * v.s;
    ctx.shadowOffsetY = Math.max(0.006, light.dy * 0.014) * v.s;
  }
  ctx.fillStyle = stone.tint;
  ctx.fill(path);
  ctx.shadowColor = 'transparent';

  // Texture, turned and offset with the stone.
  const pat = patternFor(ctx, stone.kind);
  const k = v.s / TILE_PER_M;
  pat.setTransform(
    new DOMMatrix()
      .translate(cx, cy)
      .rotate((-(pose.a + stone.grain) * 180) / Math.PI)
      .scale(k)
      .translate(-stone.patX, -stone.patY),
  );
  ctx.globalCompositeOperation = 'overlay';
  ctx.fillStyle = pat;
  ctx.fill(path);
  ctx.globalCompositeOperation = 'source-over';

  ctx.save();
  ctx.clip(path);

  // Lichen.
  if (stone.lichen.length && v.s > 40) {
    const c = Math.cos(pose.a);
    const s = Math.sin(pose.a);
    for (const l of stone.lichen) {
      const wx = pose.x + l.x * c - l.y * s;
      const wy = pose.y + l.x * s + l.y * c;
      const lx = v.ox + wx * v.s;
      const ly = v.oy - wy * v.s;
      const rr = l.r * v.s;
      const style = LICHEN[l.kind];
      ctx.beginPath();
      const n = l.lobes.length;
      for (let i = 0; i <= n; i++) {
        const t = (i / n) * Math.PI * 2;
        const q = rr * l.lobes[i % n];
        const x = lx + Math.cos(t) * q;
        const y = ly + Math.sin(t) * q;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fillStyle = style.fill;
      ctx.fill();
      if (style.edge) {
        ctx.strokeStyle = style.edge;
        ctx.lineWidth = Math.max(0.8, 0.003 * v.s);
        ctx.stroke();
      }
    }
  }

  // Light from the sun's side, then form: a stone is rounder than its outline, so it darkens toward
  // the rim and catches a broad highlight toward the light.
  const sx = cx - light.dx * R;
  const sy = cy - light.dy * R;
  const ex = cx + light.dx * R;
  const ey = cy + light.dy * R;
  const grd = ctx.createLinearGradient(sx, sy, ex, ey);
  grd.addColorStop(0, light.hi);
  grd.addColorStop(0.5, 'rgba(128,128,128,0)');
  grd.addColorStop(1, light.lo);
  ctx.globalCompositeOperation = 'soft-light';
  ctx.fillStyle = grd;
  ctx.fill(path);
  const hx = cx - light.dx * R * 0.35;
  const hy = cy - light.dy * R * 0.35;
  const form = ctx.createRadialGradient(hx, hy, R * 0.05, cx, cy, R * 1.05);
  form.addColorStop(0, light.hi);
  form.addColorStop(0.45, 'rgba(128,128,128,0)');
  ctx.fillStyle = form;
  ctx.fill(path);
  ctx.globalCompositeOperation = 'multiply';
  const rim = ctx.createRadialGradient(hx, hy, R * 0.35, cx, cy, R * 1.02);
  rim.addColorStop(0, 'rgba(255,255,255,0)');
  rim.addColorStop(0.75, 'rgba(150,145,140,0.35)');
  rim.addColorStop(1, 'rgba(70,64,60,0.75)');
  ctx.fillStyle = rim;
  ctx.fill(path);
  ctx.globalCompositeOperation = 'source-over';

  // Bevel: a lit lip on the sun side, a dark one on the far side.
  const bw = Math.max(1.2, 0.009 * v.s);
  const bev = ctx.createLinearGradient(sx, sy, ex, ey);
  bev.addColorStop(0, 'rgba(255,250,238,0.4)');
  bev.addColorStop(0.45, 'rgba(255,255,255,0)');
  bev.addColorStop(0.55, 'rgba(0,0,0,0)');
  bev.addColorStop(1, 'rgba(10,8,6,0.6)');
  ctx.strokeStyle = bev;
  ctx.lineWidth = bw * 2;
  ctx.stroke(path);
  ctx.restore();

  ctx.strokeStyle = 'rgba(22,18,14,0.45)';
  ctx.lineWidth = Math.max(0.8, 0.0025 * v.s);
  ctx.stroke(path);

  // Snow sits on the faces that point up.
  if (opts.snow && opts.snow > 0.05) {
    const th = 0.014 * v.s * opts.snow;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const ex2 = b[0] - a[0];
      const ey2 = b[1] - a[1];
      const len = Math.hypot(ex2, ey2);
      if (len < 2) continue;
      // Outward normal in screen space: the world outline runs counter-clockwise with y up, so on
      // screen (y down) the outside is to the left of each edge.
      const nx = -ey2 / len;
      const ny = ex2 / len;
      const up = -ny;
      if (up < 0.8) continue;
      // A lens of snow along the face: thick in the middle, gone at the corners.
      const mx = (a[0] + b[0]) / 2 + nx * th * 0.55;
      const my = (a[1] + b[1]) / 2 + ny * th * 0.55;
      const t0x = a[0] + (b[0] - a[0]) * 0.12;
      const t0y = a[1] + (b[1] - a[1]) * 0.12;
      const t1x = a[0] + (b[0] - a[0]) * 0.88;
      const t1y = a[1] + (b[1] - a[1]) * 0.88;
      ctx.fillStyle = 'rgba(244,247,250,0.92)';
      ctx.beginPath();
      ctx.moveTo(t0x, t0y);
      ctx.quadraticCurveTo(mx + nx * th * 0.5, my + ny * th * 0.5, t1x, t1y);
      ctx.quadraticCurveTo(mx - nx * th * 0.3, my - ny * th * 0.3, t0x, t0y);
      ctx.fill();
    }
  }

  if (opts.ring) {
    ctx.shadowColor = opts.ring;
    ctx.shadowBlur = 10;
    ctx.strokeStyle = opts.ring;
    ctx.lineWidth = Math.max(2, 0.008 * v.s);
    ctx.stroke(path);
  }
  ctx.restore();
  return path;
}

/** A picture of a stone on its own, for the scree tray. */
export function thumbnail(stone: Stone, w: number, h: number, dpr: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.round(w * dpr);
  c.height = Math.round(h * dpr);
  const ctx = c.getContext('2d')!;
  // Bigger stones look bigger, but small ones stay large enough to see their shape.
  const shown = w * dpr * 0.86 * Math.sqrt(stone.len / 0.37);
  const scale = Math.min(shown / stone.len, (h * dpr * 0.86) / (stone.r * 2));
  const v: View = { s: scale, ox: c.width / 2, oy: c.height / 2 };
  drawStone(
    ctx,
    stone,
    { x: 0, y: 0, a: 0 },
    v,
    {
      dx: 0.55,
      dy: 0.83,
      hi: 'rgba(255,246,228,0.85)',
      lo: 'rgba(10,14,30,0.75)',
      shade: 'rgba(0,0,0,0.45)',
    },
    { shadow: true },
  );
  return c;
}
