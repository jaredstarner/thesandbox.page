// Camera paths and the sun, per part, as functions of time within the part.
// They live in script rather than in the shaders so the composite pass can
// project the sun onto the screen for its light shafts.

import type { Program } from './_song';

export type V3 = [number, number, number];

export interface Camera {
  pos: V3;
  target: V3;
  roll: number;
  focal: number;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const ease = (x: number) => smooth(0, 1, x);

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** The monolith's sun: rises behind the slab through the dawn, climbs through the break. */
export function sunDir(program: Program, mode: number, local: number): V3 {
  if (program !== 'monolith') return [0, 1, 0];
  const elev = mode === 0 ? -0.05 + 0.15 * smooth(0, 16, local) : 0.11 + 0.08 * smooth(0, 32, local);
  return norm([0.04, elev, 1]);
}

/** How the monolith slices drift apart: also used for the camera to follow the tower up. */
export function liftAt(mode: number, local: number): number {
  return mode === 0 ? 0 : 1.2 * smooth(0, 30, local);
}

export function camera(program: Program, mode: number, local: number): Camera {
  switch (program) {
    case 'orb': {
      if (mode === 0) {
        const k = ease(local / 16);
        const ang = 0.6 + local * 0.07;
        const rad = 6.8 - 2.3 * k;
        const h = 0.85 + 0.95 * k;
        return {
          pos: [Math.sin(ang) * rad, h, Math.cos(ang) * rad],
          target: [0, 1.05 + 0.1 * k, 0],
          roll: 0,
          focal: 1.8,
        };
      }
      const ang = 2.2 + local * 0.05;
      // A crane shot rising inside the ring of pillars, never through it.
      const rad = 6.4 + local * 0.1;
      const h = 2.4 + local * 0.42;
      // Pitch past the dais so it sits in the upper half, clear of the credits.
      const pitch = Math.atan2(h - 0.3, rad) + 0.2;
      const pos: V3 = [Math.sin(ang) * rad, h, Math.cos(ang) * rad];
      const k = 5 * Math.cos(pitch);
      return {
        pos,
        target: [pos[0] - Math.sin(ang) * k, h - 5 * Math.sin(pitch), pos[2] - Math.cos(ang) * k],
        roll: 0,
        focal: 1.8,
      };
    }
    case 'colonnade': {
      const z = local * 4;
      const x = 0.55 * Math.sin(local * 0.3);
      const up = 0.22 * smooth(11, 16, local);
      return {
        pos: [x, 1.65, z],
        target: [x + 0.4 * Math.sin(local * 0.21), 1.95 + up * 6, z + 6],
        roll: 0.02 * Math.sin(local * 0.37),
        focal: 1.6,
      };
    }
    case 'engine': {
      if (local < 16) {
        const pos: V3 = [-10 + local * 0.9, 8.5 - local * 0.08, -8 + local * 0.55];
        return { pos, target: [pos[0] + 5, 0.4, pos[2] + 7.5], roll: 0, focal: 1.7 };
      }
      const l = local - 16;
      const pos: V3 = [6 + l * 3.0, 3.5 + 0.25 * Math.sin(l * 0.7), 30 + l * 1.9];
      return {
        pos,
        target: [pos[0] + 3.0, 2.0 + 0.2 * Math.sin(l * 0.5), pos[2] + 2.2],
        roll: 0.09 * Math.sin(l * 0.4),
        focal: 1.5,
      };
    }
    case 'monolith': {
      if (mode === 0) {
        return {
          pos: [0.35, 1.25 + local * 0.012, -36 + local * 0.95],
          target: [0, 3.9 + local * 0.03, 0],
          roll: 0,
          focal: 1.9,
        };
      }
      const lift = liftAt(1, local);
      if (local < 16) {
        const ang = Math.PI + 0.42 + local * 0.085;
        const rad = 15.5 - local * 0.22;
        return {
          pos: [Math.sin(ang) * rad, 2.2 + local * 0.22, Math.cos(ang) * rad],
          target: [0, 4.8 + lift, 0],
          roll: 0,
          focal: 1.8,
        };
      }
      const m = local - 16;
      const ang = Math.PI + 1.95 + m * 0.15;
      const rad = 10.5 - m * 0.14;
      return {
        pos: [Math.sin(ang) * rad, 2.6 + m * 0.5, Math.cos(ang) * rad],
        target: [0, 5.5 + m * 0.22 + lift, 0],
        roll: -0.04 * Math.sin(m * 0.3),
        focal: 1.7,
      };
    }
  }
}

/** The camera for the attract loop behind the setup panel: the lit orb, turning slowly. */
export function attractCamera(t: number): Camera {
  const ang = 0.9 + t * 0.045;
  return { pos: [Math.sin(ang) * 4.6, 1.75, Math.cos(ang) * 4.6], target: [0, 1.1, 0], roll: 0, focal: 1.8 };
}

/** Camera basis, matching the shaders' ray setup. */
export function basis(cam: Camera): { f: V3; r: V3; u: V3 } {
  const f = norm(sub(cam.target, cam.pos));
  const r0 = norm(cross([0, 1, 0], f));
  const u0 = cross(f, r0);
  const c = Math.cos(cam.roll);
  const s = Math.sin(cam.roll);
  const r: V3 = [c * r0[0] + s * u0[0], c * r0[1] + s * u0[1], c * r0[2] + s * u0[2]];
  const u: V3 = [-s * r0[0] + c * u0[0], -s * r0[1] + c * u0[1], -s * r0[2] + c * u0[2]];
  return { f, r, u };
}

/** Where a direction lands on screen, in 0..1 texture coordinates, or null behind the camera. */
export function project(cam: Camera, dir: V3, aspect: number): [number, number] | null {
  const { f, r, u } = basis(cam);
  const z = dot(dir, f);
  if (z <= 0.02) return null;
  const x = (dot(dir, r) / z) * cam.focal;
  const y = (dot(dir, u) / z) * cam.focal;
  return [0.5 + x / (2 * aspect), 0.5 + y / 2];
}
