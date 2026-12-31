// The films and their frames. Each frame is a set of wires and a set of films spanning them. The polyhedral
// frames and the Möbius loop are relaxed by gradient descent on total area, a small version of what Ken
// Brakke's Surface Evolver does: every vertex moves against the gradient of the area around it, which is
// mean curvature flow, and the films meet along shared edges where three of them pull on each other until
// they settle at 120°. The wand and the two rings have exact shapes (a spherical cap, a catenoid), worked out
// directly.

export type FrameId = 'wand' | 'rings' | 'tetra' | 'cube' | 'mobius';

export type Vec3 = [number, number, number];

/** A welded triangle mesh shared by every film of a frame. Positions are in the frame's own space, metres. */
export interface Mesh {
  pos: Float64Array;
  rest: Float64Array;
  fixed: Uint8Array;
  tris: Uint32Array;
  triFilm: Uint8Array;
  films: number;
}

/** One film as drawn: its own copy of each vertex, so normals and per-film data don't bleed across edges. */
export interface FilmPart {
  film: number;
  /** Index into Mesh.pos for each drawn vertex. */
  map: Uint32Array;
  /** Drawn triangles, in this part's own vertex numbering. */
  tris: Uint32Array;
  /** Distance from each drawn vertex to the film's own edge (wire or border), at rest, metres. */
  edge: Float32Array;
}

export interface Frame {
  id: FrameId;
  mesh: Mesh;
  parts: FilmPart[];
  /** Wires as polylines in frame space; closed loops repeat nothing, `closed` says so. */
  wires: { pts: Vec3[]; closed: boolean }[];
  /** The point the hanging rod meets the frame, frame space. */
  hang: Vec3;
  /** Lowest and highest points of the frame's films, frame space, for dipping. */
  low: number;
  high: number;
  relax: Relaxer | null;
}

// ---------------------------------------------------------------------------
// Building meshes from patches.

class Builder {
  pos: number[] = [];
  fixed: number[] = [];
  tris: number[] = [];
  triFilm: number[] = [];
  private keys = new Map<string, number>();

  vertex(p: Vec3, fixed: boolean): number {
    const key = `${Math.round(p[0] * 2e5)},${Math.round(p[1] * 2e5)},${Math.round(p[2] * 2e5)}`;
    const found = this.keys.get(key);
    if (found !== undefined) {
      if (fixed) this.fixed[found] = 1;
      return found;
    }
    const i = this.pos.length / 3;
    this.pos.push(p[0], p[1], p[2]);
    this.fixed.push(fixed ? 1 : 0);
    this.keys.set(key, i);
    return i;
  }

  tri(film: number, a: number, b: number, c: number): void {
    if (a === b || b === c || a === c) return;
    this.tris.push(a, b, c);
    this.triFilm.push(film);
  }

  mesh(films: number): Mesh {
    const pos = Float64Array.from(this.pos);
    return {
      pos,
      rest: Float64Array.from(this.pos),
      fixed: Uint8Array.from(this.fixed),
      tris: Uint32Array.from(this.tris),
      triFilm: Uint8Array.from(this.triFilm),
      films,
    };
  }
}

const lerp3 = (a: Vec3, b: Vec3, t: number): Vec3 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

/** A triangular patch A, B, C cut into n rows. */
function triPatch(b: Builder, film: number, A: Vec3, B: Vec3, C: Vec3, n: number, onWire: (p: Vec3) => boolean) {
  const idx: number[][] = [];
  for (let i = 0; i <= n; i++) {
    idx.push([]);
    for (let j = 0; j <= n - i; j++) {
      const u = i / n;
      const v = j / n;
      const p: Vec3 = [
        A[0] + (B[0] - A[0]) * u + (C[0] - A[0]) * v,
        A[1] + (B[1] - A[1]) * u + (C[1] - A[1]) * v,
        A[2] + (B[2] - A[2]) * u + (C[2] - A[2]) * v,
      ];
      idx[i].push(b.vertex(p, onWire(p)));
    }
  }
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n - i; j++) {
      b.tri(film, idx[i][j], idx[i + 1][j], idx[i][j + 1]);
      if (j < n - i - 1) b.tri(film, idx[i + 1][j], idx[i + 1][j + 1], idx[i][j + 1]);
    }
}

/** A four-sided patch A, B, C, D (in order round its edge), cut n by n. */
function quadPatch(
  b: Builder,
  film: number,
  A: Vec3,
  B: Vec3,
  C: Vec3,
  D: Vec3,
  n: number,
  onWire: (p: Vec3) => boolean,
) {
  const idx: number[][] = [];
  for (let i = 0; i <= n; i++) {
    idx.push([]);
    const ab = lerp3(A, B, i / n);
    const dc = lerp3(D, C, i / n);
    for (let j = 0; j <= n; j++) {
      const p = lerp3(ab, dc, j / n);
      idx[i].push(b.vertex(p, onWire(p)));
    }
  }
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const a = idx[i][j];
      const c = idx[i + 1][j + 1];
      if ((i + j) % 2 === 0) {
        b.tri(film, a, idx[i + 1][j], c);
        b.tri(film, a, c, idx[i][j + 1]);
      } else {
        b.tri(film, a, idx[i + 1][j], idx[i][j + 1]);
        b.tri(film, idx[i + 1][j], c, idx[i][j + 1]);
      }
    }
}

function segDist(p: Vec3, a: Vec3, b: Vec3): number {
  const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const ap = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
  const L = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2];
  const t = Math.max(0, Math.min(1, (ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / L));
  const d = [ap[0] - ab[0] * t, ap[1] - ab[1] * t, ap[2] - ab[2] * t];
  return Math.hypot(d[0], d[1], d[2]);
}

function onEdges(edges: [Vec3, Vec3][]): (p: Vec3) => boolean {
  return (p) => edges.some(([a, b]) => segDist(p, a, b) < 1e-6);
}

// ---------------------------------------------------------------------------
// Drawn parts: per-film vertex copies and each vertex's distance to its film's edge.

function partsOf(mesh: Mesh): FilmPart[] {
  // Edges shared by three or more triangles are Plateau borders; edges with both ends on the wire bound
  // the film there. Either is the film's edge.
  const count = new Map<string, number>();
  const ekey = (a: number, b: number) => (a < b ? `${a}_${b}` : `${b}_${a}`);
  const T = mesh.tris;
  for (let t = 0; t < T.length; t += 3)
    for (let k = 0; k < 3; k++) {
      const key = ekey(T[t + k], T[t + ((k + 1) % 3)]);
      count.set(key, (count.get(key) ?? 0) + 1);
    }
  const parts: FilmPart[] = [];
  for (let f = 0; f < mesh.films; f++) {
    const local = new Map<number, number>();
    const map: number[] = [];
    const tris: number[] = [];
    const edgeVerts = new Set<number>();
    for (let t = 0; t < T.length; t += 3) {
      if (mesh.triFilm[t / 3] !== f) continue;
      for (let k = 0; k < 3; k++) {
        const g = T[t + k];
        let l = local.get(g);
        if (l === undefined) {
          l = map.length;
          local.set(g, l);
          map.push(g);
        }
        tris.push(l);
        const g2 = T[t + ((k + 1) % 3)];
        const c = count.get(ekey(g, g2)) ?? 0;
        if (c !== 2) {
          edgeVerts.add(g);
          edgeVerts.add(g2);
        }
      }
    }
    const P = mesh.rest;
    const ev = [...edgeVerts];
    const edge = new Float32Array(map.length);
    map.forEach((g, i) => {
      let best = Infinity;
      for (const e of ev) {
        const d = Math.hypot(P[g * 3] - P[e * 3], P[g * 3 + 1] - P[e * 3 + 1], P[g * 3 + 2] - P[e * 3 + 2]);
        if (d < best) best = d;
      }
      edge[i] = best;
    });
    parts.push({ film: f, map: Uint32Array.from(map), tris: Uint32Array.from(tris), edge });
  }
  return parts;
}

// ---------------------------------------------------------------------------
// The relaxer: area gradient descent with a little momentum, plus tangential smoothing to keep the mesh even.

export class Relaxer {
  private mesh: Mesh;
  private grad: Float64Array;
  private mass: Float64Array;
  private vel: Float64Array;
  private nrm: Float64Array;
  private nbr: number[][];
  /** 0 interior, 1 on a border line, 2 where border lines meet, 3 fixed to the wire. */
  private kind: Uint8Array;
  private lineNbr: number[][];
  private loc: Float64Array;
  settled = false;
  /** Largest step in the last pass, metres. */
  motion = 0;
  private lastArea = 0;
  private still = 0;

  constructor(mesh: Mesh) {
    this.mesh = mesh;
    const n = mesh.pos.length / 3;
    this.grad = new Float64Array(n * 3);
    this.mass = new Float64Array(n);
    this.vel = new Float64Array(n * 3);
    this.nrm = new Float64Array(n * 3);
    this.nbr = Array.from({ length: n }, () => []);
    this.lineNbr = Array.from({ length: n }, () => []);
    this.kind = new Uint8Array(n);
    const count = new Map<string, [number, number, number]>();
    const T = mesh.tris;
    for (let t = 0; t < T.length; t += 3)
      for (let k = 0; k < 3; k++) {
        const a = T[t + k];
        const b = T[t + ((k + 1) % 3)];
        const key = a < b ? `${a}_${b}` : `${b}_${a}`;
        const c = count.get(key);
        if (c) c[2]++;
        else {
          count.set(key, [a, b, 1]);
          this.nbr[a].push(b);
          this.nbr[b].push(a);
        }
      }
    this.loc = new Float64Array(n);
    for (const [a, b, c] of count.values()) {
      if (c >= 3) {
        this.lineNbr[a].push(b);
        this.lineNbr[b].push(a);
      }
    }
    for (let i = 0; i < n; i++) {
      if (mesh.fixed[i]) this.kind[i] = 3;
      else if (this.lineNbr[i].length === 2) this.kind[i] = 1;
      else if (this.lineNbr[i].length > 2) this.kind[i] = 2;
    }
  }

  /** Nudge every free vertex, so the films visibly settle after a dip. */
  shake(amount: number, seed: number): void {
    const P = this.mesh.pos;
    let s = seed;
    const rnd = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296 - 0.5;
    };
    for (let i = 0; i < this.kind.length; i++) {
      if (this.kind[i] === 3) continue;
      P[i * 3] += rnd() * amount;
      P[i * 3 + 1] += rnd() * amount;
      P[i * 3 + 2] += rnd() * amount;
    }
    this.vel.fill(0);
    this.settled = false;
    this.still = 0;
  }

  /** Total film area, square metres. */
  area(): number {
    const P = this.mesh.pos;
    const T = this.mesh.tris;
    let A = 0;
    for (let t = 0; t < T.length; t += 3) A += triArea(P, T[t], T[t + 1], T[t + 2]);
    return A;
  }

  step(iterations: number): void {
    if (this.settled) return;
    const P = this.mesh.pos;
    const T = this.mesh.tris;
    const G = this.grad;
    const M = this.mass;
    const V = this.vel;
    const N = this.nrm;
    const n = M.length;
    let motion = 0;
    for (let it = 0; it < iterations; it++) {
      G.fill(0);
      M.fill(0);
      N.fill(0);
      for (let t = 0; t < T.length; t += 3) {
        const a = T[t] * 3;
        const b = T[t + 1] * 3;
        const c = T[t + 2] * 3;
        const e1x = P[b] - P[a];
        const e1y = P[b + 1] - P[a + 1];
        const e1z = P[b + 2] - P[a + 2];
        const e2x = P[c] - P[a];
        const e2y = P[c + 1] - P[a + 1];
        const e2z = P[c + 2] - P[a + 2];
        let nx = e1y * e2z - e1z * e2y;
        let ny = e1z * e2x - e1x * e2z;
        let nz = e1x * e2y - e1y * e2x;
        const len = Math.hypot(nx, ny, nz);
        if (len < 1e-18) continue;
        N[a] += nx;
        N[a + 1] += ny;
        N[a + 2] += nz;
        N[b] += nx;
        N[b + 1] += ny;
        N[b + 2] += nz;
        N[c] += nx;
        N[c + 1] += ny;
        N[c + 2] += nz;
        nx /= len;
        ny /= len;
        nz /= len;
        const third = len / 6;
        M[a / 3] += third;
        M[b / 3] += third;
        M[c / 3] += third;
        // dA/da = ½ (b − c) × n̂, and round the triangle.
        addCross(G, a, P[b] - P[c], P[b + 1] - P[c + 1], P[b + 2] - P[c + 2], nx, ny, nz);
        addCross(G, b, P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2], nx, ny, nz);
        addCross(G, c, P[a] - P[b], P[a + 1] - P[b + 1], P[a + 2] - P[b + 2], nx, ny, nz);
      }
      motion = 0;
      // Each vertex steps by its own shortest edge squared: explicit curvature flow is only stable for
      // steps under about a quarter of the local edge length squared.
      const L = this.loc;
      for (let i = 0; i < n; i++) {
        let m = Infinity;
        for (const j of this.nbr[i]) {
          const d =
            (P[i * 3] - P[j * 3]) ** 2 + (P[i * 3 + 1] - P[j * 3 + 1]) ** 2 + (P[i * 3 + 2] - P[j * 3 + 2]) ** 2;
          if (d < m) m = d;
        }
        L[i] = m;
      }
      for (let i = 0; i < n; i++) {
        const kind = this.kind[i];
        if (kind === 3 || M[i] <= 0) continue;
        const o = i * 3;
        // Mean curvature flow: velocity = −(dA/dx) / (area around the vertex).
        const k = 0.14 * L[i];
        let dx = (-0.5 * G[o] * k) / M[i];
        let dy = (-0.5 * G[o + 1] * k) / M[i];
        let dz = (-0.5 * G[o + 2] * k) / M[i];
        // Even the mesh out without changing the shape: slide toward the neighbours' centre, along the
        // surface for interior vertices and along the border for border vertices.
        if (kind === 0) {
          const nb = this.nbr[i];
          let cx = 0;
          let cy = 0;
          let cz = 0;
          for (const j of nb) {
            cx += P[j * 3];
            cy += P[j * 3 + 1];
            cz += P[j * 3 + 2];
          }
          cx = cx / nb.length - P[o];
          cy = cy / nb.length - P[o + 1];
          cz = cz / nb.length - P[o + 2];
          const nl = Math.hypot(N[o], N[o + 1], N[o + 2]) || 1;
          const ux = N[o] / nl;
          const uy = N[o + 1] / nl;
          const uz = N[o + 2] / nl;
          const d = cx * ux + cy * uy + cz * uz;
          dx += 0.25 * (cx - d * ux);
          dy += 0.25 * (cy - d * uy);
          dz += 0.25 * (cz - d * uz);
        } else if (kind === 1) {
          const [p, q] = this.lineNbr[i];
          let tx = P[q * 3] - P[p * 3];
          let ty = P[q * 3 + 1] - P[p * 3 + 1];
          let tz = P[q * 3 + 2] - P[p * 3 + 2];
          const tl = Math.hypot(tx, ty, tz) || 1;
          tx /= tl;
          ty /= tl;
          tz /= tl;
          const cx = 0.5 * (P[p * 3] + P[q * 3]) - P[o];
          const cy = 0.5 * (P[p * 3 + 1] + P[q * 3 + 1]) - P[o + 1];
          const cz = 0.5 * (P[p * 3 + 2] + P[q * 3 + 2]) - P[o + 2];
          const d = 0.3 * (cx * tx + cy * ty + cz * tz);
          dx += d * tx;
          dy += d * ty;
          dz += d * tz;
        }
        V[o] = V[o] * 0.55 + dx;
        V[o + 1] = V[o + 1] * 0.55 + dy;
        V[o + 2] = V[o + 2] * 0.55 + dz;
        P[o] += V[o];
        P[o + 1] += V[o + 1];
        P[o + 2] += V[o + 2];
        const m = Math.abs(V[o]) + Math.abs(V[o + 1]) + Math.abs(V[o + 2]);
        if (m > motion) motion = m;
      }
    }
    this.motion = motion;
    // Settled once the area stops changing: the mesh can keep a few microns of jitter forever.
    const A = this.area();
    this.still = Math.abs(A - this.lastArea) < A * 2e-7 ? this.still + 1 : 0;
    this.lastArea = A;
    if (motion < 2e-8 || this.still > 30) this.settled = true;
  }
}

function addCross(G: Float64Array, o: number, ex: number, ey: number, ez: number, nx: number, ny: number, nz: number) {
  G[o] += ey * nz - ez * ny;
  G[o + 1] += ez * nx - ex * nz;
  G[o + 2] += ex * ny - ey * nx;
}

function triArea(P: Float64Array, a: number, b: number, c: number): number {
  const e1x = P[b * 3] - P[a * 3];
  const e1y = P[b * 3 + 1] - P[a * 3 + 1];
  const e1z = P[b * 3 + 2] - P[a * 3 + 2];
  const e2x = P[c * 3] - P[a * 3];
  const e2y = P[c * 3 + 1] - P[a * 3 + 1];
  const e2z = P[c * 3 + 2] - P[a * 3 + 2];
  return 0.5 * Math.hypot(e1y * e2z - e1z * e2y, e1z * e2x - e1x * e2z, e1x * e2y - e1y * e2x);
}

/** Total area of a mesh's triangles, square metres. */
export function meshArea(mesh: Mesh): number {
  const T = mesh.tris;
  let A = 0;
  for (let t = 0; t < T.length; t += 3) A += triArea(mesh.pos, T[t], T[t + 1], T[t + 2]);
  return A;
}

// ---------------------------------------------------------------------------
// The frames.

/** Wand ring radius, metres. */
export const WAND_R = 0.042;
/** Radius of each of the two rings. */
export const RING_R = 0.036;
const TETRA_EDGE = 0.088;
const CUBE_HALF = 0.036;
const MOB_R = 0.042;
const MOB_W = 0.019;

function polarDisc(b: Builder, film: number, center: Vec3, R: number, rings: number, segs: number, axis: 'x' | 'z') {
  const at = (r: number, a: number): Vec3 =>
    axis === 'z'
      ? [center[0] + r * Math.cos(a), center[1] + r * Math.sin(a), center[2]]
      : [center[0], center[1] + r * Math.sin(a), center[2] + r * Math.cos(a)];
  const c = b.vertex(center, false);
  const idx: number[][] = [];
  for (let i = 1; i <= rings; i++) {
    const row: number[] = [];
    const n = Math.max(6, Math.round((segs * i) / rings));
    for (let j = 0; j < n; j++) row.push(b.vertex(at((R * i) / rings, (2 * Math.PI * j) / n), i === rings));
    idx.push(row);
  }
  // Fan the centre, then stitch rings of differing counts by walking both by angle.
  const r0 = idx[0];
  for (let j = 0; j < r0.length; j++) b.tri(film, c, r0[j], r0[(j + 1) % r0.length]);
  for (let i = 0; i + 1 < idx.length; i++) {
    const A = idx[i];
    const B = idx[i + 1];
    let a = 0;
    let bb = 0;
    while (a < A.length || bb < B.length) {
      const ta = (a + 1) / A.length;
      const tb = (bb + 1) / B.length;
      if (bb < B.length && (tb <= ta || a >= A.length)) {
        b.tri(film, A[a % A.length], B[bb % B.length], B[(bb + 1) % B.length]);
        bb++;
      } else {
        b.tri(film, A[a % A.length], B[bb % B.length], A[(a + 1) % A.length]);
        a++;
      }
    }
  }
}

function circle(center: Vec3, R: number, n: number, axis: 'x' | 'z'): Vec3[] {
  const pts: Vec3[] = [];
  for (let j = 0; j < n; j++) {
    const a = (2 * Math.PI * j) / n;
    pts.push(
      axis === 'z'
        ? [center[0] + R * Math.cos(a), center[1] + R * Math.sin(a), center[2]]
        : [center[0], center[1] + R * Math.sin(a), center[2] + R * Math.cos(a)],
    );
  }
  return pts;
}

export const WAND_RINGS = 18;
export const WAND_SEGS = 72;

function wand(): Frame {
  const b = new Builder();
  polarDisc(b, 0, [0, 0, 0], WAND_R, WAND_RINGS, WAND_SEGS, 'z');
  const mesh = b.mesh(1);
  return {
    id: 'wand',
    mesh,
    parts: partsOf(mesh),
    wires: [{ pts: circle([0, 0, 0], WAND_R, 96, 'z'), closed: true }],
    hang: [0, WAND_R, 0],
    low: -WAND_R,
    high: WAND_R,
    relax: null,
  };
}

export const CAT_NX = 40;
export const CAT_NS = 72;
export const DISC_RINGS = 14;

/**
 * Two rings on the x axis. The mesh holds the catenoid (film 0) and the two discs it pinches into (films 1
 * and 2); the app shows one or the other.
 */
function rings(): Frame {
  const b = new Builder();
  // Catenoid grid, positions filled in by shapeCatenoid.
  const idx: number[][] = [];
  for (let i = 0; i <= CAT_NX; i++) {
    const row: number[] = [];
    for (let j = 0; j < CAT_NS; j++) {
      const a = (2 * Math.PI * j) / CAT_NS;
      // Unique placeholder positions, so the welder keeps every vertex apart.
      row.push(b.vertex([(i / CAT_NX) * 0.05, Math.sin(a) * 0.03, Math.cos(a) * 0.03], i === 0 || i === CAT_NX));
    }
    idx.push(row);
  }
  for (let i = 0; i < CAT_NX; i++)
    for (let j = 0; j < CAT_NS; j++) {
      const j2 = (j + 1) % CAT_NS;
      b.tri(0, idx[i][j], idx[i + 1][j], idx[i + 1][j2]);
      b.tri(0, idx[i][j], idx[i + 1][j2], idx[i][j2]);
    }
  polarDisc(b, 1, [-0.2, 0, 0], RING_R, DISC_RINGS, CAT_NS, 'x');
  polarDisc(b, 2, [0.2, 0, 0], RING_R, DISC_RINGS, CAT_NS, 'x');
  const mesh = b.mesh(3);
  return {
    id: 'rings',
    mesh,
    parts: partsOf(mesh),
    wires: [],
    hang: [0, RING_R, 0],
    low: -RING_R,
    high: RING_R,
    relax: null,
  };
}

function tetra(): Frame {
  const s = TETRA_EDGE;
  const h = s * Math.sqrt(2 / 3);
  const r = s / Math.sqrt(3);
  // One face level at the bottom, a corner up; the centroid at the origin.
  const yb = -h / 4;
  const V: Vec3[] = [
    [0, yb + h, 0],
    [r, yb, 0],
    [-r / 2, yb, (r * Math.sqrt(3)) / 2],
    [-r / 2, yb, (-r * Math.sqrt(3)) / 2],
  ].map(([x, y, z]) => {
    // Turn a quarter so a face looks at the default camera.
    const c = Math.cos(Math.PI / 6);
    const sn = Math.sin(Math.PI / 6);
    return [x * c - z * sn, y, x * sn + z * c] as Vec3;
  });
  const O: Vec3 = [0, 0.004, 0.003];
  const edges: [Vec3, Vec3][] = [];
  for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) edges.push([V[i], V[j]]);
  const wire = onEdges(edges);
  const b = new Builder();
  edges.forEach(([a, c], f) => triPatch(b, f, a, c, O, 14, wire));
  const mesh = b.mesh(6);
  return {
    id: 'tetra',
    mesh,
    parts: partsOf(mesh),
    wires: edges.map(([a, c]) => ({ pts: [a, c], closed: false })),
    hang: V[0],
    low: yb,
    high: yb + h,
    relax: new Relaxer(mesh),
  };
}

function cube(): Frame {
  const a = CUBE_HALF;
  const s = a * 0.32;
  const C = (x: number, y: number, z: number): Vec3 => [x * a, y * a, z * a];
  const S = (x: number, y: number): Vec3 => [x * s, y * s, 0];
  const edges: [Vec3, Vec3][] = [];
  for (const z of [-1, 1]) {
    edges.push([C(-1, -1, z), C(1, -1, z)], [C(1, -1, z), C(1, 1, z)], [C(1, 1, z), C(-1, 1, z)]);
    edges.push([C(-1, 1, z), C(-1, -1, z)]);
  }
  for (const [x, y] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ])
    edges.push([C(x, y, -1), C(x, y, 1)]);
  const wire = onEdges(edges);
  const b = new Builder();
  const n = 9;
  let f = 0;
  // The central square, parallel to the front and back faces.
  quadPatch(b, f++, S(-1, -1), S(1, -1), S(1, 1), S(-1, 1), n, wire);
  // Each square edge to the matching edge of the front face and of the back face.
  const sq: [number, number][] = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];
  for (const z of [-1, 1])
    for (let k = 0; k < 4; k++) {
      const [x0, y0] = sq[k];
      const [x1, y1] = sq[(k + 1) % 4];
      quadPatch(b, f++, C(x0, y0, z), C(x1, y1, z), S(x1, y1), S(x0, y0), n, wire);
    }
  // Each depth edge to the square corner in front of it.
  for (const [x, y] of sq) triPatch(b, f++, C(x, y, -1), C(x, y, 1), S(x, y), n, wire);
  const mesh = b.mesh(f);
  // A bridle from the rod to the middles of two top edges.
  const apex: Vec3 = [0, a * 1.55, 0];
  return {
    id: 'cube',
    mesh,
    parts: partsOf(mesh),
    wires: [
      ...edges.map(([p, q]) => ({ pts: [p, q], closed: false })),
      { pts: [C(-1, 1, 0), apex], closed: false },
      { pts: [C(1, 1, 0), apex], closed: false },
    ],
    hang: apex,
    low: -a,
    high: a,
    relax: new Relaxer(mesh),
  };
}

/** The Möbius loop: a wire that goes round twice with a half twist, spanning one one-sided film. */
function mobius(): Frame {
  const nu = 96;
  const nv = 8;
  const P = (u: number, v: number): Vec3 => {
    const r = MOB_R + v * Math.cos(u / 2);
    return [r * Math.cos(u), r * Math.sin(u), v * Math.sin(u / 2)];
  };
  const b = new Builder();
  const idx: number[][] = [];
  for (let i = 0; i < nu; i++) {
    const row: number[] = [];
    for (let j = 0; j <= nv; j++) {
      const v = -MOB_W + (2 * MOB_W * j) / nv;
      row.push(b.vertex(P((2 * Math.PI * i) / nu, v), j === 0 || j === nv));
    }
    idx.push(row);
  }
  for (let i = 0; i < nu; i++) {
    const last = i === nu - 1;
    for (let j = 0; j < nv; j++) {
      // Crossing u = 2π the strip comes back flipped: v becomes −v.
      const a = idx[i][j];
      const c = idx[i][j + 1];
      const bb = last ? idx[0][nv - j] : idx[i + 1][j];
      const d = last ? idx[0][nv - j - 1] : idx[i + 1][j + 1];
      b.tri(0, a, bb, d);
      b.tri(0, a, d, c);
    }
  }
  const mesh = b.mesh(1);
  const wire: Vec3[] = [];
  for (let i = 0; i < 2 * 160; i++) wire.push(P((4 * Math.PI * i) / 320, MOB_W));
  return {
    id: 'mobius',
    mesh,
    parts: partsOf(mesh),
    wires: [{ pts: wire, closed: true }],
    hang: P(Math.PI / 2, MOB_W),
    low: -MOB_R - MOB_W,
    high: MOB_R + MOB_W,
    relax: new Relaxer(mesh),
  };
}

export function makeFrame(id: FrameId): Frame {
  if (id === 'wand') return wand();
  if (id === 'rings') return rings();
  if (id === 'tetra') return tetra();
  if (id === 'cube') return cube();
  return mobius();
}

// ---------------------------------------------------------------------------
// Exact shapes.

/**
 * Shape the wand's film as a spherical cap of height H (metres) along the direction `dir` (+1 or −1 on z).
 * H = 0 is flat; past the ring's radius the cap is more than a hemisphere.
 */
export function shapeCap(frame: Frame, H: number, dir: number): { volume: number; center: number; radius: number } {
  const P = frame.mesh.pos;
  const R = WAND_R;
  const Hs = Math.max(1e-6, H);
  const rho = (R * R + Hs * Hs) / (2 * Hs);
  const zc = Hs - rho;
  const thMax = Math.atan2(R, -zc);
  for (let i = 0; i < P.length; i += 3) {
    const rx = frame.mesh.rest[i];
    const ry = frame.mesh.rest[i + 1];
    const s = Math.hypot(rx, ry) / R;
    const phi = Math.atan2(ry, rx);
    if (H < 1e-6) {
      P[i] = rx;
      P[i + 1] = ry;
      P[i + 2] = 0;
      continue;
    }
    const th = Math.min(1, s) * thMax;
    const r = rho * Math.sin(th);
    P[i] = r * Math.cos(phi);
    P[i + 1] = r * Math.sin(phi);
    P[i + 2] = dir * (zc + rho * Math.cos(th));
  }
  const volume = (Math.PI * Hs * Hs * (3 * rho - Hs)) / 3;
  return { volume: H < 1e-6 ? 0 : volume, center: dir * zc, radius: rho };
}

/** Largest ring gap a catenoid can span, as a multiple of the ring radius. */
export const CAT_LIMIT = 1.3255;

/** The catenoid's waist parameter a for rings of radius R a gap g apart, on the stable branch; null past the limit. */
export function catenoidA(R: number, g: number): number | null {
  // Solve R = a cosh(g / 2a) for the larger root. f(a) = a cosh(g/2a) − R is decreasing in a near the root.
  const half = g / 2;
  // The turning point of a cosh(half/a) in a is at half/a = 1.19968 (coth x = x).
  const aMin = half / 1.19967864;
  if (aMin * Math.cosh(1.19967864) > R) return null;
  let lo = aMin;
  let hi = R;
  for (let i = 0; i < 60; i++) {
    const mid = 0.5 * (lo + hi);
    if (mid * Math.cosh(half / mid) > R) hi = mid;
    else lo = mid;
  }
  return 0.5 * (lo + hi);
}

/**
 * Place the catenoid between rings at x = ±g/2. `pinch` from 0 to 1 squeezes the waist shut (the snap
 * itself, which happens faster than the eye can follow).
 */
export function shapeCatenoid(frame: Frame, g: number, a: number, pinch: number): void {
  const P = frame.mesh.pos;
  for (let i = 0; i <= CAT_NX; i++) {
    const u = i / CAT_NX;
    const x = -g / 2 + g * u;
    let r = a * Math.cosh(x / a);
    if (pinch > 0) {
      const w = 1 - Math.pow(Math.abs(2 * u - 1), 1.5);
      r = r * (1 - pinch * w * 0.98);
    }
    for (let j = 0; j < CAT_NS; j++) {
      const ang = (2 * Math.PI * j) / CAT_NS;
      const o = (i * CAT_NS + j) * 3;
      P[o] = x;
      P[o + 1] = r * Math.sin(ang);
      P[o + 2] = r * Math.cos(ang);
    }
  }
}

/** Move the two pinched-off discs to the rings at x = ±g/2, bowed by `bow` metres (they spring flat). */
export function shapeDiscs(frame: Frame, g: number, bow: number): void {
  const P = frame.mesh.pos;
  const R = frame.mesh.rest;
  const start = (CAT_NX + 1) * CAT_NS;
  for (let i = start; i < P.length / 3; i++) {
    const o = i * 3;
    const side = R[o] < 0 ? -1 : 1;
    const rr = Math.hypot(R[o + 1], R[o + 2]) / RING_R;
    P[o] = side * (g / 2) - side * bow * (1 - rr * rr);
    P[o + 1] = R[o + 1];
    P[o + 2] = R[o + 2];
  }
}

/** The rings' wires for a gap g. */
export function ringWires(g: number): { pts: Vec3[]; closed: boolean }[] {
  return [
    { pts: circle([-g / 2, 0, 0], RING_R, 96, 'x'), closed: true },
    { pts: circle([g / 2, 0, 0], RING_R, 96, 'x'), closed: true },
  ];
}

/**
 * The Plateau borders of a relaxed mesh as polylines: chains of edges shared by three or more triangles.
 * Returns segments as pairs of vertex indices.
 */
export function borderSegments(mesh: Mesh): Uint32Array {
  const count = new Map<string, [number, number, number]>();
  const T = mesh.tris;
  for (let t = 0; t < T.length; t += 3)
    for (let k = 0; k < 3; k++) {
      const a = T[t + k];
      const b = T[t + ((k + 1) % 3)];
      const key = a < b ? `${a}_${b}` : `${b}_${a}`;
      const c = count.get(key);
      if (c) c[2]++;
      else count.set(key, [a, b, 1]);
    }
  const out: number[] = [];
  for (const [a, b, c] of count.values()) if (c >= 3) out.push(a, b);
  return Uint32Array.from(out);
}
