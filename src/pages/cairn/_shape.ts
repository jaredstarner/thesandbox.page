// Stones as numbers: every stone on the hill grows from one 31-bit seed, so the relay only has to
// carry the seed and where the stone came to rest. Rock types follow what lies about on Highland
// summits: Moine and Dalradian schist, quartzite, granite, banded gneiss, Torridonian sandstone,
// and the odd dark dolerite. No DOM here, so a Node bench can use it too.

export type Kind = 'granite' | 'schist' | 'quartzite' | 'gneiss' | 'sandstone' | 'dolerite';

export type Pt = [number, number];

export interface Lichen {
  x: number;
  y: number;
  r: number;
  kind: 'map' | 'crust' | 'orange';
  /** Outline wobble, one value per lobe. */
  lobes: number[];
}

export interface Stone {
  seed: number;
  kind: Kind;
  /** Convex outline in metres, counter-clockwise, centroid at the origin, long axis along x. */
  verts: Pt[];
  /** Farthest corner from the centroid. */
  r: number;
  /** Longest dimension, metres. */
  len: number;
  /** Area, square metres. */
  area: number;
  /** Base colour, #rrggbb. */
  tint: string;
  /** Where in its rock's pattern tile the stone was cut from, in tile pixels, and the grain's turn. */
  patX: number;
  patY: number;
  grain: number;
  lichen: Lichen[];
}

/** A small, fast, seeded generator (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A string to a 31-bit seed (FNV-1a). */
export function hashSeed(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 1;
}

interface KindSpec {
  kind: Kind;
  weight: number;
  /** Short over long axis. */
  aspect: [number, number];
  /** Superellipse exponent: under 2 is pointed, over 2 is blocky. */
  exp: [number, number];
  /** Points around the outline before the hull. */
  pts: [number, number];
  /** Radial roughness. */
  rough: number;
  tints: string[];
  /** Chance of lichen on a stone picked from the scree. */
  lichen: number;
}

const KINDS: KindSpec[] = [
  {
    kind: 'schist',
    weight: 0.27,
    aspect: [0.3, 0.55],
    exp: [2.6, 4.2],
    pts: [7, 10],
    rough: 0.1,
    tints: ['#8b8e86', '#7e8681', '#95928a', '#7b807d', '#8f9690'],
    lichen: 0.45,
  },
  {
    kind: 'granite',
    weight: 0.24,
    aspect: [0.6, 0.9],
    exp: [2.1, 2.9],
    pts: [10, 12],
    rough: 0.06,
    tints: ['#ab9c93', '#b9a69a', '#a09894', '#c4a693', '#b39a8c'],
    lichen: 0.4,
  },
  {
    kind: 'quartzite',
    weight: 0.16,
    aspect: [0.5, 0.82],
    exp: [1.55, 2.3],
    pts: [6, 9],
    rough: 0.14,
    tints: ['#d6cfbf', '#cdc6b5', '#ddd6c9', '#c9bfa9', '#d2c8b6'],
    lichen: 0.25,
  },
  {
    kind: 'gneiss',
    weight: 0.14,
    aspect: [0.45, 0.78],
    exp: [2.2, 3.2],
    pts: [8, 11],
    rough: 0.08,
    tints: ['#918b84', '#9b958c', '#85827c', '#8d8780'],
    lichen: 0.4,
  },
  {
    kind: 'sandstone',
    weight: 0.12,
    aspect: [0.34, 0.6],
    exp: [3.0, 4.6],
    pts: [8, 10],
    rough: 0.06,
    tints: ['#9b604a', '#8b5745', '#a5705a', '#80503f', '#96644f'],
    lichen: 0.3,
  },
  {
    kind: 'dolerite',
    weight: 0.07,
    aspect: [0.55, 0.85],
    exp: [2.0, 2.8],
    pts: [8, 11],
    rough: 0.09,
    tints: ['#57544f', '#5e5b56', '#4c4b48', '#625e57'],
    lichen: 0.5,
  },
];

export const KIND_NAMES: Record<Kind, string> = {
  granite: 'granite',
  schist: 'schist',
  quartzite: 'quartzite',
  gneiss: 'gneiss',
  sandstone: 'sandstone',
  dolerite: 'dolerite',
};

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Andrew's monotone chain; returns the hull counter-clockwise. */
function hull(points: Pt[]): Pt[] {
  const p = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: Pt[] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: Pt[] = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  upper.pop();
  lower.pop();
  return lower.concat(upper);
}

function areaCentroid(v: Pt[]): { area: number; cx: number; cy: number } {
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < v.length; i++) {
    const [x0, y0] = v[i];
    const [x1, y1] = v[(i + 1) % v.length];
    const c = x0 * y1 - x1 * y0;
    a += c;
    cx += (x0 + x1) * c;
    cy += (y0 + y1) * c;
  }
  a /= 2;
  return { area: a, cx: cx / (6 * a), cy: cy / (6 * a) };
}

/** Drop corners that sit too close to a neighbour or barely turn, so the physics hull stays clean. */
function tidy(v: Pt[], minEdge: number): Pt[] {
  const out = v.slice();
  let changed = true;
  while (changed && out.length > 4) {
    changed = false;
    for (let i = 0; i < out.length; i++) {
      const a = out[(i + out.length - 1) % out.length];
      const b = out[i];
      const c = out[(i + 1) % out.length];
      const e1x = b[0] - a[0];
      const e1y = b[1] - a[1];
      const e2x = c[0] - b[0];
      const e2y = c[1] - b[1];
      const l1 = Math.hypot(e1x, e1y);
      const turn = Math.abs(Math.atan2(e1x * e2y - e1y * e2x, e1x * e2x + e1y * e2y));
      if (l1 < minEdge || turn < 0.07) {
        out.splice(i, 1);
        changed = true;
        break;
      }
    }
  }
  return out;
}

export interface StoneOptions {
  /** Size range override, metres. Footing stones are bigger than anything you can carry. */
  size?: [number, number];
  /** Force lichen on or off. */
  lichen?: boolean;
}

export function makeStone(seed: number, opts: StoneOptions = {}): Stone {
  const r = rng(seed);
  let pick = r() * KINDS.reduce((s, k) => s + k.weight, 0);
  let spec = KINDS[0];
  for (const k of KINDS) {
    pick -= k.weight;
    if (pick <= 0) {
      spec = k;
      break;
    }
  }
  const [s0, s1] = opts.size ?? [0.13, 0.36];
  const len = lerp(s0, s1, Math.pow(r(), 1.5));
  const aspect = lerp(spec.aspect[0], spec.aspect[1], r());
  const e = lerp(spec.exp[0], spec.exp[1], r());
  const n = Math.round(lerp(spec.pts[0], spec.pts[1] + 0.99, r()));
  const a = len / 2;
  const b = (len * aspect) / 2;
  // A slight skew so stones aren't mirror-symmetric.
  const skew = (r() - 0.5) * 0.35;
  const raw: Pt[] = [];
  const phase = r() * Math.PI * 2;
  for (let i = 0; i < n; i++) {
    const t = phase + ((i + (r() - 0.5) * 0.7) / n) * Math.PI * 2;
    const c = Math.cos(t);
    const s = Math.sin(t);
    const rad = Math.pow(Math.pow(Math.abs(c / a), e) + Math.pow(Math.abs(s / b), e), -1 / e);
    const k = 1 + spec.rough * (r() * 2 - 1);
    const x = c * rad * k;
    const y = s * rad * k;
    raw.push([x + y * skew, y]);
  }
  let verts = tidy(hull(raw), Math.max(0.018, len * 0.08));
  if (verts.length > 12) verts = verts.slice(0, 12);
  const { area, cx, cy } = areaCentroid(verts);
  verts = verts.map(([x, y]) => [x - cx, y - cy] as Pt);
  let far = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  for (const [x, y] of verts) {
    far = Math.max(far, Math.hypot(x, y));
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
  }
  const tint = spec.tints[Math.floor(r() * spec.tints.length)];
  const lichen: Lichen[] = [];
  const wantLichen = opts.lichen ?? r() < spec.lichen;
  if (wantLichen) {
    const count = 2 + Math.floor(r() * 4);
    for (let i = 0; i < count; i++) {
      // A point inside the hull: a weighted mix of corners, pulled toward the middle.
      const i0 = Math.floor(r() * verts.length);
      const i1 = (i0 + 1 + Math.floor(r() * (verts.length - 1))) % verts.length;
      const w = r();
      const pull = 0.25 + r() * 0.5;
      const x = (verts[i0][0] * w + verts[i1][0] * (1 - w)) * pull;
      const y = (verts[i0][1] * w + verts[i1][1] * (1 - w)) * pull;
      const roll = r();
      const kind: Lichen['kind'] = roll < 0.5 ? 'map' : roll < 0.92 ? 'crust' : 'orange';
      const lobes: number[] = [];
      const nl = 7 + Math.floor(r() * 5);
      for (let j = 0; j < nl; j++) lobes.push(0.7 + r() * 0.5);
      lichen.push({ x, y, r: len * (0.025 + r() * 0.045), kind, lobes });
    }
  }
  return {
    seed,
    kind: spec.kind,
    verts,
    r: far,
    len: Math.max(len, maxX - minX),
    area,
    tint,
    patX: r() * 512,
    patY: r() * 512,
    grain: (r() - 0.5) * 0.5,
    lichen,
  };
}

/** A fresh seed for a stone picked up today. */
export function freshSeed(): number {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0] >>> 1;
}
