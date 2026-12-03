// Paints the board's top, its walls, and the pieces' faces into canvases.
// Every material is grown from tileable value noise: shell with growth lines,
// lapis lazuli with calcite veins and pyrite, red limestone, and bitumen.

import { MARGIN, BOARD_W, BOARD_H } from './_layout';

type RGB = [number, number, number];

function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Value noise that wraps every `period` lattice cells. */
function lattice(period: number, rand: () => number) {
  const g = new Float32Array(period * period);
  for (let i = 0; i < g.length; i++) g[i] = rand();
  return (x: number, y: number) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const fx = x - xi;
    const fy = y - yi;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const x0 = ((xi % period) + period) % period;
    const y0 = ((yi % period) + period) % period;
    const x1 = (x0 + 1) % period;
    const y1 = (y0 + 1) % period;
    const a = g[y0 * period + x0];
    const b = g[y0 * period + x1];
    const c = g[y1 * period + x0];
    const d = g[y1 * period + x1];
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };
}

/** Tileable fractal noise over a square of `size` pixels, about 0..1. */
function fbm(size: number, base: number, octaves: number, seed: number) {
  const rand = mulberry(seed);
  const layers = Array.from({ length: octaves }, (_, i) => lattice(base << i, rand));
  return (x: number, y: number) => {
    let v = 0;
    let amp = 0.5;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      const f = (base << i) / size;
      v += layers[i](x * f, y * f) * amp;
      norm += amp;
      amp *= 0.5;
    }
    return v / norm;
  };
}

const TILE = 384;

function tile(paint: (data: Uint8ClampedArray, size: number) => void): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = TILE;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(TILE, TILE);
  paint(img.data, TILE);
  ctx.putImageData(img, 0, 0);
  return c;
}

const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);
const mix = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

function shellTile(seed: number) {
  const n1 = fbm(TILE, 4, 4, seed);
  const n2 = fbm(TILE, 3, 3, seed + 7);
  const grain = mulberry(seed + 13);
  return tile((d, size) => {
    const light: RGB = [241, 233, 214];
    const warm: RGB = [222, 205, 172];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const m = n1(x, y);
        // Growth bands: contour lines of a slow field.
        const band = n2(x, y) * 22;
        const f = band - Math.floor(band);
        const line = Math.exp(-((f - 0.5) ** 2) / 0.004) * 0.5 + Math.exp(-((f - 0.2) ** 2) / 0.0015) * 0.25;
        let c = mix(light, warm, Math.min(1, Math.max(0, (m - 0.38) * 1.6)));
        c = mix(c, [196, 178, 146], line * 0.32);
        const g = (grain() - 0.5) * 7;
        const i = (y * size + x) * 4;
        d[i] = clamp(c[0] + g);
        d[i + 1] = clamp(c[1] + g);
        d[i + 2] = clamp(c[2] + g * 0.8);
        d[i + 3] = 255;
      }
    }
  });
}

function lapisTile(seed: number) {
  const n1 = fbm(TILE, 6, 4, seed);
  const n2 = fbm(TILE, 3, 4, seed + 3);
  const fleck = mulberry(seed + 11);
  return tile((d, size) => {
    const deep: RGB = [22, 36, 104];
    const mid: RGB = [36, 64, 160];
    const bright: RGB = [58, 92, 196];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const m = n1(x, y);
        let c = m < 0.5 ? mix(deep, mid, m / 0.5) : mix(mid, bright, (m - 0.5) / 0.5);
        // Calcite veins along a ridge of the second field.
        const v = Math.abs(n2(x, y) - 0.5);
        if (v < 0.03) c = mix(c, [168, 178, 205], (1 - v / 0.03) * 0.55);
        const i = (y * size + x) * 4;
        const g = (fleck() - 0.5) * 9;
        d[i] = clamp(c[0] + g);
        d[i + 1] = clamp(c[1] + g);
        d[i + 2] = clamp(c[2] + g);
        d[i + 3] = 255;
      }
    }
    // Pyrite: small gold flecks, a few of them catching the light.
    for (let k = 0; k < 260; k++) {
      const x = Math.floor(fleck() * size);
      const y = Math.floor(fleck() * size);
      const r = fleck() < 0.85 ? 1 : 2;
      const shine = fleck();
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (dx * dx + dy * dy > r * r) continue;
          const xx = (x + dx + size) % size;
          const yy = (y + dy + size) % size;
          const i = (yy * size + xx) * 4;
          const gold: RGB = shine > 0.8 ? [250, 226, 150] : [196, 160, 78];
          d[i] = gold[0];
          d[i + 1] = gold[1];
          d[i + 2] = gold[2];
        }
      }
    }
  });
}

function redTile(seed: number) {
  const n1 = fbm(TILE, 5, 4, seed);
  const speck = mulberry(seed + 5);
  return tile((d, size) => {
    const a: RGB = [150, 58, 36];
    const b: RGB = [190, 92, 58];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const c = mix(a, b, n1(x, y));
        const g = (speck() - 0.5) * 12;
        const pale = speck() < 0.006 ? 40 : 0;
        const i = (y * size + x) * 4;
        d[i] = clamp(c[0] + g + pale);
        d[i + 1] = clamp(c[1] + g + pale * 0.8);
        d[i + 2] = clamp(c[2] + g + pale * 0.7);
        d[i + 3] = 255;
      }
    }
  });
}

function bitumenTile(seed: number) {
  const n1 = fbm(TILE, 4, 3, seed);
  const grain = mulberry(seed + 2);
  return tile((d, size) => {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const m = n1(x, y);
        const g = (grain() - 0.5) * 5;
        const i = (y * size + x) * 4;
        d[i] = clamp(18 + m * 16 + g);
        d[i + 1] = clamp(14 + m * 12 + g);
        d[i + 2] = clamp(11 + m * 9 + g);
        d[i + 3] = 255;
      }
    }
  });
}

function shaleTile(seed: number) {
  const n1 = fbm(TILE, 5, 4, seed);
  const n2 = fbm(TILE, 2, 3, seed + 9);
  const grain = mulberry(seed + 4);
  return tile((d, size) => {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const m = n1(x, y);
        const layer = Math.sin(n2(x, y) * 40) * 0.5 + 0.5;
        const g = (grain() - 0.5) * 6;
        const i = (y * size + x) * 4;
        const v = 30 + m * 22 + layer * 8 + g;
        d[i] = clamp(v + 2);
        d[i + 1] = clamp(v);
        d[i + 2] = clamp(v - 2);
        d[i + 3] = 255;
      }
    }
  });
}

export interface Materials {
  shell: HTMLCanvasElement[];
  lapis: HTMLCanvasElement;
  red: HTMLCanvasElement;
  bitumen: HTMLCanvasElement;
  shale: HTMLCanvasElement;
}

let cached: Materials | null = null;

export function materials(): Materials {
  if (!cached) {
    cached = {
      shell: [shellTile(11), shellTile(29), shellTile(47)],
      lapis: lapisTile(5),
      red: redTile(17),
      bitumen: bitumenTile(23),
      shale: shaleTile(31),
    };
  }
  return cached;
}

// Squares are named by their ornament.
type Ornament = 'rosette' | 'eyes' | 'five' | 'nine' | 'saw';

/** Ornament of each square, [row][col]; null where the board has no square. */
export const ORNAMENTS: (Ornament | null)[][] = [
  ['rosette', 'eyes', 'five', 'eyes', null, null, 'rosette', 'nine'],
  ['five', 'nine', 'eyes', 'rosette', 'saw', 'saw', 'eyes', 'five'],
  ['rosette', 'eyes', 'five', 'eyes', null, null, 'rosette', 'nine'],
];

/** The board's outline, in squares, margin included. */
export function outline(): [number, number][] {
  const M = MARGIN;
  return [
    [0, 0],
    [4 + 2 * M, 0],
    [4 + 2 * M, 1],
    [6, 1],
    [6, 0],
    [8 + 2 * M, 0],
    [8 + 2 * M, 3 + 2 * M],
    [6, 3 + 2 * M],
    [6, 2 + 2 * M],
    [4 + 2 * M, 2 + 2 * M],
    [4 + 2 * M, 3 + 2 * M],
    [0, 3 + 2 * M],
  ];
}

interface Pen {
  ctx: CanvasRenderingContext2D;
  /** Device pixels per square. */
  k: number;
  mats: Materials;
  rand: () => number;
  light: { x: number; y: number };
}

function pattern(p: Pen, src: HTMLCanvasElement, ox = 0, oy = 0) {
  const pat = p.ctx.createPattern(src, 'repeat')!;
  pat.setTransform(new DOMMatrix().translateSelf(ox, oy).scaleSelf(1 / p.k, 1 / p.k));
  return pat;
}

function incise(p: Pen, path: Path2D, width = 0.012) {
  const { ctx, light } = p;
  ctx.save();
  // A cut line: dark in the groove, a hairline of light on the wall the lamp reaches.
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(255, 249, 236, 0.4)';
  ctx.lineWidth = width * 0.55;
  ctx.translate(light.x * width * 0.45, light.y * width * 0.45);
  ctx.stroke(path);
  ctx.restore();
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(42, 28, 16, 0.82)';
  ctx.lineWidth = width;
  ctx.stroke(path);
  ctx.restore();
}

/** Lays an inlay of `mat` into `path`, with a bitumen joint around it. */
function inlay(p: Pen, path: Path2D, mat: HTMLCanvasElement) {
  const { ctx } = p;
  ctx.save();
  ctx.fillStyle = pattern(p, mat, p.rand() * 4, p.rand() * 4);
  ctx.fill(path);
  // Inlays sit a hair proud and catch the light on one side.
  ctx.clip(path);
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.lineWidth = 0.02;
  ctx.translate(-p.light.x * 0.008, -p.light.y * 0.008);
  ctx.stroke(path);
  ctx.restore();
  ctx.save();
  ctx.strokeStyle = 'rgba(24, 16, 10, 0.85)';
  ctx.lineWidth = 0.008;
  ctx.stroke(path);
  ctx.restore();
}

const circle = (x: number, y: number, r: number) => {
  const path = new Path2D();
  path.arc(x, y, r, 0, Math.PI * 2);
  return path;
};

function eye(p: Pen, x: number, y: number, r: number) {
  incise(p, circle(x, y, r));
  inlay(p, circle(x, y, r * 0.74), p.mats.lapis);
  const ring = new Path2D();
  ring.arc(x, y, r * 0.42, 0, Math.PI * 2);
  p.ctx.save();
  p.ctx.fillStyle = pattern(p, p.mats.shell[1], p.rand() * 3, p.rand() * 3);
  p.ctx.fill(ring);
  p.ctx.restore();
  incise(p, ring, 0.007);
  inlay(p, circle(x, y, r * 0.2), p.mats.red);
}

function rosette(p: Pen, cx: number, cy: number) {
  const R = 0.36;
  incise(p, circle(cx, cy, R + 0.035), 0.01);
  inlay(p, circle(cx, cy, R), p.mats.lapis);
  // Eight shell petals laid over the lapis.
  const petals = new Path2D();
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4 - Math.PI / 2;
    const tip = { x: cx + Math.cos(a) * R * 0.94, y: cy + Math.sin(a) * R * 0.94 };
    const w = 0.42;
    const side = (s: number) => ({
      x: cx + Math.cos(a + s * w) * R * 0.5,
      y: cy + Math.sin(a + s * w) * R * 0.5,
    });
    const l = side(-1);
    const r = side(1);
    const petal = new Path2D();
    petal.moveTo(cx, cy);
    petal.quadraticCurveTo(l.x, l.y, tip.x, tip.y);
    petal.quadraticCurveTo(r.x, r.y, cx, cy);
    petals.addPath(petal);
  }
  p.ctx.save();
  p.ctx.fillStyle = pattern(p, p.mats.shell[2], p.rand() * 3, p.rand() * 3);
  p.ctx.fill(petals);
  p.ctx.restore();
  incise(p, petals, 0.008);
  // Midribs.
  const ribs = new Path2D();
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4 - Math.PI / 2;
    ribs.moveTo(cx + Math.cos(a) * R * 0.2, cy + Math.sin(a) * R * 0.2);
    ribs.lineTo(cx + Math.cos(a) * R * 0.78, cy + Math.sin(a) * R * 0.78);
  }
  incise(p, ribs, 0.005);
  inlay(p, circle(cx, cy, 0.085), p.mats.red);
  p.ctx.save();
  p.ctx.fillStyle = pattern(p, p.mats.shell[0]);
  p.ctx.fill(circle(cx, cy, 0.032));
  p.ctx.restore();
  incise(p, circle(cx, cy, 0.032), 0.005);
  // Red triangles in the corners of the plaque.
  const h = 0.4;
  const t = 0.15;
  for (const [sx, sy] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ]) {
    const tri = new Path2D();
    const x0 = cx + sx * h;
    const y0 = cy + sy * h;
    tri.moveTo(x0, y0);
    tri.lineTo(x0 - sx * t, y0);
    tri.lineTo(x0, y0 - sy * t);
    tri.closePath();
    inlay(p, tri, p.mats.red);
  }
}

function saw(p: Pen, cx: number, cy: number) {
  const n = 4;
  const span = 0.7;
  const step = span / n;
  const x0 = cx - span / 2;
  const y0 = cy - span / 2;
  for (let row = 0; row < n; row++) {
    const mat = row % 2 === 0 ? p.mats.lapis : p.mats.red;
    for (let col = 0; col < n; col++) {
      const tri = new Path2D();
      const bx = x0 + col * step;
      const by = y0 + (row + 1) * step;
      tri.moveTo(bx + 0.006, by - 0.004);
      tri.lineTo(bx + step - 0.006, by - 0.004);
      tri.lineTo(bx + step / 2, by - step + 0.01);
      tri.closePath();
      inlay(p, tri, mat);
    }
  }
  const frame = new Path2D();
  frame.rect(x0 - 0.02, y0 - 0.02, span + 0.04, span + 0.04);
  incise(p, frame, 0.008);
}

function ornament(p: Pen, kind: Ornament, cx: number, cy: number) {
  switch (kind) {
    case 'rosette':
      rosette(p, cx, cy);
      break;
    case 'eyes':
      for (const [dx, dy] of [
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ])
        eye(p, cx + dx * 0.19, cy + dy * 0.19, 0.13);
      break;
    case 'five':
      for (const [dx, dy] of [
        [0, 0],
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ]) {
        const x = cx + dx * 0.24;
        const y = cy + dy * 0.24;
        incise(p, circle(x, y, 0.09), 0.008);
        inlay(p, circle(x, y, 0.066), p.mats.lapis);
        p.ctx.save();
        p.ctx.fillStyle = pattern(p, p.mats.shell[0], p.rand() * 2, 0);
        p.ctx.fill(circle(x, y, 0.024));
        p.ctx.restore();
      }
      break;
    case 'nine':
      for (let i = 0; i < 9; i++) {
        const gx = (i % 3) - 1;
        const gy = Math.floor(i / 3) - 1;
        const x = cx + gx * 0.235;
        const y = cy + gy * 0.235;
        const mat = (gx + gy) % 2 === 0 ? p.mats.red : p.mats.lapis;
        incise(p, circle(x, y, 0.078), 0.007);
        inlay(p, circle(x, y, 0.058), mat);
      }
      break;
    case 'saw':
      saw(p, cx, cy);
      break;
  }
}

function plaque(p: Pen, x: number, y: number, kind: Ornament) {
  const { ctx, rand, light } = p;
  const g = 0.045;
  const s = 1 - 2 * g;
  const px = x + g;
  const py = y + g;
  const shape = new Path2D();
  shape.roundRect(px, py, s, s, 0.02);
  ctx.save();
  ctx.fillStyle = pattern(p, p.mats.shell[Math.floor(rand() * 3)], rand() * 6, rand() * 6);
  ctx.fill(shape);
  // Each plaque has aged a little differently.
  ctx.fillStyle = `rgba(${150 + rand() * 40}, ${110 + rand() * 30}, 60, ${0.04 + rand() * 0.08})`;
  ctx.fill(shape);
  ctx.restore();

  ctx.save();
  ctx.clip(shape);
  const border = new Path2D();
  border.rect(px + 0.05, py + 0.05, s - 0.1, s - 0.1);
  incise(p, border, 0.009);
  ornament(p, kind, x + 0.5, y + 0.5);
  // Chips and a hairline crack or two.
  for (let i = 0; i < 3; i++) {
    if (rand() < 0.45) continue;
    const edge = Math.floor(rand() * 4);
    const t = 0.1 + rand() * 0.8;
    const cx = edge === 0 ? px + t * s : edge === 1 ? px + s : edge === 2 ? px + t * s : px;
    const cy = edge === 0 ? py : edge === 1 ? py + t * s : edge === 2 ? py + s : py + t * s;
    ctx.fillStyle = 'rgba(70, 50, 30, 0.55)';
    ctx.beginPath();
    ctx.ellipse(cx, cy, 0.012 + rand() * 0.02, 0.008 + rand() * 0.012, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  if (rand() < 0.35) {
    const crack = new Path2D();
    let cx = px + rand() * s;
    let cy = py;
    crack.moveTo(cx, cy);
    const steps = 6 + Math.floor(rand() * 6);
    for (let i = 0; i < steps; i++) {
      cx += (rand() - 0.5) * 0.08;
      cy += s / steps;
      crack.lineTo(cx, cy);
    }
    ctx.strokeStyle = 'rgba(60, 42, 26, 0.35)';
    ctx.lineWidth = 0.004;
    ctx.stroke(crack);
  }
  // The plaque's bevel: lit on the lamp side, shaded on the far side.
  const bevel = 0.03;
  const lit = ctx.createLinearGradient(
    x + 0.5 - light.x * 0.5,
    y + 0.5 - light.y * 0.5,
    x + 0.5 + light.x * 0.5,
    y + 0.5 + light.y * 0.5,
  );
  lit.addColorStop(0, 'rgba(255, 250, 238, 0.5)');
  lit.addColorStop(0.5, 'rgba(255, 250, 238, 0)');
  lit.addColorStop(0.5, 'rgba(30, 20, 10, 0)');
  lit.addColorStop(1, 'rgba(30, 20, 10, 0.55)');
  ctx.strokeStyle = lit;
  ctx.lineWidth = bevel;
  ctx.stroke(shape);
  ctx.restore();
}

function border(p: Pen) {
  const pts = outline();
  const M = MARGIN;
  const { ctx, mats, rand } = p;
  for (let i = 0; i < pts.length; i++) {
    const [ax, ay] = pts[i];
    const [bx, by] = pts[(i + 1) % pts.length];
    const len = Math.hypot(bx - ax, by - ay);
    const ux = (bx - ax) / len;
    const uy = (by - ay) / len;
    // Inward normal: the outline runs clockwise on screen.
    const nx = -uy;
    const ny = ux;
    const count = Math.max(1, Math.round(len / 0.16));
    const step = len / count;
    for (let k = 0; k < count; k++) {
      const t0 = k * step + 0.012;
      const t1 = (k + 1) * step - 0.012;
      const d0 = M * 0.27;
      const d1 = M * 0.73;
      const quad = new Path2D();
      quad.moveTo(ax + ux * t0 + nx * d0, ay + uy * t0 + ny * d0);
      quad.lineTo(ax + ux * t1 + nx * d0, ay + uy * t1 + ny * d0);
      quad.lineTo(ax + ux * t1 + nx * d1, ay + uy * t1 + ny * d1);
      quad.lineTo(ax + ux * t0 + nx * d1, ay + uy * t0 + ny * d1);
      quad.closePath();
      const which = k % 4;
      const mat = which === 1 ? mats.lapis : which === 3 ? mats.red : mats.shell[k % 3];
      inlay(p, quad, mat);
    }
    void rand;
  }
  // A thin shell fillet at the very edge.
  const edge = new Path2D();
  pts.forEach(([x, y], i) => (i ? edge.lineTo(x, y) : edge.moveTo(x, y)));
  edge.closePath();
  ctx.save();
  ctx.strokeStyle = 'rgba(214, 198, 166, 0.55)';
  ctx.lineWidth = 0.014;
  ctx.stroke(edge);
  ctx.restore();
}

/** Paints the board top into `canvas`, sized in device pixels already. */
export function paintBoard(canvas: HTMLCanvasElement, light: { x: number; y: number }, seed = 3) {
  const ctx = canvas.getContext('2d')!;
  const k = canvas.width / BOARD_W;
  const p: Pen = { ctx, k, mats: materials(), rand: mulberry(seed), light };
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(k, 0, 0, k, 0, 0);

  const pts = outline();
  const shape = new Path2D();
  pts.forEach(([x, y], i) => (i ? shape.lineTo(x, y) : shape.moveTo(x, y)));
  shape.closePath();
  ctx.save();
  ctx.clip(shape);
  ctx.fillStyle = pattern(p, p.mats.bitumen);
  ctx.fillRect(0, 0, BOARD_W, BOARD_H);

  border(p);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 8; c++) {
      const kind = ORNAMENTS[r][c];
      if (kind) plaque(p, MARGIN + c, MARGIN + r, kind);
    }
  }

  // Lamplight across the whole top: warm near the lamp, falling off away from it.
  const cx = BOARD_W / 2;
  const cy = BOARD_H / 2;
  const reach = Math.hypot(BOARD_W, BOARD_H) * 0.62;
  const lamp = ctx.createRadialGradient(
    cx - light.x * reach * 0.55,
    cy - light.y * reach * 0.55,
    0.2,
    cx - light.x * reach * 0.3,
    cy - light.y * reach * 0.3,
    reach * 1.05,
  );
  lamp.addColorStop(0, 'rgba(255, 214, 150, 0.16)');
  lamp.addColorStop(0.45, 'rgba(255, 200, 130, 0.04)');
  lamp.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = lamp;
  ctx.globalCompositeOperation = 'soft-light';
  ctx.fillRect(0, 0, BOARD_W, BOARD_H);
  ctx.globalCompositeOperation = 'source-over';
  const fall = ctx.createRadialGradient(
    cx - light.x * reach * 0.35,
    cy - light.y * reach * 0.35,
    reach * 0.25,
    cx,
    cy,
    reach * 1.1,
  );
  fall.addColorStop(0, 'rgba(10, 6, 2, 0)');
  fall.addColorStop(1, 'rgba(10, 6, 2, 0.42)');
  ctx.fillStyle = fall;
  ctx.fillRect(0, 0, BOARD_W, BOARD_H);

  // The edge of the box catches light on the lamp side.
  ctx.restore();
  ctx.save();
  ctx.lineWidth = 0.02;
  ctx.strokeStyle = 'rgba(255, 236, 200, 0.18)';
  ctx.translate(light.x * 0.004, light.y * 0.004);
  ctx.stroke(shape);
  ctx.restore();
}

/** A strip of the box's side: bitumen with a band of lapis and shell triangles. */
export function wallTexture(k: number, height: number): string {
  const c = document.createElement('canvas');
  const w = Math.round(k);
  const h = Math.max(4, Math.round(k * height));
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const mats = materials();
  const p: Pen = { ctx, k, mats, rand: mulberry(9), light: { x: 0, y: -1 } };
  ctx.setTransform(k, 0, 0, k, 0, 0);
  ctx.fillStyle = pattern(p, mats.bitumen);
  ctx.fillRect(0, 0, 1, height);
  const n = 5;
  const step = 1 / n;
  const top = height * 0.24;
  const bottom = height * 0.76;
  for (let i = 0; i < n; i++) {
    const up = new Path2D();
    up.moveTo(i * step + 0.008, bottom);
    up.lineTo((i + 1) * step - 0.008, bottom);
    up.lineTo((i + 0.5) * step, top);
    up.closePath();
    inlay(p, up, mats.lapis);
    const down = new Path2D();
    down.moveTo((i + 0.5) * step + 0.008, top);
    down.lineTo((i + 1.5) * step - 0.008, top);
    down.lineTo((i + 1) * step, bottom);
    down.closePath();
    inlay(p, down, mats.shell[i % 3]);
  }
  // The other half of the shell triangle that wraps around the tile edge.
  const wrap = new Path2D();
  wrap.moveTo(-0.5 * step + 0.008, top);
  wrap.lineTo(0.5 * step - 0.008, top);
  wrap.lineTo(0, bottom);
  wrap.closePath();
  inlay(p, wrap, mats.shell[0]);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = 'rgba(214, 198, 166, 0.5)';
  ctx.fillRect(0, 0, w, Math.max(1, k * 0.012));
  return c.toDataURL();
}

/** A piece's face: a disc with five inlaid dots. */
export function pieceFace(
  px: number,
  side: 0 | 1,
  light: { x: number; y: number },
  seed: number,
  inlaid = true,
): string {
  const c = document.createElement('canvas');
  c.width = c.height = px;
  const ctx = c.getContext('2d')!;
  const mats = materials();
  const k = px;
  const p: Pen = { ctx, k, mats, rand: mulberry(seed), light };
  ctx.setTransform(k, 0, 0, k, 0, 0);
  const disc = circle(0.5, 0.5, 0.5);
  ctx.save();
  ctx.clip(disc);
  ctx.fillStyle = pattern(p, side === 0 ? mats.shell[seed % 3] : mats.shale, p.rand() * 2, p.rand() * 2);
  ctx.fillRect(0, 0, 1, 1);
  // A shallow dome: lit toward the lamp, shaded away from it.
  const dome = ctx.createRadialGradient(0.5 - light.x * 0.22, 0.5 - light.y * 0.22, 0.02, 0.5, 0.5, 0.56);
  if (side === 0) {
    dome.addColorStop(0, 'rgba(255, 252, 244, 0.45)');
    dome.addColorStop(0.6, 'rgba(255, 252, 244, 0)');
    dome.addColorStop(1, 'rgba(60, 40, 20, 0.35)');
  } else {
    dome.addColorStop(0, 'rgba(255, 240, 220, 0.2)');
    dome.addColorStop(0.55, 'rgba(255, 240, 220, 0)');
    dome.addColorStop(1, 'rgba(0, 0, 0, 0.45)');
  }
  ctx.fillStyle = dome;
  ctx.fillRect(0, 0, 1, 1);
  // The underside is plain; only the top carries the ring and five dots.
  if (inlaid) {
    incise(p, circle(0.5, 0.5, 0.43), 0.014);
    for (const [dx, dy] of [
      [0, 0],
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ]) {
      const dot = circle(0.5 + dx * 0.19, 0.5 + dy * 0.19, 0.068);
      if (side === 0) inlay(p, dot, mats.bitumen);
      else inlay(p, dot, mats.shell[(dx + 2) % 3]);
    }
  }
  ctx.restore();
  // Rim.
  ctx.save();
  ctx.strokeStyle = side === 0 ? 'rgba(120, 96, 64, 0.6)' : 'rgba(0, 0, 0, 0.7)';
  ctx.lineWidth = 0.02;
  ctx.stroke(circle(0.5, 0.5, 0.49));
  ctx.restore();
  return c.toDataURL();
}
