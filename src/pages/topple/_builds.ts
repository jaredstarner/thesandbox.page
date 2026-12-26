// /topple/: laying dominoes out: along a drawn line, in a field that shows a
// picture when it falls, and the ready-made builds.

import { Dominoes, H, T, W } from './_sim';
import { RAINBOW, WHITE } from './_palette';

export type P2 = [number, number];

/** Centre-to-centre spacings a line can be set at. */
export const SPACINGS = {
  close: 0.35 * H + T,
  normal: 0.55 * H + T,
  wide: 0.8 * H + T,
} as const;
export type Spacing = keyof typeof SPACINGS;

/** Row and column pitch for fields: each domino strikes the two ahead of it. */
const ROW = 0.5 * H + T;
const COL = W * 1.2;

/** Colour for the k-th domino of a rainbow line: bands of eight. */
export const rainbow = (k: number, band = 8) => RAINBOW[Math.floor(k / band) % RAINBOW.length];

/** Resample a polyline at a fixed arc-length step. */
export function resample(pts: P2[], step: number, offset = 0): { p: P2; t: P2 }[] {
  const out: { p: P2; t: P2 }[] = [];
  if (pts.length < 2) return out;
  let want = offset;
  let acc = 0;
  for (let k = 1; k < pts.length; k++) {
    const [ax, az] = pts[k - 1];
    const [bx, bz] = pts[k];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 1e-9) continue;
    while (want <= acc + len) {
      const u = (want - acc) / len;
      out.push({ p: [ax + (bx - ax) * u, az + (bz - az) * u], t: [(bx - ax) / len, (bz - az) / len] });
      want += step;
    }
    acc += len;
  }
  // Smooth tangents over neighbours so curves don't kink at polyline joints.
  for (let k = 0; k < out.length; k++) {
    const a = out[Math.max(0, k - 1)].p;
    const b = out[Math.min(out.length - 1, k + 1)].p;
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l > 1e-9) out[k].t = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  }
  return out;
}

/** Set dominoes along a path; returns the indices placed. */
export function line(
  d: Dominoes,
  pts: P2[],
  spacing: number,
  colour: (k: number) => number,
  check = true,
  offset = 0,
): number[] {
  const placed: number[] = [];
  for (const { p, t } of resample(pts, spacing, offset)) {
    const yaw = Math.atan2(t[1], t[0]);
    if (check && !d.clear_(p[0], p[1], yaw)) continue;
    placed.push(d.add(p[0], p[1], yaw, colour(placed.length)));
  }
  return placed;
}

/** Which way domino `i` must fall to strike `j`: +1 forward, -1 backward. */
export function towards(d: Dominoes, i: number, j: number): number {
  const dx = d.x[j] - d.x[i];
  const dz = d.z[j] - d.z[i];
  return dx * d.cs[i] + dz * d.sn[i] >= 0 ? 1 : -1;
}

/** A path that leaves `p` on `heading`, turns by `turn` over its first `turnLen`, then runs straight. */
export function arc(p: P2, heading: number, len: number, turn: number, turnLen: number, step = 0.004): P2[] {
  const pts: P2[] = [[p[0], p[1]]];
  let x = p[0];
  let z = p[1];
  for (let s = step; s <= len + 1e-9; s += step) {
    const u = Math.min(1, (s - step / 2) / turnLen);
    const a = heading + turn * u * u * (3 - 2 * u);
    x += Math.cos(a) * step;
    z += Math.sin(a) * step;
    pts.push([x, z]);
  }
  return pts;
}

/** Points along a parametric curve f(u), u from 0 to 1. */
export function curve(f: (u: number) => P2, steps = 400): P2[] {
  const pts: P2[] = [];
  for (let k = 0; k <= steps; k++) pts.push(f(k / steps));
  return pts;
}

export interface FieldPlan {
  /** Positions, facing, and the picture colour each domino shows once down. */
  slots: { x: number; z: number; yaw: number; back: number; front: number }[];
  /** The first domino, which sets the field going. */
  apex: P2;
}

/**
 * A field that starts from one domino and fans out row by row, each domino
 * striking the two ahead of it, until it is `cols` wide; then `rows` more rows
 * carry the picture on their backs. `picture(u, v)` gives a palette index for
 * the rectangle as seen from beyond its far end, looking back at the wave
 * coming: u left to right, v from that viewer's side to the fan.
 */
export function fieldPlan(
  origin: P2,
  heading: number,
  cols: number,
  rows: number,
  picture: (u: number, v: number) => number,
  fan: (u: number, v: number) => number,
  front = WHITE,
): FieldPlan {
  const fx = Math.cos(heading);
  const fz = Math.sin(heading);
  const rx = -fz;
  const rz = fx;
  const slots: FieldPlan['slots'] = [];
  const fanRows = cols - 1;
  const halfWide = ((cols - 1) * COL) / 2;
  const total = fanRows + rows;
  for (let r = 0; r < total; r++) {
    let count: number;
    if (r <= fanRows) count = r + 1;
    else count = (r - fanRows) % 2 === 0 ? cols : cols - 1;
    for (let m = 0; m < count; m++) {
      const lat = (m - (count - 1) / 2) * COL;
      const fwd = r * ROW;
      const x = origin[0] + fx * fwd + rx * lat;
      const z = origin[1] + fz * fwd + rz * lat;
      const u = Math.min(0.999, Math.max(0, (lat + halfWide + COL / 2) / (halfWide * 2 + COL)));
      let back: number;
      // The picture reads the right way up from the far end, where the wave is heading.
      if (r < fanRows) back = fan(u, r / fanRows);
      else back = picture(1 - u, 1 - (r - fanRows) / rows);
      slots.push({ x, z, yaw: heading, back, front });
    }
  }
  return { slots, apex: origin };
}

/** Lay a planned field down, skipping any slot already taken. */
export function placeField(d: Dominoes, plan: FieldPlan): number[] {
  const placed: number[] = [];
  for (const s of plan.slots) {
    if (!d.clear_(s.x, s.z, s.yaw)) continue;
    placed.push(d.add(s.x, s.z, s.yaw, s.front, s.back));
  }
  return placed;
}

/** Sunburst rays in the fan, for the part of a field before the picture. */
export const sunburst =
  (colours: number[]) =>
  (u: number): number => {
    const k = Math.floor(u * colours.length * 2);
    return colours[k % colours.length];
  };

// The ready-made builds. Each lays itself out on the floor and says where the
// camera should start and which domino to push.

export interface Build {
  id: string;
  name: string;
  blurb: string;
  /** Lays the build out; returns the dominoes to push and which way. */
  make(d: Dominoes, picture: (u: number, v: number) => number): { push: [number, number][]; view: View };
  /** Label for a button that pushes every start at once, when there is more than one. */
  go?: string;
}

export interface View {
  target: [number, number, number];
  az: number;
  el: number;
  dist: number;
}

const deg = Math.PI / 180;

export const BUILDS: Build[] = [
  {
    id: 'snake',
    name: 'S-bend',
    blurb: 'A long S of dominoes swinging back and forth across the centre circle in bands of colour.',
    make(d) {
      const pts = curve((u) => {
        const x = -2.1 + 4.2 * u;
        return [x, -0.62 * Math.sin(u * Math.PI * 4) * (0.55 + 0.45 * Math.sin(u * Math.PI))];
      }, 800);
      const placed = line(d, pts, SPACINGS.normal, (k) => rainbow(k));
      const f = placed[0];
      const back = d.yaw[f] + Math.PI;
      return {
        push: [[f, 1]],
        view: {
          target: [d.x[f] + Math.cos(d.yaw[f]) * 0.05, 0.02, d.z[f] + Math.sin(d.yaw[f]) * 0.05],
          az: back - 0.42,
          el: 12 * deg,
          dist: 0.46,
        },
      };
    },
  },
  {
    id: 'spiral',
    name: 'Spiral',
    blurb: 'Thirteen hundred dominoes wound from the outside in, one colour to a turn.',
    make(d) {
      const r0 = 1.05;
      const r1 = 0.14;
      const gapTurn = 0.075;
      const turns = (r0 - r1) / gapTurn;
      const pts = curve((u) => {
        const a = u * turns * Math.PI * 2;
        const r = r0 - u * (r0 - r1);
        return [Math.cos(a) * r, Math.sin(a) * r];
      }, 6000);
      // Colour by turn.
      const placed: number[] = [];
      for (const { p, t } of resample(pts, SPACINGS.normal)) {
        const yaw = Math.atan2(t[1], t[0]);
        if (!d.clear_(p[0], p[1], yaw)) continue;
        const r = Math.hypot(p[0], p[1]);
        const turn = Math.floor((r0 - r) / gapTurn + 0.5);
        placed.push(d.add(p[0], p[1], yaw, RAINBOW[turn % RAINBOW.length]));
      }
      return {
        push: [[placed[0], 1]],
        view: { target: [0, 0, 0], az: 240 * deg, el: 52 * deg, dist: 2.9 },
      };
    },
  },
  {
    id: 'field',
    name: 'Picture field',
    blurb:
      'A field of white dominoes with a word on their backs. Push the line at the far end and watch the word come up as the wave runs towards you.',
    make(d, picture) {
      const heading = -90 * deg;
      const cols = 48;
      const rows = 22;
      const apex: P2 = [0, 1.2];
      // Lead-in line, laid from the field back so its last domino meets the apex.
      const back = curve((u) => [0.35 * Math.sin(u * Math.PI) * u, apex[1] + SPACINGS.normal + 0.55 * u]);
      const lead = line(d, back, SPACINGS.normal, (k) => rainbow(k, 4));
      const first = lead[lead.length - 1];
      const fan = sunburst([0, 1, 2, 1]);
      const plan = fieldPlan(apex, heading, cols, rows, picture, fan);
      placeField(d, plan);
      return {
        push: [[first, towards(d, first, lead[lead.length - 2])]],
        view: { target: [0, 0.02, 0.3], az: -90 * deg, el: 40 * deg, dist: 3.3 },
      };
    },
  },
  {
    id: 'splits',
    name: 'Splits',
    blurb: 'One line splits in two, and again, and again, until sixteen lines run side by side.',
    make(d) {
      const heading = 90 * deg;
      const fx = Math.cos(heading);
      const fz = Math.sin(heading);
      const rx = -fz;
      const rz = fx;
      let start = -1;
      let colourK = 0;
      // Lay one stretch from p: change lanes by `shift` over `len`, then run straight for `run`.
      const branch = (p: P2, shift: number, len: number, run: number, depth: number, c: number) => {
        const pts = curve((u) => {
          const s = u * (len + run);
          const v = Math.min(1, s / len);
          const lat = shift * v * v * (3 - 2 * v);
          return [p[0] + fx * s + rx * lat, p[1] + fz * s + rz * lat];
        }, 240);
        const placed = line(d, pts, SPACINGS.normal, () => c, true);
        if (placed.length === 0) return;
        if (start < 0) start = placed[0];
        if (depth >= 4) return;
        const last = placed[placed.length - 1];
        const half = 0.4 / 2 ** depth;
        for (const side of [-1, 1]) {
          const hx = d.x[last] + fx * SPACINGS.normal + rx * side * COL * 0.5;
          const hz = d.z[last] + fz * SPACINGS.normal + rz * side * COL * 0.5;
          const shift = side * (half - COL * 0.5);
          branch(
            [hx, hz],
            shift,
            Math.max(0.16, Math.abs(shift) * 2.6),
            0.08 + depth * 0.02 + (depth === 3 ? 0.5 : 0),
            depth + 1,
            RAINBOW[colourK++ % RAINBOW.length],
          );
        }
      };
      branch([0, -1.55], 0, 0.1, 0.35, 0, 0);
      return {
        push: [[start, 1]],
        view: { target: [0, 0.02, -0.1], az: 250 * deg, el: 38 * deg, dist: 2.7 },
      };
    },
  },
  {
    id: 'race',
    name: 'Spacing race',
    blurb: 'Three lanes, close, medium, and wide. All three start together: which wave gets to the end first?',
    go: 'Start the race',
    make(d) {
      const push: [number, number][] = [];
      const lanes: [number, number][] = [
        [SPACINGS.close, 0],
        [SPACINGS.normal, 4],
        [SPACINGS.wide, 7],
      ];
      lanes.forEach(([sp, c], k) => {
        const z = (k - 1) * 0.16;
        const placed = line(
          d,
          [
            [-1.3, z],
            [1.3, z],
          ],
          sp,
          () => c,
        );
        push.push([placed[0], 1]);
      });
      return { push, view: { target: [-0.6, 0.02, 0], az: 205 * deg, el: 22 * deg, dist: 1.25 } };
    },
  },
  {
    id: 'headon',
    name: 'Head on',
    blurb: 'One line pushed from both ends. The two waves meet in the middle and stop each other dead.',
    go: 'Push both ends',
    make(d) {
      const pts = curve((u) => [-1.2 + 2.4 * u, 0.25 * Math.sin(u * Math.PI * 2)]);
      const placed = line(d, pts, SPACINGS.normal, (k) => (k < 41 ? 0 : 7));
      return {
        push: [
          [placed[0], 1],
          [placed[placed.length - 1], -1],
        ],
        view: { target: [0, 0.02, 0], az: 270 * deg, el: 24 * deg, dist: 1.5 },
      };
    },
  },
];
