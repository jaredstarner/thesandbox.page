// The object cell: a shallow round box of loose glass at the far end of the tube, simulated as
// rigid bodies in the tube's own frame. Turning the tube doesn't move the walls here; it turns
// gravity, which is the same thing seen from inside. The glass lies in two layers that pass
// over each other, so coloured pieces overlap and their colours multiply where they do.

import { World, Vec2, Polygon, Circle, Chain, type Body, type Contact } from 'planck';

/** The cell's radius in simulation metres; drawing divides this back out. */
export const RC = 10;
/** Gravity, scaled up so a cell this size tumbles as briskly as a real one a few cm across. */
const G = 130;
const STEP = 1 / 240;
/** The slowest meeting, in m/s, that counts as a knock. */
export const MIN_KNOCK = 2;

export type Fill = 'glass' | 'oil';
export type Kind = 'shard' | 'bead' | 'cane' | 'flower' | 'seed' | 'crystal' | 'bubble';
export type RGB = [number, number, number];

export interface PieceSpec {
  kind: Kind;
  layer: 0 | 1;
  colour: RGB;
  /** A second and third colour, for patterned pieces. */
  colour2?: RGB;
  colour3?: RGB;
  /** Convex outline, for shards, crystals, and canes. */
  verts?: [number, number][];
  /** Radius, for round pieces; for outlines, the farthest corner. */
  r: number;
  /** Canes: length and width. */
  len?: number;
  width?: number;
  /** Small whole number that picks a variation (stripes, petals, seeds in the glass). */
  variant: number;
  opaque?: boolean;
  seed: number;
}

export interface Piece {
  spec: PieceSpec;
  body: Body;
}

export interface Hit {
  x: number;
  y: number;
  /** Change in speed of the lighter body, m/s. */
  dv: number;
  r: number;
}

export interface Flake {
  x: number;
  y: number;
  vx: number;
  vy: number;
  a: number;
  spin: number;
  size: number;
  tone: number;
}

export interface Cell {
  fill: Fill;
  pieces: Piece[];
  flakes: Flake[];
  hits: Hit[];
  /** Advance by dt seconds with gravity (gx, gy) in the cell's frame, in units of g. */
  step(dt: number, gx: number, gy: number): void;
  shake(strength?: number): void;
  /** True while anything is still moving. */
  moving(): boolean;
  destroy(): void;
}

export function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Art glass, as the colour of light that comes through it.
const DEEP: RGB[] = [
  [206, 34, 54], // ruby
  [34, 70, 196], // cobalt
  [234, 140, 26], // amber
  [28, 140, 78], // emerald
  [112, 58, 168], // amethyst
  [16, 150, 160], // teal
  [236, 86, 30], // tangerine
  [222, 76, 140], // gold-pink
];
const LIGHT: RGB[] = [
  [246, 212, 54], // canary
  [140, 206, 222], // aqua
  [168, 206, 70], // peridot
  [96, 156, 230], // sky
  [242, 160, 180], // rose
  [250, 190, 110], // honey
  [196, 170, 226], // lilac
];
const CLEAR: RGB = [240, 243, 246];

function pick<T>(rnd: () => number, list: T[]): T {
  return list[Math.floor(rnd() * list.length)];
}

function hull(pts: [number, number][]): [number, number][] {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: number[], a: number[], b: number[]) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: [number, number][] = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  upper.pop();
  lower.pop();
  return lower.concat(upper);
}

function polygonArea(v: [number, number][]): number {
  let a = 0;
  for (let i = 0; i < v.length; i++) {
    const p = v[i];
    const q = v[(i + 1) % v.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return Math.abs(a) / 2;
}

/** A broken piece of sheet glass: a convex outline, sometimes a long sliver. */
function shardOutline(rnd: () => number, r: number): [number, number][] {
  const n = 4 + Math.floor(rnd() * 4);
  const stretch = rnd() < 0.3 ? 1.5 + rnd() * 0.7 : 1 + rnd() * 0.35;
  const start = rnd() * Math.PI * 2;
  const pts: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = start + ((i + 0.15 + rnd() * 0.7) / n) * Math.PI * 2;
    const rr = r * (0.72 + rnd() * 0.28);
    pts.push([Math.cos(a) * rr * stretch, Math.sin(a) * rr]);
  }
  const h = hull(pts);
  const far = Math.max(...h.map((q) => Math.hypot(q[0], q[1])));
  return h.map((q) => [(q[0] / far) * r, (q[1] / far) * r]);
}

function makeSpec(rnd: () => number, kind: Kind, layer: 0 | 1): PieceSpec {
  const seed = Math.floor(rnd() * 1e9);
  const variant = Math.floor(rnd() * 4);
  const back = layer === 1;
  switch (kind) {
    case 'shard': {
      const r = 1.0 + rnd() * 1.05;
      let colour = back
        ? rnd() < 0.6
          ? pick(rnd, LIGHT)
          : pick(rnd, DEEP)
        : rnd() < 0.62
          ? pick(rnd, DEEP)
          : pick(rnd, LIGHT);
      // The back layer is paler glass, so where it lies under the front its colour shifts the
      // front's hue more than it darkens it.
      if (back) colour = colour.map((v) => v + (255 - v) * 0.3) as RGB;
      return { kind, layer, colour, verts: shardOutline(rnd, r), r, variant, seed };
    }
    case 'crystal': {
      const r = 0.9 + rnd() * 0.6;
      const n = 5 + Math.floor(rnd() * 3);
      const pts: [number, number][] = [];
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + rnd() * 0.25;
        pts.push([Math.cos(a) * r, Math.sin(a) * r * (0.75 + rnd() * 0.25)]);
      }
      return { kind, layer, colour: CLEAR, verts: hull(pts), r, variant, seed };
    }
    case 'bead': {
      const r = 0.45 + rnd() * 0.4;
      return { kind, layer, colour: pick(rnd, rnd() < 0.5 ? DEEP : LIGHT), r, variant, seed };
    }
    case 'cane': {
      const len = 2.2 + rnd() * 1.8;
      const width = 0.42 + rnd() * 0.2;
      const hl = len / 2;
      const hw = width / 2;
      const verts: [number, number][] = [
        [-hl, -hw],
        [hl, -hw],
        [hl, hw],
        [-hl, hw],
      ];
      const colour = rnd() < 0.35 ? CLEAR : pick(rnd, rnd() < 0.5 ? DEEP : LIGHT);
      return { kind, layer, colour, verts, r: Math.hypot(hl, hw), len, width, variant, seed };
    }
    case 'flower': {
      const r = 0.7 + rnd() * 0.35;
      return {
        kind,
        layer,
        colour: pick(rnd, DEEP),
        colour2: pick(rnd, LIGHT),
        colour3: rnd() < 0.5 ? [250, 236, 160] : pick(rnd, DEEP),
        r,
        variant: 7 + Math.floor(rnd() * 5),
        seed,
      };
    }
    case 'seed': {
      const r = 0.24 + rnd() * 0.1;
      const white = rnd() < 0.3;
      return { kind, layer, colour: white ? [226, 220, 208] : [18, 15, 13], r, variant, opaque: true, seed };
    }
    case 'bubble': {
      const r = 1.1 + rnd() * 0.7;
      return { kind, layer, colour: CLEAR, r, variant, seed };
    }
  }
}

function specArea(s: PieceSpec): number {
  if (s.verts) return polygonArea(s.verts);
  return Math.PI * s.r * s.r;
}

/** A cell's worth of glass: each layer filled to about the same share of the cell. */
export function makeGlass(seed: number, fill: Fill): PieceSpec[] {
  const rnd = mulberry(seed);
  const specs: PieceSpec[] = [];
  const cellArea = Math.PI * RC * RC;
  const share = fill === 'oil' ? 0.56 : 0.58;
  const mixes: [Kind, number][][] = [
    [
      ['shard', 0.56],
      ['bead', 0.12],
      ['cane', 0.1],
      ['flower', 0.06],
      ['crystal', 0.06],
      ['seed', 0.1],
    ],
    [
      ['shard', 0.66],
      ['bead', 0.1],
      ['crystal', 0.1],
      ['cane', 0.04],
      ['seed', 0.1],
    ],
  ];
  for (const layer of [0, 1] as const) {
    let area = 0;
    let guard = 0;
    while (area < cellArea * share && guard++ < 400) {
      let x = rnd();
      let kind: Kind = 'shard';
      for (const [k, w] of mixes[layer]) {
        if (x < w) {
          kind = k;
          break;
        }
        x -= w;
      }
      const s = makeSpec(rnd, kind, layer);
      specs.push(s);
      area += specArea(s);
    }
  }
  if (fill === 'oil') {
    specs.push(makeSpec(rnd, 'bubble', 0));
    if (rnd() < 0.6) specs.push(makeSpec(rnd, 'bubble', 0));
  }
  return specs;
}

const WALL = 0x1;
const LAYER = [0x2, 0x4];
const BUBBLE = 0x8;

export function createCell(specs: PieceSpec[], fill: Fill, seed: number): Cell {
  const rnd = mulberry(seed ^ 0x5bd1e995);
  const world = new World({ gravity: new Vec2(0, -G) });
  const wall = world.createBody();
  const ring: Vec2[] = [];
  const N = 96;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    ring.push(new Vec2(Math.cos(a) * RC, Math.sin(a) * RC));
  }
  wall.createFixture({
    shape: new Chain(ring, true),
    friction: 0.35,
    restitution: 0.18,
    filterCategoryBits: WALL,
    filterMaskBits: 0xffff,
  });

  const oil = fill === 'oil';
  const pieces: Piece[] = [];
  const placed: { x: number; y: number; r: number; layer: number }[] = [];

  // Biggest first, so the small pieces fill the gaps.
  const order = specs.slice().sort((a, b) => b.r - a.r);
  for (const spec of order) {
    let x = 0;
    let y = 0;
    let ok = false;
    for (let tries = 0; tries < 160 && !ok; tries++) {
      const slack = tries > 100 ? 0.6 : tries > 60 ? 0.8 : 1;
      const rr = Math.sqrt(rnd()) * (RC - spec.r * 1.02);
      const a = rnd() * Math.PI * 2;
      x = Math.cos(a) * rr;
      y = Math.sin(a) * rr;
      ok = placed.every(
        (p) =>
          (p.layer !== spec.layer && spec.kind !== 'bubble' && p.layer !== 9) ||
          Math.hypot(p.x - x, p.y - y) > (p.r + spec.r) * slack,
      );
    }
    placed.push({ x, y, r: spec.r, layer: spec.kind === 'bubble' ? 9 : spec.layer });

    const body = world.createBody({
      type: 'dynamic',
      position: new Vec2(x, y),
      angle: rnd() * Math.PI * 2,
      linearDamping: oil ? 5.5 : 0.08,
      angularDamping: oil ? 6 : 0.25,
      allowSleep: true,
    });
    const category = spec.kind === 'bubble' ? BUBBLE : LAYER[spec.layer];
    const mask = spec.kind === 'bubble' ? WALL | LAYER[0] | LAYER[1] | BUBBLE : WALL | category | BUBBLE;
    const shape = spec.verts
      ? new Polygon(spec.verts.map((v) => new Vec2(v[0], v[1])))
      : new Circle(new Vec2(0, 0), spec.r);
    body.createFixture({
      shape,
      density: spec.kind === 'bubble' ? 0.25 : 2.5,
      friction: spec.kind === 'bead' ? 0.12 : 0.42,
      restitution: spec.kind === 'bubble' ? 0.05 : 0.22,
      filterCategoryBits: category,
      filterMaskBits: mask,
    });
    pieces.push({ spec, body });
  }

  // Drawn back layer first; within a layer, in the order they were made.
  pieces.sort((a, b) => b.spec.layer - a.spec.layer || specs.indexOf(a.spec) - specs.indexOf(b.spec));

  const hits: Hit[] = [];
  const byBody = new Map<Body, Piece>(pieces.map((q) => [q.body, q]));
  const cool = new WeakMap<Body, number>();
  let clock = 0;
  // A knock is two pieces meeting with some speed between them. Resting contacts in the pile
  // carry large forces but no speed, so they make no sound.
  world.on('begin-contact', (contact: Contact) => {
    const wm = contact.getWorldManifold(null);
    if (!wm || wm.pointCount < 1) return;
    const A = contact.getFixtureA().getBody();
    const B = contact.getFixtureB().getBody();
    const p = wm.points[0];
    const vA = A.getLinearVelocityFromWorldPoint(p);
    const vB = B.getLinearVelocityFromWorldPoint(p);
    const dv = (vA.x - vB.x) * wm.normal.x + (vA.y - vB.y) * wm.normal.y;
    if (dv < MIN_KNOCK) return;
    const mA = A.getMass();
    const mB = B.getMass();
    const light = mA === 0 ? B : mB === 0 ? A : mA < mB ? A : B;
    if ((cool.get(light) ?? -1) > clock) return;
    cool.set(light, clock + 0.06);
    const piece = byBody.get(light);
    if (!piece || piece.spec.kind === 'bubble') return;
    hits.push({ x: p.x / RC, y: p.y / RC, dv, r: piece.spec.r });
  });

  // Oil carries glitter: flakes too small and light to matter to the glass, drifting.
  const flakes: Flake[] = [];
  if (oil) {
    for (let i = 0; i < 150; i++) {
      const rr = Math.sqrt(rnd()) * RC * 0.96;
      const a = rnd() * Math.PI * 2;
      flakes.push({
        x: Math.cos(a) * rr,
        y: Math.sin(a) * rr,
        vx: 0,
        vy: 0,
        a: rnd() * Math.PI * 2,
        spin: (rnd() - 0.5) * 1.2,
        size: 0.1 + rnd() * 0.14,
        tone: rnd(),
      });
    }
  }

  let lastGx = 0;
  let lastGy = -1;
  let acc = 0;

  const wakeAll = () => {
    for (const p of pieces) p.body.setAwake(true);
  };

  // Let the glass settle before anyone sees it.
  world.setGravity(new Vec2(0, -G));
  for (let i = 0; i < 480; i++) world.step(STEP, 8, 3);
  hits.length = 0;

  return {
    fill,
    pieces,
    flakes,
    hits,
    step(dt, gx, gy) {
      // Buoyancy: glass in oil weighs a good deal less.
      const g = oil ? G * 0.42 : G;
      if (Math.abs(gx - lastGx) + Math.abs(gy - lastGy) > 0.0015) {
        lastGx = gx;
        lastGy = gy;
        world.setGravity(new Vec2(gx * g, gy * g));
        wakeAll();
      }
      acc = Math.min(acc + dt, STEP * 12);
      while (acc >= STEP) {
        if (oil) {
          // Bubbles rise against gravity.
          for (const p of pieces) {
            if (p.spec.kind !== 'bubble') continue;
            const m = p.body.getMass();
            p.body.applyForceToCenter(new Vec2(-gx * g * m * 4.2, -gy * g * m * 4.2), true);
          }
        }
        world.step(STEP, 8, 3);
        clock += STEP;
        acc -= STEP;
      }
      if (oil) {
        const mag = Math.hypot(gx, gy);
        for (const f of flakes) {
          f.vx += (gx * 0.9 + (rnd() - 0.5) * 6) * dt;
          f.vy += (gy * 0.9 + (rnd() - 0.5) * 6) * dt;
          f.vx *= 1 - Math.min(1, 2.4 * dt);
          f.vy *= 1 - Math.min(1, 2.4 * dt);
          f.x += f.vx * dt;
          f.y += f.vy * dt;
          f.a += f.spin * dt * (0.4 + mag);
          const d = Math.hypot(f.x, f.y);
          const lim = RC * 0.97;
          if (d > lim) {
            f.x *= lim / d;
            f.y *= lim / d;
            const nx = f.x / lim;
            const ny = f.y / lim;
            const vn = f.vx * nx + f.vy * ny;
            if (vn > 0) {
              f.vx -= 1.6 * vn * nx;
              f.vy -= 1.6 * vn * ny;
            }
          }
        }
      }
    },
    shake(strength = 1) {
      for (const p of pieces) {
        const m = p.body.getMass();
        const a = rnd() * Math.PI * 2;
        const k = m * (14 + rnd() * 16) * strength;
        p.body.applyLinearImpulse(new Vec2(Math.cos(a) * k, Math.sin(a) * k), p.body.getWorldCenter(), true);
        p.body.applyAngularImpulse((rnd() - 0.5) * m * 6 * strength, true);
      }
      if (oil) {
        for (const f of flakes) {
          f.vx += (rnd() - 0.5) * 14 * strength;
          f.vy += (rnd() - 0.5) * 14 * strength;
        }
      }
    },
    moving() {
      if (oil) return true;
      for (const p of pieces) if (p.body.isAwake()) return true;
      return false;
    },
    destroy() {
      for (const p of pieces) world.destroyBody(p.body);
      pieces.length = 0;
    },
  };
}
