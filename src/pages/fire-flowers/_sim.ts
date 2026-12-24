// /fire-flowers/: the night's physics. Shells rise against quadratic drag to
// the top of their climb, where the time fuse sets off the burst charge. Each
// star leaves at the speed that carries it to its ring's reach just as it burns
// out, given that it shrinks as it burns and so slows faster; gravity and the
// breeze bend it as it goes. Sparks, smoke, and the sounds of it all come off
// the stars as they burn.

import { LIGHT, BODY_TABLE, BODY_RANGE } from './_colour';
import {
  type Colour,
  type Effect,
  type Shell,
  type Size,
  G,
  RING_REACH,
  SIZES,
  burnTime,
  dragK,
  flight,
  geometry,
} from './_shell';

/** Barges in the river, x in metres; they sit at z = 0. */
export const BARGES = [-150, 0, 150];
/** The breeze, m/s. */
export const WIND: [number, number, number] = [2.2, 0, -0.7];
/** Where you stand on the embankment. */
export const EYE: [number, number, number] = [0, 7, 600];

const STAR_DENSITY = 1500;
const SPARK_D = 0.0007;

const TAIL = 0;
const WILLOW = 1;
const KAMURO_GOLD = 2;
const KAMURO_SILVER = 3;
const GLITTER = 4;
const MICRO = 5;
const EMBER = 6;

const MAX_SPARKS = 150_000;
const MAX_PUFFS = 9000;
/** Floats per drawn particle: position, velocity, light, size. */
export const STRIDE = 10;
/** Floats per smoke puff: position, radius, opacity, seed. */
export const PUFF_STRIDE = 6;

export interface SoundEvent {
  kind: 'lift' | 'boom' | 'crackle' | 'pop' | 'whistle' | 'sizzle';
  x: number;
  y: number;
  z: number;
  size: Size;
  count: number;
  dur: number;
}

export interface Light {
  x: number;
  y: number;
  z: number;
  r: number;
  g: number;
  b: number;
}

interface Star {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  delay: number;
  T: number;
  d0: number;
  k0: number;
  effect: Effect;
  colours: Colour[];
  layerT: number;
  splitAt: number;
  child: boolean;
  tail: boolean;
  bright: number;
  phase: number;
  freq: number;
  emit: number;
  puff: number;
  group: number;
  size: Size;
}

interface Rocket {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  k: number;
  age: number;
  fuse: number;
  shell: Shell;
  emit: number;
  group: number;
}

interface Flash {
  x: number;
  y: number;
  z: number;
  r: number;
  g: number;
  b: number;
  age: number;
  dur: number;
}

interface GroupLight {
  w: number;
  x: number;
  y: number;
  z: number;
  r: number;
  g: number;
  b: number;
}

/** A small seeded generator, so a debug render can be repeated. */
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

const speedCache = new Map<string, number>();

/** Ejection speed that carries a star `reach` metres before it burns out. */
export function reachSpeed(reach: number, d0: number, T: number): number {
  const key = `${reach.toFixed(1)}|${d0.toFixed(4)}|${T.toFixed(3)}`;
  const hit = speedCache.get(key);
  if (hit !== undefined) return hit;
  const k0 = dragK(d0, STAR_DENSITY);
  const steps = 160;
  const dt = T / steps;
  const travel = (v0: number): number => {
    let v = v0;
    let x = 0;
    for (let i = 0; i < steps; i++) {
      const f = (i + 0.5) / steps;
      const k = k0 / Math.max(0.15, 1 - f);
      v = v / (1 + k * v * dt);
      x += v * dt;
    }
    return x;
  };
  let lo = 0.5;
  let hi = 900;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (travel(mid) < reach) lo = mid;
    else hi = mid;
  }
  const v = (lo + hi) / 2;
  speedCache.set(key, v);
  return v;
}

/** Points of a pattern in its plane, as [x, y], the outline reaching radius 1. */
function patternPoints(pattern: Shell['pattern'], cut: number): [number, number][] {
  const pts: [number, number][] = [];
  if (pattern === 'ring' || pattern === 'saturn') {
    const n = Math.round(cut * 1.35);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      pts.push([Math.cos(a), Math.sin(a)]);
    }
  } else if (pattern === 'heart') {
    const n = Math.round(cut * 1.9);
    const raw: [number, number][] = [];
    for (let i = 0; i < n; i++) {
      const t = (i / n) * Math.PI * 2;
      raw.push([
        16 * Math.sin(t) ** 3,
        13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t) + 3,
      ]);
    }
    let m = 0;
    for (const [x, y] of raw) m = Math.max(m, Math.hypot(x, y));
    for (const [x, y] of raw) pts.push([x / m, y / m]);
  } else if (pattern === 'smile') {
    const n = Math.round(cut * 1.3);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      pts.push([Math.cos(a), Math.sin(a)]);
    }
    for (const ex of [-0.36, 0.36]) {
      pts.push([ex, 0.34]);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        pts.push([ex + 0.07 * Math.cos(a), 0.34 + 0.07 * Math.sin(a)]);
      }
    }
    const m = Math.round(cut * 0.55);
    for (let i = 0; i <= m; i++) {
      const a = Math.PI * (1.15 + (0.7 * i) / m);
      pts.push([0.56 * Math.cos(a), 0.56 * Math.sin(a) + 0.02]);
    }
  }
  return pts;
}

export class Sim {
  t = 0;
  private rand: () => number;
  private stars: Star[] = [];
  private rockets: Rocket[] = [];
  private flashes: Flash[] = [];
  private events: SoundEvent[] = [];
  private groupLights = new Map<number, GroupLight>();
  private groupSeq = 0;
  private pending: { at: number; shell: Shell; barge: number }[] = [];

  // Sparks, struct of arrays, written round a ring.
  private sp = new Float32Array(MAX_SPARKS * 6);
  private sAge = new Float32Array(MAX_SPARKS).fill(1);
  private sLife = new Float32Array(MAX_SPARKS).fill(0);
  private sK = new Float32Array(MAX_SPARKS);
  private sAt = new Float32Array(MAX_SPARKS);
  private sAmp = new Float32Array(MAX_SPARKS);
  private sHeat = new Float32Array(MAX_SPARKS);
  private sKind = new Uint8Array(MAX_SPARKS);
  private sHead = 0;

  // Smoke puffs.
  private pf = new Float32Array(MAX_PUFFS * 3);
  private pR = new Float32Array(MAX_PUFFS);
  private pAge = new Float32Array(MAX_PUFFS).fill(1e9);
  private pLife = new Float32Array(MAX_PUFFS).fill(0);
  private pO = new Float32Array(MAX_PUFFS);
  private pSeed = new Float32Array(MAX_PUFFS);
  private pHead = 0;

  constructor(seed = (Math.random() * 2 ** 32) >>> 0) {
    this.rand = rng(seed);
  }

  reseed(seed: number): void {
    this.rand = rng(seed);
  }

  /** Light the leader: the shell leaves its mortar now, or `delay` seconds from now. */
  fire(shell: Shell, barge: number, delay = 0): void {
    if (delay > 0) {
      this.pending.push({ at: this.t + delay, shell, barge });
      return;
    }
    const r = this.rand;
    const f = flight(shell.size);
    const x = BARGES[barge] ?? 0;
    const tilt = (r() - 0.5) * 0.035;
    const lean = (r() - 0.5) * 0.035;
    const speed = f.speed * (0.985 + r() * 0.03);
    const group = ++this.groupSeq;
    this.rockets.push({
      x,
      y: 1.5,
      z: 0,
      vx: speed * tilt,
      vy: speed,
      vz: speed * lean,
      k: f.k,
      age: 0,
      fuse: f.fuse * (0.97 + r() * 0.06),
      shell,
      emit: 0,
      group,
    });
    const s = shell.size / 10;
    this.flashes.push({ x, y: 2, z: 0, r: 1.6, g: 1.05, b: 0.6, age: 0, dur: 0.12 + 0.06 * s });
    this.events.push({ kind: 'lift', x, y: 1, z: 0, size: shell.size, count: 1, dur: 0 });
    if (shell.rise === 'whistle')
      this.events.push({ kind: 'whistle', x, y: 60, z: 0, size: shell.size, count: 1, dur: f.fuse * 0.8 });
    for (let i = 0; i < 4; i++)
      this.puff(x + (r() - 0.5) * 6, 3 + r() * 6, (r() - 0.5) * 6, 3 + r() * 3 * (0.5 + s), 0.2, 26);
  }

  drain(): SoundEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  /** Anything still burning or in the air. */
  busy(): boolean {
    return this.rockets.length > 0 || this.stars.length > 0 || this.pending.length > 0;
  }

  clearPending(): void {
    this.pending.length = 0;
  }

  step(dt: number): void {
    this.t += dt;
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const p = this.pending[i];
      if (this.t >= p.at) {
        this.pending.splice(i, 1);
        this.fire(p.shell, p.barge);
      }
    }
    this.groupLights.clear();
    this.stepRockets(dt);
    this.stepStars(dt);
    this.stepSparks(dt);
    this.stepPuffs(dt);
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      this.flashes[i].age += dt;
      if (this.flashes[i].age > this.flashes[i].dur) this.flashes.splice(i, 1);
    }
  }

  private stepRockets(dt: number): void {
    const r = this.rand;
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const k = this.rockets[i];
      k.age += dt;
      const rx = k.vx - WIND[0];
      const ry = k.vy;
      const rz = k.vz - WIND[2];
      const sp = Math.hypot(rx, ry, rz);
      k.vx -= k.k * sp * rx * dt;
      k.vy -= (k.k * sp * ry + G) * dt;
      k.vz -= k.k * sp * rz * dt;
      k.x += k.vx * dt;
      k.y += k.vy * dt;
      k.z += k.vz * dt;
      const rise = k.shell.rise;
      const rate = rise === 'tail' ? 170 : rise === 'whistle' ? 40 : 18;
      k.emit += rate * dt;
      while (k.emit >= 1) {
        k.emit -= 1;
        const kind = rise === 'fuse' ? EMBER : TAIL;
        const life = kind === EMBER ? 0.18 + r() * 0.2 : 0.5 + r() * 0.7;
        const j = 6;
        this.spark(
          kind,
          k.x,
          k.y,
          k.z,
          k.vx * 0.15 + (r() - 0.5) * j,
          k.vy * 0.15 + (r() - 0.5) * j,
          k.vz * 0.15 + (r() - 0.5) * j,
          life,
          kind === EMBER ? 0.15 : 0.4,
          kind === EMBER ? 1800 : 2350,
          0,
        );
      }
      if (k.age >= k.fuse) {
        this.rockets.splice(i, 1);
        this.burst(k);
      }
    }
  }

  private burst(k: Rocket): void {
    const r = this.rand;
    const shell = k.shell;
    const info = SIZES[shell.size];
    const R = (info.burst / 2) * (0.7 + shell.charge / 30);
    const spread = 0.16 - 0.015 * shell.charge;
    const blind = (9 - shell.charge) * 0.006;
    const lop = (1 - shell.charge / 9) * 0.14;
    const ld = this.unit();
    const s = shell.size / 10;
    this.flashes.push({ x: k.x, y: k.y, z: k.z, r: 2.4, g: 2.1, b: 1.5, age: 0, dur: 0.07 + 0.05 * s });
    this.events.push({ kind: 'boom', x: k.x, y: k.y, z: k.z, size: shell.size, count: 1, dur: 0 });
    for (let i = 0; i < 10 + 18 * s; i++) {
      const u = this.unit();
      const d = R * 0.12 * r();
      this.puff(k.x + u[0] * d, k.y + u[1] * d, k.z + u[2] * d, R * (0.05 + 0.05 * r()), 0.22, 34);
    }
    let sizzle = 0;
    shell.rings.forEach((ring, ri) => {
      const geo = geometry(shell.size, ri);
      const d0 = geo.star / 1000;
      const T = burnTime(shell.size, ri, ring.effect);
      if (ring.effect === 'willow' || ring.effect === 'kamuro' || ring.effect === 'glitter')
        sizzle = Math.max(sizzle, T);
      const reach = R * RING_REACH[ri];
      const dirs: { d: [number, number, number]; f: number }[] = [];
      if (ri === 0 && shell.pattern !== 'sphere') {
        const n = this.facing();
        const up: [number, number, number] = [0, 1, 0];
        let u = cross(up, n);
        u = norm(u);
        let v = cross(n, u);
        const roll = (r() - 0.5) * 0.35;
        const cr = Math.cos(roll);
        const sr = Math.sin(roll);
        const u2: [number, number, number] = [u[0] * cr + v[0] * sr, u[1] * cr + v[1] * sr, u[2] * cr + v[2] * sr];
        v = cross(n, u2);
        for (const [px, py] of patternPoints(shell.pattern, geo.cut)) {
          const f = Math.hypot(px, py);
          if (f < 1e-4) continue;
          dirs.push({
            d: [(u2[0] * px + v[0] * py) / f, (u2[1] * px + v[1] * py) / f, (u2[2] * px + v[2] * py) / f],
            f,
          });
        }
        if (shell.pattern === 'saturn') {
          for (const d of this.sphere(Math.round(geo.count * 0.3))) dirs.push({ d, f: 0.5 });
        }
      } else {
        // Crossette stars are big, so a shell holds far fewer of them.
        const n = ring.effect === 'crossette' ? Math.max(18, Math.round(geo.count / 7)) : geo.count;
        for (const d of this.sphere(n)) dirs.push({ d, f: 1 });
      }
      const info2 = { T, d0, k0: dragK(d0, STAR_DENSITY) };
      const layers = Math.max(1, ring.colours.length);
      for (const { d, f } of dirs) {
        if (r() < blind) continue;
        const want = reach * f * (1 + (r() - 0.5) * 2 * spread * 0.6);
        let v = reachSpeed(Math.max(1, want), d0, T);
        v *= 1 + lop * (d[0] * ld[0] + d[1] * ld[1] + d[2] * ld[2]);
        const jitter = spread * 0.12;
        const dx = d[0] + (r() - 0.5) * jitter;
        const dy = d[1] + (r() - 0.5) * jitter;
        const dz = d[2] + (r() - 0.5) * jitter;
        const T2 = T * (1 + (r() - 0.5) * 0.04);
        let splitAt = Infinity;
        if (ring.effect === 'crossette') splitAt = layers > 1 ? T2 / layers : T2 * 0.42;
        this.stars.push({
          x: k.x,
          y: k.y,
          z: k.z,
          vx: k.vx * 0.3 + dx * v,
          vy: k.vy * 0.3 + dy * v,
          vz: k.vz * 0.3 + dz * v,
          age: 0,
          delay: r() * 0.03,
          T: T2,
          d0,
          k0: info2.k0,
          effect: ring.effect,
          colours: ring.colours,
          layerT: ring.effect === 'crossette' && layers === 1 ? T2 : T2 / layers,
          splitAt,
          child: false,
          tail: ring.effect === 'chrysanthemum' || ring.effect === 'crossette',
          bright: 0.85 + r() * 0.3,
          phase: r(),
          freq: 8 + r() * 5,
          emit: r(),
          puff: r() * 0.5,
          group: k.group,
          size: shell.size,
        });
      }
    });
    if (sizzle > 0)
      this.events.push({ kind: 'sizzle', x: k.x, y: k.y, z: k.z, size: shell.size, count: 1, dur: sizzle });
  }

  private stepStars(dt: number): void {
    const r = this.rand;
    const crackles = new Map<number, { n: number; x: number; y: number; z: number; size: Size }>();
    const pops = new Map<number, { n: number; x: number; y: number; z: number; size: Size }>();
    const born: Star[] = [];
    for (let i = this.stars.length - 1; i >= 0; i--) {
      const s = this.stars[i];
      if (s.delay > 0) {
        s.delay -= dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.z += s.vz * dt;
        continue;
      }
      s.age += dt;
      const f = Math.min(1, s.age / s.T);
      const shrink = Math.max(0.15, 1 - f);
      const k = s.k0 / shrink;
      const rx = s.vx - WIND[0];
      const ry = s.vy - WIND[1];
      const rz = s.vz - WIND[2];
      const sp = Math.hypot(rx, ry, rz);
      const dv = 1 / (1 + k * sp * dt);
      s.vx = WIND[0] + rx * dv;
      s.vy = WIND[1] + ry * dv - G * dt;
      s.vz = WIND[2] + rz * dv;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;

      const layer = Math.min(s.colours.length - 1, Math.floor(s.age / s.layerT));
      const colour = s.colours[layer];
      const dark = colour === 'dark';

      // Sparks.
      let rate = 0;
      let kind = TAIL;
      if (!dark) {
        if (s.effect === 'willow') {
          rate = 46;
          kind = WILLOW;
        } else if (s.effect === 'kamuro') {
          rate = 62;
          kind = colour === 'silver' ? KAMURO_SILVER : KAMURO_GOLD;
        } else if (s.effect === 'glitter') {
          rate = 34;
          kind = GLITTER;
        } else if (s.tail) {
          rate = s.child ? 40 : 58;
        }
      }
      const sz = s.size / 10;
      if (rate > 0) {
        s.emit += rate * dt * (0.6 + 0.4 * sz);
        while (s.emit >= 1) {
          s.emit -= 1;
          const j = kind === TAIL ? 5 : 3.5;
          const vx = s.vx * 0.28 + (r() - 0.5) * j;
          const vy = s.vy * 0.28 + (r() - 0.5) * j;
          const vz = s.vz * 0.28 + (r() - 0.5) * j;
          // Spread the new spark back along this step, so tails don't bead.
          const back = r() * dt;
          const x = s.x - s.vx * back;
          const y = s.y - s.vy * back;
          const z = s.z - s.vz * back;
          if (kind === TAIL) this.spark(TAIL, x, y, z, vx, vy, vz, 0.45 + r() * 0.6, 0.55, 2350 + r() * 200, 0);
          else if (kind === WILLOW) this.spark(WILLOW, x, y, z, vx, vy, vz, 2.4 + r() * 2.2, 0.26, 1950, 0);
          else if (kind === KAMURO_GOLD) this.spark(KAMURO_GOLD, x, y, z, vx, vy, vz, 1.6 + r() * 1.6, 0.75, 2250, 0);
          else if (kind === KAMURO_SILVER)
            this.spark(KAMURO_SILVER, x, y, z, vx, vy, vz, 1.4 + r() * 1.3, 0.75, 4200, 0);
          else if (kind === GLITTER) {
            const at = 0.12 + r() * 0.45;
            this.spark(GLITTER, x, y, z, vx, vy, vz, at + 0.05, 1.4, colour === 'silver' ? 3300 : 2500, at);
          }
        }
      }

      // Smoke, mostly from the outer stars.
      s.puff += dt;
      const every = s.tail || kind !== TAIL ? 0.42 : 0.6;
      if (s.puff >= every && !s.child) {
        s.puff -= every;
        this.puff(s.x, s.y, s.z, 1.4 + 2.6 * sz, s.tail ? 0.17 : 0.12, 30);
      }

      // Light.
      if (!dark) {
        const lc = this.starLight(s, f);
        if (lc > 0) {
          const L = LIGHT[colour];
          let g = this.groupLights.get(s.group);
          if (!g) {
            g = { w: 0, x: 0, y: 0, z: 0, r: 0, g: 0, b: 0 };
            this.groupLights.set(s.group, g);
          }
          g.w += lc;
          g.x += s.x * lc;
          g.y += s.y * lc;
          g.z += s.z * lc;
          g.r += L[0] * lc;
          g.g += L[1] * lc;
          g.b += L[2] * lc;
        }
      }

      if (s.age >= s.splitAt && s.effect === 'crossette' && !s.child) {
        // Split into four, at right angles to the flight.
        const v: [number, number, number] = [s.vx, s.vy, s.vz];
        const vn = norm(v);
        const a = norm(cross(vn, Math.abs(vn[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
        const b = cross(vn, a);
        const roll = r() * Math.PI;
        const kick = 14 + 16 * sz;
        const left = s.T - s.age;
        const rest = s.colours.length > 1 ? s.colours.slice(1) : s.colours;
        const d0 = s.d0 * shrink * 0.63;
        for (let q = 0; q < 4; q++) {
          const ang = roll + (q * Math.PI) / 2;
          const c = Math.cos(ang);
          const sn = Math.sin(ang);
          born.push({
            ...s,
            vx: s.vx * 0.85 + (a[0] * c + b[0] * sn) * kick,
            vy: s.vy * 0.85 + (a[1] * c + b[1] * sn) * kick,
            vz: s.vz * 0.85 + (a[2] * c + b[2] * sn) * kick,
            age: 0,
            delay: 0,
            T: left,
            d0,
            k0: dragK(d0, STAR_DENSITY),
            colours: rest,
            layerT: left / rest.length,
            splitAt: Infinity,
            child: true,
            tail: true,
            emit: r(),
          });
        }
        const p = pops.get(s.group) ?? { n: 0, x: s.x, y: s.y, z: s.z, size: s.size };
        p.n++;
        pops.set(s.group, p);
        this.stars.splice(i, 1);
        continue;
      }

      if (s.age >= s.T) {
        if (s.effect === 'crackle') {
          const n = 10 + Math.floor(r() * 12);
          for (let q = 0; q < n; q++) {
            const u = this.unit();
            const kick = 6 + r() * 14;
            const at = 0.03 + r() * r() * 0.5;
            this.spark(
              MICRO,
              s.x,
              s.y,
              s.z,
              s.vx * 0.5 + u[0] * kick,
              s.vy * 0.5 + u[1] * kick,
              s.vz * 0.5 + u[2] * kick,
              at + 0.035,
              5,
              4200,
              at,
            );
          }
          const c = crackles.get(s.group) ?? { n: 0, x: s.x, y: s.y, z: s.z, size: s.size };
          c.n += n;
          crackles.set(s.group, c);
        }
        this.stars.splice(i, 1);
      }
    }
    for (const b of born) this.stars.push(b);
    for (const c of crackles.values())
      this.events.push({ kind: 'crackle', x: c.x, y: c.y, z: c.z, size: c.size, count: c.n, dur: 0.55 });
    for (const p of pops.values())
      this.events.push({ kind: 'pop', x: p.x, y: p.y, z: p.z, size: p.size, count: p.n, dur: 0 });
  }

  /** How bright a star burns right now, before its colour. */
  private starLight(s: Star, f: number): number {
    const shrink = Math.max(0.15, 1 - f);
    let a = s.bright * shrink ** 1.4 * Math.min(1, 0.35 + s.age / 0.05);
    // Burning out: the last few percent gutters.
    if (f > 0.93) a *= 0.5 + 0.5 * Math.sin(s.age * 90 + s.phase * 20);
    if (s.effect === 'strobe') {
      const on = (s.age * s.freq + s.phase) % 1 < 0.3;
      a = on ? a * 2.2 : 0;
    } else if (s.effect === 'willow') a *= 0.32;
    else if (s.effect === 'glitter') a *= 0.45;
    else if (s.effect === 'kamuro') a *= 0.7 + 0.3 * Math.sin(s.age * 47 + s.phase * 9);
    if (s.child) a *= 0.7;
    return a;
  }

  private spark(
    kind: number,
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    life: number,
    amp: number,
    heat: number,
    at: number,
  ): void {
    const i = this.sHead;
    this.sHead = (this.sHead + 1) % MAX_SPARKS;
    const o = i * 6;
    this.sp[o] = x;
    this.sp[o + 1] = y;
    this.sp[o + 2] = z;
    this.sp[o + 3] = vx;
    this.sp[o + 4] = vy;
    this.sp[o + 5] = vz;
    this.sAge[i] = 0;
    this.sLife[i] = life;
    this.sK[i] =
      kind === WILLOW
        ? dragK(SPARK_D * 0.5, 900)
        : kind === MICRO
          ? dragK(0.002, 1500)
          : kind === KAMURO_GOLD || kind === KAMURO_SILVER
            ? dragK(SPARK_D * 1.2, 1400)
            : dragK(SPARK_D, 1400);
    this.sAt[i] = at;
    this.sAmp[i] = amp;
    this.sHeat[i] = heat;
    this.sKind[i] = kind;
  }

  private stepSparks(dt: number): void {
    const p = this.sp;
    const [wx, wy, wz] = WIND;
    for (let i = 0; i < MAX_SPARKS; i++) {
      if (this.sAge[i] >= this.sLife[i]) continue;
      this.sAge[i] += dt;
      const o = i * 6;
      const rx = p[o + 3] - wx;
      const ry = p[o + 4] - wy;
      const rz = p[o + 5] - wz;
      const sp = Math.sqrt(rx * rx + ry * ry + rz * rz);
      const dv = 1 / (1 + this.sK[i] * sp * dt);
      p[o + 3] = wx + rx * dv;
      p[o + 4] = wy + ry * dv - G * dt;
      p[o + 5] = wz + rz * dv;
      p[o] += p[o + 3] * dt;
      p[o + 1] += p[o + 4] * dt;
      p[o + 2] += p[o + 5] * dt;
    }
  }

  private puff(x: number, y: number, z: number, r0: number, o: number, life: number): void {
    const i = this.pHead;
    this.pHead = (this.pHead + 1) % MAX_PUFFS;
    this.pf[i * 3] = x;
    this.pf[i * 3 + 1] = y;
    this.pf[i * 3 + 2] = z;
    this.pR[i] = r0;
    this.pAge[i] = 0;
    this.pLife[i] = life * (0.8 + this.rand() * 0.4);
    this.pO[i] = o;
    this.pSeed[i] = this.rand();
  }

  private stepPuffs(dt: number): void {
    for (let i = 0; i < MAX_PUFFS; i++) {
      if (this.pAge[i] >= this.pLife[i]) continue;
      this.pAge[i] += dt;
      this.pf[i * 3] += WIND[0] * 0.9 * dt;
      this.pf[i * 3 + 1] += 0.35 * dt;
      this.pf[i * 3 + 2] += WIND[2] * 0.9 * dt;
    }
  }

  /** Write everything that glows into `out`; returns how many were written. */
  pack(out: Float32Array): number {
    let n = 0;
    const cap = Math.floor(out.length / STRIDE);
    const put = (
      x: number,
      y: number,
      z: number,
      vx: number,
      vy: number,
      vz: number,
      r: number,
      g: number,
      b: number,
      size: number,
    ) => {
      if (n >= cap) return;
      const o = n * STRIDE;
      out[o] = x;
      out[o + 1] = y;
      out[o + 2] = z;
      out[o + 3] = vx;
      out[o + 4] = vy;
      out[o + 5] = vz;
      out[o + 6] = r;
      out[o + 7] = g;
      out[o + 8] = b;
      out[o + 9] = size;
      n++;
    };
    // Rising shells: the fuse glowing through its hole.
    for (const k of this.rockets) put(k.x, k.y, k.z, k.vx, k.vy, k.vz, 0.9, 0.45, 0.15, 0.7);
    // Flashes.
    for (const f of this.flashes) {
      const a = 1 - f.age / f.dur;
      const s = a * a * 30;
      put(f.x, f.y, f.z, 0, 0, 0, f.r * s, f.g * s, f.b * s, 3.2);
    }
    // Stars.
    for (const s of this.stars) {
      if (s.delay > 0) continue;
      const f = Math.min(1, s.age / s.T);
      const layer = Math.min(s.colours.length - 1, Math.floor(s.age / s.layerT));
      const colour = s.colours[layer];
      if (colour === 'dark') continue;
      const a = this.starLight(s, f) * 9;
      if (a <= 0) continue;
      const L = LIGHT[colour];
      const size = (0.75 + 0.45 * (s.size / 10)) * (s.child ? 0.8 : 1) * (s.effect === 'willow' ? 0.7 : 1);
      put(s.x, s.y, s.z, s.vx, s.vy, s.vz, L[0] * a, L[1] * a, L[2] * a, size);
    }
    // Sparks, written straight into the buffer: this loop runs over every slot.
    const p = this.sp;
    const [lo, hi] = BODY_RANGE;
    const scale = 63 / (hi - lo);
    const age = this.sAge;
    const lifeA = this.sLife;
    const kinds = this.sKind;
    const amps = this.sAmp;
    const heats = this.sHeat;
    const ats = this.sAt;
    for (let i = 0; i < MAX_SPARKS && n < cap; i++) {
      const a0 = age[i];
      const life = lifeA[i];
      if (a0 >= life) continue;
      const kind = kinds[i];
      let amp = amps[i];
      let heat = heats[i];
      const f = a0 / life;
      let size = 0.55;
      if (kind === GLITTER || kind === MICRO) {
        const at = ats[i];
        if (a0 < at) {
          if (kind === MICRO) continue;
          amp *= 0.012;
          heat = 1500;
        } else {
          amp *= 1 - (a0 - at) / (life - at);
          size = kind === MICRO ? 1.05 : 0.8;
        }
      } else if (kind === KAMURO_GOLD || kind === KAMURO_SILVER) {
        // Heavy sparks glitter as they fall: a cheap per-spark flicker.
        const ph = (i * 0.618034 + a0 * 4.9) % 1;
        const tw = ph < 0.5 ? ph * 2 : 2 - ph * 2;
        const k = 1 - f;
        amp *= k * Math.sqrt(k) * (0.35 + 0.9 * tw * tw);
        heat -= 650 * f;
      } else {
        const k = 1 - f;
        amp *= k * Math.sqrt(k);
        heat -= 700 * f;
      }
      let t = ((heat - lo) * scale) | 0;
      if (t < 0) t = 0;
      else if (t > 63) t = 63;
      const o = i * 6;
      const w = n * STRIDE;
      out[w] = p[o];
      out[w + 1] = p[o + 1];
      out[w + 2] = p[o + 2];
      out[w + 3] = p[o + 3];
      out[w + 4] = p[o + 4];
      out[w + 5] = p[o + 5];
      out[w + 6] = BODY_TABLE[t * 3] * amp;
      out[w + 7] = BODY_TABLE[t * 3 + 1] * amp;
      out[w + 8] = BODY_TABLE[t * 3 + 2] * amp;
      out[w + 9] = size;
      n++;
    }
    return n;
  }

  packPuffs(out: Float32Array): number {
    let n = 0;
    const cap = Math.floor(out.length / PUFF_STRIDE);
    for (let i = 0; i < MAX_PUFFS && n < cap; i++) {
      const age = this.pAge[i];
      const life = this.pLife[i];
      if (age >= life) continue;
      const f = age / life;
      const o = n * PUFF_STRIDE;
      out[o] = this.pf[i * 3];
      out[o + 1] = this.pf[i * 3 + 1];
      out[o + 2] = this.pf[i * 3 + 2];
      out[o + 3] = this.pR[i] + 0.9 * Math.sqrt(age * 6);
      out[o + 4] = this.pO[i] * Math.min(1, age / 0.5) * (1 - f) ** 1.5;
      out[o + 5] = this.pSeed[i];
      n++;
    }
    return n;
  }

  /** The brightest lights in the sky now, for lighting smoke and the river. */
  lights(max: number): Light[] {
    const out: Light[] = [];
    for (const g of this.groupLights.values()) {
      if (g.w <= 0) continue;
      out.push({ x: g.x / g.w, y: g.y / g.w, z: g.z / g.w, r: g.r, g: g.g, b: g.b });
    }
    for (const f of this.flashes) {
      const a = 1 - f.age / f.dur;
      const s = a * a * 320;
      out.push({ x: f.x, y: f.y, z: f.z, r: f.r * s, g: f.g * s, b: f.b * s });
    }
    out.sort((a, b) => b.r + b.g + b.b - (a.r + a.g + a.b));
    return out.slice(0, max);
  }

  private unit(): [number, number, number] {
    const r = this.rand;
    const z = r() * 2 - 1;
    const a = r() * Math.PI * 2;
    const s = Math.sqrt(1 - z * z);
    return [s * Math.cos(a), s * Math.sin(a), z];
  }

  /** A pattern's face: somewhere within 35 degrees of facing you. */
  private facing(): [number, number, number] {
    const r = this.rand;
    const c = 1 - r() * (1 - Math.cos((35 * Math.PI) / 180));
    const s = Math.sqrt(1 - c * c);
    const a = r() * Math.PI * 2;
    return [s * Math.cos(a), s * Math.sin(a), c];
  }

  /** Evenly spread directions (a Fibonacci sphere), turned at random. */
  private sphere(n: number): [number, number, number][] {
    const r = this.rand;
    const out: [number, number, number][] = [];
    const ga = Math.PI * (3 - Math.sqrt(5));
    // A random rotation from a random unit quaternion.
    const u1 = r();
    const u2 = r() * Math.PI * 2;
    const u3 = r() * Math.PI * 2;
    const qx = Math.sqrt(1 - u1) * Math.sin(u2);
    const qy = Math.sqrt(1 - u1) * Math.cos(u2);
    const qz = Math.sqrt(u1) * Math.sin(u3);
    const qw = Math.sqrt(u1) * Math.cos(u3);
    for (let i = 0; i < n; i++) {
      const y = 1 - ((i + 0.5) / n) * 2;
      const rad = Math.sqrt(1 - y * y);
      const t = ga * i;
      const x = Math.cos(t) * rad;
      const z = Math.sin(t) * rad;
      // Rotate by q.
      const ix = qw * x + qy * z - qz * y;
      const iy = qw * y + qz * x - qx * z;
      const iz = qw * z + qx * y - qy * x;
      const iw = -qx * x - qy * y - qz * z;
      out.push([
        ix * qw + iw * -qx + iy * -qz - iz * -qy,
        iy * qw + iw * -qy + iz * -qx - ix * -qz,
        iz * qw + iw * -qz + ix * -qy - iy * -qx,
      ]);
    }
    return out;
  }
}

function cross(a: [number, number, number], b: [number, number, number]): [number, number, number] {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function norm(a: [number, number, number]): [number, number, number] {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}
