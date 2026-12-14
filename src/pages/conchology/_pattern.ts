// The pigment cells along the shell's growing lip, after Hans Meinhardt's
// models of mollusc shell patterns. The lip is a ring of cells. Each growth
// line the cells run a few reaction steps, and the pigment they make that line
// is laid down in the new shell as one row: so the pattern on the shell is the
// whole history of the lip in space (across) and time (along the growth).
//
// One activator `a` makes more of itself. In the depletion models it uses up a
// substrate `b` that is made everywhere and spreads; in the inhibitor models it
// makes its own inhibitor `b`. A slow, local poison `c` and a shell-wide
// hormone `h` add the long memories that make waves branch and triangles stop.

export type Model = 'depletion' | 'inhibitor';

export interface PatternParams {
  model: Model;
  /** Diffusion of the activator and its antagonist, per step, between neighbouring cells. */
  Da: number;
  Db: number;
  /** Removal rates. */
  ra: number;
  rb: number;
  /** Basic activator production: small, so a cell can light up on its own. */
  ba: number;
  /** Production of the substrate (depletion) or basic inhibitor (inhibitor). */
  bb: number;
  /** Saturation of the autocatalysis. */
  sa: number;
  /** How unevenly the cells' source density is spread (0 to about 0.3). */
  noise: number;
  /** Reaction steps per growth line. */
  steps: number;
  /** A slow, barely diffusing poison made where `a` is high (0 turns it off). */
  poison?: { make: number; decay: number; D: number; hit: number };
  /**
   * A hormone made by every active cell and spread through the whole animal.
   * When too few cells are active it falls, the inhibitor lives longer... or
   * here: the cells' basic production is raised until new waves start.
   */
  hormone?: { make: number; decay: number; want: number; kick: number };
  /** What the pigment follows: the activator itself, or the poison it leaves behind. */
  paint?: 'a' | 'c';
  /** Pigment is laid where the painted value is above this, softly. */
  threshold: number;
  /** Width of the soft threshold. */
  soft: number;
  /** The antagonist level that counts as fully spent (depletion) or fully inhibited. */
  fillRef?: number;
  /** The stretch of that measure the paler pigment spans, from none to full. */
  fillLo?: number;
  fillHi?: number;
  /** Start state: 'flat' with small noise, or 'seeds' with a few lit cells. */
  start: 'flat' | 'seeds';
  /** Starting activator and antagonist levels. */
  a0: number;
  b0: number;
}

/** A small seeded generator, so a specimen regrows the same from its seed. */
export function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}

export class Lip {
  readonly n: number;
  readonly p: PatternParams;
  a: Float32Array;
  b: Float32Array;
  c: Float32Array;
  private na: Float32Array;
  private nb: Float32Array;
  private nc: Float32Array;
  private src: Float32Array;
  private acc: Float32Array;
  private accB: Float32Array;
  private rand: () => number;
  h = 0;
  line = 0;
  /** Rows laid per tuned line: more rows draw the same pattern finer along the growth. */
  private sub: number;
  private owed = 0;

  constructor(n: number, p: PatternParams, seed: number, sub = 1) {
    this.n = n;
    this.p = p;
    this.sub = sub;
    this.rand = rng(seed);
    this.a = new Float32Array(n);
    this.b = new Float32Array(n);
    this.c = new Float32Array(n);
    this.na = new Float32Array(n);
    this.nb = new Float32Array(n);
    this.nc = new Float32Array(n);
    this.src = new Float32Array(n);
    this.acc = new Float32Array(n);
    this.accB = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      this.src[i] = 1 + p.noise * (this.rand() * 2 - 1);
      this.a[i] = p.a0 * (1 + 0.05 * (this.rand() - 0.5));
      this.b[i] = p.b0;
    }
    if (p.start === 'seeds') {
      const k = Math.max(1, Math.round(n / 40));
      for (let j = 0; j < k; j++) this.a[Math.floor(this.rand() * n)] = 3;
    }
    if (p.hormone) this.h = p.hormone.want;
  }

  /**
   * Run one growth line. `line` gets the pigment that follows the activator
   * (0 to 1); `fill`, when given, gets a second, paler pigment that follows how
   * spent each cell is: the substrate it has used up, or the inhibitor it has
   * left behind. Real shells often lay both.
   */
  grow(line: Float32Array, fill?: Float32Array): void {
    const { n, p } = this;
    const acc = this.acc;
    const accB = this.accB;
    acc.fill(0);
    accB.fill(0);
    // A row may cover a fraction of a tuned line: carry the remainder.
    this.owed += p.steps / this.sub;
    const steps = Math.max(1, Math.floor(this.owed));
    this.owed -= steps;
    for (let s = 0; s < steps; s++) {
      this.step();
      const src = p.paint === 'c' ? this.c : this.a;
      const b = this.b;
      for (let i = 0; i < n; i++) {
        // The peak, not the mean: a front that crosses a cell quickly still marks it.
        if (src[i] > acc[i]) acc[i] = src[i];
        accB[i] += b[i];
      }
    }
    const t = p.threshold;
    const w = Math.max(1e-4, p.soft);
    for (let i = 0; i < n; i++) {
      // Kept linear, so the drawing can find a moving front between cells.
      const x = (acc[i] - t) / w + 0.5;
      line[i] = x < 0 ? 0 : x > 1 ? 1 : x;
    }
    if (fill) {
      const ref = p.fillRef ?? 1;
      const lo = p.fillLo ?? 0;
      const span = Math.max(1e-4, (p.fillHi ?? 1) - lo);
      for (let i = 0; i < n; i++) {
        const v = accB[i] / steps / ref;
        // Depletion: spent substrate is pigmented. Inhibitor: lingering inhibitor is.
        let x = ((p.model === 'depletion' ? 1 - v : v) - lo) / span;
        x = x < 0 ? 0 : x > 1 ? 1 : x;
        fill[i] = x * x * (3 - 2 * x);
      }
    }
    this.line++;
  }

  private step(): void {
    const { n, p, a, b, c, na, nb, nc, src } = this;
    const poison = p.poison;
    const hormone = p.hormone;
    let kick = 0;
    if (hormone) {
      // The hormone tracks how much of the lip is active; when it runs low the
      // cells' basic production rises until new activity starts somewhere.
      kick = Math.max(0, hormone.want - this.h) * hormone.kick;
    }
    let sumA = 0;
    for (let i = 0; i < n; i++) {
      const l = i === 0 ? n - 1 : i - 1;
      const r = i === n - 1 ? 0 : i + 1;
      const ai = a[i];
      const bi = b[i];
      const ci = poison ? c[i] : 0;
      const s = src[i];
      const lapA = a[l] + a[r] - 2 * ai;
      const lapB = b[l] + b[r] - 2 * bi;
      const auto = (ai * ai) / (1 + p.sa * ai * ai);
      const base = p.ba + kick;
      let da: number;
      let db: number;
      if (p.model === 'depletion') {
        const prod = s * auto * bi;
        da = prod + s * base - p.ra * ai - (poison ? poison.hit * ci * ai : 0) + p.Da * lapA;
        db = p.bb - prod - p.rb * bi + p.Db * lapB;
      } else {
        const inh = bi + (poison ? poison.hit * ci : 0);
        const prod = (s * auto) / Math.max(1e-3, inh);
        da = prod + s * base - p.ra * ai + p.Da * lapA;
        db = s * ai * ai - p.rb * bi + p.bb + p.Db * lapB;
      }
      let na_ = ai + da;
      let nb_ = bi + db;
      if (na_ < 0) na_ = 0;
      if (nb_ < 1e-4) nb_ = 1e-4;
      na[i] = na_;
      nb[i] = nb_;
      if (poison) {
        const lapC = c[l] + c[r] - 2 * ci;
        let v = ci + poison.make * ai - poison.decay * ci + poison.D * lapC;
        if (v < 0) v = 0;
        nc[i] = v;
      }
      sumA += na_;
    }
    this.a = na;
    this.na = a;
    this.b = nb;
    this.nb = b;
    if (poison) {
      this.c = nc;
      this.nc = c;
    }
    if (hormone) {
      this.h += hormone.make * (sumA / n) - hormone.decay * this.h;
    }
  }
}
