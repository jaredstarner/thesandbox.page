// Loops to lay out. Each starts as a closed curve in space: a plain ring, a ring with a twist, a
// standard picture of a named knot, or a random wandering curve. The curve is scaled so its length
// is the rope's, sampled at one particle per radius, and dropped onto the bench, where the rope
// keeps the over and under of every crossing. Then a dealer picks a few strands up and drops them
// across the pile. None of that can change what knot the loop is.

import { analyse } from './_diagram';
import { Rope, R, SEG, type Bounds } from './_rope';

export type Kind =
  'plain' | 'twist' | 'tangle' | 'trefoil' | 'figure-eight' | 'cinquefoil' | 'three-twist' | 'stevedore';

export interface KindInfo {
  name: string;
  knotted: boolean;
  det: number;
  particles: number;
}

export const KINDS: Record<Kind, KindInfo> = {
  plain: { name: 'Plain loop', knotted: false, det: 1, particles: 150 },
  twist: { name: 'Plain loop', knotted: false, det: 1, particles: 140 },
  tangle: { name: 'Plain loop', knotted: false, det: 1, particles: 180 },
  trefoil: { name: 'Trefoil', knotted: true, det: 3, particles: 170 },
  'figure-eight': { name: 'Figure-eight', knotted: true, det: 5, particles: 190 },
  cinquefoil: { name: 'Cinquefoil', knotted: true, det: 5, particles: 210 },
  'three-twist': { name: 'Three-twist', knotted: true, det: 7, particles: 210 },
  stevedore: { name: 'Stevedore', knotted: true, det: 9, particles: 220 },
};

type Curve = (t: number) => [number, number, number];

const TAU = Math.PI * 2;

/** Seeded generator (mulberry32), so a loop can be laid out again from its seed. */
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

function curveFor(kind: Kind, rand: () => number): Curve {
  switch (kind) {
    case 'plain': {
      const a = 0.12 * rand();
      const ph = rand() * TAU;
      return (t) => [Math.cos(t) * (1 + a * Math.cos(2 * t + ph)), Math.sin(t) * (1 - a * Math.cos(3 * t + ph)), 0];
    }
    case 'twist':
      return (t) => [Math.cos(t), 1.25 * Math.sin(t) * Math.cos(t), Math.sin(t)];
    case 'trefoil':
      return (t) => [Math.sin(t) + 2 * Math.sin(2 * t), Math.cos(t) - 2 * Math.cos(2 * t), -Math.sin(3 * t)];
    case 'figure-eight':
      return (t) => [(2 + Math.cos(2 * t)) * Math.cos(3 * t), (2 + Math.cos(2 * t)) * Math.sin(3 * t), Math.sin(4 * t)];
    case 'cinquefoil':
      return (t) => [
        (2 + Math.cos(5 * t)) * Math.cos(2 * t),
        (2 + Math.cos(5 * t)) * Math.sin(2 * t),
        -Math.sin(5 * t),
      ];
    case 'three-twist':
      return (t) => [Math.cos(3 * t + 0.7), Math.cos(2 * t + 0.2), Math.cos(7 * t)];
    case 'stevedore':
      return (t) => [Math.cos(3 * t + 1.5), Math.cos(2 * t + 0.2), Math.cos(5 * t)];
    case 'tangle': {
      const c: number[] = [];
      for (let k = 0; k < 18; k++) c.push((rand() * 2 - 1) / (1 + Math.floor(k / 6)));
      return (t) => {
        let x = 0;
        let y = 0;
        let z = 0;
        for (let k = 1; k <= 3; k++) {
          const b = (k - 1) * 6;
          const ck = Math.cos(k * t);
          const sk = Math.sin(k * t);
          x += c[b] * ck + c[b + 1] * sk;
          y += c[b + 2] * ck + c[b + 3] * sk;
          z += c[b + 4] * ck + c[b + 5] * sk;
        }
        return [x, y, z];
      };
    }
  }
}

export interface Points {
  x: Float64Array;
  y: Float64Array;
  z: Float64Array;
}

/**
 * Sample a curve as n particles one segment apart along its length, with its height squashed to
 * zRel of its width. Null when the tube of rope around it would run into itself.
 */
function sample(f: Curve, n: number, zRel: number, turn: number, mirror: boolean): Points | null {
  const M = 2400;
  const raw: [number, number, number][] = [];
  for (let k = 0; k < M; k++) raw.push(f((k / M) * TAU));
  let cx = 0;
  let cy = 0;
  for (const p of raw) {
    cx += p[0];
    cy += p[1];
  }
  cx /= M;
  cy /= M;
  let rr = 0;
  let zmax = 1e-9;
  for (const p of raw) {
    rr += (p[0] - cx) ** 2 + (p[1] - cy) ** 2;
    zmax = Math.max(zmax, Math.abs(p[2]));
  }
  rr = Math.sqrt(rr / M) || 1;
  const cs = Math.cos(turn);
  const sn = Math.sin(turn);
  const pts = raw.map(([x, y, z]) => {
    let u = (x - cx) / rr;
    const v = (y - cy) / rr;
    if (mirror) u = -u;
    return [u * cs - v * sn, u * sn + v * cs, (z / zmax) * zRel] as [number, number, number];
  });
  // Lengths along the curve, closing the loop.
  const len = new Float64Array(M + 1);
  for (let k = 0; k < M; k++) {
    const a = pts[k];
    const b = pts[(k + 1) % M];
    len[k + 1] = len[k] + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  }
  const total = len[M];
  const scale = (n * SEG) / total;
  const out = { x: new Float64Array(n), y: new Float64Array(n), z: new Float64Array(n) };
  let k = 0;
  for (let i = 0; i < n; i++) {
    const s = (i / n) * total;
    while (k < M - 1 && len[k + 1] < s) k++;
    const f0 = (s - len[k]) / (len[k + 1] - len[k] || 1);
    const a = pts[k];
    const b = pts[(k + 1) % M];
    out.x[i] = (a[0] + (b[0] - a[0]) * f0) * scale;
    out.y[i] = (a[1] + (b[1] - a[1]) * f0) * scale;
    out.z[i] = (a[2] + (b[2] - a[2]) * f0) * scale;
  }
  // The rope is 2R across; leave a little air between strands that pass close.
  const min2 = (2.2 * R) ** 2;
  for (let i = 0; i < n; i++) {
    for (let j = i + 4; j < n; j++) {
      if (n - (j - i) < 4) continue;
      const d2 = (out.x[i] - out.x[j]) ** 2 + (out.y[i] - out.y[j]) ** 2 + (out.z[i] - out.z[j]) ** 2;
      if (d2 < min2) return null;
    }
  }
  let zmin = Infinity;
  for (let i = 0; i < n; i++) zmin = Math.min(zmin, out.z[i]);
  for (let i = 0; i < n; i++) out.z[i] += R * 1.2 - zmin;
  return out;
}

function shape(kind: Kind, rand: () => number): Points {
  const info = KINDS[kind];
  for (let attempt = 0; attempt < 400; attempt++) {
    const f = curveFor(kind, rand);
    const turn = rand() * TAU;
    const mirror = rand() < 0.5;
    let zRel = kind === 'plain' ? 0 : 0.22;
    for (let tries = 0; tries < 7; tries++) {
      const p = sample(f, info.particles, zRel, turn, mirror);
      if (p) {
        if (kind !== 'tangle') return p;
        // A random wandering curve qualifies when it crosses itself a few times and is still a
        // plain loop: with no more than nine crossings, a determinant of 1 settles that.
        const d = analyse(p.x, p.y, p.z, info.particles, false);
        const c = d.crossings.length;
        if (c >= 3 && c <= 9 && d.det === 1) return p;
        break;
      }
      zRel *= 1.35;
    }
  }
  // Fall back to a ring; the dealer will still tangle it.
  return sample(curveFor('plain', rand), info.particles, 0, 0, false) as Points;
}

/** Run the rope with nobody touching it until it lies still. */
export function settle(rope: Rope, maxFrames = 240): void {
  for (let f = 0; f < maxFrames; f++) {
    rope.step(1 / 60);
    if (f > 20 && rope.resting()) break;
  }
}

/** Pick up particle i and carry it to (tx, ty), as a hand would, then let go. */
export function carry(rope: Rope, i: number, tx: number, ty: number, maxFrames = 120): void {
  rope.hold(i, rope.x[i], rope.y[i]);
  rope.aim(tx, ty);
  for (let f = 0; f < maxFrames; f++) {
    rope.step(1 / 60);
    const h = rope.hand;
    if (Math.hypot(h.x - rope.target.x, h.y - rope.target.y) < 1) break;
  }
  rope.release();
  settle(rope, 90);
}

/** The dealer: lift a few strands and drop them across the pile. */
export function scramble(rope: Rope, rand: () => number, drags: number): void {
  for (let d = 0; d < drags; d++) {
    let sx = 0;
    let sy = 0;
    for (let i = 0; i < rope.n; i++) {
      sx += rope.x[i];
      sy += rope.y[i];
    }
    const cx = sx / rope.n;
    const cy = sy / rope.n;
    const i = Math.floor(rand() * rope.n);
    // Carry it across the middle of the pile to the far side.
    const dx = cx - rope.x[i];
    const dy = cy - rope.y[i];
    const reach = 0.6 + rand() * 0.7;
    const wob = (rand() - 0.5) * 0.8;
    const tx = cx + dx * reach - dy * wob;
    const ty = cy + dy * reach + dx * wob;
    carry(rope, i, tx, ty);
  }
}

export interface Laid {
  kind: Kind;
  info: KindInfo;
  rope: Rope;
}

/**
 * Lay a loop out on the bench, centred in the bounds, tangled by the dealer, at rest. The dealer
 * keeps going, a few carries at most, until the loop crosses itself at least `least` times.
 */
export function lay(kind: Kind, seed: number, bounds: Bounds, drags: number, least: number): Laid {
  const rand = rng(seed);
  const p = shape(kind, rand);
  const rope = new Rope([p.x, p.y, p.z], bounds);
  rope.centre((bounds.x0 + bounds.x1) / 2, (bounds.y0 + bounds.y1) / 2);
  settle(rope);
  scramble(rope, rand, drags);
  for (let extra = 0; extra < 6; extra++) {
    if (analyse(rope.x, rope.y, rope.z, rope.n, false).crossings.length >= least) break;
    scramble(rope, rand, 1);
  }
  rope.centre((bounds.x0 + bounds.x1) / 2, (bounds.y0 + bounds.y1) / 2);
  settle(rope, 60);
  return { kind, info: KINDS[kind], rope };
}
