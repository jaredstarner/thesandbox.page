// The top field on /come-bye/: the lie of the land and where the course is set out.
// World units are metres: x runs east across the field, y north up the hill, z up.
// The handler's post stands at the origin, at the foot of a hillside that steepens as it climbs.

import { fbm, noise2, smoothstep } from './_math';

/** The field inside its dry-stone walls. */
export const FIELD = { x0: -150, x1: 150, y0: -34, y1: 252 };

/** Ground height in metres. Concave up the hill so the far end of the course faces the post. */
/** The hill's profile up the field: steepening through the course, easing off to a ridge beyond the top wall. */
function profile(y: number): number {
  if (y <= 0) return 0.012 * y;
  if (y <= 260) return 0.0011 * y * y + 0.004 * y;
  const u = Math.min(y - 260, 480);
  return 75.4 + 0.576 * u - 0.0006 * u * u;
}

export function ground(x: number, y: number): number {
  let h = profile(y);
  h += 0.0006 * Math.min(x * x, 165 * 165);
  h += (fbm(x / 70 + 3.1, y / 70 - 1.7, 3) - 0.5) * 2.4;
  h += (noise2(x / 9.5, y / 9.5) - 0.5) * 0.28;
  // Out past the walls the valley sides close in, and the ridge line rises and falls.
  const side = Math.max(0, Math.abs(x) - 165);
  h += (0.15 * side + Math.min(0.0005 * side * side, 0.2 * side)) * (0.7 + 0.6 * fbm(y / 300 + 2.1, x / 500, 3));
  h += smoothstep(300, 700, y) * (fbm(x / 260 + 7.3, 4.2, 3) - 0.5) * 70;
  // Mountains far off, beyond the valley.
  const far = smoothstep(900, 2800, Math.hypot(x, y - 400));
  h += far * (fbm(x / 900 - 2.2, y / 900 + 5.1, 4) - 0.3) * 380;
  // The road and spectators' bank behind the post sit a little lower.
  if (y < -38) h -= Math.min(6, (-38 - y) * 0.08);
  return h;
}

/** Unit ground normal by central differences. */
export function groundNormal(x: number, y: number): [number, number, number] {
  const e = 0.6;
  const dx = (ground(x + e, y) - ground(x - e, y)) / (2 * e);
  const dy = (ground(x, y + e) - ground(x, y - e)) / (2 * e);
  const l = Math.hypot(dx, dy, 1);
  return [-dx / l, -dy / l, 1 / l];
}

export interface Gate {
  name: string;
  x: number;
  y: number;
  /** Unit direction the sheep should be travelling as they go through. */
  nx: number;
  ny: number;
  /** Half the gap between the hurdles. */
  half: number;
}

function gate(name: string, x: number, y: number, dx: number, dy: number, half = 3.6): Gate {
  const l = Math.hypot(dx, dy);
  return { name, x, y, nx: dx / l, ny: dy / l, half };
}

export const POST = { x: 0, y: 0 };
/** Where the handler stands beside the post. */
export const HANDLER_AT_POST = { x: 0.7, y: -0.9 };
/** Where the sheep are let out, and the set-out pen that holds the rest of the flock. */
export const LIFT = { x: 0, y: 176 };
export const SETOUT = { x: -15, y: 193, w: 9, d: 6 };
/** The draw: the sheep would rather be back with the others at the set-out, and the gateway beyond it. */
export const DRAW = { x: -40, y: 225 };

export const FETCH_GATE = gate('fetch gates', 0, 88, 0, -1);
export const DRIVE_1 = gate('first drive gates', -46, 58, -46, 58);
export const DRIVE_2 = gate('cross-drive gates', 50, 61, 96, 3);
export const RING = { x: 0, y: 24, r: 17 };

/** The pen: a 2.7 by 1.8 m box of hurdles, its gate on the west side facing the ring. */
export const PEN = {
  x: 24,
  y: 7,
  w: 2.7,
  d: 1.8,
  /** Rope length from the gate's free end. */
  rope: 1.8,
};

export interface Segment {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  /** Pen hurdles: hard to walk through, but nothing to shy away from. */
  hard?: boolean;
}

/** Hurdles either side of a gate gap, each 2.4 m, perpendicular to the direction of travel. */
export function gateHurdles(g: Gate): Segment[] {
  const px = -g.ny;
  const py = g.nx;
  const len = 2.4;
  return [
    {
      ax: g.x + px * g.half,
      ay: g.y + py * g.half,
      bx: g.x + px * (g.half + len),
      by: g.y + py * (g.half + len),
    },
    {
      ax: g.x - px * g.half,
      ay: g.y - py * g.half,
      bx: g.x - px * (g.half + len),
      by: g.y - py * (g.half + len),
    },
  ];
}

/** Pen corners: west side is the mouth. */
export function penBox() {
  const x0 = PEN.x - PEN.w / 2;
  const x1 = PEN.x + PEN.w / 2;
  const y0 = PEN.y - PEN.d / 2;
  const y1 = PEN.y + PEN.d / 2;
  return { x0, x1, y0, y1 };
}

/**
 * Fixed hurdles the animals must go round: gate hurdles and the pen's three closed sides.
 * The pen gate itself moves, so it is added by the trial.
 */
export function fixedSegments(): Segment[] {
  const out: Segment[] = [];
  for (const g of [FETCH_GATE, DRIVE_1, DRIVE_2]) out.push(...gateHurdles(g));
  const b = penBox();
  out.push({ ax: b.x0, ay: b.y1, bx: b.x1, by: b.y1, hard: true });
  out.push({ ax: b.x1, ay: b.y1, bx: b.x1, by: b.y0, hard: true });
  out.push({ ax: b.x1, ay: b.y0, bx: b.x0, by: b.y0, hard: true });
  const s = SETOUT;
  out.push({ ax: s.x - s.w / 2, ay: s.y - s.d / 2, bx: s.x + s.w / 2, by: s.y - s.d / 2 });
  out.push({ ax: s.x + s.w / 2, ay: s.y - s.d / 2, bx: s.x + s.w / 2, by: s.y + s.d / 2 });
  out.push({ ax: s.x + s.w / 2, ay: s.y + s.d / 2, bx: s.x - s.w / 2, by: s.y + s.d / 2 });
  out.push({ ax: s.x - s.w / 2, ay: s.y + s.d / 2, bx: s.x - s.w / 2, by: s.y - s.d / 2 });
  return out;
}

/** Push a circle of radius r out of a segment. Returns true if it moved. */
export function pushOutOfSegment(p: { x: number; y: number }, r: number, s: Segment): boolean {
  const vx = s.bx - s.ax;
  const vy = s.by - s.ay;
  const l2 = vx * vx + vy * vy || 1;
  let t = ((p.x - s.ax) * vx + (p.y - s.ay) * vy) / l2;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const cx = s.ax + vx * t;
  const cy = s.ay + vy * t;
  const dx = p.x - cx;
  const dy = p.y - cy;
  const d2 = dx * dx + dy * dy;
  if (d2 >= r * r) return false;
  const d = Math.sqrt(d2) || 1e-4;
  const k = (r - d) / d;
  p.x += dx * k;
  p.y += dy * k;
  return true;
}

/** Keep a point inside the field walls with a margin. */
export function keepInField(p: { x: number; y: number }, margin: number): void {
  if (p.x < FIELD.x0 + margin) p.x = FIELD.x0 + margin;
  if (p.x > FIELD.x1 - margin) p.x = FIELD.x1 - margin;
  if (p.y < FIELD.y0 + margin) p.y = FIELD.y0 + margin;
  if (p.y > FIELD.y1 - margin) p.y = FIELD.y1 - margin;
}

/** Signed distance from a point to the infinite line through a and b (left of a->b positive). */
export function offsetFromLine(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const vx = bx - ax;
  const vy = by - ay;
  const l = Math.hypot(vx, vy) || 1;
  return ((px - ax) * vy - (py - ay) * vx) / -l;
}

/** Progress of a point along a->b, in metres from a. */
export function alongLine(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const vx = bx - ax;
  const vy = by - ay;
  const l = Math.hypot(vx, vy) || 1;
  return ((px - ax) * vx + (py - ay) * vy) / l;
}
