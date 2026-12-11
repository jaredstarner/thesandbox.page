// A closed loop of rope as a ring of overlapping spheres, stepped with position-based dynamics.
// World units are millimetres: the rope is 12 mm across and lies on a table at z = 0, so a strand
// resting on the table has its centre at z = R and one lying across it sits at z = 3R.
//
// The rope may never pass through itself; that is what keeps a knot a knot. Spheres sit one radius
// apart, so another strand cannot slip between two neighbours while a segment stays shorter than
// about 1.9 radii, and every particle moves less than half a radius per substep. The hand holds one
// particle and lifts it, so whatever it carries goes over the rope beneath; when the rope behind
// the hand goes taut against a snag, the hand stops rather than drag the rope through it.

export const R = 6;
export const SEG = R;

const GRAVITY = 9810;
const VMAX = 0.45 * R;
const HAND_STEP = 0.32 * R;
const LIFT_STEP = 0.1 * R;
const BEND_MIN = 1.72 * SEG;
const CONTACT = 2 * R;
const SKIP = 3;
const TAUT = 1.3;
const SLACK = 1.12;

export interface Bounds {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export class Rope {
  readonly n: number;
  readonly x: Float64Array;
  readonly y: Float64Array;
  readonly z: Float64Array;
  readonly px: Float64Array;
  readonly py: Float64Array;
  readonly pz: Float64Array;
  /** Set for particles that touched another strand during the last substep. */
  readonly contact: Uint8Array;
  bounds: Bounds;
  substeps = 10;
  iterations = 3;
  /** Index of the held particle, or -1. */
  grab = -1;
  readonly hand = { x: 0, y: 0, z: 0 };
  readonly target = { x: 0, y: 0, z: 0 };
  lift = 8 * R;
  /** True while the rope behind the hand is taut and the hand is held back. */
  taut = false;
  /** Largest distance any particle moved in the last substep. */
  motion = 0;
  maxStretch = 1;

  private gx0 = 0;
  private gy0 = 0;
  private gw = 0;
  private gh = 0;
  private head = new Int32Array(0);
  private readonly next: Int32Array;

  constructor(points: ArrayLike<number>[], bounds: Bounds) {
    const [xs, ys, zs] = points;
    const n = xs.length;
    this.n = n;
    this.x = Float64Array.from(xs);
    this.y = Float64Array.from(ys);
    this.z = Float64Array.from(zs);
    this.px = Float64Array.from(xs);
    this.py = Float64Array.from(ys);
    this.pz = Float64Array.from(zs);
    this.contact = new Uint8Array(n);
    this.next = new Int32Array(n);
    this.bounds = bounds;
    this.sizeGrid();
  }

  setBounds(b: Bounds): void {
    this.bounds = b;
    this.sizeGrid();
  }

  private sizeGrid(): void {
    const b = this.bounds;
    const pad = 8 * R;
    this.gx0 = b.x0 - pad;
    this.gy0 = b.y0 - pad;
    this.gw = Math.max(1, Math.ceil((b.x1 - b.x0 + 2 * pad) / CONTACT));
    this.gh = Math.max(1, Math.ceil((b.y1 - b.y0 + 2 * pad) / CONTACT));
    this.head = new Int32Array(this.gw * this.gh);
  }

  /** Lift the whole rope by dz without giving it any speed, for dropping a loop onto the bench. */
  raise(dz: number): void {
    for (let i = 0; i < this.n; i++) {
      this.z[i] += dz;
      this.pz[i] += dz;
    }
  }

  /** Move the whole rope so its centre lands at (cx, cy). */
  centre(cx: number, cy: number): void {
    let sx = 0;
    let sy = 0;
    for (let i = 0; i < this.n; i++) {
      sx += this.x[i];
      sy += this.y[i];
    }
    const dx = cx - sx / this.n;
    const dy = cy - sy / this.n;
    for (let i = 0; i < this.n; i++) {
      this.x[i] += dx;
      this.px[i] += dx;
      this.y[i] += dy;
      this.py[i] += dy;
    }
  }

  /** The particle under a point, preferring the strand on top. */
  pick(wx: number, wy: number, radius: number): number {
    let best = -1;
    let bestScore = Infinity;
    const r2 = radius * radius;
    for (let i = 0; i < this.n; i++) {
      const dx = this.x[i] - wx;
      const dy = this.y[i] - wy;
      const d2 = dx * dx + dy * dy;
      if (d2 > r2) continue;
      // Height counts for more than distance, so a click on a crossing takes the strand on top.
      const score = Math.sqrt(d2) - this.z[i] * 2;
      if (score < bestScore) {
        bestScore = score;
        best = i;
      }
    }
    return best;
  }

  hold(i: number, wx: number, wy: number): void {
    this.grab = i;
    this.hand.x = this.x[i];
    this.hand.y = this.y[i];
    this.hand.z = this.z[i];
    this.aim(wx, wy);
  }

  aim(wx: number, wy: number): void {
    const b = this.bounds;
    this.target.x = Math.min(b.x1 - R, Math.max(b.x0 + R, wx));
    this.target.y = Math.min(b.y1 - R, Math.max(b.y0 + R, wy));
    this.target.z = this.lift;
  }

  release(): void {
    const i = this.grab;
    if (i < 0) return;
    this.px[i] = this.x[i];
    this.py[i] = this.y[i];
    this.pz[i] = this.z[i];
    this.grab = -1;
    this.taut = false;
  }

  step(dt: number): void {
    const h = dt / this.substeps;
    for (let s = 0; s < this.substeps; s++) this.substep(h);
  }

  private substep(h: number): void {
    const { n, x, y, z, px, py, pz, contact } = this;
    const fall = GRAVITY * h * h;
    for (let i = 0; i < n; i++) {
      let vx = x[i] - px[i];
      let vy = y[i] - py[i];
      let vz = z[i] - pz[i];
      if (z[i] <= R + 0.6) {
        // Cotton on oiled walnut: plenty of friction, and it stops dead once it is slow.
        vx *= 0.7;
        vy *= 0.7;
        if (vx * vx + vy * vy < 4e-4) vx = vy = 0;
      } else if (contact[i]) {
        vx *= 0.88;
        vy *= 0.88;
      } else {
        vx *= 0.97;
        vy *= 0.97;
      }
      // Limp, heavy rope: it rises only while something lifts it, and does not fly on afterwards.
      vz = (vz > 0 ? vz * 0.6 : vz * 0.97) - fall;
      const v2 = vx * vx + vy * vy + vz * vz;
      if (v2 > VMAX * VMAX) {
        const k = VMAX / Math.sqrt(v2);
        vx *= k;
        vy *= k;
        vz *= k;
      }
      px[i] = x[i];
      py[i] = y[i];
      pz[i] = z[i];
      x[i] += vx;
      y[i] += vy;
      z[i] += vz;
      contact[i] = 0;
    }

    const g = this.grab;
    if (g >= 0) {
      const hd = this.hand;
      if (!this.taut) {
        const dx = this.target.x - hd.x;
        const dy = this.target.y - hd.y;
        const d = Math.hypot(dx, dy);
        if (d > HAND_STEP) {
          hd.x += (dx / d) * HAND_STEP;
          hd.y += (dy / d) * HAND_STEP;
        } else {
          hd.x = this.target.x;
          hd.y = this.target.y;
        }
      }
      if (!this.taut) {
        const dz = this.target.z - hd.z;
        hd.z += Math.max(-LIFT_STEP, Math.min(LIFT_STEP, dz));
      }
      x[g] = px[g] = hd.x;
      y[g] = py[g] = hd.y;
      z[g] = pz[g] = hd.z;
    }

    for (let it = 0; it < this.iterations; it++) {
      if (g >= 0) this.sweepFrom(g);
      else this.sweep(it % 2 === 0);
      this.bend();
      this.collide();
      this.confine();
    }

    let stretch = 1;
    let motion = 0;
    for (let i = 0; i < n; i++) {
      const j = i + 1 === n ? 0 : i + 1;
      const d = Math.hypot(x[j] - x[i], y[j] - y[i], z[j] - z[i]) / SEG;
      if (d > stretch) stretch = d;
      const m = Math.abs(x[i] - px[i]) + Math.abs(y[i] - py[i]) + Math.abs(z[i] - pz[i]);
      if (m > motion) motion = m;
    }
    this.maxStretch = stretch;
    this.motion = motion;
    if (g >= 0) {
      if (stretch > TAUT) this.taut = true;
      else if (stretch < SLACK) this.taut = false;
    }
  }

  private fix(a: number, b: number, wa: number, wb: number): void {
    const { x, y, z } = this;
    const dx = x[b] - x[a];
    const dy = y[b] - y[a];
    const dz = z[b] - z[a];
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d < 1e-9) return;
    const w = wa + wb;
    if (w === 0) return;
    const c = (d - SEG) / (d * w);
    x[a] += dx * c * wa;
    y[a] += dy * c * wa;
    z[a] += dz * c * wa;
    x[b] -= dx * c * wb;
    y[b] -= dy * c * wb;
    z[b] -= dz * c * wb;
  }

  /** Length constraints round the ring, alternating direction to keep the error even. */
  private sweep(forward: boolean): void {
    const n = this.n;
    for (let k = 0; k < n; k++) {
      const a = forward ? k : n - 1 - k;
      const b = a + 1 === n ? 0 : a + 1;
      this.fix(a, b, 1, 1);
    }
  }

  /**
   * Length constraints outward from the hand in both directions, so a pull travels away from the
   * hand within one sweep, then a long-range attachment: no particle may be farther from the hand
   * in a straight line than the rope between them is long. A dragged rope then follows the hand
   * without stretching like elastic, while rope near the hand stays free to swing in sideways.
   */
  private sweepFrom(g: number): void {
    const n = this.n;
    const half = n >> 1;
    for (let k = 0; k < half; k++) {
      const a = (g + k) % n;
      const b = (a + 1) % n;
      this.fix(a, b, k === 0 ? 0 : 1, 1);
    }
    for (let k = 0; k < n - half - 1; k++) {
      const a = (g - k + n) % n;
      const b = (a - 1 + n) % n;
      this.fix(a, b, k === 0 ? 0 : 1, 1);
    }
    this.fix((g + half) % n, (g + half + 1) % n, 1, 1);
    this.attach(g);
  }

  private attach(g: number): void {
    const { n, x, y, z } = this;
    const hx = x[g];
    const hy = y[g];
    const hz = z[g];
    for (let i = 0; i < n; i++) {
      if (i === g) continue;
      let k = Math.abs(i - g);
      if (k > n - k) k = n - k;
      const reach = k * SEG;
      const dx = x[i] - hx;
      const dy = y[i] - hy;
      const dz = z[i] - hz;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 <= reach * reach) continue;
      const d = Math.sqrt(d2);
      const c = reach / d;
      x[i] = hx + dx * c;
      y[i] = hy + dy * c;
      z[i] = hz + dz * c;
    }
  }

  /** Keep the rope from folding sharper than a real rope would. */
  private bend(): void {
    const { n, x, y, z, grab } = this;
    for (let i = 0; i < n; i++) {
      const j = (i + 2) % n;
      const dx = x[j] - x[i];
      const dy = y[j] - y[i];
      const dz = z[j] - z[i];
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 >= BEND_MIN * BEND_MIN) continue;
      const d = Math.sqrt(d2) || 1e-6;
      const wi = i === grab ? 0 : 1;
      const wj = j === grab ? 0 : 1;
      const w = wi + wj;
      if (w === 0) continue;
      const c = ((d - BEND_MIN) / (d * w)) * 0.5;
      x[i] += dx * c * wi;
      y[i] += dy * c * wi;
      z[i] += dz * c * wi;
      x[j] -= dx * c * wj;
      y[j] -= dy * c * wj;
      z[j] -= dz * c * wj;
    }
  }

  private collide(): void {
    const { n, x, y, z, head, next, gw, gh, gx0, gy0, grab, contact } = this;
    head.fill(-1);
    const cellOf = (i: number) => {
      const cx = Math.min(gw - 1, Math.max(0, Math.floor((x[i] - gx0) / CONTACT)));
      const cy = Math.min(gh - 1, Math.max(0, Math.floor((y[i] - gy0) / CONTACT)));
      return cy * gw + cx;
    };
    for (let i = 0; i < n; i++) {
      const c = cellOf(i);
      next[i] = head[c];
      head[c] = i;
    }
    const c2 = CONTACT * CONTACT;
    for (let i = 0; i < n; i++) {
      const cx = Math.min(gw - 1, Math.max(0, Math.floor((x[i] - gx0) / CONTACT)));
      const cy = Math.min(gh - 1, Math.max(0, Math.floor((y[i] - gy0) / CONTACT)));
      for (let oy = -1; oy <= 1; oy++) {
        const yy = cy + oy;
        if (yy < 0 || yy >= gh) continue;
        for (let ox = -1; ox <= 1; ox++) {
          const xx = cx + ox;
          if (xx < 0 || xx >= gw) continue;
          for (let j = head[yy * gw + xx]; j !== -1; j = next[j]) {
            if (j <= i) continue;
            let gap = j - i;
            if (gap > n - gap) gap = n - gap;
            if (gap < SKIP) continue;
            const dx = x[i] - x[j];
            const dy = y[i] - y[j];
            const dz = z[i] - z[j];
            const d2 = dx * dx + dy * dy + dz * dz;
            if (d2 >= c2) continue;
            let d = Math.sqrt(d2);
            let nx: number;
            let ny: number;
            let nz: number;
            if (d < 1e-6) {
              nx = 0;
              ny = 0;
              nz = 1;
              d = 0;
            } else {
              nx = dx / d;
              ny = dy / d;
              nz = dz / d;
            }
            const wi = i === grab ? 0 : 1;
            const wj = j === grab ? 0 : 1;
            const w = wi + wj;
            if (w === 0) continue;
            const pen = (CONTACT - d) / w;
            x[i] += nx * pen * wi;
            y[i] += ny * pen * wi;
            z[i] += nz * pen * wi;
            x[j] -= nx * pen * wj;
            y[j] -= ny * pen * wj;
            z[j] -= nz * pen * wj;
            contact[i] = 1;
            contact[j] = 1;
          }
        }
      }
    }
  }

  private confine(): void {
    const { n, x, y, z, bounds: b } = this;
    const x0 = b.x0 + R;
    const x1 = b.x1 - R;
    const y0 = b.y0 + R;
    const y1 = b.y1 - R;
    for (let i = 0; i < n; i++) {
      if (z[i] < R) z[i] = R;
      if (x[i] < x0) x[i] = x0;
      else if (x[i] > x1) x[i] = x1;
      if (y[i] < y0) y[i] = y0;
      else if (y[i] > y1) y[i] = y1;
    }
  }

  /** Total kinetic motion is low and nothing is held: the rope has come to rest. */
  resting(): boolean {
    return this.grab < 0 && this.motion < 0.02;
  }
}
