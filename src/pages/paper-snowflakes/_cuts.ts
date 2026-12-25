// Cuts made on the folded wedge, in world coordinates, and how they travel in a link.

import { polar, RAD, type FoldSpec, type Pt } from './_geom';

export type Cut = { k: 'free' | 'straight'; pts: Pt[] } | { k: 'punch'; c: Pt; r: number };

/** One undo step: a single cut, or a whole suggested design. */
export type Step = Cut[];

export const PUNCH_SIZES = [0.028, 0.045, 0.068];

export function cutPoly(cut: Cut): Pt[] {
  if (cut.k !== 'punch') return cut.pts;
  const n = 48;
  return Array.from({ length: n }, (_, i): Pt => {
    const a = (i / n) * Math.PI * 2;
    return [cut.c[0] + Math.cos(a) * cut.r, cut.c[1] + Math.sin(a) * cut.r];
  });
}

function segDist(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0;
  return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t);
}

/** Ramer-Douglas-Peucker on an open path. */
export function simplify(pts: Pt[], tol: number): Pt[] {
  if (pts.length < 3) return pts.slice();
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop()!;
    let best = -1;
    let at = -1;
    for (let k = i + 1; k < j; k++) {
      const d = segDist(pts[k], pts[i], pts[j]);
      if (d > best) {
        best = d;
        at = k;
      }
    }
    if (best > tol) {
      keep[at] = 1;
      stack.push([i, at], [at, j]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

/** Chaikin corner cutting on a closed ring: scissors don't cut corners a hand wobbles into. */
export function smooth(pts: Pt[], passes = 2): Pt[] {
  let ring = pts;
  for (let p = 0; p < passes; p++) {
    const out: Pt[] = [];
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      out.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25]);
      out.push([a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    ring = out;
  }
  return ring;
}

export function pathLength(pts: Pt[], closed = false): number {
  let s = 0;
  for (let i = 1; i < pts.length; i++) s += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  if (closed && pts.length > 2) s += Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]);
  return s;
}

// --- Links -------------------------------------------------------------------

const Q = 4000;
const KINDS = ['free', 'straight', 'punch'] as const;

class Writer {
  bytes: number[] = [];
  u(v: number) {
    let n = Math.max(0, Math.round(v));
    while (n >= 0x80) {
      this.bytes.push((n & 0x7f) | 0x80);
      n = Math.floor(n / 128);
    }
    this.bytes.push(n);
  }
  s(v: number) {
    const n = Math.round(v);
    this.u(n >= 0 ? n * 2 : -n * 2 - 1);
  }
}

class Reader {
  i = 0;
  constructor(public bytes: Uint8Array) {}
  u(): number {
    let n = 0;
    let mult = 1;
    for (;;) {
      if (this.i >= this.bytes.length) throw new Error('short');
      const b = this.bytes[this.i++];
      n += (b & 0x7f) * mult;
      if (!(b & 0x80)) return n;
      mult *= 128;
    }
  }
  s(): number {
    const n = this.u();
    return n % 2 ? -(n + 1) / 2 : n / 2;
  }
}

export interface Design {
  fold: number;
  paper: number;
  steps: Step[];
}

function pack(d: Design): Uint8Array<ArrayBuffer> {
  const w = new Writer();
  w.u(1);
  w.u(d.fold);
  w.u(d.paper);
  w.u(d.steps.length);
  for (const step of d.steps) {
    w.u(step.length);
    for (const cut of step) {
      w.u(KINDS.indexOf(cut.k));
      if (cut.k === 'punch') {
        w.s(cut.c[0] * Q);
        w.s(cut.c[1] * Q);
        w.u(cut.r * Q);
      } else {
        w.u(cut.pts.length);
        let px = 0;
        let py = 0;
        for (const p of cut.pts) {
          const x = Math.round(p[0] * Q);
          const y = Math.round(p[1] * Q);
          w.s(x - px);
          w.s(y - py);
          px = x;
          py = y;
        }
      }
    }
  }
  return new Uint8Array(w.bytes);
}

function unpack(bytes: Uint8Array): Design {
  const r = new Reader(bytes);
  if (r.u() !== 1) throw new Error('version');
  const fold = r.u();
  const paper = r.u();
  const steps: Step[] = [];
  const nSteps = r.u();
  if (nSteps > 2000) throw new Error('size');
  for (let i = 0; i < nSteps; i++) {
    const step: Step = [];
    const n = r.u();
    if (n > 500) throw new Error('size');
    for (let j = 0; j < n; j++) {
      const k = KINDS[r.u()];
      if (!k) throw new Error('kind');
      if (k === 'punch') {
        const c: Pt = [r.s() / Q, r.s() / Q];
        step.push({ k, c, r: r.u() / Q });
      } else {
        const m = r.u();
        if (m > 20000) throw new Error('size');
        const pts: Pt[] = [];
        let x = 0;
        let y = 0;
        for (let q = 0; q < m; q++) {
          x += r.s();
          y += r.s();
          pts.push([x / Q, y / Q]);
        }
        step.push({ k, pts });
      }
    }
    steps.push(step);
  }
  return { fold, paper, steps };
}

function toBase64Url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function stream(bytes: Uint8Array<ArrayBuffer>, t: CompressionStream | DecompressionStream) {
  const out = new Blob([bytes]).stream().pipeThrough(t);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

/** A design as link text: 'z' plus deflated bytes where the browser can, 'r' plus raw bytes otherwise. */
export async function encode(d: Design): Promise<string> {
  const raw = pack(d);
  if (typeof CompressionStream === 'function') {
    try {
      return 'z' + toBase64Url(await stream(raw, new CompressionStream('deflate-raw')));
    } catch {
      /* fall through to raw */
    }
  }
  return 'r' + toBase64Url(raw);
}

export async function decode(code: string): Promise<Design> {
  const body = fromBase64Url(code.slice(1));
  if (code[0] === 'z') return unpack(await stream(body, new DecompressionStream('deflate-raw')));
  if (code[0] === 'r') return unpack(body);
  throw new Error('format');
}

// --- Suggestions -------------------------------------------------------------

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A plausible paper snowflake for a fold: an outline cut across the top that leaves
 * arms along the folds, notches into both folded edges (each less than half way
 * across, so the arms hold together) that read as branches once opened, a hole or
 * two between them, and sometimes a nick at the point that opens a star in the middle.
 */
export function suggest(spec: FoldSpec, seed: number): Step {
  const rand = rng(seed);
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length)];
  const between = (a: number, b: number) => a + (b - a) * rand();
  const [a0, a1] = spec.wedge;
  const span = a1 - a0;
  const mid = (a0 + a1) / 2;
  const cuts: Step = [];

  // The outline, as a radius for each point across the wedge (u from 0 to 1).
  // 'arms' leaves one long arm on each copy of the first fold, with a short one on
  // the other; 'twin' an arm on every fold; 'star' a point between the folds.
  const style = pick(['arms', 'arms', 'twin', 'star', 'scallop'] as const);
  const R = between(0.86, 1.02);
  const valley = R * between(0.5, 0.7);
  const armW = between(0.28, 0.5);
  const side = rand() < 0.5 ? 0 : 1;
  const profile = (x: number): number => {
    const u = side ? 1 - x : x;
    if (style === 'arms') {
      const long = Math.max(0, 1 - u / armW);
      const short = Math.max(0, 1 - (1 - u) / (armW * 0.55));
      return valley + (R - valley) * Math.max(Math.pow(long, 1.4), 0.42 * Math.pow(short, 1.2));
    }
    if (style === 'twin') {
      const d = Math.min(u, 1 - u);
      return valley + (R - valley) * Math.pow(Math.max(0, 1 - d / (armW * 0.9)), 1.3);
    }
    if (style === 'star') return valley + (R - valley) * Math.pow(1 - Math.abs(u - 0.5) * 2, 1.5);
    return R - 0.07 * Math.abs(Math.sin(u * Math.PI * 1.5));
  };
  const top: Pt[] = [];
  const N = 48;
  for (let i = 0; i <= N; i++) {
    const u = -0.08 + (1.16 * i) / N;
    top.push(polar(profile(Math.min(1, Math.max(0, u))), a0 + span * u));
  }
  top.push(polar(2.4, a1 + span * 0.08), polar(2.4, a0 - span * 0.08));
  cuts.push({ k: 'free', pts: top });

  const width = (r: number) => r * span * RAD;
  /** How far paper reaches in from a folded edge at radius r, before the outline cuts it off. */
  const reach = (edge: 0 | 1, r: number) => {
    let u = 0;
    while (u < 1 && profile(edge ? 1 - u : u) > r + 0.02) u += 0.02;
    return u * width(r);
  };
  const used: number[] = [];

  // Notches into each folded edge, at staggered radii.
  for (const edge of [0, 1] as const) {
    const count = 3 + Math.floor(rand() * 3);
    const ang = edge === 0 ? a0 : a1;
    const inward = edge === 0 ? 1 : -1;
    for (let i = 0; i < count; i++) {
      const r = between(0.14, profile(edge) - 0.1);
      if (used.some((u) => Math.abs(u - r) < 0.075)) continue;
      used.push(r);
      // Neighbours sit at least 0.075 apart, so a notch never runs into the next.
      const half = between(0.016, 0.036);
      // Never more than half way into the arm, or its tip would come away.
      const depth = Math.min(between(0.3, 0.46) * width(r), 0.24, reach(edge, r) * 0.5);
      if (depth < 0.02) continue;
      const shape = pick(['v', 'round', 'tear', 'slot', 'step', 'v'] as const);
      const radial = polar(1, ang);
      const normal = polar(inward, ang + 90);
      const at = (s: number, d: number): Pt => [
        radial[0] * (r + s) + normal[0] * d,
        radial[1] * (r + s) + normal[1] * d,
      ];
      const pts: Pt[] = [];
      const out = -0.03;
      if (shape === 'v') pts.push(at(-half, out), at(0, depth), at(half, out));
      if (shape === 'step') pts.push(at(-half, out), at(-half, depth), at(half * 0.2, depth), at(half, out));
      if (shape === 'slot') {
        // A narrow slot with a rounded end, run in from the fold.
        const w = half * 0.42;
        pts.push(at(-w, out));
        const M = 10;
        for (let j = 0; j <= M; j++) {
          const t = Math.PI * (j / M);
          pts.push(at(-Math.cos(t) * w, depth * 1.15 - w + Math.sin(t) * w));
        }
        pts.push(at(w, out));
      }
      if (shape === 'round' || shape === 'tear') {
        pts.push(at(-half, out));
        const M = 18;
        for (let j = 0; j <= M; j++) {
          const t = Math.PI * (j / M);
          let s = -Math.cos(t) * half;
          const d = Math.sin(t) * depth;
          if (shape === 'tear') s *= 1 - (d / depth) * 0.6;
          pts.push(at(s, d));
        }
        pts.push(at(half, out));
      }
      cuts.push({ k: 'free', pts });
    }
  }

  // A hole or two in the middle of the wedge, clear of the notches.
  const holes = 1 + Math.floor(rand() * 3);
  for (let i = 0; i < holes; i++) {
    const r = between(0.28, Math.max(0.3, profile(0.5) - 0.14));
    if (used.some((u) => Math.abs(u - r) < 0.06)) continue;
    used.push(r);
    const size = Math.min(width(r) * between(0.13, 0.2), 0.055);
    const c = polar(r, mid + between(-0.12, 0.12) * span);
    if (rand() < 0.5) {
      cuts.push({ k: 'punch', c, r: size });
    } else {
      const radial = polar(1, mid);
      const normal = polar(1, mid + 90);
      const s = size * 1.6;
      cuts.push({
        k: 'straight',
        pts: [
          [c[0] + radial[0] * s, c[1] + radial[1] * s],
          [c[0] + normal[0] * size, c[1] + normal[1] * size],
          [c[0] - radial[0] * s, c[1] - radial[1] * s],
          [c[0] - normal[0] * size, c[1] - normal[1] * size],
        ],
      });
    }
  }

  // A nick at the point opens a star at the centre.
  if (rand() < 0.6) {
    const r = between(0.05, 0.12);
    const shape = pick(['tri', 'round'] as const);
    if (shape === 'round') cuts.push({ k: 'punch', c: [0, 0], r });
    else
      cuts.push({
        k: 'straight',
        pts: [
          polar(r * 0.8, a0 - span * 1.5),
          polar(r * 1.4, mid),
          polar(r * 0.8, a1 + span * 1.5),
          polar(r, mid + 180),
        ],
      });
  }
  return cuts;
}
