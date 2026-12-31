// Free bubbles, the domes they become when they land on the bubble mix, and the spray of droplets a film
// throws off when it bursts.

import type { Vec3 } from './_film';
import { LIQUID_Y, POOL, TABLE_Y, TRAY } from './_render';

export interface Bubble {
  p: Vec3;
  v: Vec3;
  r: number;
  /** Thickness scale: the film it was blown from, spread over a bigger area. */
  scale: number;
  age: number;
  life: number;
  seed: number;
  wobble: number;
  wobbleT: number;
  axis: Vec3;
  spinAxis: Vec3;
  spin: number;
  spinRate: number;
  dome: boolean;
  pop: { t: number; at: Vec3 } | null;
  gone: boolean;
}

const MAX_BUBBLES = 14;

export class Bubbles {
  list: Bubble[] = [];
  drops = new Float32Array(4 * 1200);
  private dropVel = new Float32Array(3 * 1200);
  dropCount = 0;
  private t = 0;
  onPop: (size: number) => void = () => {};

  add(p: Vec3, v: Vec3, r: number, scale: number, age: number, lifeScale: number): void {
    if (this.list.filter((b) => !b.pop).length >= MAX_BUBBLES) {
      const oldest = this.list.find((b) => !b.pop);
      if (oldest) this.burst(oldest, null);
    }
    const ax = norm([Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5]);
    this.list.push({
      p: [...p],
      v: [...v],
      r,
      scale,
      age,
      life: age + (7 + Math.random() * 11) * lifeScale,
      seed: Math.random() * 100,
      wobble: 0.16,
      wobbleT: 0,
      axis: norm(v),
      spinAxis: ax,
      spin: 0,
      spinRate: (Math.random() - 0.5) * 0.9,
      dome: false,
      pop: null,
      gone: false,
    });
  }

  burst(b: Bubble, at: Vec3 | null): void {
    if (b.pop) return;
    const hit: Vec3 = at ?? [b.p[0], b.p[1] + b.r * (b.dome ? 0.9 : 0.6), b.p[2]];
    b.pop = { t: this.t, at: hit };
    this.onPop(b.r * 2);
    this.spray(hit, b.p, b.r, 26 + Math.round(b.r * 900));
  }

  /** Throw droplets out from a burst at `at` on a surface around `center`. */
  spray(at: Vec3, center: Vec3, r: number, n: number): void {
    for (let i = 0; i < n && this.dropCount < 1200; i++) {
      // Droplets peel off the retreating rim, so they fly out across the film from the hole.
      const u = norm([Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5]);
      const p: Vec3 = [center[0] + u[0] * r, center[1] + u[1] * r, center[2] + u[2] * r];
      const k = this.dropCount++;
      const blend = Math.random();
      this.drops[k * 4] = at[0] + (p[0] - at[0]) * blend;
      this.drops[k * 4 + 1] = at[1] + (p[1] - at[1]) * blend;
      this.drops[k * 4 + 2] = at[2] + (p[2] - at[2]) * blend;
      this.drops[k * 4 + 3] = 0.6 + Math.random() * 0.4;
      const out = norm([p[0] - at[0] + u[0] * 0.01, p[1] - at[1] + u[1] * 0.01, p[2] - at[2] + u[2] * 0.01]);
      const s = 0.25 + Math.random() * 0.7;
      this.dropVel[k * 3] = out[0] * s;
      this.dropVel[k * 3 + 1] = out[1] * s + 0.15;
      this.dropVel[k * 3 + 2] = out[2] * s;
    }
  }

  /**
   * Gentle room air: a slow drift that wanders, and turns back toward the tray near the edges of the set, as
   * the air in a closed studio circulates.
   */
  private air(p: Vec3, t: number): Vec3 {
    const back = (v: number, lim: number) => (Math.abs(v) > lim ? -Math.sign(v) * (Math.abs(v) - lim) * 0.6 : 0);
    return [
      0.016 * Math.sin(t * 0.21 + p[1] * 9) + 0.008 * Math.sin(t * 0.47 + p[2] * 13) + back(p[0], 0.11),
      0.006 * Math.sin(t * 0.33 + p[0] * 11),
      0.008 * Math.sin(t * 0.29 + p[0] * 7) + back(p[2], 0.07),
    ];
  }

  /** Advance everything; `breath` pushes free bubbles along `breathDir`. Effective age advances by `ageRate`. */
  update(dt: number, breath: number, breathDir: Vec3, ageRate: number): void {
    this.t += dt;
    const ix = POOL.x;
    const iz = POOL.z;
    for (const b of this.list) {
      if (b.pop) {
        if (this.t - b.pop.t > 0.12) b.gone = true;
        continue;
      }
      b.age += dt * ageRate;
      b.wobbleT += dt;
      b.spin += b.spinRate * dt;
      if (b.age > b.life) {
        this.burst(b, null);
        continue;
      }
      if (b.dome) {
        b.v[0] *= 1 - dt * 0.8;
        b.v[2] *= 1 - dt * 0.8;
        b.p[0] = Math.max(-ix + b.r, Math.min(ix - b.r, b.p[0] + b.v[0] * dt));
        b.p[2] = Math.max(-iz + b.r, Math.min(iz - b.r, b.p[2] + b.v[2] * dt));
        continue;
      }
      const a = this.air(b.p, this.t);
      const drag = 2.2;
      b.v[0] += ((a[0] + breathDir[0] * breath * 0.35 - b.v[0]) * drag + 0) * dt;
      b.v[1] += ((a[1] + breathDir[1] * breath * 0.35 - b.v[1]) * drag - 0.05) * dt;
      b.v[2] += ((a[2] + breathDir[2] * breath * 0.35 - b.v[2]) * drag + 0) * dt;
      b.p[0] += b.v[0] * dt;
      b.p[1] += b.v[1] * dt;
      b.p[2] += b.v[2] * dt;
      const bottom = b.p[1] - b.r;
      const overTray = Math.abs(b.p[0]) < ix && Math.abs(b.p[2]) < iz;
      if (overTray && bottom <= LIQUID_Y) {
        // Landing on the mix: the bubble becomes a hemisphere of the same volume, sitting on the surface.
        b.dome = true;
        b.r *= Math.cbrt(2);
        b.scale *= 0.85;
        b.p[1] = LIQUID_Y;
        b.v[1] = 0;
        b.wobble = 0.1;
        b.wobbleT = 0;
        b.axis = [0, 1, 0];
        b.life = Math.max(b.life, b.age + 4 + Math.random() * 6);
        b.p[0] = Math.max(-ix + b.r, Math.min(ix - b.r, b.p[0]));
        b.p[2] = Math.max(-iz + b.r, Math.min(iz - b.r, b.p[2]));
      } else if (
        bottom <= TABLE_Y ||
        (!overTray && bottom <= TRAY.top && Math.abs(b.p[0]) < TRAY.x + b.r && Math.abs(b.p[2]) < TRAY.z + b.r)
      ) {
        this.burst(b, [b.p[0], b.p[1] - b.r, b.p[2]]);
      } else if (Math.hypot(b.p[0], b.p[1], b.p[2]) > 0.9) {
        b.gone = true;
      }
    }
    this.list = this.list.filter((b) => !b.gone);

    // Droplets fall and fade.
    let w = 0;
    for (let k = 0; k < this.dropCount; k++) {
      const life = this.drops[k * 4 + 3] - dt * 1.6;
      let y = this.drops[k * 4 + 1];
      if (life <= 0 || y < TABLE_Y) continue;
      const vx = this.dropVel[k * 3] * (1 - dt * 1.5);
      const vy = (this.dropVel[k * 3 + 1] - 9.8 * dt * 0.5) * (1 - dt * 1.5);
      const vz = this.dropVel[k * 3 + 2] * (1 - dt * 1.5);
      y += vy * dt;
      this.drops[w * 4] = this.drops[k * 4] + vx * dt;
      this.drops[w * 4 + 1] = y;
      this.drops[w * 4 + 2] = this.drops[k * 4 + 2] + vz * dt;
      this.drops[w * 4 + 3] = life;
      this.dropVel[w * 3] = vx;
      this.dropVel[w * 3 + 1] = vy;
      this.dropVel[w * 3 + 2] = vz;
      w++;
    }
    this.dropCount = w;
  }

  /** Radius of the hole in a bursting bubble: films tear open at metres a second. */
  holeRadius(b: Bubble): number {
    if (!b.pop) return -1;
    return (this.t - b.pop.t) * 1.6;
  }

  wobbleOf(b: Bubble): number {
    return b.wobble * Math.exp(-b.wobbleT / 0.5) * Math.cos(b.wobbleT * 2 * Math.PI * 7);
  }

  now(): number {
    return this.t;
  }
}

export function norm(v: Vec3): Vec3 {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

/** A rotation matrix (column-major mat3) about a unit axis. */
export function axisAngle(a: Vec3, ang: number): Float32Array {
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  const t = 1 - c;
  const [x, y, z] = a;
  return new Float32Array([
    t * x * x + c,
    t * x * y + s * z,
    t * x * z - s * y,
    t * x * y - s * z,
    t * y * y + c,
    t * y * z + s * x,
    t * x * z + s * y,
    t * y * z - s * x,
    t * z * z + c,
  ]);
}
