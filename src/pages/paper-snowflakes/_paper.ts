// Paper: the stocks on offer, their grain, and the sheet canvases every view is cut from.

import { inverse, RAD, wedgePoly, type Facet, type FoldSpec, type Mat, type Pt } from './_geom';
import { cutPoly, type Cut } from './_cuts';

export interface PaperStock {
  id: 'copy' | 'tracing' | 'red' | 'blue';
  name: string;
  front: string;
  back: string;
  /** Opacity of one layer. */
  alpha: number;
  grain: 'fine' | 'cloud' | 'washi';
}

export const PAPERS: PaperStock[] = [
  { id: 'copy', name: 'Copy paper', front: '#f6f2e9', back: '#f1ede4', alpha: 1, grain: 'fine' },
  { id: 'tracing', name: 'Tracing paper', front: '#eef2f2', back: '#e9eeee', alpha: 0.5, grain: 'cloud' },
  { id: 'red', name: 'Red origami paper', front: '#c2303a', back: '#f4efe5', alpha: 1, grain: 'washi' },
  { id: 'blue', name: 'Indigo origami paper', front: '#2d4f86', back: '#f2eee6', alpha: 1, grain: 'washi' },
];

function noiseRng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const grainCache = new Map<string, HTMLCanvasElement>();

/** A tile of grain to lay over a base colour: light and dark flecks, clouds, or fibres. */
function grainTile(kind: PaperStock['grain']): HTMLCanvasElement {
  const hit = grainCache.get(kind);
  if (hit) return hit;
  const size = kind === 'washi' ? 512 : 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const rand = noiseRng(kind.length * 7919);
  if (kind === 'fine' || kind === 'cloud') {
    // Tileable value noise at two scales plus per-pixel fleck.
    const img = g.createImageData(size, size);
    const lattice = (cells: number) => {
      const v = Array.from({ length: cells * cells }, () => rand());
      return (x: number, y: number) => {
        const fx = (x / size) * cells;
        const fy = (y / size) * cells;
        const ix = Math.floor(fx);
        const iy = Math.floor(fy);
        const tx = fx - ix;
        const ty = fy - iy;
        const sx = tx * tx * (3 - 2 * tx);
        const sy = ty * ty * (3 - 2 * ty);
        const at = (i: number, j: number) => v[((j + cells) % cells) * cells + ((i + cells) % cells)];
        const a = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * sx;
        const b = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * sx;
        return a + (b - a) * sy;
      };
    };
    const big = lattice(kind === 'cloud' ? 6 : 8);
    const small = lattice(32);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const n =
          kind === 'cloud'
            ? (big(x, y) - 0.5) * 0.9 + (small(x, y) - 0.5) * 0.3 + (rand() - 0.5) * 0.25
            : (big(x, y) - 0.5) * 0.35 + (small(x, y) - 0.5) * 0.35 + (rand() - 0.5) * 0.6;
        const i = (y * size + x) * 4;
        const light = n > 0;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = light ? 255 : 40;
        img.data[i + 3] = Math.min(255, Math.abs(n) * (kind === 'cloud' ? 70 : 46));
      }
    }
    g.putImageData(img, 0, 0);
  } else {
    // Washi: long kozo fibres, light and dark, drawn wrapped so the tile repeats.
    g.lineCap = 'round';
    for (let i = 0; i < 900; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const len = 6 + rand() * 46;
      const a = rand() * Math.PI * 2;
      const bend = (rand() - 0.5) * 0.9;
      const light = rand() < 0.62;
      g.strokeStyle = light ? `rgba(255,255,255,${0.05 + rand() * 0.12})` : `rgba(20,10,0,${0.03 + rand() * 0.06})`;
      g.lineWidth = 0.4 + rand() * 0.9;
      for (const ox of [-size, 0, size]) {
        for (const oy of [-size, 0, size]) {
          g.beginPath();
          g.moveTo(x + ox, y + oy);
          g.quadraticCurveTo(
            x + ox + Math.cos(a + bend) * len * 0.5,
            y + oy + Math.sin(a + bend) * len * 0.5,
            x + ox + Math.cos(a) * len,
            y + oy + Math.sin(a) * len,
          );
          g.stroke();
        }
      }
    }
    const img = g.getImageData(0, 0, size, size);
    for (let i = 0; i < img.data.length; i += 4) {
      if (rand() < 0.5) continue;
      const n = (rand() - 0.5) * 30;
      if (img.data[i + 3] === 0) {
        img.data[i] = img.data[i + 1] = img.data[i + 2] = n > 0 ? 255 : 30;
        img.data[i + 3] = Math.abs(n);
      }
    }
    g.putImageData(img, 0, 0);
  }
  grainCache.set(kind, c);
  return c;
}

export function swatch(p: PaperStock): string {
  return p.front;
}

/** Sheet coordinates to canvas pixels for an N-pixel sheet. */
function pixels(N: number): [number, number, number, number, number, number] {
  return [N / 2, 0, 0, -N / 2, N / 2, N / 2];
}

export function tracePoly(ctx: CanvasRenderingContext2D, poly: Pt[]) {
  ctx.moveTo(poly[0][0], poly[0][1]);
  for (let i = 1; i < poly.length; i++) ctx.lineTo(poly[i][0], poly[i][1]);
  ctx.closePath();
}

/**
 * The whole sheet as it would lie opened out, front and back, plus a black
 * silhouette for shading and shadows. Every view draws pieces of these.
 */
export class Sheet {
  front: HTMLCanvasElement;
  back: HTMLCanvasElement;
  sil: HTMLCanvasElement;
  mask: HTMLCanvasElement;
  constructor(public N: number) {
    const make = () => {
      const c = document.createElement('canvas');
      c.width = c.height = N;
      return c;
    };
    this.front = make();
    this.back = make();
    this.sil = make();
    this.mask = make();
  }

  /**
   * Redraws the sheet. Each cut is copied once per layer of the fold: into the sheet
   * through that layer's inverse placement, clipped to the wedge so a copy never
   * spills into its neighbour's sector.
   */
  render(spec: FoldSpec, folded: Facet[], paper: PaperStock, cuts: Cut[], creased: boolean) {
    const N = this.N;
    const P = pixels(N);
    const m = this.mask.getContext('2d')!;
    m.setTransform(1, 0, 0, 1, 0, 0);
    m.clearRect(0, 0, N, N);
    if (cuts.length) {
      const wedge = wedgePoly(spec, 1.4 / (N / 2));
      const polys = cuts.map(cutPoly);
      const seen: Mat[] = [];
      for (const f of folded) {
        if (seen.some((s) => s.every((v, i) => Math.abs(v - f.m[i]) < 1e-6))) continue;
        seen.push(f.m);
        const inv = inverse(f.m);
        m.save();
        // pixels <- sheet <- world
        m.setTransform(
          P[0] * inv[0] + P[2] * inv[1],
          P[1] * inv[0] + P[3] * inv[1],
          P[0] * inv[2] + P[2] * inv[3],
          P[1] * inv[2] + P[3] * inv[3],
          P[4],
          P[5],
        );
        m.beginPath();
        tracePoly(m, wedge);
        m.clip();
        m.beginPath();
        for (const poly of polys) tracePoly(m, poly);
        m.fillStyle = '#000';
        m.fill('nonzero');
        m.restore();
      }
    }

    const paint = (canvas: HTMLCanvasElement, colour: string, side: number) => {
      const g = canvas.getContext('2d')!;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalCompositeOperation = 'source-over';
      g.globalAlpha = 1;
      g.clearRect(0, 0, N, N);
      g.fillStyle = colour;
      g.fillRect(0, 0, N, N);
      // Grain.
      const tile = grainTile(paper.grain);
      const pat = g.createPattern(tile, 'repeat');
      if (pat) {
        const k = N / 2048;
        pat.setTransform(new DOMMatrix([k * 1.6, 0, 0, k * 1.6, side * 37, side * 91]));
        g.fillStyle = pat;
        g.fillRect(0, 0, N, N);
      }
      if (creased) this.creases(g, spec, side);
      if (colour !== '#000') {
        // A barely-there fall of light across the sheet.
        const lg = g.createLinearGradient(0, 0, N, N);
        lg.addColorStop(0, 'rgba(255,250,240,0.06)');
        lg.addColorStop(1, 'rgba(30,20,10,0.05)');
        g.fillStyle = lg;
        g.fillRect(0, 0, N, N);
      }
      g.globalCompositeOperation = 'destination-out';
      g.drawImage(this.mask, 0, 0);
      g.globalCompositeOperation = 'source-over';
      if (paper.alpha < 1 && colour !== '#000') {
        g.globalCompositeOperation = 'destination-in';
        g.fillStyle = `rgba(0,0,0,${paper.alpha})`;
        g.fillRect(0, 0, N, N);
        g.globalCompositeOperation = 'source-over';
      }
    };
    paint(this.front, paper.front, 0);
    paint(this.back, paper.back, 1);
    const s = this.sil.getContext('2d')!;
    s.setTransform(1, 0, 0, 1, 0, 0);
    s.globalCompositeOperation = 'source-over';
    s.clearRect(0, 0, N, N);
    s.fillStyle = '#000';
    s.fillRect(0, 0, N, N);
    s.globalCompositeOperation = 'destination-out';
    s.drawImage(this.mask, 0, 0);
    s.globalCompositeOperation = 'source-over';
  }

  /** Creases along every mirror line, and the faint alternation of a sheet that has been folded flat. */
  private creases(g: CanvasRenderingContext2D, spec: FoldSpec, side: number) {
    const N = this.N;
    const c = N / 2;
    const dirs = spec.mirrors.flatMap((a) => [a, a + 180]).sort((x, y) => x - y);
    for (let i = 0; i < dirs.length; i++) {
      const a = dirs[i] * RAD;
      const b = dirs[(i + 1) % dirs.length] * RAD + (i === dirs.length - 1 ? Math.PI * 2 : 0);
      g.beginPath();
      g.moveTo(c, c);
      g.arc(c, c, N, -a, -b, true);
      g.closePath();
      g.fillStyle = (i + side) % 2 ? 'rgba(255,252,245,0.05)' : 'rgba(40,30,20,0.035)';
      g.fill();
    }
    const w = Math.max(1, N / 1024);
    for (const a of spec.mirrors) {
      const dx = Math.cos(a * RAD) * N;
      const dy = -Math.sin(a * RAD) * N;
      const nx = -dy / N;
      const ny = dx / N;
      g.lineWidth = w * 1.6;
      g.strokeStyle = 'rgba(40,30,20,0.09)';
      g.beginPath();
      g.moveTo(c - dx, c - dy);
      g.lineTo(c + dx, c + dy);
      g.stroke();
      g.lineWidth = w;
      g.strokeStyle = 'rgba(255,255,255,0.28)';
      g.beginPath();
      g.moveTo(c - dx + nx * w * 1.5, c - dy + ny * w * 1.5);
      g.lineTo(c + dx + nx * w * 1.5, c + dy + ny * w * 1.5);
      g.stroke();
    }
  }
}

/** Canvas pixels of a sheet to sheet coordinates. */
export function sheetToWorldPixels(N: number): [number, number, number, number, number, number] {
  return [2 / N, 0, 0, -2 / N, -1, 1];
}
