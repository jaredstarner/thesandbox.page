// The shell's form, after David Raup's coiling model (1966): one closed
// generating curve, the shape of the aperture, swept around an axis while it
// grows by the same factor every turn and slides down the axis in proportion.
// Every point of the shell is the aperture as it once was, so the whole form
// follows from four numbers and the aperture's outline.

export interface ShellParams {
  /** Whorl expansion: how much bigger the aperture gets in one turn (Raup's W). */
  W: number;
  /** Translation down the axis per unit of distance from it (Raup's T). */
  T: number;
  /** Inner edge over outer edge of the aperture, measured from the axis (Raup's D). */
  D: number;
  /** Aperture height over width. */
  elong: number;
  /** Aperture tilt, in radians, from the axis. */
  tilt: number;
  /** Superellipse exponent of the outline: 2 is an ellipse, higher is squarer. */
  square: number;
  /** Whorls from the protoconch to the lip. */
  whorls: number;
  /** Axial ribs per whorl and their height (0 for none). */
  ribs: number;
  ribHeight: number;
  /** Spiral cords around the whorl and their height. */
  cords: number;
  cordHeight: number;
  /** Shell height of the adult, in millimetres. */
  size: number;
  /** How the specimen is set down: the coiling axis's tilt from upright, in radians. */
  pose: number;
}

export interface ShellMesh {
  /** Vertex grid: `rows + 1` growth lines by `cols + 1` points around each. */
  rows: number;
  cols: number;
  position: Float32Array;
  normal: Float32Array;
  /** u: around the aperture (0 to 1), v: growth (0 at the apex, 1 at the lip). */
  uv: Float32Array;
  /** The aperture's size where each vertex was laid, in millimetres: for surface detail. */
  size: Float32Array;
  index: Uint32Array;
  /** Bounds of the shell grown up to each row: minX, minY, minZ, maxX, maxY, maxZ. */
  bounds: Float32Array;
  /** Pigment lines the lip lays down over the whole life, for a square pattern grain. */
  patternRows: number;
  /** Scale of each row relative to the lip, for timing growth evenly. */
  rowScale: Float32Array;
  /** The adult's height in millimetres, after scaling. */
  height: number;
}

const TAU = Math.PI * 2;

/** The aperture outline at angle phi, before ornament: [radial, axial]. */
function outline(p: ShellParams, phi: number, out: number[]): void {
  const c = Math.cos(phi);
  const s = Math.sin(phi);
  const e = 2 / p.square;
  const x = Math.sign(c) * Math.pow(Math.abs(c), e);
  const y = Math.sign(s) * Math.pow(Math.abs(s), e) * p.elong;
  const ct = Math.cos(p.tilt);
  const st = Math.sin(p.tilt);
  out[0] = x * ct - y * st;
  out[1] = x * st + y * ct;
}

export function buildShell(p: ShellParams, cols = 160, patternCells = 256): ShellMesh {
  const k = Math.log(p.W) / TAU;
  const ribRows = p.ribs > 0 ? p.ribs * 10 : 0;
  const perWhorl = Math.min(220, Math.max(110, ribRows));
  const rows = Math.max(8, Math.round(p.whorls * perWhorl));
  const theta0 = -p.whorls * TAU;
  // The first whorl or so is the protoconch, the shell the larva made: round
  // and set on the axis. The adult's aperture takes over from it gradually.
  const tmp = [0, 0];
  const shapeAt = (whorl: number): ShellParams => {
    let t = (whorl - 0.25) / 1.4;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    t = t * t * (3 - 2 * t);
    return {
      ...p,
      elong: 1 + (p.elong - 1) * t,
      tilt: p.tilt * t,
      square: 2 + (p.square - 2) * t,
      D: p.D * t,
    };
  };
  // Where the aperture's centre sits for a given outline: the inner edge as
  // far off the axis as D says, and the whole slid down the axis by T.
  const centreOf = (q: ShellParams): [number, number, number] => {
    let rMin = Infinity;
    let rMax = -Infinity;
    for (let j = 0; j < 48; j++) {
      outline(q, (j / 48) * TAU, tmp);
      rMin = Math.min(rMin, tmp[0]);
      rMax = Math.max(rMax, tmp[0]);
    }
    const D = Math.min(0.9, Math.max(0, q.D));
    // inner = Rc + rMin, outer = Rc + rMax, inner / outer = D
    const Rc = (D * rMax - rMin) / (1 - D);
    return [Rc, -q.T * (Rc + rMax), rMax];
  };

  const nv = (rows + 1) * (cols + 1);
  const position = new Float32Array(nv * 3);
  const uv = new Float32Array(nv * 2);
  const rowScale = new Float32Array(rows + 1);
  const rowRc = new Float32Array(rows + 1);
  const rowYc = new Float32Array(rows + 1);
  for (let i = 0; i <= rows; i++) {
    const v = i / rows;
    const th = theta0 + v * (0 - theta0);
    const sc = Math.exp(k * th);
    rowScale[i] = sc;
    const q = shapeAt(v * p.whorls);
    const [Rc, Yc, rMax] = centreOf(q);
    rowRc[i] = Rc;
    rowYc[i] = Yc;
    const ribPhase = p.ribs > 0 ? Math.cos(th * p.ribs) : 0;
    // Few ribs are varices, sharp rest-stop ridges; many are low, rounded ribs.
    const sharp = p.ribs <= 4 ? 8 : 2;
    // The protoconch is smooth.
    const young = Math.min(1, Math.max(0, v * p.whorls - 1));
    const rib = p.ribs > 0 ? 1 + p.ribHeight * young * Math.pow(0.5 + 0.5 * ribPhase, sharp) : 1;
    const cordH = p.cordHeight * young;
    const ct = Math.cos(th);
    const st = Math.sin(th);
    for (let j = 0; j <= cols; j++) {
      const u = j / cols;
      const phi = u * TAU;
      outline(q, phi, tmp);
      const cord = p.cords > 0 ? 1 + cordH * Math.pow(0.5 + 0.5 * Math.cos(phi * p.cords), 3) : 1;
      // Ornament swells the outline outwards; damp it where the whorl presses
      // on the one before (the inner side), which ribs do not climb over.
      const outer = 0.5 + 0.5 * Math.max(-1, Math.min(1, tmp[0] / Math.max(1e-3, rMax)));
      const orn = 1 + (rib * cord - 1) * outer;
      const r = Rc + tmp[0] * orn;
      const y = Yc + tmp[1] * orn;
      const o = (i * (cols + 1) + j) * 3;
      position[o] = sc * r * ct;
      position[o + 1] = sc * y;
      position[o + 2] = sc * r * st;
      const qq = (i * (cols + 1) + j) * 2;
      uv[qq] = u;
      uv[qq + 1] = v;
    }
  }

  // Scale so the adult stands p.size millimetres tall, apex at the top.
  let minY = Infinity;
  let maxY = -Infinity;
  for (let o = 1; o < position.length; o += 3) {
    minY = Math.min(minY, position[o]);
    maxY = Math.max(maxY, position[o]);
  }
  const span = Math.max(1e-6, maxY - minY);
  // Planispiral shells are measured across, not up.
  let minX = Infinity;
  let maxX = -Infinity;
  for (let o = 0; o < position.length; o += 3) {
    minX = Math.min(minX, position[o]);
    maxX = Math.max(maxX, position[o]);
  }
  const big = Math.max(span, maxX - minX);
  const f = p.size / big;
  for (let o = 0; o < position.length; o++) position[o] *= f;
  const size = new Float32Array(nv);
  for (let i = 0; i <= rows; i++) size.fill(rowScale[i] * f, i * (cols + 1), (i + 1) * (cols + 1));

  const normal = new Float32Array(nv * 3);
  const at = (i: number, j: number) => (i * (cols + 1) + j) * 3;
  for (let i = 0; i <= rows; i++) {
    const i0 = Math.max(0, i - 1);
    const i1 = Math.min(rows, i + 1);
    for (let j = 0; j <= cols; j++) {
      const j0 = j === 0 ? cols - 1 : j - 1;
      const j1 = j === cols ? 1 : j + 1;
      const a0 = at(i0, j);
      const a1 = at(i1, j);
      const b0 = at(i, j0);
      const b1 = at(i, j1);
      const tx = position[a1] - position[a0];
      const ty = position[a1 + 1] - position[a0 + 1];
      const tz = position[a1 + 2] - position[a0 + 2];
      const ux = position[b1] - position[b0];
      const uy = position[b1 + 1] - position[b0 + 1];
      const uz = position[b1 + 2] - position[b0 + 2];
      let nx = ty * uz - tz * uy;
      let ny = tz * ux - tx * uz;
      let nz = tx * uy - ty * ux;
      // Point the normal away from the aperture's own centre: outwards.
      const th = theta0 + (i / rows) * (0 - theta0);
      const sc = Math.exp(k * th) * f;
      const cx = sc * rowRc[i] * Math.cos(th);
      const cy = sc * rowYc[i];
      const cz = sc * rowRc[i] * Math.sin(th);
      const o = at(i, j);
      const dx = position[o] - cx;
      const dy = position[o + 1] - cy;
      const dz = position[o + 2] - cz;
      if (nx * dx + ny * dy + nz * dz < 0) {
        nx = -nx;
        ny = -ny;
        nz = -nz;
      }
      const l = Math.hypot(nx, ny, nz) || 1;
      normal[o] = nx / l;
      normal[o + 1] = ny / l;
      normal[o + 2] = nz / l;
    }
  }

  const index = new Uint32Array(rows * cols * 6);
  let w = 0;
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      const a = i * (cols + 1) + j;
      const b = a + 1;
      const c = a + cols + 1;
      const d = c + 1;
      index[w++] = a;
      index[w++] = c;
      index[w++] = b;
      index[w++] = b;
      index[w++] = c;
      index[w++] = d;
    }
  }

  // Wind the triangles so the outside faces front.
  {
    const i = Math.floor(rows * 0.9);
    const a = at(i, cols >> 2) / 3;
    const b = a + 1;
    const c = a + cols + 1;
    const pa = a * 3;
    const ex = position[c * 3] - position[pa];
    const ey = position[c * 3 + 1] - position[pa + 1];
    const ez = position[c * 3 + 2] - position[pa + 2];
    const fx = position[b * 3] - position[pa];
    const fy = position[b * 3 + 1] - position[pa + 1];
    const fz = position[b * 3 + 2] - position[pa + 2];
    // Counter-clockwise a, c, b faces along (c - a) x (b - a).
    const gx = ey * fz - ez * fy;
    const gy = ez * fx - ex * fz;
    const gz = ex * fy - ey * fx;
    if (gx * normal[pa] + gy * normal[pa + 1] + gz * normal[pa + 2] < 0) {
      for (let t = 0; t < index.length; t += 3) {
        const x = index[t + 1];
        index[t + 1] = index[t + 2];
        index[t + 2] = x;
      }
    }
  }

  // Set the specimen down: tip the coiling axis by the pose about x.
  if (p.pose) {
    const c = Math.cos(p.pose);
    const sn = Math.sin(p.pose);
    for (const arr of [position, normal]) {
      for (let o = 0; o < arr.length; o += 3) {
        const y = arr[o + 1];
        const z = arr[o + 2];
        arr[o + 1] = y * c - z * sn;
        arr[o + 2] = y * sn + z * c;
      }
    }
  }

  const bounds = new Float32Array((rows + 1) * 6);
  const bb = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let i = 0; i <= rows; i++) {
    for (let j = 0; j <= cols; j++) {
      const o = at(i, j);
      for (let a = 0; a < 3; a++) {
        bb[a] = Math.min(bb[a], position[o + a]);
        bb[a + 3] = Math.max(bb[a + 3], position[o + a]);
      }
    }
    bounds.set(bb, i * 6);
  }

  // How many pigment lines the lip lays over the life so a pattern cell is
  // about as long as it is wide: path along the growth over the lip's girth.
  const last = rows;
  const prev = Math.max(0, rows - perWhorl);
  let girth = 0;
  for (let j = 0; j < cols; j++) {
    const a = at(last, j);
    const b = at(last, j + 1);
    girth += Math.hypot(
      position[b] - position[a],
      position[b + 1] - position[a + 1],
      position[b + 2] - position[a + 2],
    );
  }
  let path = 0;
  let jOut = 0;
  let best = -Infinity;
  for (let j = 0; j < cols; j++) {
    outline(p, (j / cols) * TAU, tmp);
    if (tmp[0] > best) {
      best = tmp[0];
      jOut = j;
    }
  }
  for (let i = prev; i < last; i++) {
    const a = at(i, jOut);
    const b = at(i + 1, jOut);
    path += Math.hypot(position[b] - position[a], position[b + 1] - position[a + 1], position[b + 2] - position[a + 2]);
  }
  // Path over the last whorl against the girth at its middle (about sqrt W smaller).
  const ratio = path / Math.max(1e-6, girth / Math.sqrt(p.W));
  const perWhorlPattern = Math.max(24, Math.min(1800, Math.round(patternCells * ratio)));
  const patternRows = Math.min(8192, Math.max(64, Math.round(perWhorlPattern * p.whorls)));

  return {
    rows,
    cols,
    position,
    normal,
    uv,
    size,
    index,
    bounds,
    patternRows,
    rowScale,
    height: (maxY - minY) * f,
  };
}
