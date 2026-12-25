// Folding geometry for a square sheet, side 2, centred on the origin, y up.
// Every fold line passes through the centre, so each fold is a reflection and
// every transform here is a 2x2 linear map, stored in canvas order [a, b, c, d]:
// x' = a x + c y, y' = b x + d y.

export type Pt = [number, number];
export type Mat = [number, number, number, number];
/** A full canvas affine: [a, b, c, d, e, f]. */
export type Affine = [number, number, number, number, number, number];

export interface Fold {
  /** Fold line angle in degrees. */
  angle: number;
  /** Which side of the line moves: the sign of sin(theta - angle) for points on it. */
  side: 1 | -1;
}

export interface FoldSpec {
  id: 'six' | 'five' | 'eight';
  name: string;
  points: number;
  folds: Fold[];
  /** The finished wedge, as [from, to] angles in degrees. */
  wedge: [number, number];
  /** Every mirror line of the finished flake, in degrees; each becomes a crease. */
  mirrors: number[];
}

const range = (n: number, f: (i: number) => number) => Array.from({ length: n }, (_, i) => f(i));

export const SPECS: FoldSpec[] = [
  {
    // Square to triangle, triangle to a right angle at the centre, that right angle in thirds.
    id: 'six',
    name: 'Six points',
    points: 6,
    folds: [
      { angle: 45, side: -1 },
      { angle: 135, side: 1 },
      { angle: 75, side: -1 },
      { angle: 105, side: 1 },
    ],
    wedge: [75, 105],
    mirrors: range(6, (i) => 15 + 30 * i),
  },
  {
    // In half, then the half folded into fifths of a straight angle.
    id: 'five',
    name: 'Five points',
    points: 5,
    folds: [
      { angle: 0, side: -1 },
      { angle: 72, side: -1 },
      { angle: 144, side: 1 },
      { angle: 108, side: -1 },
    ],
    wedge: [108, 144],
    mirrors: range(5, (i) => 36 * i),
  },
  {
    // Halved four times: triangle, triangle, triangle, triangle.
    id: 'eight',
    name: 'Eight points',
    points: 8,
    folds: [
      { angle: 45, side: -1 },
      { angle: 135, side: 1 },
      { angle: 90, side: -1 },
      { angle: 112.5, side: -1 },
    ],
    wedge: [112.5, 135],
    mirrors: range(8, (i) => 22.5 * i),
  },
];

export const RAD = Math.PI / 180;
export const IDENTITY: Mat = [1, 0, 0, 1];
export const SQUARE: Pt[] = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
];

export function mul(A: Mat, B: Mat): Mat {
  return [A[0] * B[0] + A[2] * B[1], A[1] * B[0] + A[3] * B[1], A[0] * B[2] + A[2] * B[3], A[1] * B[2] + A[3] * B[3]];
}

export function apply(m: Mat, p: Pt): Pt {
  return [m[0] * p[0] + m[2] * p[1], m[1] * p[0] + m[3] * p[1]];
}

/** Every map here is orthogonal, so its inverse is its transpose. */
export function inverse(m: Mat): Mat {
  return [m[0], m[2], m[1], m[3]];
}

export function det(m: Mat): number {
  return m[0] * m[3] - m[1] * m[2];
}

export function reflect(deg: number): Mat {
  const c = Math.cos(2 * deg * RAD);
  const s = Math.sin(2 * deg * RAD);
  return [c, s, s, -c];
}

/** Flattens the far side of a line by c: 1 leaves it, 0 is edge on, -1 is the full fold. */
export function squash(deg: number, c: number): Mat {
  const C = Math.cos(deg * RAD);
  const S = Math.sin(deg * RAD);
  const k = C * S * (1 - c);
  return [C * C + c * S * S, k, k, S * S + c * C * C];
}

export function rotation(deg: number): Mat {
  const c = Math.cos(deg * RAD);
  const s = Math.sin(deg * RAD);
  return [c, s, -s, c];
}

export function sameMat(a: Mat, b: Mat): boolean {
  return a.every((v, i) => Math.abs(v - b[i]) < 1e-6);
}

/** Keeps the part of a convex polygon where a x + b y <= 0. */
export function clipHalf(poly: Pt[], a: number, b: number): Pt[] {
  const out: Pt[] = [];
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % n];
    const fp = a * p[0] + b * p[1];
    const fq = a * q[0] + b * q[1];
    if (fp <= 1e-9) out.push(p);
    if ((fp < -1e-9 && fq > 1e-9) || (fp > 1e-9 && fq < -1e-9)) {
      const t = fp / (fp - fq);
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    }
  }
  return out;
}

export function area(poly: Pt[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    s += p[0] * q[1] - q[0] * p[1];
  }
  return s / 2;
}

/** One flat piece of the sheet: a region of the square and where it currently lies. */
export interface Facet {
  /** The region, in sheet coordinates. */
  poly: Pt[];
  /** Sheet to world. */
  m: Mat;
  /** Whether each fold so far moved this piece. */
  moved: boolean[];
}

/**
 * The sheet after 0, 1, ... n folds. Each state's array runs bottom layer to top.
 * Every fold takes the moving part behind the rest, as you would to keep the
 * coloured side of origami paper facing you, so the moving layers go underneath,
 * in reverse.
 */
export function foldStates(spec: FoldSpec): Facet[][] {
  const states: Facet[][] = [[{ poly: SQUARE, m: IDENTITY, moved: [] }]];
  for (const fold of spec.folds) {
    const prev = states[states.length - 1];
    const dx = Math.cos(fold.angle * RAD);
    const dy = Math.sin(fold.angle * RAD);
    const R = reflect(fold.angle);
    const stay: Facet[] = [];
    const move: Facet[] = [];
    for (const f of prev) {
      const m = f.m;
      // side * cross(d, m q) as a linear function of the sheet point q.
      const a = fold.side * (dx * m[1] - dy * m[0]);
      const b = fold.side * (dx * m[3] - dy * m[2]);
      const kept = clipHalf(f.poly, a, b);
      const lifted = clipHalf(f.poly, -a, -b);
      if (Math.abs(area(kept)) > 1e-6) stay.push({ poly: kept, m, moved: [...f.moved, false] });
      if (Math.abs(area(lifted)) > 1e-6) move.push({ poly: lifted, m: mul(R, m), moved: [...f.moved, true] });
    }
    states.push([...move.reverse(), ...stay]);
  }
  return states;
}

export function polar(r: number, deg: number): Pt {
  return [r * Math.cos(deg * RAD), r * Math.sin(deg * RAD)];
}

/**
 * The finished wedge, widened by delta on each side so neighbouring copies of a cut
 * overlap along the fold instead of meeting in an anti-aliased seam.
 */
export function wedgePoly(spec: FoldSpec, delta: number, reach = 3): Pt[] {
  const [a0, a1] = spec.wedge;
  const n0: Pt = [Math.sin(a0 * RAD), -Math.cos(a0 * RAD)];
  const n1: Pt = [-Math.sin(a1 * RAD), Math.cos(a1 * RAD)];
  // Solve n0 . p = delta, n1 . p = delta.
  const D = n0[0] * n1[1] - n0[1] * n1[0];
  const apex: Pt = [(delta * n1[1] - n0[1] * delta) / D, (n0[0] * delta - delta * n1[0]) / D];
  const d0 = polar(1, a0);
  const d1 = polar(1, a1);
  const pts: Pt[] = [apex, [apex[0] + d0[0] * reach, apex[1] + d0[1] * reach]];
  const steps = 6;
  for (let i = 1; i < steps; i++) {
    const a = a0 + ((a1 - a0) * i) / steps;
    pts.push(polar(reach * 1.2, a));
  }
  pts.push([apex[0] + d1[0] * reach, apex[1] + d1[1] * reach]);
  return pts;
}

/** Whether a world point lies inside the finished wedge. */
export function inWedge(spec: FoldSpec, p: Pt): boolean {
  const a = Math.atan2(p[1], p[0]) / RAD;
  const t = ((a % 360) + 360) % 360;
  return t >= spec.wedge[0] && t <= spec.wedge[1];
}

/** Screen placement: scale, rotation in degrees, and the screen point the world origin lands on. */
export interface View {
  s: number;
  rot: number;
  tx: number;
  ty: number;
}

export function viewAffine(v: View): Affine {
  const c = Math.cos(v.rot * RAD);
  const s = Math.sin(v.rot * RAD);
  return [v.s * c, -v.s * s, -v.s * s, -v.s * c, v.tx, v.ty];
}

export function compose(A: Affine, m: Mat): Affine {
  return [
    A[0] * m[0] + A[2] * m[1],
    A[1] * m[0] + A[3] * m[1],
    A[0] * m[2] + A[2] * m[3],
    A[1] * m[2] + A[3] * m[3],
    A[4],
    A[5],
  ];
}

export function toScreen(v: View, p: Pt): Pt {
  const A = viewAffine(v);
  return [A[0] * p[0] + A[2] * p[1] + A[4], A[1] * p[0] + A[3] * p[1] + A[5]];
}

export function toWorld(v: View, x: number, y: number): Pt {
  const A = viewAffine(v);
  const dx = x - A[4];
  const dy = y - A[5];
  const D = A[0] * A[3] - A[1] * A[2];
  return [(A[3] * dx - A[2] * dy) / D, (-A[1] * dx + A[0] * dy) / D];
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Fits world polygons, turned by rot degrees, into a screen rectangle. */
export function fitView(polys: Pt[][], rot: number, rect: Rect, pad = 0.92): View {
  const R = rotation(rot);
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const poly of polys) {
    for (const p of poly) {
      const q = apply(R, p);
      x0 = Math.min(x0, q[0]);
      x1 = Math.max(x1, q[0]);
      y0 = Math.min(y0, q[1]);
      y1 = Math.max(y1, q[1]);
    }
  }
  const s = Math.min(rect.w / (x1 - x0), rect.h / (y1 - y0)) * pad;
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  // Screen y runs down, so the world bbox centre (cx, cy) goes to the rect centre.
  return { s, rot, tx: rect.x + rect.w / 2 - s * cx, ty: rect.y + rect.h / 2 + s * cy };
}

export function mixView(a: View, b: View, t: number): View {
  return {
    s: a.s * Math.pow(b.s / a.s, t),
    rot: a.rot + (b.rot - a.rot) * t,
    tx: a.tx + (b.tx - a.tx) * t,
    ty: a.ty + (b.ty - a.ty) * t,
  };
}

export const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** The world polygons of a fold state. */
export function statePolys(facets: Facet[]): Pt[][] {
  return facets.map((f) => f.poly.map((p) => apply(f.m, p)));
}
