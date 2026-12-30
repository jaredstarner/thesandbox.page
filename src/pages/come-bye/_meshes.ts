// Procedural meshes for /come-bye/: everything on the hill is built here from ellipsoids, boxes, and tubes.
// Vertex layout: position (3), normal (3), colour (3), material (1), part (1). Parts are posed by the
// renderer: a vertex's part picks the matrix that moves it, so legs swing and heads go down to graze.

import { fbm, noise2, rng } from './_math';
import {
  DRIVE_1,
  DRIVE_2,
  FETCH_GATE,
  FIELD,
  POST,
  RING,
  SETOUT,
  gateHurdles,
  ground,
  penBox,
  type Segment,
} from './_world';

export const STRIDE = 11;

export const MAT = { plain: 0, stone: 1, wool: 2, wood: 3, fur: 4, cloth: 5, leaf: 6, skin: 7 } as const;

export type RGB = [number, number, number];

export class Builder {
  data: number[] = [];

  get count(): number {
    return this.data.length / STRIDE;
  }

  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, c: RGB, mat: number, part: number): void {
    this.data.push(x, y, z, nx, ny, nz, c[0], c[1], c[2], mat, part);
  }

  tri(
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    col: RGB,
    mat: number,
    part: number,
  ): void {
    const ux = b[0] - a[0],
      uy = b[1] - a[1],
      uz = b[2] - a[2];
    const vx = c[0] - a[0],
      vy = c[1] - a[1],
      vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    this.vert(a[0], a[1], a[2], nx, ny, nz, col, mat, part);
    this.vert(b[0], b[1], b[2], nx, ny, nz, col, mat, part);
    this.vert(c[0], c[1], c[2], nx, ny, nz, col, mat, part);
  }

  /**
   * Ellipsoid with smooth normals. `colour` may be a function of the unit-sphere direction for patches.
   * `rot` turns it about z (yaw) then y (pitch) before placing.
   */
  ellipsoid(
    cx: number,
    cy: number,
    cz: number,
    rx: number,
    ry: number,
    rz: number,
    colour: RGB | ((ux: number, uy: number, uz: number) => RGB),
    mat: number,
    part: number,
    seg = 10,
    rings = 8,
    pitch = 0,
    yaw = 0,
  ): void {
    const cp = Math.cos(pitch),
      sp = Math.sin(pitch);
    const cyw = Math.cos(yaw),
      syw = Math.sin(yaw);
    const pt = (i: number, j: number) => {
      const th = (j / rings) * Math.PI;
      const ph = (i / seg) * Math.PI * 2;
      const ux = Math.sin(th) * Math.cos(ph);
      const uy = Math.sin(th) * Math.sin(ph);
      const uz = Math.cos(th);
      let x = ux * rx;
      let y = uy * ry;
      let z = uz * rz;
      let nx = ux / rx;
      let ny = uy / ry;
      let nz = uz / rz;
      // pitch about y
      let t = x * cp + z * sp;
      z = -x * sp + z * cp;
      x = t;
      t = nx * cp + nz * sp;
      nz = -nx * sp + nz * cp;
      nx = t;
      // yaw about z
      t = x * cyw - y * syw;
      y = x * syw + y * cyw;
      x = t;
      t = nx * cyw - ny * syw;
      ny = nx * syw + ny * cyw;
      nx = t;
      const nl = Math.hypot(nx, ny, nz) || 1;
      const col = typeof colour === 'function' ? colour(ux, uy, uz) : colour;
      return { p: [cx + x, cy + y, cz + z] as [number, number, number], n: [nx / nl, ny / nl, nz / nl], col };
    };
    for (let j = 0; j < rings; j++) {
      for (let i = 0; i < seg; i++) {
        const a = pt(i, j);
        const b = pt(i + 1, j);
        const c = pt(i + 1, j + 1);
        const d = pt(i, j + 1);
        for (const v of [a, d, c, a, c, b]) {
          this.vert(v.p[0], v.p[1], v.p[2], v.n[0], v.n[1], v.n[2], v.col, mat, part);
        }
      }
    }
  }

  /** Box from its centre, half sizes, and a yaw. Optionally a pitch about its local y. */
  box(
    cx: number,
    cy: number,
    cz: number,
    hx: number,
    hy: number,
    hz: number,
    col: RGB,
    mat: number,
    part = 0,
    yaw = 0,
    pitch = 0,
  ): void {
    const cyw = Math.cos(yaw),
      syw = Math.sin(yaw);
    const cp = Math.cos(pitch),
      sp = Math.sin(pitch);
    const tf = (x: number, y: number, z: number): [number, number, number] => {
      const x1 = x * cp + z * sp;
      const z1 = -x * sp + z * cp;
      return [cx + x1 * cyw - y * syw, cy + x1 * syw + y * cyw, cz + z1];
    };
    const v = [
      tf(-hx, -hy, -hz),
      tf(hx, -hy, -hz),
      tf(hx, hy, -hz),
      tf(-hx, hy, -hz),
      tf(-hx, -hy, hz),
      tf(hx, -hy, hz),
      tf(hx, hy, hz),
      tf(-hx, hy, hz),
    ];
    const faces = [
      [0, 1, 2, 3],
      [4, 7, 6, 5],
      [0, 4, 5, 1],
      [1, 5, 6, 2],
      [2, 6, 7, 3],
      [3, 7, 4, 0],
    ];
    for (const f of faces) {
      this.tri(v[f[0]], v[f[2]], v[f[1]], col, mat, part);
      this.tri(v[f[0]], v[f[3]], v[f[2]], col, mat, part);
    }
  }

  /** A tapered tube between two points. */
  tube(
    a: [number, number, number],
    b: [number, number, number],
    ra: number,
    rb: number,
    col: RGB | ((t: number) => RGB),
    mat: number,
    part: number,
    seg = 7,
  ): void {
    const dx = b[0] - a[0],
      dy = b[1] - a[1],
      dz = b[2] - a[2];
    const l = Math.hypot(dx, dy, dz) || 1;
    const ax = dx / l,
      ay = dy / l,
      az = dz / l;
    // Any perpendicular basis.
    let px = -ay,
      py = ax,
      pz = 0;
    if (Math.abs(az) > 0.9) {
      px = 1;
      py = 0;
      pz = 0;
    }
    let pl = Math.hypot(px, py, pz);
    px /= pl;
    py /= pl;
    pz /= pl;
    let qx = ay * pz - az * py;
    let qy = az * px - ax * pz;
    let qz = ax * py - ay * px;
    pl = Math.hypot(qx, qy, qz);
    qx /= pl;
    qy /= pl;
    qz /= pl;
    const ring = (t: number, r: number, i: number) => {
      const ph = (i / seg) * Math.PI * 2;
      const c = Math.cos(ph),
        s = Math.sin(ph);
      const nx = px * c + qx * s,
        ny = py * c + qy * s,
        nz = pz * c + qz * s;
      return {
        p: [a[0] + dx * t + nx * r, a[1] + dy * t + ny * r, a[2] + dz * t + nz * r] as [number, number, number],
        n: [nx, ny, nz],
      };
    };
    const ca = typeof col === 'function' ? col(0) : col;
    const cb = typeof col === 'function' ? col(1) : col;
    for (let i = 0; i < seg; i++) {
      const v0 = ring(0, ra, i),
        v1 = ring(0, ra, i + 1),
        v2 = ring(1, rb, i + 1),
        v3 = ring(1, rb, i);
      // Wound so the outside faces out.
      const quad: [typeof v0, RGB][] = [
        [v0, ca],
        [v2, cb],
        [v3, cb],
        [v0, ca],
        [v1, ca],
        [v2, cb],
      ];
      for (const [v, c] of quad) this.vert(v.p[0], v.p[1], v.p[2], v.n[0], v.n[1], v.n[2], c, mat, part);
    }
  }

  build(): Float32Array {
    return new Float32Array(this.data);
  }
}

// ---------------------------------------------------------------- animals

/** Sheep parts: 0 body, 1 head, 2-5 legs (FL, FR, BL, BR), 6 tail. */
export const SHEEP_PIVOTS = {
  neck: [0.4, 0, 0.7] as const,
  legs: [
    [0.27, 0.13, 0.46],
    [0.27, -0.13, 0.46],
    [-0.27, 0.13, 0.46],
    [-0.27, -0.13, 0.46],
  ] as const,
  tail: [-0.5, 0, 0.66] as const,
};

export function sheepMesh(): Float32Array {
  const b = new Builder();
  const fleece = (ux: number, uy: number, uz: number): RGB => {
    const n = noise2(ux * 5 + 11, uy * 5 + uz * 3);
    const k = 0.92 + n * 0.1 - (uz < -0.4 ? 0.1 : 0);
    return [0.86 * k, 0.83 * k, 0.74 * k];
  };
  // Body: the fleece, a little fuller at the back.
  b.ellipsoid(0, 0, 0.64, 0.5, 0.27, 0.27, fleece, MAT.wool, 0, 14, 10);
  b.ellipsoid(-0.18, 0, 0.66, 0.34, 0.29, 0.27, fleece, MAT.wool, 0, 12, 8);
  b.ellipsoid(0.3, 0, 0.67, 0.22, 0.22, 0.22, fleece, MAT.wool, 0, 10, 8);
  // Head on the neck pivot: a speckled face, dark round the eyes and nose.
  const face = (ux: number, uy: number, uz: number): RGB => {
    const speck = noise2(ux * 6 + 3, uy * 6 + uz * 6) > 0.62;
    const nose = ux > 0.75;
    const eye = Math.abs(uy) > 0.55 && ux > 0.1 && uz > 0.1;
    if (nose || eye || speck) return [0.12, 0.11, 0.1];
    return [0.9, 0.88, 0.82];
  };
  b.ellipsoid(0.1, 0, 0.02, 0.1, 0.11, 0.11, fleece, MAT.wool, 1, 8, 6);
  b.ellipsoid(0.22, 0, -0.04, 0.14, 0.075, 0.09, face, MAT.skin, 1, 10, 8, 0.45);
  b.ellipsoid(0.17, 0.085, 0.04, 0.065, 0.02, 0.025, [0.86, 0.84, 0.78], MAT.skin, 1, 6, 4, 0, 0.9);
  b.ellipsoid(0.17, -0.085, 0.04, 0.065, 0.02, 0.025, [0.86, 0.84, 0.78], MAT.skin, 1, 6, 4, 0, -0.9);
  // Legs from their hips, black below the knee.
  for (let i = 0; i < 4; i++) {
    b.tube(
      [0, 0, 0.02],
      [0, 0, -0.45],
      0.045,
      0.03,
      (t) => (t < 0.35 ? [0.8, 0.77, 0.7] : [0.13, 0.12, 0.11]),
      MAT.skin,
      2 + i,
      6,
    );
  }
  b.ellipsoid(-0.04, 0, -0.05, 0.06, 0.05, 0.09, [0.85, 0.82, 0.73], MAT.wool, 6, 6, 4);
  return b.build();
}

/** Dog parts: 0 body, 1 head, 2-5 legs (FL, FR, BL, BR), 6 tail. */
export const DOG_PIVOTS = {
  neck: [0.33, 0, 0.53] as const,
  legs: [
    [0.25, 0.075, 0.4],
    [0.25, -0.075, 0.4],
    [-0.24, 0.075, 0.42],
    [-0.24, -0.075, 0.42],
  ] as const,
  tail: [-0.34, 0, 0.47] as const,
};

const BLACK: RGB = [0.06, 0.06, 0.07];
const WHITE: RGB = [0.9, 0.89, 0.85];

export function dogMesh(): Float32Array {
  const b = new Builder();
  // Body: black, with the white ruff of a Border Collie round the neck and down the chest.
  const coat = (ux: number, uy: number, uz: number): RGB =>
    ux > 0.62 && uz < 0.6 - Math.abs(uy) * 0.3 ? WHITE : BLACK;
  b.ellipsoid(0, 0, 0.45, 0.37, 0.13, 0.15, coat, MAT.fur, 0, 12, 8);
  b.ellipsoid(
    0.24,
    0,
    0.47,
    0.16,
    0.135,
    0.17,
    (ux, uy, uz) => (ux > -0.1 && uz < 0.75 ? WHITE : BLACK),
    MAT.fur,
    0,
    10,
    8,
  );
  b.ellipsoid(-0.22, 0, 0.47, 0.18, 0.13, 0.14, BLACK, MAT.fur, 0, 10, 6);
  // Head on the neck pivot: a white blaze down the face and a white muzzle.
  const head = (ux: number, uy: number, uz: number): RGB =>
    Math.abs(uy) < 0.28 && uz > -0.2 && ux > -0.3 ? WHITE : BLACK;
  b.ellipsoid(0.07, 0, 0.06, 0.11, 0.085, 0.085, head, MAT.fur, 1, 10, 8);
  b.ellipsoid(0.18, 0, 0.02, 0.09, 0.042, 0.045, (ux) => (ux > 0.7 ? BLACK : WHITE), MAT.fur, 1, 8, 6, 0.15);
  b.tube([0.04, 0.05, 0.12], [0.02, 0.07, 0.2], 0.035, 0.008, BLACK, MAT.fur, 1, 5);
  b.tube([0.04, -0.05, 0.12], [0.02, -0.07, 0.2], 0.035, 0.008, BLACK, MAT.fur, 1, 5);
  // Legs: black above, white socks.
  for (let i = 0; i < 4; i++) {
    b.tube([0, 0, 0.03], [0, 0, -0.4], 0.04, 0.026, (t) => (t < 0.5 ? BLACK : WHITE), MAT.fur, 2 + i, 6);
  }
  // Tail: a low sweep with a white tip.
  b.tube([0, 0, 0], [-0.17, 0, -0.12], 0.045, 0.04, BLACK, MAT.fur, 6, 6);
  b.tube([-0.17, 0, -0.12], [-0.27, 0, -0.27], 0.04, 0.035, BLACK, MAT.fur, 6, 6);
  b.tube([-0.27, 0, -0.27], [-0.3, 0, -0.38], 0.035, 0.01, WHITE, MAT.fur, 6, 6);
  return b.build();
}

/** Handler parts: 0 body, 1 left leg, 2 right leg, 3 crook arm. */
export const HANDLER_PIVOTS = {
  legs: [
    [0, 0.1, 0.86],
    [0, -0.1, 0.86],
  ] as const,
  arm: [0, -0.24, 1.38] as const,
};

export function handlerMesh(): Float32Array {
  const b = new Builder();
  const coat: RGB = [0.27, 0.26, 0.17];
  const cord: RGB = [0.33, 0.29, 0.22];
  const tweed: RGB = [0.38, 0.33, 0.25];
  const skin: RGB = [0.78, 0.6, 0.5];
  // A wax jacket, collar up.
  b.ellipsoid(0, 0, 1.22, 0.15, 0.24, 0.36, coat, MAT.cloth, 0, 12, 8);
  b.ellipsoid(0, 0, 1.48, 0.14, 0.25, 0.1, coat, MAT.cloth, 0, 10, 6);
  b.ellipsoid(0, 0.25, 1.24, 0.07, 0.07, 0.26, coat, MAT.cloth, 0, 8, 6);
  b.ellipsoid(0, 0, 1.6, 0.07, 0.07, 0.06, coat, MAT.cloth, 0, 8, 4);
  // Head and flat cap.
  b.ellipsoid(0.01, 0, 1.7, 0.1, 0.09, 0.115, skin, MAT.skin, 0, 10, 8);
  b.ellipsoid(0.02, 0, 1.79, 0.12, 0.11, 0.045, tweed, MAT.cloth, 0, 10, 6);
  b.ellipsoid(0.1, 0, 1.77, 0.08, 0.1, 0.015, tweed, MAT.cloth, 0, 8, 4);
  // Legs from the hips.
  for (let i = 0; i < 2; i++) {
    b.tube([0, 0, 0], [0, 0, -0.42], 0.085, 0.07, cord, MAT.cloth, 1 + i, 8);
    b.tube([0, 0, -0.42], [0, 0, -0.8], 0.07, 0.06, cord, MAT.cloth, 1 + i, 8);
    b.box(0.05, 0, -0.83, 0.13, 0.055, 0.04, [0.18, 0.14, 0.1], MAT.plain, 1 + i);
  }
  // Right arm with the crook.
  b.tube([0, 0, 0], [0.12, -0.04, -0.5], 0.06, 0.05, coat, MAT.cloth, 3, 7);
  b.ellipsoid(0.14, -0.05, -0.56, 0.05, 0.045, 0.06, skin, MAT.skin, 3, 6, 4);
  const hazel: RGB = [0.42, 0.3, 0.18];
  b.tube([0.15, -0.05, -1.36], [0.15, -0.05, 0.12], 0.016, 0.014, hazel, MAT.wood, 3, 5);
  // The horn handle, a crook bent over the top.
  const hc = [0.15, -0.05, 0.12];
  let prev: [number, number, number] = [hc[0], hc[1], hc[2]];
  for (let i = 1; i <= 8; i++) {
    const a = (i / 8) * Math.PI * 1.15;
    const p: [number, number, number] = [hc[0] + Math.sin(a) * 0.07, hc[1], hc[2] + (1 - Math.cos(a)) * 0.07];
    b.tube(prev, p, 0.016, 0.016, [0.78, 0.72, 0.6], MAT.wood, 3, 5);
    prev = p;
  }
  return b.build();
}

// ---------------------------------------------------------------- the course and the field

const WOOD_WHITE: RGB = [0.84, 0.82, 0.76];
const WOOD_PLAIN: RGB = [0.52, 0.42, 0.3];

/** A hurdle along a segment: two posts, four rails, and a brace. */
export function hurdle(b: Builder, s: Segment, col: RGB, part = 0): void {
  const dx = s.bx - s.ax;
  const dy = s.by - s.ay;
  const len = Math.hypot(dx, dy);
  const yaw = Math.atan2(dy, dx);
  const g0 = ground(s.ax, s.ay);
  const g1 = ground(s.bx, s.by);
  const mx = (s.ax + s.bx) / 2;
  const my = (s.ay + s.by) / 2;
  const gm = (g0 + g1) / 2;
  const tilt = Math.atan2(g0 - g1, len);
  b.box(s.ax, s.ay, g0 + 0.5, 0.045, 0.045, 0.58, col, MAT.wood, part, yaw);
  b.box(s.bx, s.by, g1 + 0.5, 0.045, 0.045, 0.58, col, MAT.wood, part, yaw);
  for (const h of [0.22, 0.46, 0.7, 0.94]) {
    b.box(mx, my, gm + h, len / 2, 0.016, 0.05, col, MAT.wood, part, yaw, tilt);
  }
  // The diagonal brace.
  const ba = Math.atan2(0.72, len * 0.9);
  b.box(mx, my, gm + 0.58, (len * 0.92) / 2 / Math.cos(ba), 0.02, 0.035, col, MAT.wood, part, yaw, tilt - ba);
}

/** Static scenery: walls, gates, post, ring, the set-out, trees. */
export function sceneryMesh(): Float32Array {
  const b = new Builder();
  const r = rng(77);
  // Dry-stone walls round the field, following the ground, with a field gate at the top left.
  const corners: [number, number][] = [
    [FIELD.x0 - 0.6, FIELD.y0 - 0.6],
    [FIELD.x0 - 0.6, FIELD.y1 + 0.6],
    [FIELD.x1 + 0.6, FIELD.y1 + 0.6],
    [FIELD.x1 + 0.6, FIELD.y0 - 0.6],
    [FIELD.x0 - 0.6, FIELD.y0 - 0.6],
  ];
  for (let k = 0; k < corners.length - 1; k++) {
    const [ax, ay] = corners[k];
    const [bx, by] = corners[k + 1];
    const len = Math.hypot(bx - ax, by - ay);
    const n = Math.ceil(len / 1.4);
    const yaw = Math.atan2(by - ay, bx - ax);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const x = ax + (bx - ax) * t + (fbm(i * 0.05 + k * 9, 1.3) - 0.5) * 1.2 * Math.abs(Math.sin(yaw));
      const y = ay + (by - ay) * t + (fbm(i * 0.05 + k * 9, 4.1) - 0.5) * 1.2 * Math.abs(Math.cos(yaw));
      // Gateway in the top wall, left of the set-out.
      if (k === 1 && x > -48 && x < -43) continue;
      const g = ground(x, y);
      const h = 0.62 + r() * 0.08;
      const shade = 0.86 + r() * 0.2;
      const lichen = r() < 0.3 ? 0.06 : 0;
      const col: RGB = [0.5 * shade + lichen * 0.3, 0.49 * shade + lichen * 0.5, 0.45 * shade];
      b.box(x, y, g + h - 0.1, (len / n) * 0.55, 0.36, h, col, MAT.stone, 0, yaw);
      // Coping stones set on edge along the top.
      for (let c = 0; c < 3; c++) {
        const ct = (c - 1) * (len / n) * 0.33;
        b.box(
          x + Math.cos(yaw) * ct,
          y + Math.sin(yaw) * ct,
          g + h * 2 - 0.02 + r() * 0.06,
          0.12,
          0.26,
          0.14 + r() * 0.04,
          [col[0] * 0.92, col[1] * 0.94, col[2] * 0.92],
          MAT.stone,
          0,
          yaw + (r() - 0.5) * 0.3,
        );
      }
    }
  }
  // The field gate, a galvanised five-bar, standing open against the wall.
  {
    const gx = -48,
      gy = FIELD.y1 + 0.6;
    const g = ground(gx, gy);
    const steel: RGB = [0.62, 0.64, 0.63];
    for (const h of [0.25, 0.5, 0.75, 1.0, 1.15])
      b.box(gx + 0.15, gy - 1.8, g + h, 0.025, 1.8, 0.025, steel, MAT.plain, 0);
    b.box(gx + 0.15, gy - 3.6, g + 0.6, 0.04, 0.04, 0.62, steel, MAT.plain, 0);
  }
  // Trial gates and the set-out pen.
  for (const gt of [FETCH_GATE, DRIVE_1, DRIVE_2]) for (const s of gateHurdles(gt)) hurdle(b, s, WOOD_WHITE);
  const pen = penBox();
  hurdle(b, { ax: pen.x0, ay: pen.y1, bx: pen.x1, by: pen.y1 }, WOOD_PLAIN);
  hurdle(b, { ax: pen.x1, ay: pen.y1, bx: pen.x1, by: pen.y0 }, WOOD_PLAIN);
  hurdle(b, { ax: pen.x1, ay: pen.y0, bx: pen.x0, by: pen.y0 }, WOOD_PLAIN);
  const so = SETOUT;
  const sx0 = so.x - so.w / 2,
    sx1 = so.x + so.w / 2,
    sy0 = so.y - so.d / 2,
    sy1 = so.y + so.d / 2;
  for (const s of [
    { ax: sx0, ay: sy0, bx: sx1, by: sy0 },
    { ax: sx1, ay: sy0, bx: sx1, by: sy1 },
    { ax: sx1, ay: sy1, bx: sx0, by: sy1 },
    { ax: sx0, ay: sy1, bx: sx0, by: sy0 },
  ]) {
    const n = Math.round(Math.hypot(s.bx - s.ax, s.by - s.ay) / 2.4);
    for (let i = 0; i < n; i++) {
      const t0 = i / n,
        t1 = (i + 1) / n;
      hurdle(
        b,
        {
          ax: s.ax + (s.bx - s.ax) * t0,
          ay: s.ay + (s.by - s.ay) * t0,
          bx: s.ax + (s.bx - s.ax) * t1,
          by: s.ay + (s.by - s.ay) * t1,
        },
        WOOD_PLAIN,
      );
    }
  }
  // The handler's post: a stake with a white top.
  {
    const g = ground(POST.x, POST.y);
    b.box(POST.x, POST.y, g + 0.55, 0.035, 0.035, 0.6, [0.45, 0.35, 0.25], MAT.wood, 0);
    b.box(POST.x, POST.y, g + 1.12, 0.04, 0.04, 0.06, [0.92, 0.9, 0.85], MAT.plain, 0);
  }
  // The shedding ring, marked out in little heaps of sawdust.
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    const x = RING.x + Math.cos(a) * RING.r;
    const y = RING.y + Math.sin(a) * RING.r;
    b.ellipsoid(x, y, ground(x, y) + 0.01, 0.28, 0.28, 0.07, [0.86, 0.76, 0.55], MAT.plain, 0, 8, 3);
  }
  // Trees along the side walls: hawthorn and ash, and a pair of sycamores by the gateway.
  const trees: [number, number, number][] = [
    [FIELD.x0 - 3, 30, 1.0],
    [FIELD.x0 - 4, 96, 1.2],
    [FIELD.x0 - 3, 150, 0.8],
    [FIELD.x0 - 5, 205, 1.1],
    [FIELD.x1 + 3, 14, 0.9],
    [FIELD.x1 + 4, 72, 1.25],
    [FIELD.x1 + 3, 128, 0.85],
    [FIELD.x1 + 5, 190, 1.0],
    [-52, FIELD.y1 + 5, 1.5],
    [-38, FIELD.y1 + 7, 1.3],
    [-118, FIELD.y0 - 6, 1.1],
    [96, FIELD.y0 - 5, 1.2],
    [150, 240, 1.4],
    [-160, 236, 1.3],
  ];
  for (const [tx, ty, s] of trees) tree(b, tx, ty, s, r);
  return b.build();
}

function tree(b: Builder, x: number, y: number, s: number, r: () => number): void {
  const g = ground(x, y);
  const h = 6 * s;
  b.tube([x, y, g - 0.3], [x + 0.3 * s, y, g + h * 0.55], 0.28 * s, 0.16 * s, [0.3, 0.26, 0.21], MAT.wood, 0, 7);
  const leaf = (k: number): RGB => [0.2 + k * 0.06, 0.27 + k * 0.07, 0.12 + k * 0.03];
  for (let i = 0; i < 9; i++) {
    const a = r() * Math.PI * 2;
    const rr = (0.6 + r() * 1.6) * s;
    const cz = g + h * (0.55 + r() * 0.4);
    const k = r();
    b.ellipsoid(
      x + 0.3 * s + Math.cos(a) * rr,
      y + Math.sin(a) * rr,
      cz,
      (1.5 + r()) * s,
      (1.5 + r()) * s,
      (1.2 + r() * 0.6) * s,
      (ux, uy, uz) => {
        const n = noise2(ux * 3 + i, uy * 3 + uz * 2);
        const top = uz * 0.5 + 0.5;
        const c = leaf(k * 0.6 + n * 0.5);
        const t = 0.75 + top * 0.35;
        return [c[0] * t, c[1] * t, c[2] * t];
      },
      MAT.leaf,
      0,
      9,
      6,
    );
  }
}

/** The pen gate: one hurdle in its own frame, hinged at its first end, posed by the renderer. */
export function penGateMesh(): Float32Array {
  const b = new Builder();
  const pen = penBox();
  const len = pen.y1 - pen.y0;
  // Built along +x from the hinge at the origin, ground level 0.
  b.box(0, 0, 0.5, 0.045, 0.045, 0.58, WOOD_PLAIN, MAT.wood, 0);
  b.box(len, 0, 0.5, 0.045, 0.045, 0.58, WOOD_PLAIN, MAT.wood, 0);
  for (const h of [0.22, 0.46, 0.7, 0.94]) b.box(len / 2, 0, h, len / 2, 0.016, 0.05, WOOD_PLAIN, MAT.wood, 0);
  const ba = Math.atan2(0.72, len * 0.9);
  b.box(len / 2, 0, 0.58, (len * 0.92) / 2 / Math.cos(ba), 0.02, 0.035, WOOD_PLAIN, MAT.wood, 0, 0, -ba);
  return b.build();
}

/** A soft round shadow, a unit disc in the xy plane with alpha in the colour's red channel. */
export function discMesh(): Float32Array {
  const b = new Builder();
  const n = 20;
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2;
    const a1 = ((i + 1) / n) * Math.PI * 2;
    b.vert(0, 0, 0, 0, 0, 1, [1, 0, 0], 0, 0);
    b.vert(Math.cos(a0), Math.sin(a0), 0, 0, 0, 1, [0, 0, 0], 0, 0);
    b.vert(Math.cos(a1), Math.sin(a1), 0, 0, 0, 1, [0, 0, 0], 0, 0);
  }
  return b.build();
}
