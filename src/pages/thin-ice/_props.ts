// Things the lake is dressed with: a tree atlas painted on a canvas, the noise
// every shader leans on, and the timber of two jetties and a cottage.
import { random, type Lake, type Mark } from './_lake';

const CELL = 256;
const CELL_H = 512;

/** Tiling smooth noise, four independent channels, as bytes. */
export function paintNoise(size = 256): Uint8Array<ArrayBuffer> {
  const rand = random(77);
  const out = new Uint8Array(size * size * 4);
  for (let ch = 0; ch < 4; ch++) {
    const sum = new Float32Array(size * size);
    let amp = 1;
    for (let cells = 8; cells <= 128; cells *= 2) {
      const grid = Float32Array.from({ length: cells * cells }, rand);
      const step = size / cells;
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) {
          const gx = x / step;
          const gy = y / step;
          const i = Math.floor(gx);
          const j = Math.floor(gy);
          const u = (gx - i) ** 2 * (3 - 2 * (gx - i));
          const v = (gy - j) ** 2 * (3 - 2 * (gy - j));
          const at = (a: number, b: number) => grid[(b % cells) * cells + (a % cells)];
          const top = at(i, j) * (1 - u) + at(i + 1, j) * u;
          const low = at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u;
          sum[y * size + x] += (top * (1 - v) + low * v) * amp;
        }
      amp *= 0.52;
    }
    let lo = Infinity;
    let hi = -Infinity;
    for (const v of sum) {
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
    for (let i = 0; i < sum.length; i++) out[i * 4 + ch] = Math.round(((sum[i] - lo) / (hi - lo)) * 255);
  }
  return out;
}

/** Eight trees side by side. Red is snow, green is how pale the bark is, alpha is the tree. */
export function paintTrees(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = CELL * 8;
  canvas.height = CELL_H;
  const ctx = canvas.getContext('2d')!;
  const rand = random(5);
  const between = (a: number, b: number) => a + (b - a) * rand();
  const dark = (g = 0) => `rgb(0 ${Math.round(g * 255)} 0)`;

  const spruce = (ox: number, width: number, gaps: number) => {
    const mid = ox + CELL / 2;
    const foot = CELL_H - 4;
    ctx.strokeStyle = dark(0.1);
    ctx.lineCap = 'round';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(mid, foot);
    ctx.lineTo(mid + between(-3, 3), 22);
    ctx.stroke();
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(mid, 60);
    ctx.lineTo(mid, 6);
    ctx.stroke();
    for (let y = 16; y < foot - 34; y += between(5, 9) * gaps) {
      const t = (y - 10) / (foot - 10);
      const reach = (6 + width * t ** 0.82) * between(0.62, 1.12);
      for (const side of [-1, 1]) {
        const far = reach * between(0.72, 1.1);
        const droop = far * between(0.22, 0.48) + 2;
        const steps = Math.max(Math.round(far / 5), 2);
        for (let i = 0; i <= steps; i++) {
          const u = i / steps;
          const x = mid + side * far * u;
          const yy = y + droop * u ** 1.4 - (u > 0.8 ? (u - 0.8) * 14 : 0);
          const hang = (1 - u * 0.55) * between(5, 12) * (0.5 + t * 0.8);
          ctx.strokeStyle = dark(between(0, 0.16));
          ctx.lineWidth = between(1.6, 3.4);
          ctx.beginPath();
          ctx.moveTo(x, yy);
          ctx.lineTo(x + side * between(-1, 6), yy + hang);
          ctx.stroke();
        }
        if (rand() < 0.72) {
          ctx.strokeStyle = `rgb(${Math.round(between(120, 255))} 30 0)`;
          ctx.lineWidth = between(1.4, 3.6) * (0.5 + t * 0.6);
          const a = between(0.12, 0.4);
          const b = between(0.55, 0.98);
          ctx.beginPath();
          ctx.moveTo(mid + side * far * a, y + droop * a ** 1.4 - 1);
          ctx.quadraticCurveTo(
            mid + side * far * ((a + b) / 2),
            y + droop * ((a + b) / 2) ** 1.4 - 2,
            mid + side * far * b,
            y + droop * b ** 1.4 - 1,
          );
          ctx.stroke();
        }
      }
    }
  };

  const branch = (x: number, y: number, angle: number, length: number, width: number, pale: number, depth: number) => {
    const nx = x + Math.cos(angle) * length;
    const ny = y + Math.sin(angle) * length;
    ctx.strokeStyle = dark(pale);
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo((x + nx) / 2 + between(-4, 4), (y + ny) / 2, nx, ny);
    ctx.stroke();
    if (depth <= 0) return;
    const forks = depth > 3 ? 2 : 3;
    for (let i = 0; i < forks; i++)
      branch(
        nx,
        ny,
        angle + between(-0.55, 0.55) + (angle > -Math.PI / 2 ? 0.05 : -0.05),
        length * between(0.62, 0.86),
        width * 0.62,
        pale * 0.7,
        depth - 1,
      );
  };

  const clip = (cell: number, draw: (ox: number) => void) => {
    ctx.save();
    ctx.beginPath();
    ctx.rect(cell * CELL + 2, 0, CELL - 4, CELL_H);
    ctx.clip();
    draw(cell * CELL);
    ctx.restore();
  };
  clip(0, (ox) => spruce(ox, 78, 1));
  clip(1, (ox) => spruce(ox, 60, 1.1));
  clip(2, (ox) => spruce(ox, 94, 1.05));
  clip(3, (ox) => spruce(ox, 68, 1.35));
  // A pine: bare trunk, a ragged crown.
  clip(4, (ox) => {
    const mid = ox + CELL / 2;
    ctx.lineCap = 'round';
    ctx.strokeStyle = dark(0.45);
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(mid, CELL_H);
    ctx.quadraticCurveTo(mid + 10, 260, mid - 4, 70);
    ctx.stroke();
    for (let i = 0; i < 26; i++) {
      const y = between(30, 235);
      const side = rand() < 0.5 ? -1 : 1;
      const far = between(22, 88) * (0.5 + 0.5 * Math.sin(((y - 10) / 235) * Math.PI));
      ctx.strokeStyle = dark(0.2);
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(mid, y + 14);
      ctx.lineTo(mid + side * far, y);
      ctx.stroke();
      for (let n = 0; n < 34; n++) {
        const px = mid + side * far * between(0.35, 1.12);
        const py = y + between(-13, 9);
        ctx.strokeStyle = rand() < 0.14 ? `rgb(${Math.round(between(110, 230))} 20 0)` : dark(between(0, 0.14));
        ctx.lineWidth = between(1.5, 3);
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + between(-10, 10), py - between(2, 10));
        ctx.stroke();
      }
    }
  });
  for (const cell of [5, 6])
    clip(cell, (ox) => {
      ctx.lineCap = 'round';
      branch(ox + CELL / 2, CELL_H, -Math.PI / 2 + between(-0.05, 0.05), 128, 8, 0.9, 6);
    });
  // Reeds: this cell is shown three times wider than it is painted.
  clip(7, (ox) => {
    ctx.lineCap = 'round';
    for (let i = 0; i < 40; i++) {
      const x = ox + between(22, CELL - 22);
      const top = between(40, 330);
      const bend = between(-26, 26);
      ctx.strokeStyle = dark(between(0.3, 1));
      ctx.lineWidth = between(1.8, 3.4);
      ctx.beginPath();
      ctx.moveTo(x, CELL_H);
      ctx.quadraticCurveTo(x, (CELL_H + top) / 2, x + bend, top);
      ctx.stroke();
      if (rand() < 0.5) {
        ctx.lineWidth = between(4, 7);
        ctx.beginPath();
        ctx.moveTo(x + bend, top);
        ctx.lineTo(x + bend * 1.35, top + between(14, 44));
        ctx.stroke();
      }
    }
  });
  return canvas;
}

type Vec = [number, number, number];
type Place = (f: number, y: number, s: number) => Vec;

export interface Timber {
  /** Triangles as position, normal, colour, light given off: ten floats a corner. */
  data: Float32Array<ArrayBuffer>;
  lantern: Vec;
  windows: Vec[];
  chimney: Vec;
}

export function buildTimber(lake: Lake): Timber {
  const out: number[] = [];
  const quad = (a: Vec, b: Vec, c: Vec, d: Vec, color: Vec, light = 0) => {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    for (const p of [a, b, c, a, c, d]) out.push(...p, n[0] / l, n[1] / l, n[2] / l, ...color, light);
  };
  const boards = (a: Vec, b: Vec, c: Vec, d: Vec, from: number, to: number) => {
    for (const [p, w] of [
      [a, from],
      [b, to],
      [c, to],
      [a, from],
      [c, to],
      [d, from],
    ] as const)
      out.push(...p, 0, 1, 0, 0.115, 0.092, 0.07, w);
  };
  /** A frame standing at a mark: f runs from inland out over the lake, s to its right. */
  const frame =
    (m: Mark): Place =>
    (f, y, s) => [m.x + m.dx * f - m.dz * s, y, m.z + m.dz * f + m.dx * s];
  const box = (at: Place, [f0, f1]: number[], [y0, y1]: number[], [s0, s1]: number[], color: Vec, light = 0) => {
    quad(at(f0, y1, s1), at(f1, y1, s1), at(f1, y1, s0), at(f0, y1, s0), color, light);
    quad(at(f0, y0, s0), at(f1, y0, s0), at(f1, y0, s1), at(f0, y0, s1), color, light);
    quad(at(f1, y0, s0), at(f1, y1, s0), at(f1, y1, s1), at(f1, y0, s1), color, light);
    quad(at(f0, y0, s1), at(f0, y1, s1), at(f0, y1, s0), at(f0, y0, s0), color, light);
    quad(at(f0, y0, s0), at(f0, y1, s0), at(f1, y1, s0), at(f1, y0, s0), color, light);
    quad(at(f1, y0, s1), at(f1, y1, s1), at(f0, y1, s1), at(f0, y0, s1), color, light);
  };
  const wood: Vec = [0.115, 0.092, 0.07];
  const post: Vec = [0.08, 0.066, 0.052];
  const pier = (m: Mark) => {
    const at = frame(m);
    box(at, [-13, 0], [0.46, 0.51], [-0.85, 0.85], wood);
    // The walking surface: its negative "light" counts metres along, for the gaps between boards.
    const deck = (f: number, s: number) => at(f, 0.514, s);
    for (const [a, b] of [
      [-13, -6.5],
      [-6.5, 0],
    ])
      boards(deck(a, 0.85), deck(b, 0.85), deck(b, -0.85), deck(a, -0.85), a - 1, b - 1);
    for (let f = -12; f <= 0; f += 3.9)
      for (const s of [-0.86, 0.78]) box(at, [f, f + 0.13], [-0.1, 0.78], [s, s + 0.13], post);
    for (const s of [-0.7, 0.62]) box(at, [-13, 0], [0.36, 0.46], [s, s + 0.08], post);
    return at;
  };
  pier(lake.start);
  const at = pier(lake.end);
  // The lamp, on a post at the jetty's end.
  box(at, [-0.5, -0.4], [0.4, 2.35], [0.66, 0.76], wood);
  box(at, [-0.53, -0.1], [2.35, 2.42], [0.67, 0.75], wood);
  const lantern = at(-0.2, 2.14, 0.71);
  box(at, [-0.28, -0.12], [2.04, 2.24], [0.63, 0.79], [1, 0.62, 0.26], 5.5);
  box(at, [-0.3, -0.1], [2.24, 2.31], [0.61, 0.81], [0.04, 0.04, 0.04]);

  // The cottage, side on to the lake.
  const red: Vec = [0.2, 0.032, 0.022];
  const white: Vec = [0.42, 0.42, 0.4];
  const roof: Vec = [0.055, 0.05, 0.05];
  const f0 = -29;
  const f1 = -24;
  const mid = (f0 + f1) / 2;
  const w = 4.1;
  const eave = 2.9;
  const top = 5;
  box(at, [f0, f1], [-0.2, eave], [-w, w], red);
  for (const s of [-w, w]) quad(at(f0, eave, s), at(mid, top, s), at(mid, top, s), at(f1, eave, s), red);
  const e = w + 0.4;
  quad(
    at(f1 + 0.5, eave - 0.2, e),
    at(f1 + 0.5, eave - 0.2, -e),
    at(mid, top + 0.16, -e),
    at(mid, top + 0.16, e),
    roof,
  );
  quad(
    at(f0 - 0.5, eave - 0.2, -e),
    at(f0 - 0.5, eave - 0.2, e),
    at(mid, top + 0.16, e),
    at(mid, top + 0.16, -e),
    roof,
  );
  box(at, [mid - 0.35, mid + 0.35], [4.4, 6], [1.5, 2.2], [0.12, 0.09, 0.08]);
  for (const s of [-w, w - 0.14]) box(at, [f1, f1 + 0.04], [0, eave], [s, s + 0.14], white);
  const windows: Vec[] = [];
  for (const s of [-2.5, 2.3]) {
    box(at, [f1, f1 + 0.05], [0.95, 2.2], [s - 0.62, s + 0.62], white);
    box(at, [f1 + 0.05, f1 + 0.07], [1.05, 2.1], [s - 0.52, s + 0.52], [1, 0.56, 0.2], 1.5);
    box(at, [f1 + 0.07, f1 + 0.09], [1.05, 2.1], [s - 0.03, s + 0.03], white);
    box(at, [f1 + 0.07, f1 + 0.09], [1.55, 1.6], [s - 0.52, s + 0.52], white);
    windows.push(at(f1 + 0.4, 1.6, s));
  }
  box(at, [f1, f1 + 0.05], [0, 2.1], [-0.5, 0.5], [0.06, 0.07, 0.06]);
  return { data: new Float32Array(out), lantern, windows, chimney: at(mid, 6.1, 1.85) };
}
