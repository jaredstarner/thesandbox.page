// The breeze over the course: a mean direction that oscillates through
// shifts, and puffs and lulls that drift downwind across the water. Directions
// are where the wind comes FROM, in radians clockwise from north (+y).

export interface Puff {
  x: number;
  y: number;
  /** Radius in metres. */
  r: number;
  /** Speed change at the centre: +0.4 is 40% more wind, -0.3 a lull. */
  s: number;
  /** Direction change at the centre, radians (a puff usually swings the wind). */
  veer: number;
  /** Seconds since it formed, for the fade in. */
  age: number;
  /** Stretch along the wind (puffs run long downwind). */
  stretch: number;
}

export interface Conditions {
  id: 'light' | 'moderate' | 'fresh';
  label: string;
  /** Mean true wind speed, m/s. */
  speed: number;
  /** Amplitude of the slow oscillating shift, radians. */
  swing: number;
  /** How strong puffs get. */
  gust: number;
}

export const CONDITIONS: Record<Conditions['id'], Conditions> = {
  light: { id: 'light', label: 'Light', speed: 4.0, swing: 0.2, gust: 0.55 },
  moderate: { id: 'moderate', label: 'Moderate', speed: 5.8, swing: 0.15, gust: 0.42 },
  fresh: { id: 'fresh', label: 'Fresh', speed: 8.0, swing: 0.11, gust: 0.36 },
};

export const KNOT = 0.514444;

/** Small seeded generator (mulberry32). */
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

export interface Sample {
  /** Direction the wind comes from, radians. */
  dir: number;
  /** True wind speed, m/s. */
  speed: number;
  /** Air velocity (where the air is going), m/s. */
  vx: number;
  vy: number;
  /** Puffiness at this point, -1 (lull) to 1 (puff); drives the water's look. */
  rough: number;
}

/** The area puffs live in: they form upwind of it and die downwind. */
const FIELD = { x0: -320, x1: 320, y0: -260, y1: 520 };
const PUFF_COUNT = 22;

export class Wind {
  readonly cond: Conditions;
  /** The course axis: the direction the committee set the course to. */
  readonly mean: number;
  puffs: Puff[] = [];
  private rand: () => number;
  private phase: [number, number, number];
  private periods: [number, number, number];

  constructor(cond: Conditions, seed: number, mean = 0) {
    this.cond = cond;
    this.mean = mean;
    this.rand = rng(seed ^ 0x9e3779b9);
    const r = this.rand;
    this.phase = [r() * Math.PI * 2, r() * Math.PI * 2, r() * Math.PI * 2];
    this.periods = [70 + r() * 30, 29 + r() * 9, 150 + r() * 60];
    for (let i = 0; i < PUFF_COUNT; i++) this.puffs.push(this.makePuff(true));
  }

  /** The course-wide direction at time t (seconds), before puffs. */
  dirAt(t: number): number {
    const [p0, p1, p2] = this.phase;
    const [a, b, c] = this.periods;
    const sw = this.cond.swing;
    return (
      this.mean +
      sw * Math.sin((Math.PI * 2 * t) / a + p0) +
      sw * 0.45 * Math.sin((Math.PI * 2 * t) / b + p1) +
      sw * 0.5 * Math.sin((Math.PI * 2 * t) / c + p2)
    );
  }

  private makePuff(anywhere: boolean): Puff {
    const r = this.rand;
    const lull = r() < 0.32;
    const s = lull ? -(0.18 + r() * 0.2) : this.cond.gust * (0.45 + r() * 0.75);
    // Upwind is +y (the course is set with the wind from the north).
    const y = anywhere ? FIELD.y0 + r() * (FIELD.y1 - FIELD.y0) : FIELD.y1 + r() * 80;
    return {
      x: FIELD.x0 + r() * (FIELD.x1 - FIELD.x0),
      y,
      r: 26 + r() * 46,
      s,
      veer: (r() - 0.5) * 0.28,
      age: anywhere ? 30 : 0,
      stretch: 1.25 + r() * 0.6,
    };
  }

  /** Move puffs downwind. Deterministic for a fixed step. */
  update(dt: number, t: number): void {
    const d = this.dirAt(t);
    const v = this.cond.speed * 0.72;
    const ax = -Math.sin(d) * v;
    const ay = -Math.cos(d) * v;
    for (let i = 0; i < this.puffs.length; i++) {
      const p = this.puffs[i];
      p.x += ax * dt * (1 + p.s * 0.5);
      p.y += ay * dt * (1 + p.s * 0.5);
      p.age += dt;
      if (p.y < FIELD.y0 - p.r || p.x < FIELD.x0 - 120 || p.x > FIELD.x1 + 120) {
        this.puffs[i] = this.makePuff(false);
      }
    }
  }

  /** Puffiness and swing at a point, -1..1 and radians. */
  private field(x: number, y: number, t: number): { f: number; veer: number; rough: number } {
    const d = this.dirAt(t);
    const ux = Math.sin(d);
    const uy = Math.cos(d);
    let f = 0;
    let veer = 0;
    for (const p of this.puffs) {
      const dx = x - p.x;
      const dy = y - p.y;
      // Along-wind and cross-wind distances; puffs are stretched downwind.
      const along = (dx * ux + dy * uy) / p.stretch;
      const cross = dx * uy - dy * ux;
      const q = (along * along + cross * cross) / (p.r * p.r);
      if (q > 4) continue;
      const g = Math.exp(-q * 1.6) * Math.min(1, p.age / 12);
      f += p.s * g;
      veer += p.veer * g;
    }
    return { f, veer, rough: Math.max(-1, Math.min(1, f / (this.cond.gust * 0.9))) };
  }

  at(x: number, y: number, t: number): Sample {
    const { f, veer, rough } = this.field(x, y, t);
    const dir = this.dirAt(t) + veer;
    const speed = Math.max(0.3, this.cond.speed * (1 + f));
    return { dir, speed, vx: -Math.sin(dir) * speed, vy: -Math.cos(dir) * speed, rough };
  }
}
