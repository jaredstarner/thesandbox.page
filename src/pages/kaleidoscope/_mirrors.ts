// The mirror tube. Lengths are in units of the tube's inner radius: the object cell is the unit
// circle at the far end, the eye sits at z = 0, and the mirrors run the length of the tube
// along z. Each mirror is a plane with an inward normal, so a ray inside the tube is on the
// positive side of every plane: dot(n, p) > c.

export type System = 'two' | 'three' | 'four' | 'taper';
export type Triangle = '60-60-60' | '45-45-90' | '30-60-90';

export interface Settings {
  system: System;
  /** Two mirrors: the angle between them, in degrees. */
  angle: number;
  triangle: Triangle;
  /** Tapered mirrors: how far each leans in toward the cell, in degrees. */
  taper: number;
}

export interface Side {
  a: [number, number];
  b: [number, number];
  mirror: boolean;
}

export interface Tube {
  /** The cross-section at the eye end, counter-clockwise. */
  sides: Side[];
  /** Up to four planes as (nx, ny, nz, c). */
  planes: Float32Array;
  /** 0 for a mirror, 1 for a blackened side. */
  kinds: Int32Array;
  count: number;
  eye: [number, number, number];
  /** Distance from the eye to the object cell. */
  length: number;
  /** Multiplies positions at the cell end before they are looked up in the cell. */
  objScale: number;
  /** Tangent of the half-angle the eyepiece takes in. */
  tanFov: number;
}

export const LENGTH = 10;
const TAPER_LENGTH = 6;
/** The mirrors stop just short of the tube wall. */
const FIT = 0.97;

type P = [number, number];

function polar(r: number, deg: number): P {
  const a = (deg * Math.PI) / 180;
  return [r * Math.cos(a), r * Math.sin(a)];
}

/** Incentre of a triangle. */
function incentre(a: P, b: P, c: P): P {
  const la = Math.hypot(b[0] - c[0], b[1] - c[1]);
  const lb = Math.hypot(a[0] - c[0], a[1] - c[1]);
  const lc = Math.hypot(a[0] - b[0], a[1] - b[1]);
  const s = la + lb + lc;
  return [(la * a[0] + lb * b[0] + lc * c[0]) / s, (la * a[1] + lb * b[1] + lc * c[1]) / s];
}

/** Move a polygon so `centre` is at the origin, then scale it so its farthest corner sits at FIT. */
function fit(pts: P[], centre: P): P[] {
  const moved = pts.map((p) => [p[0] - centre[0], p[1] - centre[1]] as P);
  const far = Math.max(...moved.map((p) => Math.hypot(p[0], p[1])));
  return moved.map((p) => [(p[0] / far) * FIT, (p[1] / far) * FIT] as P);
}

function ccw(pts: P[]): P[] {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    area += p[0] * q[1] - q[0] * p[1];
  }
  return area < 0 ? pts.slice().reverse() : pts;
}

/** The triangle's corners for a set of angles, pointing down into the glass. */
function triangle(kind: Triangle): P[] {
  if (kind === '60-60-60') return [polar(1, -90), polar(1, 30), polar(1, 150)];
  // A right triangle inscribed in a circle has the diameter as its hypotenuse.
  if (kind === '45-45-90') return [polar(1, 180), polar(1, 0), polar(1, -90)];
  return [polar(1, 180), polar(1, 0), polar(1, -60)];
}

export function build(s: Settings): Tube {
  let pts: P[];
  let mirrors: boolean[];
  let eye: P;
  let tanFov: number;
  let lean = 0;

  if (s.system === 'two') {
    // The two mirrors hinge at the tube's axis and open around the downward direction, so the
    // view starts over the glass. The side that closes the triangle is blackened.
    const half = s.angle / 2;
    const v: P = [0, 0];
    const a = polar(FIT, -90 - half);
    const b = polar(FIT, -90 + half);
    pts = [v, a, b];
    mirrors = [true, false, true];
    // The eye sits a hair inside the hinge, on the bisector.
    eye = [0, -0.002];
    // The round image is as wide as the mirrors are long.
    tanFov = (FIT * 1.01) / LENGTH;
  } else if (s.system === 'four') {
    pts = [polar(FIT, -135), polar(FIT, -45), polar(FIT, 45), polar(FIT, 135)];
    mirrors = [true, true, true, true];
    eye = [0, 0];
    tanFov = 0.21;
  } else {
    const tri = s.system === 'taper' ? triangle('60-60-60') : triangle(s.triangle);
    const c = incentre(tri[0], tri[1], tri[2]);
    pts = fit(tri, c);
    mirrors = [true, true, true];
    eye = [0, 0];
    tanFov = s.system === 'taper' ? 0.5 : 0.21;
    if (s.system === 'taper') lean = Math.tan((s.taper * Math.PI) / 180);
  }

  // Keep the order counter-clockwise so every left-hand normal points inside. Reversing the
  // corners reverses the sides, so each side's flag is looked up by its end points.
  const ordered = ccw(pts);
  const same = (x: P, y: P) => Math.abs(x[0] - y[0]) < 1e-9 && Math.abs(x[1] - y[1]) < 1e-9;
  const flagFor = (a: P, b: P): boolean => {
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const q = pts[(i + 1) % pts.length];
      if ((same(p, a) && same(q, b)) || (same(p, b) && same(q, a))) return mirrors[i];
    }
    return true;
  };
  const sides: Side[] = [];
  const planes = new Float32Array(16);
  const kinds = new Int32Array(4).fill(-1);

  let minInradius = Infinity;
  for (let i = 0; i < ordered.length; i++) {
    const a = ordered[i];
    const b = ordered[(i + 1) % ordered.length];
    const ex = b[0] - a[0];
    const ey = b[1] - a[1];
    const len = Math.hypot(ex, ey);
    const nx = -ey / len;
    const ny = ex / len;
    const c0 = nx * a[0] + ny * a[1];
    // Distance from the eye's axis to this side, for the taper's end aperture.
    minInradius = Math.min(minInradius, -(c0 - (nx * eye[0] + ny * eye[1])));
    const k = Math.hypot(1, lean);
    planes[i * 4] = nx / k;
    planes[i * 4 + 1] = ny / k;
    planes[i * 4 + 2] = -lean / k;
    planes[i * 4 + 3] = c0 / k;
    const mirror = flagFor(a, b);
    kinds[i] = mirror ? 0 : 1;
    sides.push({ a, b, mirror });
  }

  // Tapered mirrors close in on the cell, so less of it shows; spread it back out to the
  // same scale the untapered tube sees.
  // A tapered tube is shorter, so its facets stay large enough to see the glass in.
  const length = lean > 0 ? TAPER_LENGTH : LENGTH;
  let objScale = 1;
  if (lean > 0) {
    const end = Math.max(0.02, minInradius - length * lean);
    objScale = minInradius / end;
  }

  const tube: Tube = {
    sides,
    planes,
    kinds,
    count: ordered.length,
    eye: [eye[0], eye[1], 0],
    length,
    objScale,
    tanFov,
  };
  // Leaning mirrors turn rays back toward the eye past a certain angle, and the field closes
  // into a ball. Find the ball's edge and frame it in the eyepiece with a margin of dark.
  if (lean > 0) tube.tanFov = ballEdge(tube) / 0.86;
  return tube;
}

/** Does a ray leaving the eye with slopes (tx, ty) reach the cell? Mirrors the shader's loop. */
function reaches(t: Tube, tx: number, ty: number): boolean {
  let ox = t.eye[0];
  let oy = t.eye[1];
  let oz = t.eye[2];
  const l = Math.hypot(tx, ty, 1);
  let dx = tx / l;
  let dy = ty / l;
  let dz = 1 / l;
  let last = -1;
  for (let i = 0; i < 72; i++) {
    const tEnd = (t.length - oz) / dz;
    let best = tEnd;
    let hit = -1;
    for (let k = 0; k < t.count; k++) {
      if (k === last) continue;
      const nx = t.planes[k * 4];
      const ny = t.planes[k * 4 + 1];
      const nz = t.planes[k * 4 + 2];
      const c = t.planes[k * 4 + 3];
      const dn = nx * dx + ny * dy + nz * dz;
      if (dn < -1e-7) {
        const tt = (c - (nx * ox + ny * oy + nz * oz)) / dn;
        if (tt > -1e-4 && tt < best) {
          best = Math.max(tt, 0);
          hit = k;
        }
      }
    }
    if (hit < 0) return true;
    ox += dx * best;
    oy += dy * best;
    oz += dz * best;
    if (t.kinds[hit] === 1) return false;
    const nx = t.planes[hit * 4];
    const ny = t.planes[hit * 4 + 1];
    const nz = t.planes[hit * 4 + 2];
    const dd = 2 * (dx * nx + dy * ny + dz * nz);
    dx -= dd * nx;
    dy -= dd * ny;
    dz -= dd * nz;
    last = hit;
    if (dz < 1e-4) return false;
  }
  return false;
}

/** The slope at which the ball's edge sits, the smallest over a ring of directions. */
function ballEdge(t: Tube): number {
  let edge = Infinity;
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2 + 0.07;
    let lo = 0;
    let hi = 3;
    for (let j = 0; j < 22; j++) {
      const mid = (lo + hi) / 2;
      if (reaches(t, Math.cos(a) * mid, Math.sin(a) * mid)) lo = mid;
      else hi = mid;
    }
    edge = Math.min(edge, lo);
  }
  return edge;
}

/** Two mirrors: does the angle divide 180° into a whole number, and how many images? */
export function seamInfo(angle: number): { n: number; whole: boolean } {
  const n = 180 / angle;
  const whole = Math.abs(n - Math.round(n)) < 0.012;
  return { n: Math.round(n), whole };
}

/** Angles a two-mirror hinge snaps to: 180° over a whole number, from 90° to 12°. */
export const DETENTS = Array.from({ length: 14 }, (_, i) => 180 / (i + 2)).filter((a) => a >= 12);
