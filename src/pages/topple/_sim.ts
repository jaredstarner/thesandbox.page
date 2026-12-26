// /topple/: the dominoes and how they fall.
//
// Each domino is a rigid block that can only tip about one of its two bottom
// edges, so its whole state is one angle: positive tips it forward over its
// front edge, negative backward over its back edge. Gravity acts on that angle
// through the block's centre of mass, and the floor stops it at a quarter turn.
//
// Dominoes meet through contacts worked out once, when the build changes: for
// each domino and each way it can fall, the dominoes its top edge can reach,
// and how far away each one's near face stands. While falling, a domino may not
// pass through the face of one it has reached; that face tips with the domino
// behind it, so a domino leaning on the next one rides down with it. The
// contacts are solved as position constraints over small substeps (extended
// position-based dynamics with zero compliance), which makes every collision
// perfectly inelastic, carries the weight of a leaning row forward, and lets
// two waves that meet head on stop each other dead.

export const H = 0.048; // height, m
export const T = 0.0075; // thickness, m
export const W = 0.024; // width, m
const G = 9.81;
const ALPHA = (3 * G) / (H * H + T * T); // angular acceleration per metre of centre-of-mass lever
const QUARTER = Math.PI / 2;
const REACH = 0.97 * H;
const CELL = 0.08;
const SUBSTEPS = 16;

export const STANDING = 0;
export const MOVING = 1;
export const RESTING = 2;

export interface Impact {
  /** The domino that was struck, or that struck the floor. */
  i: number;
  /** Speed of the striking edge, m/s. */
  speed: number;
  kind: 'hit' | 'floor';
}

export interface Snapshot {
  x: Float32Array;
  z: Float32Array;
  yaw: Float32Array;
  front: Uint8Array;
  back: Uint8Array;
}

/** Gravity's angular acceleration on a domino tipped forward by `a` (a ≥ 0). */
const tipAccel = (a: number) => ALPHA * (0.5 * H * Math.sin(a) - 0.5 * T * Math.cos(a));

export class Dominoes {
  n = 0;
  private cap = 0;
  x = new Float32Array(0);
  z = new Float32Array(0);
  yaw = new Float32Array(0);
  cs = new Float32Array(0);
  sn = new Float32Array(0);
  theta = new Float64Array(0);
  omega = new Float64Array(0);
  prev = new Float64Array(0);
  front = new Uint8Array(0);
  back = new Uint8Array(0);
  state = new Uint8Array(0);
  /** When a domino was first struck, s of sim time, or -1. */
  hitTime = new Float32Array(0);
  /** Distance the wave had travelled along its path when it struck this domino, m. */
  chain = new Float32Array(0);
  private activeFlag = new Uint8Array(0);
  private active: number[] = [];

  // Contacts, sorted by the domino that falls into them.
  private pi = new Int32Array(0);
  private pj = new Int32Array(0);
  private pgap = new Float32Array(0);
  private psig = new Int8Array(0);
  private pkap = new Int8Array(0);
  private touching = new Uint8Array(0);
  private outStart = new Int32Array(1);
  private dirty = true;

  time = 0;
  impacts: Impact[] = [];
  /** Wave front: the furthest chain distance reached, and when. */
  front_: { dist: number; time: number }[] = [];
  standing = 0;
  down = 0;

  private grow(need: number) {
    if (need <= this.cap) return;
    let cap = Math.max(1024, this.cap);
    while (cap < need) cap *= 2;
    const f32 = (a: Float32Array) => {
      const b = new Float32Array(cap);
      b.set(a);
      return b;
    };
    const f64 = (a: Float64Array) => {
      const b = new Float64Array(cap);
      b.set(a);
      return b;
    };
    const u8 = (a: Uint8Array) => {
      const b = new Uint8Array(cap);
      b.set(a);
      return b;
    };
    this.x = f32(this.x);
    this.z = f32(this.z);
    this.yaw = f32(this.yaw);
    this.cs = f32(this.cs);
    this.sn = f32(this.sn);
    this.theta = f64(this.theta);
    this.omega = f64(this.omega);
    this.prev = f64(this.prev);
    this.front = u8(this.front);
    this.back = u8(this.back);
    this.state = u8(this.state);
    this.hitTime = f32(this.hitTime);
    this.chain = f32(this.chain);
    this.activeFlag = u8(this.activeFlag);
    this.cap = cap;
  }

  add(x: number, z: number, yaw: number, front: number, back = front): number {
    this.grow(this.n + 1);
    const i = this.n++;
    this.x[i] = x;
    this.z[i] = z;
    this.yaw[i] = yaw;
    this.cs[i] = Math.cos(yaw);
    this.sn[i] = Math.sin(yaw);
    this.theta[i] = 0;
    this.omega[i] = 0;
    this.prev[i] = 0;
    this.front[i] = front;
    this.back[i] = back;
    this.state[i] = STANDING;
    this.hitTime[i] = -1;
    this.chain[i] = 0;
    this.activeFlag[i] = 0;
    this.dirty = true;
    return i;
  }

  /** Point a domino a new way (used while a line is still being drawn). */
  setYaw(i: number, yaw: number) {
    this.yaw[i] = yaw;
    this.cs[i] = Math.cos(yaw);
    this.sn[i] = Math.sin(yaw);
    this.dirty = true;
  }

  /** Keep the dominoes for which `keep` is true. */
  filter(keep: (i: number) => boolean) {
    let k = 0;
    for (let i = 0; i < this.n; i++) {
      if (!keep(i)) continue;
      if (k !== i) {
        this.x[k] = this.x[i];
        this.z[k] = this.z[i];
        this.yaw[k] = this.yaw[i];
        this.cs[k] = this.cs[i];
        this.sn[k] = this.sn[i];
        this.theta[k] = this.theta[i];
        this.omega[k] = this.omega[i];
        this.prev[k] = this.prev[i];
        this.front[k] = this.front[i];
        this.back[k] = this.back[i];
        this.state[k] = this.state[i];
        this.hitTime[k] = this.hitTime[i];
        this.chain[k] = this.chain[i];
      }
      k++;
    }
    this.n = k;
    this.active = [];
    this.activeFlag.fill(0);
    for (let i = 0; i < this.n; i++) if (this.state[i] === MOVING) this.wake(i);
    this.dirty = true;
  }

  clear() {
    this.n = 0;
    this.active = [];
    this.dirty = true;
    this.resetWave();
  }

  snapshot(): Snapshot {
    const n = this.n;
    return {
      x: this.x.slice(0, n),
      z: this.z.slice(0, n),
      yaw: this.yaw.slice(0, n),
      front: this.front.slice(0, n),
      back: this.back.slice(0, n),
    };
  }

  restore(s: Snapshot) {
    this.clear();
    for (let i = 0; i < s.x.length; i++) this.add(s.x[i], s.z[i], s.yaw[i], s.front[i], s.back[i]);
  }

  /** Stand every domino back up where it was set. */
  standUp() {
    for (let i = 0; i < this.n; i++) {
      this.theta[i] = 0;
      this.omega[i] = 0;
      this.prev[i] = 0;
      this.state[i] = STANDING;
      this.hitTime[i] = -1;
      this.chain[i] = 0;
      this.activeFlag[i] = 0;
    }
    this.active = [];
    this.touching.fill(0);
    this.resetWave();
  }

  private resetWave() {
    this.time = 0;
    this.front_ = [];
    this.impacts = [];
  }

  get moving() {
    return this.active.length > 0;
  }

  private wake(i: number) {
    if (this.activeFlag[i]) return;
    this.activeFlag[i] = 1;
    this.active.push(i);
    if (this.state[i] === STANDING) this.state[i] = MOVING;
  }

  /** Flick domino `i` over: `dir` +1 forward, -1 backward. */
  push(i: number, dir: number, speed = 4.2) {
    if (i < 0 || i >= this.n || this.state[i] === RESTING) return;
    if (this.dirty) this.rebuild();
    if (this.active.length === 0 && this.hitTime.subarray(0, this.n).every((t) => t < 0)) this.resetWave();
    this.wake(i);
    this.omega[i] += dir * speed;
    if (this.hitTime[i] < 0) {
      this.hitTime[i] = this.time;
      this.chain[i] = 0;
    }
  }

  /** Work out every contact from where the dominoes stand. */
  rebuild() {
    this.dirty = false;
    const n = this.n;
    const grid = new Map<number, number[]>();
    const key = (cx: number, cz: number) => (cx + 32768) * 65536 + (cz + 32768);
    for (let i = 0; i < n; i++) {
      const k = key(Math.floor(this.x[i] / CELL), Math.floor(this.z[i] / CELL));
      let list = grid.get(k);
      if (!list) grid.set(k, (list = []));
      list.push(i);
    }
    const pi: number[] = [];
    const pj: number[] = [];
    const pg: number[] = [];
    const ps: number[] = [];
    const pk: number[] = [];
    const start = new Int32Array(n + 1);
    const hw = W / 2;
    for (let i = 0; i < n; i++) {
      start[i] = pi.length;
      const cx = Math.floor(this.x[i] / CELL);
      const cz = Math.floor(this.z[i] / CELL);
      for (const sig of [1, -1]) {
        const fx = sig * this.cs[i];
        const fz = sig * this.sn[i];
        const rx = -fz;
        const rz = fx;
        for (let gx = cx - 1; gx <= cx + 1; gx++) {
          for (let gz = cz - 1; gz <= cz + 1; gz++) {
            const list = grid.get(key(gx, gz));
            if (!list) continue;
            for (const j of list) {
              if (j === i) continue;
              const dx = this.x[j] - this.x[i];
              const dz = this.z[j] - this.z[i];
              const ahead = dx * fx + dz * fz;
              if (ahead <= 0 || dx * dx + dz * dz > 0.1 * 0.1) continue;
              const dot = fx * this.cs[j] + fz * this.sn[j];
              if (Math.abs(dot) < 0.5) continue;
              const kap = dot > 0 ? 1 : -1;
              // Near face of j: centre and its along-face direction.
              const nx = this.x[j] - kap * this.cs[j] * T * 0.5;
              const nz = this.z[j] - kap * this.sn[j] * T * 0.5;
              const ux = -this.sn[j];
              const uz = this.cs[j];
              // In i's falling frame: forward distance from i's front face, and lateral offset.
              const ax = (nx - this.x[i]) * fx + (nz - this.z[i]) * fz - T * 0.5;
              const ay = (nx - this.x[i]) * rx + (nz - this.z[i]) * rz;
              const bx = ux * fx + uz * fz;
              const by = ux * rx + uz * rz;
              // Range of t in [-hw, hw] where the face's lateral position lies within i's width.
              let t0 = -hw;
              let t1 = hw;
              if (Math.abs(by) < 1e-9) {
                if (Math.abs(ay) > hw) continue;
              } else {
                let a = (-hw - ay) / by;
                let b = (hw - ay) / by;
                if (a > b) [a, b] = [b, a];
                t0 = Math.max(t0, a);
                t1 = Math.min(t1, b);
                if (t0 > t1) continue;
              }
              // Require a little real overlap, not a corner graze.
              if ((t1 - t0) * Math.abs(by > 0.5 ? by : 1) < 0.0015) continue;
              const gap = Math.min(ax + bx * t0, ax + bx * t1);
              if (gap > REACH || gap < -T) continue;
              pi.push(i);
              pj.push(j);
              pg.push(Math.max(0.0004, gap));
              ps.push(sig);
              pk.push(kap);
            }
          }
        }
      }
    }
    start[n] = pi.length;
    this.pi = Int32Array.from(pi);
    this.pj = Int32Array.from(pj);
    this.pgap = Float32Array.from(pg);
    this.psig = Int8Array.from(ps);
    this.pkap = Int8Array.from(pk);
    this.touching = new Uint8Array(pi.length);
    this.outStart = start;
  }

  /** How many contacts the build has (for the debug handle). */
  get contactCount() {
    if (this.dirty) this.rebuild();
    return this.pi.length;
  }

  /** The dominoes domino `i` can strike, falling each way. */
  contactsOf(i: number): { j: number; sig: number; gap: number }[] {
    if (this.dirty) this.rebuild();
    const out = [];
    for (let p = this.outStart[i]; p < this.outStart[i + 1]; p++) {
      out.push({ j: this.pj[p], sig: this.psig[p], gap: this.pgap[p] });
    }
    return out;
  }

  step(dt: number) {
    if (this.dirty) this.rebuild();
    if (this.active.length === 0) return;
    const h = dt / SUBSTEPS;
    const theta = this.theta;
    const omega = this.omega;
    const prev = this.prev;
    const state = this.state;
    for (let s = 0; s < SUBSTEPS; s++) {
      this.time += h;
      const act = this.active;
      // Gravity.
      for (let k = 0; k < act.length; k++) {
        const i = act[k];
        prev[i] = theta[i];
        if (state[i] === RESTING) continue;
        const th = theta[i];
        let acc = 0;
        if (th > 0) acc = tipAccel(th);
        else if (th < 0) acc = -tipAccel(-th);
        omega[i] += acc * h;
        const next = th + omega[i] * h;
        // A domino rocking back past upright settles on its base.
        if (th !== 0 && Math.sign(next) !== Math.sign(th)) {
          theta[i] = 0;
          omega[i] = 0;
        } else {
          theta[i] = next;
        }
      }
      // Contacts.
      for (let k = 0; k < act.length; k++) {
        const i = act[k];
        if (state[i] === RESTING || theta[i] === 0) continue;
        for (let p = this.outStart[i]; p < this.outStart[i + 1]; p++) this.solve(p, h);
      }
      // Floor, and velocities from what the constraints did.
      for (let k = 0; k < act.length; k++) {
        const i = act[k];
        if (state[i] === RESTING) continue;
        let th = theta[i];
        if (th > QUARTER || th < -QUARTER) {
          const v = Math.abs((th - prev[i]) / h);
          th = theta[i] = th > 0 ? QUARTER : -QUARTER;
          if (v > 2) this.impacts.push({ i, speed: v * H * 0.5, kind: 'floor' });
          state[i] = RESTING;
          omega[i] = 0;
          continue;
        }
        omega[i] = (th - prev[i]) / h;
      }
    }
    this.settle(dt);
  }

  private quiet = 0;

  /** Put dominoes that have stopped moving to rest, and the sim to sleep when all have. */
  private settle(dt: number) {
    let maxW = 0;
    for (const i of this.active) {
      if (this.state[i] === RESTING) continue;
      maxW = Math.max(maxW, Math.abs(this.omega[i]));
    }
    this.quiet = maxW < 0.05 ? this.quiet + dt : 0;
    const keep: number[] = [];
    for (const i of this.active) {
      const th = this.theta[i];
      if (this.state[i] === RESTING) {
        this.activeFlag[i] = 0;
        continue;
      }
      if (th === 0 && this.omega[i] === 0) {
        // Rocked back onto its base.
        this.state[i] = STANDING;
        this.activeFlag[i] = 0;
        continue;
      }
      if (this.quiet > 0.4 || (Math.abs(this.omega[i]) < 0.05 && this.propped(i))) {
        this.state[i] = RESTING;
        this.omega[i] = 0;
        this.activeFlag[i] = 0;
        continue;
      }
      keep.push(i);
    }
    this.active = keep;
  }

  /** Whether a tipped domino is leaning only on dominoes that have come to rest, so it can't move again. */
  private propped(i: number): boolean {
    const sig = this.theta[i] > 0 ? 1 : -1;
    let any = false;
    for (let p = this.outStart[i]; p < this.outStart[i + 1]; p++) {
      if (this.psig[p] !== sig || !this.touching[p]) continue;
      if (this.state[this.pj[p]] !== RESTING) return false;
      any = true;
    }
    return any;
  }

  private solve(p: number, h: number) {
    const i = this.pi[p];
    const j = this.pj[p];
    const sig = this.psig[p];
    const theta = this.theta;
    const ti = sig * theta[i];
    if (ti <= 0) return;
    const kap = this.pkap[p];
    const phi = kap * theta[j];
    const gap = this.pgap[p];
    let C: number;
    let gi: number;
    let gj: number;
    if (phi >= 0) {
      // j stands or tips away: i's top edge rides down j's near face.
      const c = Math.cos(phi);
      const u = Math.max(-1, Math.min(1, ((gap + T) * c - T) / H));
      const g = phi + Math.asin(u);
      C = g - ti;
      if (C >= 0) return;
      const du = (-(gap + T) * Math.sin(phi)) / H;
      const gp = 1 + du / Math.sqrt(Math.max(1e-6, 1 - u * u));
      gi = -sig;
      gj = gp * kap;
    } else {
      // j tips back toward i: the two meet top to top.
      C = gap / H - Math.sin(ti) + Math.sin(phi);
      if (C >= 0) return;
      gi = -Math.cos(ti) * sig;
      gj = Math.cos(phi) * kap;
    }
    const wj = this.state[j] === RESTING ? 0 : 1;
    const D = gi * gi + wj * gj * gj;
    if (D < 1e-9) return;
    const lam = -C / D;
    if (!this.touching[p]) {
      this.touching[p] = 1;
      const speed = Math.abs(this.omega[i]) * H;
      if (speed > 0.05) this.impacts.push({ i: j, speed, kind: 'hit' });
      if (this.hitTime[j] < 0) {
        this.hitTime[j] = this.time;
        const dx = this.x[j] - this.x[i];
        const dz = this.z[j] - this.z[i];
        this.chain[j] = this.chain[i] + Math.hypot(dx, dz);
        const last = this.front_[this.front_.length - 1];
        if (!last || this.chain[j] > last.dist) this.front_.push({ dist: this.chain[j], time: this.time });
        if (this.front_.length > 400) this.front_.splice(0, 200);
      }
    }
    theta[i] += gi * lam;
    if (wj) {
      if (!this.activeFlag[j]) {
        this.wake(j);
        this.prev[j] = theta[j];
      }
      theta[j] += gj * lam;
    }
    void h;
  }

  /** Speed of the wave front over the last `window` seconds, m/s, or 0. */
  waveSpeed(window = 0.35): number {
    const f = this.front_;
    if (f.length < 3) return 0;
    const last = f[f.length - 1];
    if (this.time - last.time > 0.25) return 0;
    let k = f.length - 1;
    while (k > 0 && last.time - f[k - 1].time < window) k--;
    const first = f[k];
    const dt = last.time - first.time;
    return dt > 0.05 ? (last.dist - first.dist) / dt : 0;
  }

  /** Counts for the scoreboard. */
  tally() {
    let down = 0;
    for (let i = 0; i < this.n; i++) if (Math.abs(this.theta[i]) > 0.02) down++;
    this.down = down;
    this.standing = this.n - down;
  }

  /** Index of the domino whose footprint contains (px, pz) at height py, or -1. */
  pick(points: [number, number, number][]): number {
    for (const [px, py, pz] of points) {
      let best = -1;
      let bestD = Infinity;
      for (let i = 0; i < this.n; i++) {
        const dx = px - this.x[i];
        const dz = pz - this.z[i];
        if (dx * dx + dz * dz > 0.05 * 0.05) continue;
        // Into the domino's frame, allowing for its tilt.
        const th = this.theta[i];
        const along = dx * this.cs[i] + dz * this.sn[i];
        const side = -dx * this.sn[i] + dz * this.cs[i];
        const sg = th >= 0 ? 1 : -1;
        const qx = along - sg * T * 0.5;
        const c = Math.cos(th);
        const s = Math.sin(th);
        // Undo the tilt: rotate (qx, py) by +th.
        const lx = qx * c - py * s + sg * T * 0.5;
        const ly = qx * s + py * c;
        const pad = 0.004;
        if (Math.abs(lx) > T / 2 + pad || Math.abs(side) > W / 2 + pad || ly < -pad || ly > H + pad) continue;
        const d = dx * dx + dz * dz;
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
      if (best >= 0) return best;
    }
    return -1;
  }

  /** Whether a new domino at (x, z) would stand clear of the others (ignoring `except`). */
  clear_(x: number, z: number, yaw: number, except = -1): boolean {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    for (let i = 0; i < this.n; i++) {
      if (i === except) continue;
      const dx = this.x[i] - x;
      const dz = this.z[i] - z;
      const d2 = dx * dx + dz * dz;
      if (d2 > 0.03 * 0.03) continue;
      // Separating axes for the two footprints.
      if (overlaps(dx, dz, c, s, this.cs[i], this.sn[i])) return false;
    }
    return true;
  }
}

/** Whether two domino footprints overlap: one at the origin facing (c1, s1), the other at (dx, dz) facing (c2, s2). */
function overlaps(dx: number, dz: number, c1: number, s1: number, c2: number, s2: number): boolean {
  const axes = [
    [c1, s1],
    [-s1, c1],
    [c2, s2],
    [-s2, c2],
  ];
  const ext = (ax: number, az: number, c: number, s: number) =>
    Math.abs(ax * c + az * s) * (T / 2 + 0.0008) + Math.abs(-ax * s + az * c) * (W / 2 + 0.0008);
  for (const [ax, az] of axes) {
    const dist = Math.abs(dx * ax + dz * az);
    if (dist > ext(ax, az, c1, s1) + ext(ax, az, c2, s2)) return false;
  }
  return true;
}
