// One night's lake: its shore, how thick the ice is everywhere on it, where the
// snow lies, and proof that there is a way across.

export const WORLD_X = 1200;
export const WORLD_Z = 750;
export const NX = 512;
export const NZ = 320;
const CELL_X = WORLD_X / NX;
const CELL_Z = WORLD_Z / NZ;

/** Channels of the field: thickness in cm, metres from shore (negative on land), snow 0..1, gas seep 0..1. */
export const THICK = 0;
export const SHORE = 1;
export const SNOW = 2;
export const SEEP = 3;

export interface Mark {
  x: number;
  z: number;
  /** Unit vector pointing out over the ice. */
  dx: number;
  dz: number;
}

export interface Tree {
  x: number;
  z: number;
  h: number;
  /** Cell in the tree atlas; 7 is a reed bed. */
  kind: number;
}

export interface Lake {
  seed: number;
  field: Float32Array;
  start: Mark;
  end: Mark;
  /** The safest way across, start to end. */
  route: { x: number; z: number }[];
  /** Metres along `route`. */
  length: number;
  /** Thinnest ice on the straight line to the lamp, cm. */
  straight: number;
  trees: Tree[];
  /** Places the water is open, for mist. */
  open: { x: number; z: number }[];
}

export function random(seed: number): () => number {
  let a = (seed * 2654435761) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, a: number, b: number) => Math.min(Math.max(v, a), b);
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

function makeNoise(seed: number) {
  const hash = (x: number, z: number) => {
    let n = Math.imul(x, 374761393) + Math.imul(z, 668265263) + Math.imul(seed, 1274126177);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
  const value = (x: number, z: number) => {
    const xi = Math.floor(x);
    const zi = Math.floor(z);
    const u = smooth(0, 1, x - xi);
    const v = smooth(0, 1, z - zi);
    return mix(mix(hash(xi, zi), hash(xi + 1, zi), u), mix(hash(xi, zi + 1), hash(xi + 1, zi + 1), u), v) * 2 - 1;
  };
  return (x: number, z: number, octaves = 3) => {
    let sum = 0;
    let amp = 0.57;
    for (let i = 0; i < octaves; i++) {
      sum += value(x * 2 ** i + i * 19.7, z * 2 ** i - i * 7.3) * amp;
      amp *= 0.5;
    }
    return sum;
  };
}

/** Squared distance transform of one line (Felzenszwalb and Huttenlocher). */
function transformLine(f: Float64Array, n: number, step: number, d: Float64Array, v: Int32Array, z: Float64Array) {
  let k = 0;
  v[0] = 0;
  z[0] = -Infinity;
  z[1] = Infinity;
  const s2 = step * step;
  for (let q = 1; q < n; q++) {
    let s: number;
    for (;;) {
      const p = v[k];
      s = (f[q] + q * q * s2 - f[p] - p * p * s2) / (2 * s2 * (q - p));
      if (s > z[k] || k === 0) break;
      k--;
    }
    if (s <= z[k]) {
      v[0] = q;
      z[1] = Infinity;
      k = 0;
      continue;
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    d[q] = (q - v[k]) ** 2 * s2 + f[v[k]];
  }
}

function distanceTo(inside: Uint8Array, want: number): Float64Array {
  const big = 1e9;
  const grid = Float64Array.from(inside, (v) => (v === want ? 0 : big));
  const size = Math.max(NX, NZ);
  const f = new Float64Array(size);
  const d = new Float64Array(size);
  const v = new Int32Array(size);
  const z = new Float64Array(size + 1);
  for (let i = 0; i < NX; i++) {
    for (let j = 0; j < NZ; j++) f[j] = grid[j * NX + i];
    transformLine(f, NZ, CELL_Z, d, v, z);
    for (let j = 0; j < NZ; j++) grid[j * NX + i] = d[j];
  }
  for (let j = 0; j < NZ; j++) {
    for (let i = 0; i < NX; i++) f[i] = grid[j * NX + i];
    transformLine(f, NX, CELL_X, d, v, z);
    for (let i = 0; i < NX; i++) grid[j * NX + i] = Math.sqrt(d[i]);
  }
  return grid;
}

/** One channel of the field at a point, interpolated the way the graphics card does it. */
export function sample(field: Float32Array, x: number, z: number, channel: number): number {
  const gx = clamp(x / CELL_X - 0.5, 0, NX - 1.001);
  const gz = clamp(z / CELL_Z - 0.5, 0, NZ - 1.001);
  const i = Math.floor(gx);
  const j = Math.floor(gz);
  const u = gx - i;
  const v = gz - j;
  const at = (a: number, b: number) => field[(b * NX + a) * 4 + channel];
  return mix(mix(at(i, j), at(i + 1, j), u), mix(at(i, j + 1), at(i + 1, j + 1), u), v);
}

/** Direction away from the nearest shore. */
export function inward(field: Float32Array, x: number, z: number): { dx: number; dz: number } {
  const e = 5;
  const dx = sample(field, x + e, z, SHORE) - sample(field, x - e, z, SHORE);
  const dz = sample(field, x, z + e, SHORE) - sample(field, x, z - e, SHORE);
  const l = Math.hypot(dx, dz) || 1;
  return { dx: dx / l, dz: dz / l };
}

/** Shortest way over ice at least `floor` cm thick, on a coarse grid. */
function findRoute(field: Float32Array, start: Mark, end: Mark, floor: number) {
  const step = 2;
  const w = NX / step;
  const n = NZ / step;
  const cost = new Float64Array(w * n).fill(Infinity);
  const from = new Int32Array(w * n).fill(-1);
  const cell = (m: { x: number; z: number }) => Math.floor(m.z / CELL_Z / step) * w + Math.floor(m.x / CELL_X / step);
  const thickness = (c: number) => field[((Math.floor(c / w) * step + 1) * NX + (c % w) * step + 1) * 4 + THICK];
  const shore = (c: number) => field[((Math.floor(c / w) * step + 1) * NX + (c % w) * step + 1) * 4 + SHORE];
  const heap: [number, number][] = [];
  const push = (item: [number, number]) => {
    heap.push(item);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p][0] <= heap[i][0]) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        let m = i;
        for (const c of [2 * i + 1, 2 * i + 2]) if (c < heap.length && heap[c][0] < heap[m][0]) m = c;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };
  const a = cell(start);
  const b = cell(end);
  cost[a] = 0;
  push([0, a]);
  while (heap.length) {
    const [c, at] = pop();
    if (at === b) break;
    if (c > cost[at]) continue;
    const i = at % w;
    const j = Math.floor(at / w);
    for (let dj = -1; dj <= 1; dj++)
      for (let di = -1; di <= 1; di++) {
        if ((!di && !dj) || i + di < 0 || i + di >= w || j + dj < 0 || j + dj >= n) continue;
        const to = at + dj * w + di;
        const h = thickness(to);
        if (h < floor || shore(to) < 3) continue;
        const metres = Math.hypot(di * CELL_X, dj * CELL_Z) * step;
        const total = c + metres * (1 + 1.5 * smooth(floor + 1.6, floor, h));
        if (total < cost[to]) {
          cost[to] = total;
          from[to] = at;
          push([total, to]);
        }
      }
  }
  if (from[b] < 0) return null;
  const path: { x: number; z: number }[] = [];
  for (let at = b; at >= 0; at = from[at])
    path.push({ x: ((at % w) + 0.5) * step * CELL_X, z: (Math.floor(at / w) + 0.5) * step * CELL_Z });
  path.reverse();
  for (let pass = 0; pass < 6; pass++) {
    const was = path.map((p) => ({ ...p }));
    for (let i = 1; i < path.length - 1; i++) {
      path[i].x = (was[i - 1].x + was[i].x * 2 + was[i + 1].x) / 4;
      path[i].z = (was[i - 1].z + was[i].z * 2 + was[i + 1].z) / 4;
    }
  }
  let length = 0;
  for (let i = 1; i < path.length; i++) length += Math.hypot(path[i].x - path[i - 1].x, path[i].z - path[i - 1].z);
  return { path, length };
}

/** Build the lake for `seed`, or null if it makes a poor crossing. */
export function attempt(seed: number): Lake | null {
  const rand = random(seed);
  const noise = makeNoise(Math.floor(rand() * 1e6));
  const between = (a: number, b: number) => a + (b - a) * rand();

  // The basin: a chain of round pools, its edge worn crooked.
  const bend = between(-120, 120);
  const pools = Array.from({ length: 6 }, (_, i) => {
    const t = i / 5;
    return {
      x: mix(215, WORLD_X - 215, t),
      z: WORLD_Z / 2 + bend * Math.sin(t * Math.PI) + between(-70, 70) - bend * 0.4,
      r: between(120, 190) * (i === 0 || i === 5 ? 0.8 : 1),
    };
  });
  const islands = Array.from({ length: 2 + Math.floor(rand() * 4) }, () => ({
    x: between(300, WORLD_X - 300),
    z: between(200, WORLD_Z - 200),
    r: between(9, 34),
  }));
  let mask = new Uint8Array(NX * NZ);
  for (let j = 0; j < NZ; j++)
    for (let i = 0; i < NX; i++) {
      const x = (i + 0.5) * CELL_X;
      const z = (j + 0.5) * CELL_Z;
      let d = 1e9;
      for (const p of pools) {
        const e = Math.hypot(x - p.x, z - p.z) - p.r;
        const k = 60;
        const m = clamp(0.5 + (0.5 * (e - d)) / k, 0, 1);
        d = mix(e, d, m) - k * m * (1 - m);
      }
      d += noise(x / 120, z / 120, 4) * 52;
      for (const s of islands) d = Math.max(d, s.r - Math.hypot(x - s.x, z - s.z) + noise(x / 22, z / 22, 2) * 9);
      const edge = Math.min(x, z, WORLD_X - x, WORLD_Z - z);
      mask[j * NX + i] = d < 0 && edge > 40 ? 1 : 0;
    }

  // Keep the one lake that holds the middle pool.
  const keep = new Uint8Array(NX * NZ);
  const seedCell = Math.floor(pools[2].z / CELL_Z) * NX + Math.floor(pools[2].x / CELL_X);
  if (!mask[seedCell]) return null;
  const stack = [seedCell];
  keep[seedCell] = 1;
  while (stack.length) {
    const c = stack.pop()!;
    for (const n of [c - 1, c + 1, c - NX, c + NX])
      if (mask[n] && !keep[n]) {
        keep[n] = 1;
        stack.push(n);
      }
  }
  mask = keep;

  const toLand = distanceTo(mask, 0);
  const toLake = distanceTo(mask, 1);
  const field = new Float32Array(NX * NZ * 4);
  for (let c = 0; c < NX * NZ; c++) field[c * 4 + SHORE] = mask[c] ? toLand[c] : -toLake[c];

  const pick = (score: (x: number, z: number) => number): Mark => {
    let best = -Infinity;
    const mark = { x: 0, z: 0, dx: 1, dz: 0 };
    for (let j = 2; j < NZ - 2; j++)
      for (let i = 2; i < NX - 2; i++) {
        const s = field[(j * NX + i) * 4 + SHORE];
        if (s < 9 || s > 13) continue;
        const x = (i + 0.5) * CELL_X;
        const z = (j + 0.5) * CELL_Z;
        const v = score(x, z);
        if (v > best) {
          best = v;
          mark.x = x;
          mark.z = z;
        }
      }
    return Object.assign(mark, inward(field, mark.x, mark.z));
  };
  const lean = between(-0.35, 0.35);
  const start = pick((x, z) => -x + z * lean);
  const end = pick((x, z) => x + z * lean);
  const ex = end.x - start.x;
  const ez = end.z - start.z;
  const span = Math.hypot(ex, ez);
  if (span < 620) return null;
  const ax = ex / span;
  const az = ez / span;
  // Both jetties should face the crossing, and the lamp should be in plain sight.
  if (start.dx * ax + start.dz * az < 0.45 || end.dx * ax + end.dz * az > -0.35) return null;
  for (let t = 0.02; t < 0.98; t += 0.005)
    if (sample(field, start.x + ex * t, start.z + ez * t, SHORE) < 4) return null;

  // Two currents run under the ice across the way. Each has one place it can be crossed.
  const currents = [between(0.3, 0.4), between(0.64, 0.74)].map((at, n) => {
    const side = (rand() < 0.5 ? -1 : 1) * (n ? 1 : 1);
    return {
      x: start.x + ex * at,
      z: start.z + ez * at,
      sway: between(22, 42),
      wave: between(70, 110),
      phase: rand() * 6.28,
      gate: side * between(85, 175),
      gateWidth: between(26, 36),
      width: between(34, 44),
      salt: rand() * 100,
    };
  });
  const springs = Array.from({ length: 5 }, () => {
    for (let i = 0; i < 60; i++) {
      const x = between(150, WORLD_X - 150);
      const z = between(80, WORLD_Z - 80);
      if (sample(field, x, z, SHORE) < 18) continue;
      if (Math.hypot(x - start.x, z - start.z) < 110 || Math.hypot(x - end.x, z - end.z) < 90) continue;
      return { x, z, r: between(11, 20) };
    }
    return null;
  }).filter((s) => s !== null);

  for (let j = 0; j < NZ; j++)
    for (let i = 0; i < NX; i++) {
      const c = (j * NX + i) * 4;
      const x = (i + 0.5) * CELL_X;
      const z = (j + 0.5) * CELL_Z;
      const shore = field[c + SHORE];
      let h = 8.6 + 3.4 * noise(x / 170 + 40, z / 170, 2) + 0.9 * noise(x / 38, z / 38 + 70, 2);
      h -= 1.2 * smooth(30, 130, shore);
      h = Math.max(h, 6.3);
      const drift = noise(x / 46 - 20, z / 24 + 11, 4) + 0.35 * noise(x / 9, z / 5, 2);
      let snow = smooth(0.2, 0.34, drift) * smooth(3, 12, shore);
      let seep = 0;
      for (const s of currents) {
        const rx = x - s.x;
        const rz = z - s.z;
        const u = -rx * az + rz * ax;
        const slope = (s.sway / s.wave) * Math.cos(u / s.wave + s.phase);
        const across = (rx * ax + rz * az - s.sway * Math.sin(u / s.wave + s.phase)) / Math.hypot(1, slope);
        const gate = Math.exp(-(((u - s.gate) / s.gateWidth) ** 2));
        const pull = Math.exp(-((across / s.width) ** 2)) * (1 - 0.97 * gate);
        const core = 1.5 + 1.7 * noise(u / 46, s.salt, 2);
        h = mix(h, Math.max(core, 0), smooth(0, 0.95, pull));
        snow *= 1 - smooth(0.12, 0.45, pull);
      }
      for (const s of springs) {
        const d = Math.hypot(x - s.x, z - s.z) / s.r;
        const pull = Math.exp(-d * d);
        h = mix(h, 2.1, pull);
        seep = Math.max(seep, Math.exp(-d * d * 0.34));
        snow *= 1 - pull;
      }
      h -= snow * 0.9;
      const home = Math.min(Math.hypot(x - start.x, z - start.z) / 70, Math.hypot(x - end.x, z - end.z) / 55);
      h = mix(Math.max(h, 9), h, smooth(0.5, 1.1, home));
      snow *= smooth(0.25, 0.7, home);
      field[c + THICK] = Math.max(h, 0);
      field[c + SNOW] = snow;
      field[c + SEEP] = seep * smooth(2, 8, shore);
    }

  let straight = 99;
  for (let t = 0; t <= 1; t += 0.002)
    straight = Math.min(straight, sample(field, start.x + ex * t, start.z + ez * t, THICK));
  if (straight > 2.8) return null;
  const found = findRoute(field, start, end, 5.3);
  if (!found || found.length > span * 1.75) return null;

  // Forest behind the shore, thickest at the water's edge, and reeds in the shallows.
  const trees: Tree[] = [];
  const cabin = { x: end.x - end.dx * 26, z: end.z - end.dz * 26 };
  for (let n = 0; n < 60000 && trees.length < 4700; n++) {
    const x = rand() * WORLD_X;
    const z = rand() * WORLD_Z;
    const s = sample(field, x, z, SHORE);
    if (s > -2.5 || s < -70) continue;
    if (rand() > 0.8 * Math.exp((s + 4) / 15) + 0.085) continue;
    if (Math.hypot(x - cabin.x, z - cabin.z) < 15) continue;
    const along = (x - end.x) * end.dx + (z - end.z) * end.dz;
    const off = Math.abs((x - end.x) * -end.dz + (z - end.z) * end.dx);
    if (along < 0 && along > -26 && off < 8) continue;
    const behind = (x - start.x) * start.dx + (z - start.z) * start.dz;
    const wide = Math.abs((x - start.x) * -start.dz + (z - start.z) * start.dx);
    if (behind < 0 && behind > -24 && wide < 4) continue;
    const birch = noise(x / 60, z / 60, 2) > 0.28 && rand() < 0.6;
    trees.push({
      x,
      z,
      h: birch ? between(7, 12) : between(7, 17) * (0.85 + 0.3 * noise(x / 90, z / 90 + 5, 1)),
      kind: birch ? 5 + Math.floor(rand() * 2) : rand() < 0.16 ? 4 : Math.floor(rand() * 4),
    });
  }
  for (let n = 0; n < 30000 && trees.length < 5500; n++) {
    const x = rand() * WORLD_X;
    const z = rand() * WORLD_Z;
    const s = sample(field, x, z, SHORE);
    if (s < -1 || s > 6 || noise(x / 34, z / 34 + 90, 2) < 0.24) continue;
    if (Math.hypot(x - start.x, z - start.z) < 16 || Math.hypot(x - end.x, z - end.z) < 22) continue;
    trees.push({ x, z, h: between(1.3, 2.1), kind: 7 });
  }

  const open: { x: number; z: number }[] = [];
  for (let n = 0; n < 6000 && open.length < 70; n++) {
    const x = rand() * WORLD_X;
    const z = rand() * WORLD_Z;
    if (sample(field, x, z, SHORE) > 4 && sample(field, x, z, THICK) < 0.9) open.push({ x, z });
  }

  return { seed, field, start, end, route: found.path, length: found.length, straight, trees, open };
}

/** Lakes walked both ways by a test skater: the safe way held, the straight line did not. */
const PROVEN = [
  2, 10, 19, 22, 23, 29, 42, 53, 76, 81, 1004, 1011, 1024, 1041, 1053, 1065, 1073, 1076, 1085, 2001, 2023, 2046, 2061,
  2070, 3003, 3017, 3022, 3028, 3034, 3035, 3052, 3053, 3080,
];

/** The `n`th lake; any whole number will do. */
export function makeLake(n: number): Lake {
  for (let s = PROVEN[((n % PROVEN.length) + PROVEN.length) % PROVEN.length]; ; s++) {
    const lake = attempt(s);
    if (lake) return lake;
  }
}
