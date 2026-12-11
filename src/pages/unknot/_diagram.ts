// Read a knot diagram off the rope as it lies: where it crosses itself seen from above, which
// strand is on top at each crossing, and the arcs between one under-crossing and the next. From
// that come two invariants, numbers that no rearranging of the rope can change:
//
// - The determinant: build the colouring matrix (each crossing says 2 * over - under_in - under_out
//   = 0), strike one row and one column, and take the absolute determinant. A plain loop gives 1.
// - Fox colourings: label each arc with a number mod p so every crossing's equation holds. Any loop
//   can be dyed all one colour; it can be dyed with more than one colour mod p exactly when p
//   divides the determinant, so a loop that can is certainly knotted.
//
// The determinant is worked modulo a large prime and read back as a small integer, which is exact
// for every loop this page lays out.

export interface Crossing {
  /** Position along the rope, in particles (segment index plus fraction), of the strand on top. */
  over: number;
  /** Position of the strand underneath. */
  under: number;
  x: number;
  y: number;
}

export interface Diagram {
  crossings: Crossing[];
  /** Under-crossing positions in order round the loop; arc k runs from unders[k] to unders[k + 1]. */
  unders: number[];
  arcs: number;
  /** Arc index at each particle's midpoint to the next, for dyeing segments. */
  arcOfSegment: Int16Array;
  det: number;
  /** Smallest prime dividing the determinant, or 0 for a determinant of 1. */
  prime: number;
  /** A colour mod prime for each arc, when asked for and the loop has one. */
  colours: Int16Array | null;
  /** Number of distinct colours in that colouring. */
  dyes: number;
}

const BIG = 67108859; // a prime below 2^26, so products stay exact in doubles
const MAX_CROSSINGS = 120;

export function crossingsOf(x: ArrayLike<number>, y: ArrayLike<number>, z: ArrayLike<number>, n: number): Crossing[] {
  const out: Crossing[] = [];
  // Bounding boxes for each segment, for a cheap reject.
  const x0 = new Float64Array(n);
  const x1 = new Float64Array(n);
  const y0 = new Float64Array(n);
  const y1 = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const j = i + 1 === n ? 0 : i + 1;
    x0[i] = Math.min(x[i], x[j]);
    x1[i] = Math.max(x[i], x[j]);
    y0[i] = Math.min(y[i], y[j]);
    y1[i] = Math.max(y[i], y[j]);
  }
  for (let i = 0; i < n; i++) {
    const i2 = i + 1 === n ? 0 : i + 1;
    const ax = x[i];
    const ay = y[i];
    const rx = x[i2] - ax;
    const ry = y[i2] - ay;
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (x1[j] < x0[i] || x0[j] > x1[i] || y1[j] < y0[i] || y0[j] > y1[i]) continue;
      const j2 = j + 1 === n ? 0 : j + 1;
      const sx = x[j2] - x[j];
      const sy = y[j2] - y[j];
      const den = rx * sy - ry * sx;
      if (Math.abs(den) < 1e-12) continue;
      const qx = x[j] - ax;
      const qy = y[j] - ay;
      const t = (qx * sy - qy * sx) / den;
      if (t < 0 || t >= 1) continue;
      const u = (qx * ry - qy * rx) / den;
      if (u < 0 || u >= 1) continue;
      const zi = z[i] + (z[i2] - z[i]) * t;
      const zj = z[j] + (z[j2] - z[j]) * u;
      const pi = i + t;
      const pj = j + u;
      out.push({
        over: zi >= zj ? pi : pj,
        under: zi >= zj ? pj : pi,
        x: ax + rx * t,
        y: ay + ry * t,
      });
    }
  }
  return out;
}

function arcAt(unders: number[], pos: number): number {
  const c = unders.length;
  if (c === 0) return 0;
  // Largest k with unders[k] <= pos, wrapping to the last arc before the first under-crossing.
  let lo = 0;
  let hi = c - 1;
  if (pos < unders[0]) return c - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (unders[mid] <= pos) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

function modpow(b: number, e: number, m: number): number {
  let r = 1;
  b %= m;
  while (e > 0) {
    if (e & 1) r = mulmod(r, b, m);
    b = mulmod(b, b, m);
    e = Math.floor(e / 2);
  }
  return r;
}

function mulmod(a: number, b: number, m: number): number {
  // Exact for m < 2^26.
  return (a * b) % m;
}

function inv(a: number, m: number): number {
  return modpow(((a % m) + m) % m, m - 2, m);
}

/** Determinant mod a prime, by Gaussian elimination. */
function detMod(rows: number[][], m: number): number {
  const k = rows.length;
  if (k === 0) return 1;
  const a = rows.map((r) => r.map((v) => ((v % m) + m) % m));
  let det = 1;
  for (let c = 0; c < k; c++) {
    let p = c;
    while (p < k && a[p][c] === 0) p++;
    if (p === k) return 0;
    if (p !== c) {
      const t = a[p];
      a[p] = a[c];
      a[c] = t;
      det = m - det;
    }
    const pv = a[c][c];
    det = mulmod(det, pv, m);
    const iv = inv(pv, m);
    for (let r = c + 1; r < k; r++) {
      const f = mulmod(a[r][c], iv, m);
      if (f === 0) continue;
      const rr = a[r];
      const rc = a[c];
      for (let j = c; j < k; j++) {
        rr[j] = (rr[j] - mulmod(f, rc[j], m) + m) % m;
      }
    }
  }
  return det % m;
}

/** A non-constant solution of rows * v = 0 mod p, or null when only the constants solve it. */
function colouring(rows: number[][], cols: number, p: number): Int16Array | null {
  const a = rows.map((r) => r.map((v) => ((v % p) + p) % p));
  const pivotCol: number[] = [];
  let row = 0;
  for (let c = 0; c < cols && row < a.length; c++) {
    let q = row;
    while (q < a.length && a[q][c] === 0) q++;
    if (q === a.length) continue;
    const t = a[q];
    a[q] = a[row];
    a[row] = t;
    const iv = inv(a[row][c], p);
    for (let j = 0; j < cols; j++) a[row][j] = (a[row][j] * iv) % p;
    for (let r = 0; r < a.length; r++) {
      if (r === row || a[r][c] === 0) continue;
      const f = a[r][c];
      for (let j = 0; j < cols; j++) a[r][j] = (a[r][j] - ((f * a[row][j]) % p) + p) % p;
    }
    pivotCol.push(c);
    row++;
  }
  const isPivot = new Uint8Array(cols);
  for (const c of pivotCol) isPivot[c] = 1;
  for (let f = 0; f < cols; f++) {
    if (isPivot[f]) continue;
    const v = new Int16Array(cols);
    v[f] = 1;
    for (let r = 0; r < pivotCol.length; r++) {
      v[pivotCol[r]] = (p - a[r][f]) % p;
    }
    let constant = true;
    for (let j = 1; j < cols; j++) if (v[j] !== v[0]) constant = false;
    if (!constant) return v;
  }
  return null;
}

function smallestPrime(d: number): number {
  if (d <= 1) return 0;
  for (let q = 2; q * q <= d; q++) if (d % q === 0) return q;
  return d;
}

export function analyse(
  x: ArrayLike<number>,
  y: ArrayLike<number>,
  z: ArrayLike<number>,
  n: number,
  wantColours: boolean,
): Diagram {
  const crossings = crossingsOf(x, y, z, n);
  const c = crossings.length;
  const unders = crossings.map((k) => k.under).sort((a, b) => a - b);
  const arcs = Math.max(1, c);
  const arcOfSegment = new Int16Array(n);
  for (let i = 0; i < n; i++) arcOfSegment[i] = arcAt(unders, i + 0.5);

  if (c < 2 || c > MAX_CROSSINGS) {
    return {
      crossings,
      unders,
      arcs,
      arcOfSegment,
      det: c > MAX_CROSSINGS ? -1 : 1,
      prime: 0,
      colours: null,
      dyes: c > MAX_CROSSINGS ? 0 : 1,
    };
  }

  // Row k belongs to the crossing whose under-strand passes unders[k]: the arc arriving there is
  // k - 1, the arc leaving is k, and the arc on top is wherever the over position falls.
  const order = crossings.slice().sort((a, b) => a.under - b.under);
  const rows: number[][] = [];
  for (let k = 0; k < c; k++) {
    const row = new Array<number>(c).fill(0);
    const o = arcAt(unders, order[k].over);
    row[o] += 2;
    row[(k - 1 + c) % c] -= 1;
    row[k] -= 1;
    rows.push(row);
  }
  const minor = rows.slice(0, c - 1).map((r) => r.slice(0, c - 1));
  let d = detMod(minor, BIG);
  if (d > BIG / 2) d = BIG - d;
  const det = d;
  const prime = smallestPrime(det);

  let colours: Int16Array | null = null;
  let dyes = 1;
  if (wantColours && prime > 0 && prime < 32) {
    const v = colouring(rows, c, prime);
    if (v) {
      // Normalise so the arc through the first particle is colour 0 and the next differently
      // coloured arc round the loop is colour 1; the colouring then holds still as the rope moves.
      const a0 = arcOfSegment[0];
      const shifted = Array.from(v, (val) => (val - v[a0] + prime) % prime);
      let first = 0;
      for (let s = 1; s <= c; s++) {
        const k = (a0 + s) % c;
        if (shifted[k] !== 0) {
          first = shifted[k];
          break;
        }
      }
      const scale = first ? inv(first, prime) : 1;
      colours = new Int16Array(c);
      const seen = new Set<number>();
      for (let k = 0; k < c; k++) {
        colours[k] = (shifted[k] * scale) % prime;
        seen.add(colours[k]);
      }
      dyes = seen.size;
    }
  }
  return { crossings, unders, arcs, arcOfSegment, det, prime, colours, dyes };
}
