// Tesserae: sort a picture into a tray of colours and lay it as a mosaic.
// Pure computation with no DOM, so it runs in a worker (and in Node for benches).
//
// 1. Blur the picture a little and sort it into k colours (k-means in Lab).
// 2. Clean the colour map into patches, folding away any too small to hold a tessera.
// 3. Measure every pixel's distance to the nearest patch edge (an exact distance transform).
// 4. Trace the rows: contour lines of that distance at half a tessera, one and a half, and so on
//    (marching squares), joined into chains.
// 5. Walk each chain laying wedge-shaped tesserae, outer rows first, cutting any that cross an edge
//    or a neighbour; on floors, fill behind the figures with straight courses.
// 6. Fill the gaps where rows meet with cut pieces, largest gap first.
// 7. Frame it with a border: a meander between bands of dark and light stone.

import { rgb8ToLab } from './_colour';

export type Style = 'floor' | 'wall' | 'gold';
export const STONE = 0;
export const GLASS = 1;
export const GOLD = 2;

export const PHASE_OUTLINE = 0;
export const PHASE_ROWS = 1;
export const PHASE_COURSES = 2;
export const PHASE_FILL = 3;
export const PHASE_BORDER = 4;

/** Rows of the border ring, outside in: dark, light, a five-row meander, light, dark. */
export const RING = 9;

export interface LayRequest {
  rgba: Uint8ClampedArray;
  /** Picture size in pixels: whole numbers of border cells, 6k - 3 of them a side. */
  width: number;
  height: number;
  /** Tessera size in picture pixels. */
  tile: number;
  /** Border tessera size in picture pixels. */
  cell: number;
  style: Style;
  seed: number;
}

export interface Swatch {
  lab: [number, number, number];
  material: number;
  tiles: number;
  border: boolean;
}

export interface Laid {
  /** The whole panel, border included, in picture pixels. */
  width: number;
  height: number;
  /** Where the picture sits in the panel. */
  ox: number;
  oy: number;
  pw: number;
  ph: number;
  count: number;
  /** Up to six vertices a tile, panel pixels. */
  poly: Float32Array;
  sides: Uint8Array;
  centre: Float32Array;
  size: Float32Array;
  swatch: Uint16Array;
  /** Each tessera's own departure from its swatch, in Lab. */
  jitter: Float32Array;
  rand: Float32Array;
  phase: Uint8Array;
  palette: Swatch[];
  /** The design brushed on the setting bed, picture-sized. */
  sinopia: Uint8Array;
}

function mulberry32(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Separable box blur, in place. */
function boxBlur(ch: Float32Array, w: number, h: number, r: number, tmp: Float32Array): void {
  const inv = 1 / (2 * r + 1);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let acc = 0;
    for (let i = -r; i <= r; i++) acc += ch[row + Math.min(w - 1, Math.max(0, i))];
    for (let x = 0; x < w; x++) {
      tmp[row + x] = acc * inv;
      acc += ch[row + Math.min(w - 1, x + r + 1)] - ch[row + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let i = -r; i <= r; i++) acc += tmp[Math.min(h - 1, Math.max(0, i)) * w + x];
    for (let y = 0; y < h; y++) {
      ch[y * w + x] = acc * inv;
      acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
}

/** k-means in Lab over a sample, seeded k-means++ style. */
function kmeans(L: Float32Array, A: Float32Array, B: Float32Array, k: number, rnd: () => number): Float32Array {
  const n = L.length;
  const m = Math.min(n, 9000);
  const sL = new Float32Array(m);
  const sA = new Float32Array(m);
  const sB = new Float32Array(m);
  for (let i = 0; i < m; i++) {
    const p = Math.floor(rnd() * n);
    sL[i] = L[p];
    sA[i] = A[p];
    sB[i] = B[p];
  }
  const c = new Float32Array(k * 3);
  const d2 = new Float32Array(m).fill(Infinity);
  let pick = Math.floor(rnd() * m);
  for (let j = 0; j < k; j++) {
    c[j * 3] = sL[pick];
    c[j * 3 + 1] = sA[pick];
    c[j * 3 + 2] = sB[pick];
    let total = 0;
    for (let i = 0; i < m; i++) {
      const dl = sL[i] - c[j * 3];
      const da = sA[i] - c[j * 3 + 1];
      const db = sB[i] - c[j * 3 + 2];
      const d = dl * dl + da * da + db * db;
      if (d < d2[i]) d2[i] = d;
      total += d2[i];
    }
    let t = rnd() * total;
    pick = m - 1;
    for (let i = 0; i < m; i++) {
      t -= d2[i];
      if (t <= 0) {
        pick = i;
        break;
      }
    }
  }
  const assign = new Uint8Array(m);
  const sum = new Float64Array(k * 4);
  for (let iter = 0; iter < 14; iter++) {
    sum.fill(0);
    for (let i = 0; i < m; i++) {
      let best = 0;
      let bd = Infinity;
      for (let j = 0; j < k; j++) {
        const dl = sL[i] - c[j * 3];
        const da = sA[i] - c[j * 3 + 1];
        const db = sB[i] - c[j * 3 + 2];
        const d = dl * dl + da * da + db * db;
        if (d < bd) {
          bd = d;
          best = j;
        }
      }
      assign[i] = best;
      d2[i] = bd;
      sum[best * 4] += sL[i];
      sum[best * 4 + 1] += sA[i];
      sum[best * 4 + 2] += sB[i];
      sum[best * 4 + 3]++;
    }
    for (let j = 0; j < k; j++) {
      const cnt = sum[j * 4 + 3];
      if (cnt > 0) {
        c[j * 3] = sum[j * 4] / cnt;
        c[j * 3 + 1] = sum[j * 4 + 1] / cnt;
        c[j * 3 + 2] = sum[j * 4 + 2] / cnt;
      } else {
        // An empty cluster takes the sample worst served by its own.
        let far = 0;
        for (let i = 1; i < m; i++) if (d2[i] > d2[far]) far = i;
        c[j * 3] = sL[far];
        c[j * 3 + 1] = sA[far];
        c[j * 3 + 2] = sB[far];
        d2[far] = 0;
      }
    }
  }
  return c;
}

/** Majority filter over a square window: each pixel takes the commonest label around it. */
function modeFilter(label: Uint8Array, w: number, h: number, k: number, r: number): Uint8Array {
  const n = w * h;
  const best = new Uint8Array(label);
  const bestCount = new Float32Array(n).fill(-1);
  const mask = new Float32Array(n);
  const tmp = new Float32Array(n);
  for (let c = 0; c < k; c++) {
    let any = false;
    for (let i = 0; i < n; i++) {
      const on = label[i] === c ? 1 : 0;
      mask[i] = on;
      if (on) any = true;
    }
    if (!any) continue;
    boxBlur(mask, w, h, r, tmp);
    for (let i = 0; i < n; i++) {
      const v = mask[i] + (label[i] === c ? 1e-4 : 0);
      if (v > bestCount[i]) {
        bestCount[i] = v;
        best[i] = c;
      }
    }
  }
  return best;
}

/** Squared Euclidean distance to the nearest seed (Felzenszwalb and Huttenlocher). */
function edt(seed: Uint8Array, w: number, h: number): Float32Array {
  const INF = 1e20;
  const out = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) out[i] = seed[i] ? 0 : INF;
  const len = Math.max(w, h);
  const fbuf = new Float32Array(len);
  const dbuf = new Float32Array(len);
  const v = new Int32Array(len);
  const z = new Float32Array(len + 1);
  const pass = (count: number) => {
    let kk = 0;
    v[0] = 0;
    z[0] = -INF;
    z[1] = INF;
    for (let q = 1; q < count; q++) {
      let s = (fbuf[q] + q * q - (fbuf[v[kk]] + v[kk] * v[kk])) / (2 * q - 2 * v[kk]);
      while (s <= z[kk]) {
        kk--;
        s = (fbuf[q] + q * q - (fbuf[v[kk]] + v[kk] * v[kk])) / (2 * q - 2 * v[kk]);
      }
      kk++;
      v[kk] = q;
      z[kk] = s;
      z[kk + 1] = INF;
    }
    kk = 0;
    for (let q = 0; q < count; q++) {
      while (z[kk + 1] < q) kk++;
      const dq = q - v[kk];
      dbuf[q] = dq * dq + fbuf[v[kk]];
    }
  };
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) fbuf[y] = out[y * w + x];
    pass(h);
    for (let y = 0; y < h; y++) out[y * w + x] = dbuf[y];
  }
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) fbuf[x] = out[row + x];
    pass(w);
    for (let x = 0; x < w; x++) out[row + x] = dbuf[x];
  }
  return out;
}

/** Four-connected patches of one label. */
function components(label: Uint8Array, w: number, h: number): { region: Int32Array; count: number } {
  const n = w * h;
  const region = new Int32Array(n).fill(-1);
  const stack = new Int32Array(n);
  let count = 0;
  for (let s = 0; s < n; s++) {
    if (region[s] >= 0) continue;
    const lab = label[s];
    let top = 0;
    stack[top++] = s;
    region[s] = count;
    while (top > 0) {
      const p = stack[--top];
      const x = p % w;
      if (x > 0 && region[p - 1] < 0 && label[p - 1] === lab) {
        region[p - 1] = count;
        stack[top++] = p - 1;
      }
      if (x < w - 1 && region[p + 1] < 0 && label[p + 1] === lab) {
        region[p + 1] = count;
        stack[top++] = p + 1;
      }
      if (p >= w && region[p - w] < 0 && label[p - w] === lab) {
        region[p - w] = count;
        stack[top++] = p - w;
      }
      if (p < n - w && region[p + w] < 0 && label[p + w] === lab) {
        region[p + w] = count;
        stack[top++] = p + w;
      }
    }
    count++;
  }
  return { region, count };
}

/** The design on the setting bed: a two-pixel brush line wherever colours change sharply. */
function sinopiaOf(region: Int32Array, regionLabel: Int32Array, centres: Float32Array, w: number, h: number) {
  const out = new Uint8Array(w * h);
  const far = (a: number, b: number) => {
    const la = regionLabel[a] * 3;
    const lb = regionLabel[b] * 3;
    const dl = centres[la] - centres[lb];
    const da = centres[la + 1] - centres[lb + 1];
    const db = centres[la + 2] - centres[lb + 2];
    return dl * dl + da * da + db * db > 14 * 14;
  };
  for (let y = 0; y < h - 1; y++) {
    for (let x = 0; x < w - 1; x++) {
      const p = y * w + x;
      if (region[p] !== region[p + 1] && far(region[p], region[p + 1])) {
        out[p] = 255;
        out[p + 1] = 255;
      }
      if (region[p] !== region[p + w] && far(region[p], region[p + w])) {
        out[p] = 255;
        out[p + w] = 255;
      }
    }
  }
  return out;
}

/** The meander's repeat: five rows across the band, six cells along it, 1 for dark. */
const MEANDER = ['111110', '100010', '101110', '101000', '101111'];
/** The square where two bands meet at a corner. */
const CORNER = ['00000', '01110', '01010', '01110', '00000'];

function borderSwatches(style: Style): Swatch[] {
  if (style === 'floor') {
    return [
      { lab: [26, 1, 3], material: STONE, tiles: 0, border: true },
      { lab: [90, 0.5, 6], material: STONE, tiles: 0, border: true },
    ];
  }
  if (style === 'wall') {
    return [
      { lab: [24, 9, -40], material: GLASS, tiles: 0, border: true },
      { lab: [91, 0, 5], material: STONE, tiles: 0, border: true },
    ];
  }
  return [
    { lab: [30, 40, 22], material: GLASS, tiles: 0, border: true },
    { lab: [74, 5, 46], material: GOLD, tiles: 0, border: true },
  ];
}

function defaultMaterial(lab: [number, number, number], style: Style): number {
  const [L, a, b] = lab;
  const C = Math.hypot(a, b);
  let hue = (Math.atan2(b, a) * 180) / Math.PI;
  if (hue < 0) hue += 360;
  if (style === 'floor') {
    // Stone gives whites, creams, ochres, reds, browns, greys, and black; vivid blues, greens,
    // and purples come only from glass.
    if (C > 30 && hue > 140 && hue < 330) return GLASS;
    if (C > 58) return GLASS;
    return STONE;
  }
  // Walls: glass throughout, but whites in marble and flesh, cream, and sand tones in stone,
  // as the Byzantine workshops cut faces.
  if (L > 82 && C < 14) return STONE;
  if (C < 28 && hue > 20 && hue < 90 && L > 42) return STONE;
  return GLASS;
}

/** Fold flagged patches into the neighbour each shares the most edge with; relabels label to match. */
function fold(
  region: Int32Array,
  count: number,
  label: Uint8Array,
  w: number,
  h: number,
  flagged: (r: number, area: number) => boolean,
): { region: Int32Array; count: number } {
  const n = w * h;
  const area = new Int32Array(count);
  for (let i = 0; i < n; i++) area[region[i]]++;
  const start = new Int32Array(count + 1);
  for (let r = 0; r < count; r++) start[r + 1] = start[r] + area[r];
  const fill = start.slice(0, count);
  const order = new Int32Array(n);
  for (let i = 0; i < n; i++) order[fill[region[i]]++] = i;
  const parent = new Int32Array(count);
  for (let r = 0; r < count; r++) parent[r] = r;
  const find = (r: number) => {
    while (parent[r] !== r) {
      parent[r] = parent[parent[r]];
      r = parent[r];
    }
    return r;
  };
  const areaM = area.slice();
  const marked: number[] = [];
  for (let r = 0; r < count; r++) if (flagged(r, area[r])) marked.push(r);
  marked.sort((a, b) => area[a] - area[b]);
  const shared = new Map<number, number>();
  let current = -1;
  for (const r of marked) {
    if (find(r) !== r || !flagged(r, areaM[r])) continue;
    current = r;
    shared.clear();
    for (let j = start[r]; j < start[r + 1]; j++) {
      const p = order[j];
      const x = p % w;
      if (x > 0) tally(region[p - 1]);
      if (x < w - 1) tally(region[p + 1]);
      if (p >= w) tally(region[p - w]);
      if (p < n - w) tally(region[p + w]);
    }
    let bestR = -1;
    let bestC = 0;
    for (const [rq, c] of shared) {
      if (c > bestC) {
        bestC = c;
        bestR = rq;
      }
    }
    if (bestR < 0) continue;
    parent[r] = bestR;
    areaM[bestR] += areaM[r];
  }
  function tally(q: number) {
    const rq = find(q);
    if (rq !== current) shared.set(rq, (shared.get(rq) ?? 0) + 1);
  }
  const remap = new Int32Array(count).fill(-1);
  let next = 0;
  const out = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const r = find(region[i]);
    if (remap[r] < 0) remap[r] = next++;
    out[i] = remap[r];
    label[i] = label[order[start[r]]];
  }
  return { region: out, count: next };
}

/** Patch edges, each pixel's distance to the nearest edge or the frame, and each patch's widest point. */
function measure(region: Int32Array, regions: number, w: number, h: number) {
  const n = w * h;
  const edge = new Uint8Array(n);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      const r = region[p];
      if (
        (x > 0 && region[p - 1] !== r) ||
        (x < w - 1 && region[p + 1] !== r) ||
        (y > 0 && region[p - w] !== r) ||
        (y < h - 1 && region[p + w] !== r)
      ) {
        edge[p] = 1;
      }
    }
  }
  const sq = edt(edge, w, h);
  const dist = new Float32Array(n);
  const dmax = new Float32Array(regions);
  const touches = new Uint8Array(regions);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      const d = Math.min(Math.sqrt(sq[p]) + 0.5, x + 0.5, w - x - 0.5, y + 0.5, h - y - 0.5);
      dist[p] = d;
      const r = region[p];
      if (d > dmax[r]) dmax[r] = d;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) touches[r] = 1;
    }
  }
  return { edge, dist, dmax, touches };
}

export function lay(req: LayRequest, stage: (label: string) => void = () => {}): Laid {
  const { rgba, width: w, height: h, tile, cell, style } = req;
  const n = w * h;
  const rnd = mulberry32(req.seed);
  const gauss = () => {
    const u = Math.max(1e-9, rnd());
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd());
  };

  // 1. Lab, blurred, and sorted into a tray of colours.
  stage('Sorting the colours');
  const lab = new Float32Array(3);
  const L0 = new Float32Array(n);
  const A0 = new Float32Array(n);
  const B0 = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    rgb8ToLab(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2], lab, 0);
    L0[i] = lab[0];
    A0[i] = lab[1];
    B0[i] = lab[2];
  }
  const L = new Float32Array(L0);
  const A = new Float32Array(A0);
  const B = new Float32Array(B0);
  const tmp = new Float32Array(n);
  const rb = Math.max(1, Math.round(tile / 5));
  for (let pass = 0; pass < 2; pass++) {
    boxBlur(L, w, h, rb, tmp);
    boxBlur(A, w, h, rb, tmp);
    boxBlur(B, w, h, rb, tmp);
  }
  let k = style === 'floor' ? 12 : style === 'wall' ? 14 : 13;
  if (tile <= 11) k += 3;
  else if (tile >= 20) k -= 2;
  const centres = kmeans(L, A, B, k, rnd);
  let label: Uint8Array = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    let best = 0;
    let bd = Infinity;
    for (let j = 0; j < k; j++) {
      const dl = L[i] - centres[j * 3];
      const da = A[i] - centres[j * 3 + 1];
      const db = B[i] - centres[j * 3 + 2];
      const d = dl * dl + da * da + db * db;
      if (d < bd) {
        bd = d;
        best = j;
      }
    }
    label[i] = best;
  }
  const rm = Math.max(1, Math.round(tile / 4));
  label = modeFilter(label, w, h, k, rm);
  label = modeFilter(label, w, h, k, rm);

  // 2. Patches, with any too small for a tessera folded into the neighbour it shares most edge with,
  // then any too thin to hold even one row of narrow tesserae.
  stage('Drawing the design');
  const comp = components(label, w, h);
  const minArea = 0.55 * tile * tile;
  let folded = fold(comp.region, comp.count, label, w, h, (_r, area) => area < minArea);
  let region = folded.region;
  let regions = folded.count;
  let m = measure(region, regions, w, h);
  {
    const thin = m.dmax;
    folded = fold(region, regions, label, w, h, (r) => r < thin.length && thin[r] < 0.19 * tile);
    region = folded.region;
    regions = folded.count;
    m = measure(region, regions, w, h);
  }
  const { edge, dist, dmax, touches } = m;
  const frameDist = (x: number, y: number) => Math.min(x + 0.5, w - x - 0.5, y + 0.5, h - y - 0.5);
  const regionLabel = new Int32Array(regions);
  for (let i = 0; i < n; i++) regionLabel[region[i]] = label[i];

  // The tray: each colour's mean from the unblurred picture, so the stones keep their colour.
  const mean = new Float64Array(k * 4);
  for (let i = 0; i < n; i++) {
    const c = label[i] * 4;
    mean[c] += L0[i];
    mean[c + 1] += A0[i];
    mean[c + 2] += B0[i];
    mean[c + 3]++;
  }
  const swatchLab: [number, number, number][] = [];
  for (let j = 0; j < k; j++) {
    const cnt = mean[j * 4 + 3];
    if (cnt > 0) swatchLab.push([mean[j * 4] / cnt, mean[j * 4 + 1] / cnt, mean[j * 4 + 2] / cnt]);
    else swatchLab.push([centres[j * 3], centres[j * 3 + 1], centres[j * 3 + 2]]);
  }

  stage('Measuring the patches');
  // Thin patches take one row of narrower tesserae.
  const sR = new Float32Array(regions);
  for (let r = 0; r < regions; r++) {
    sR[r] = dmax[r] < tile ? Math.min(tile, Math.max(0.42 * tile, 2 * dmax[r] * 0.96)) : tile;
  }
  // Floors fill the ground behind the figures with straight courses after two rows of outline.
  const ECHO = 2;
  const courses = new Uint8Array(regions);
  if (style === 'floor') {
    for (let r = 0; r < regions; r++) if (touches[r] && dmax[r] > (ECHO + 1.2) * tile) courses[r] = 1;
  }
  const gapFrac = style === 'floor' ? 0.13 : 0.16;

  // Tiles as they are laid.
  const polys: number[][] = [];
  const tSize: number[] = [];
  const tSwatch: number[] = [];
  const tPhase: number[] = [];
  const tRegion: number[] = [];
  const occ = new Int32Array(n).fill(-1);

  const inside = (poly: number[], px: number, py: number) => {
    const m = poly.length / 2;
    for (let i = 0; i < m; i++) {
      const ax = poly[i * 2];
      const ay = poly[i * 2 + 1];
      const bx = poly[((i + 1) % m) * 2];
      const by = poly[((i + 1) % m) * 2 + 1];
      if ((bx - ax) * (py - ay) - (by - ay) * (px - ax) < 0) return false;
    }
    return true;
  };
  const areaOf = (poly: number[]) => {
    let s = 0;
    const m = poly.length / 2;
    for (let i = 0; i < m; i++) {
      const j = (i + 1) % m;
      s += poly[i * 2] * poly[j * 2 + 1] - poly[j * 2] * poly[i * 2 + 1];
    }
    return s / 2;
  };
  const bad = (x: number, y: number, r: number) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    if (xi < 0 || yi < 0 || xi >= w || yi >= h) return true;
    const p = yi * w + xi;
    if (region[p] !== r || occ[p] >= 0) return true;
    // Keep a joint of grout: no vertex may touch another tessera.
    if ((xi > 0 && occ[p - 1] >= 0) || (xi < w - 1 && occ[p + 1] >= 0)) return true;
    if ((yi > 0 && occ[p - w] >= 0) || (yi < h - 1 && occ[p + w] >= 0)) return true;
    return false;
  };

  /** Cut a tessera to fit and set it, if enough of it is left. */
  const place = (poly: number[], r: number, size: number, phase: number, minFrac: number): boolean => {
    if (areaOf(poly) < 0) {
      const m = poly.length / 2;
      const rev: number[] = [];
      for (let i = m - 1; i >= 0; i--) rev.push(poly[i * 2], poly[i * 2 + 1]);
      poly = rev;
    }
    const m = poly.length / 2;
    let cx = 0;
    let cy = 0;
    for (let i = 0; i < m; i++) {
      cx += poly[i * 2];
      cy += poly[i * 2 + 1];
    }
    cx /= m;
    cy /= m;
    if (bad(cx, cy, r)) return false;
    for (let i = 0; i < m; i++) {
      const vx = poly[i * 2];
      const vy = poly[i * 2 + 1];
      if (!bad(vx, vy, r)) continue;
      let lo = 0;
      let hi = 1;
      for (let it = 0; it < 7; it++) {
        const mid = (lo + hi) / 2;
        if (bad(cx + (vx - cx) * mid, cy + (vy - cy) * mid, r)) hi = mid;
        else lo = mid;
      }
      poly[i * 2] = cx + (vx - cx) * lo;
      poly[i * 2 + 1] = cy + (vy - cy) * lo;
    }
    if (areaOf(poly) < minFrac * size * size) return false;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < m; i++) {
      minX = Math.min(minX, poly[i * 2]);
      maxX = Math.max(maxX, poly[i * 2]);
      minY = Math.min(minY, poly[i * 2 + 1]);
      maxY = Math.max(maxY, poly[i * 2 + 1]);
    }
    const x0 = Math.max(0, Math.floor(minX));
    const x1 = Math.min(w - 1, Math.ceil(maxX));
    const y0 = Math.max(0, Math.floor(minY));
    const y1 = Math.min(h - 1, Math.ceil(maxY));
    let total = 0;
    let clash = 0;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (!inside(poly, x + 0.5, y + 0.5)) continue;
        total++;
        const p = y * w + x;
        if (occ[p] >= 0 || region[p] !== r) clash++;
      }
    }
    if (total === 0 || clash > total * 0.18) return false;
    const id = polys.length;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const p = y * w + x;
        if (occ[p] < 0 && region[p] === r && inside(poly, x + 0.5, y + 0.5)) occ[p] = id;
      }
    }
    polys.push(poly);
    tSize.push(size);
    tSwatch.push(regionLabel[r]);
    tPhase.push(phase);
    tRegion.push(r);
    return true;
  };

  // 4. Rows: contour lines of distance / tessera size at k + 1/2, traced with marching squares.
  stage('Setting the outlines');
  const rho = new Float32Array(n);
  for (let p = 0; p < n; p++) rho[p] = dist[p] / sR[region[p]];
  const segK: number[] = [];
  const segE: number[] = [];
  const segP: number[] = [];
  const segR: number[] = [];
  const HOFF = 0;
  const VOFF = n;
  for (let y = 0; y < h - 1; y++) {
    for (let x = 0; x < w - 1; x++) {
      const p = y * w + x;
      const r = region[p];
      if (region[p + 1] !== r || region[p + w] !== r || region[p + w + 1] !== r) continue;
      const a = rho[p];
      const b = rho[p + 1];
      const c = rho[p + w + 1];
      const d = rho[p + w];
      const lo = Math.min(a, b, c, d);
      const hi = Math.max(a, b, c, d);
      const k0 = Math.max(0, Math.ceil(lo - 0.5));
      let k1 = Math.floor(hi - 0.5);
      if (courses[r]) k1 = Math.min(k1, ECHO - 1);
      if (k0 > k1) continue;
      for (let kk = k0; kk <= k1; kk++) {
        const lv = kk + 0.5;
        const cs = (a > lv ? 8 : 0) | (b > lv ? 4 : 0) | (c > lv ? 2 : 0) | (d > lv ? 1 : 0);
        if (cs === 0 || cs === 15) continue;
        const top = () => [x + (lv - a) / (b - a), y, HOFF + p];
        const right = () => [x + 1, y + (lv - b) / (c - b), VOFF + p + 1];
        const bottom = () => [x + (lv - d) / (c - d), y + 1, HOFF + p + w];
        const left = () => [x, y + (lv - a) / (d - a), VOFF + p];
        const seg = (e0: number[], e1: number[]) => {
          segK.push(kk);
          segR.push(r);
          segE.push(e0[2], e1[2]);
          segP.push(e0[0], e0[1], e1[0], e1[1]);
        };
        const centre = (a + b + c + d) / 4 > lv;
        switch (cs) {
          case 1:
          case 14:
            seg(left(), bottom());
            break;
          case 2:
          case 13:
            seg(bottom(), right());
            break;
          case 3:
          case 12:
            seg(left(), right());
            break;
          case 4:
          case 11:
            seg(top(), right());
            break;
          case 6:
          case 9:
            seg(top(), bottom());
            break;
          case 7:
          case 8:
            seg(top(), left());
            break;
          case 5:
            if (centre) {
              seg(top(), left());
              seg(bottom(), right());
            } else {
              seg(top(), right());
              seg(left(), bottom());
            }
            break;
          case 10:
            if (centre) {
              seg(top(), right());
              seg(left(), bottom());
            } else {
              seg(top(), left());
              seg(bottom(), right());
            }
            break;
        }
      }
    }
  }
  // Join segments into chains through their shared edges.
  const S = segK.length;
  const stride = 2 * n;
  const endA = new Map<number, number>();
  const endB = new Map<number, number>();
  for (let s = 0; s < S; s++) {
    for (let e = 0; e < 2; e++) {
      const key = segK[s] * stride + segE[s * 2 + e];
      if (endA.has(key)) endB.set(key, s);
      else endA.set(key, s);
    }
  }
  const visited = new Uint8Array(S);
  interface Chain {
    k: number;
    r: number;
    pts: number[];
    closed: boolean;
  }
  const chains: Chain[] = [];
  const other = (key: number, cur: number) => {
    const a = endA.get(key);
    return a === cur ? endB.get(key) : a;
  };
  for (let s0 = 0; s0 < S; s0++) {
    if (visited[s0]) continue;
    visited[s0] = 1;
    const kk = segK[s0];
    const fwd: number[] = [segP[s0 * 4], segP[s0 * 4 + 1], segP[s0 * 4 + 2], segP[s0 * 4 + 3]];
    let closed = false;
    let cur = s0;
    let edgeId = segE[s0 * 2 + 1];
    for (;;) {
      const nx = other(kk * stride + edgeId, cur);
      if (nx === undefined) break;
      if (nx === s0) {
        closed = true;
        break;
      }
      if (visited[nx]) break;
      visited[nx] = 1;
      const atStart = segE[nx * 2] === edgeId;
      edgeId = atStart ? segE[nx * 2 + 1] : segE[nx * 2];
      if (atStart) fwd.push(segP[nx * 4 + 2], segP[nx * 4 + 3]);
      else fwd.push(segP[nx * 4], segP[nx * 4 + 1]);
      cur = nx;
    }
    if (closed) {
      // The walk came back round to where it began; drop the repeated first point.
      fwd.length -= 2;
      chains.push({ k: kk, r: segR[s0], pts: fwd, closed: true });
      continue;
    }
    const back: number[] = [];
    cur = s0;
    edgeId = segE[s0 * 2];
    for (;;) {
      const nx = other(kk * stride + edgeId, cur);
      if (nx === undefined || visited[nx]) break;
      visited[nx] = 1;
      const atStart = segE[nx * 2] === edgeId;
      edgeId = atStart ? segE[nx * 2 + 1] : segE[nx * 2];
      if (atStart) back.push(segP[nx * 4 + 2], segP[nx * 4 + 3]);
      else back.push(segP[nx * 4], segP[nx * 4 + 1]);
      cur = nx;
    }
    const pts: number[] = [];
    for (let i = back.length - 2; i >= 0; i -= 2) pts.push(back[i], back[i + 1]);
    for (const v of fwd) pts.push(v);
    chains.push({ k: kk, r: segR[s0], pts, closed: false });
  }
  // Outer rows first; within a row, figures before the ground behind them.
  chains.sort((a, b) => a.k - b.k || touches[a.r] - touches[b.r] || a.pts[1] - b.pts[1] || a.pts[0] - b.pts[0]);

  for (const ch of chains) {
    const s = sR[ch.r];
    const g = s * gapFrac;
    const pts = ch.pts;
    const m = pts.length / 2;
    if (m < 2) continue;
    const cum = new Float64Array(m + 1);
    for (let i = 1; i < m; i++)
      cum[i] = cum[i - 1] + Math.hypot(pts[i * 2] - pts[i * 2 - 2], pts[i * 2 + 1] - pts[i * 2 - 1]);
    const total = ch.closed
      ? cum[m - 1] + Math.hypot(pts[0] - pts[(m - 1) * 2], pts[1] - pts[(m - 1) * 2 + 1])
      : cum[m - 1];
    if (ch.closed) cum[m] = total;
    if (total < 0.8 * s) continue;
    const at = (a: number): [number, number] => {
      if (ch.closed) a = ((a % total) + total) % total;
      else a = Math.min(total, Math.max(0, a));
      let lo = 0;
      let hi = ch.closed ? m : m - 1;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (cum[mid] <= a) lo = mid;
        else hi = mid;
      }
      const i0 = lo;
      const i1 = (lo + 1) % m;
      const span = cum[lo + 1] - cum[lo] || 1;
      const t = Math.min(1, Math.max(0, (a - cum[lo]) / span));
      return [pts[i0 * 2] + (pts[i1 * 2] - pts[i0 * 2]) * t, pts[i0 * 2 + 1] + (pts[i1 * 2 + 1] - pts[i0 * 2 + 1]) * t];
    };
    let count: number;
    let step: number;
    let start: number;
    if (ch.closed) {
      count = Math.max(1, Math.round(total / s));
      if (count < 2) continue;
      step = total / count;
      start = rnd() * step;
    } else {
      count = Math.floor(total / s);
      if (count < 1) continue;
      step = s;
      start = (total - count * step) / 2;
    }
    const delta = Math.min(step * 0.5, total * 0.2);
    const normal = (a: number): [number, number] => {
      const p = at(a - delta);
      const q = at(a + delta);
      const tx = q[0] - p[0];
      const ty = q[1] - p[1];
      const l = Math.hypot(tx, ty) || 1;
      return [-ty / l, tx / l];
    };
    const half = (s - g) / 2;
    const jit = s * 0.035;
    for (let j = 0; j < count; j++) {
      const a0 = start + j * step + g / 2;
      const a1 = a0 + step - g;
      const p0 = at(a0);
      const p1 = at(a1);
      const n0 = normal(a0);
      const n1 = normal(a1);
      const poly = [
        p0[0] - n0[0] * half,
        p0[1] - n0[1] * half,
        p1[0] - n1[0] * half,
        p1[1] - n1[1] * half,
        p1[0] + n1[0] * half,
        p1[1] + n1[1] * half,
        p0[0] + n0[0] * half,
        p0[1] + n0[1] * half,
      ];
      for (let i = 0; i < 8; i++) poly[i] += (rnd() - 0.5) * 2 * jit;
      place(poly, ch.r, s, ch.k === 0 ? PHASE_OUTLINE : PHASE_ROWS, 0.3);
    }
  }

  // 5. Straight courses behind the figures, on floors.
  if (style === 'floor') {
    stage('Laying the ground');
    const g = tile * gapFrac;
    const side = tile - g;
    const rows = Math.ceil(h / tile) + 1;
    const oy = rnd() * tile;
    for (let j = -1; j < rows; j++) {
      const yc = oy + (j + 0.5) * tile;
      const ox = (j & 1 ? tile / 2 : 0) + rnd() * tile * 0.2;
      for (let xc = ox - tile; xc < w + tile; xc += tile) {
        const x = xc + (rnd() - 0.5) * tile * 0.08;
        const y = yc + (rnd() - 0.5) * tile * 0.08;
        const xi = Math.floor(x);
        const yi = Math.floor(y);
        if (xi < 0 || yi < 0 || xi >= w || yi >= h) continue;
        const p = yi * w + xi;
        const r = region[p];
        if (!courses[r] || rho[p] < ECHO - 0.15 || occ[p] >= 0) continue;
        const ang = (rnd() - 0.5) * 0.06;
        const sz = side * (0.96 + rnd() * 0.06);
        const cs = Math.cos(ang) * sz * 0.5;
        const sn = Math.sin(ang) * sz * 0.5;
        const poly = [
          x - cs + sn,
          y - sn - cs,
          x + cs + sn,
          y + sn - cs,
          x + cs - sn,
          y + sn + cs,
          x - cs - sn,
          y - sn + cs,
        ];
        place(poly, r, tile, PHASE_COURSES, 0.3);
      }
    }
  }

  // 6. Cut pieces where rows meet, largest gap first.
  stage('Cutting the fillers');
  for (const fmin of [0.34, 0.2, 0.1]) {
    const seeds = new Uint8Array(n);
    for (let p = 0; p < n; p++) if (occ[p] >= 0 || edge[p]) seeds[p] = 1;
    const fsq = edt(seeds, w, h);
    const free = new Float32Array(n);
    let fmax = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = y * w + x;
        free[p] = Math.min(Math.sqrt(fsq[p]), frameDist(x, y));
        if (free[p] > fmax) fmax = free[p];
      }
    }
    const buckets = Math.ceil(fmax * 4) + 1;
    const lists: number[][] = Array.from({ length: buckets }, () => []);
    for (let p = 0; p < n; p++) {
      if (occ[p] >= 0) continue;
      const f = free[p];
      // Only holes at least twice a joint wide; narrower ones are left as grout.
      const sp = sR[region[p]];
      if (f >= Math.max(1.1, sp * gapFrac, fmin * sp * 0.5)) lists[Math.floor(f * 4)].push(p);
    }
    for (let bi = buckets - 1; bi >= 0; bi--) {
      for (const p of lists[bi]) {
        if (occ[p] >= 0) continue;
        const r = region[p];
        const s = sR[r];
        const g = s * gapFrac;
        const f = free[p];
        const side = Math.min(s - g * 0.5, 2 * f - g * 0.5);
        if (side < Math.max(1.8, fmin * s, g * 1.2)) continue;
        const x = (p % w) + 0.5;
        const y = Math.floor(p / w) + 0.5;
        const xi = p % w;
        const yi = Math.floor(p / w);
        const gx = dist[yi * w + Math.min(w - 1, xi + 1)] - dist[yi * w + Math.max(0, xi - 1)];
        const gy = dist[Math.min(h - 1, yi + 1) * w + xi] - dist[Math.max(0, yi - 1) * w + xi];
        const ang = Math.atan2(gy, gx) + (rnd() - 0.5) * 0.3;
        const ux = Math.cos(ang) * side * 0.5;
        const uy = Math.sin(ang) * side * 0.5;
        const corners = [
          [x - ux + uy, y - uy - ux],
          [x + ux + uy, y + uy - ux],
          [x + ux - uy, y + uy + ux],
          [x - ux - uy, y - uy + ux],
        ];
        const poly: number[] = [];
        const cut = rnd() < 0.55 ? Math.floor(rnd() * 4) : -1;
        for (let i = 0; i < 4; i++) {
          const [vx, vy] = corners[i];
          if (i !== cut) {
            poly.push(vx, vy);
            continue;
          }
          const [px, py] = corners[(i + 3) % 4];
          const [qx, qy] = corners[(i + 1) % 4];
          const t1 = 0.22 + rnd() * 0.25;
          const t2 = 0.22 + rnd() * 0.25;
          poly.push(vx + (px - vx) * t1, vy + (py - vy) * t1, vx + (qx - vx) * t2, vy + (qy - vy) * t2);
        }
        place(poly, r, side, PHASE_FILL, 0.22);
      }
    }
  }

  // The tray, and each tessera's own variation: a little of the picture's shading within each patch.
  const palette: Swatch[] = swatchLab.map((lab) => {
    const sw: [number, number, number] =
      style === 'floor' && defaultMaterial(lab, style) === STONE ? [lab[0], lab[1] * 0.86, lab[2] * 0.86] : lab;
    return { lab: sw, material: defaultMaterial(lab, style), tiles: 0, border: false };
  });
  if (style === 'gold') {
    // The ground behind the figure turns to gold: the colour that holds most of the frame, and any
    // close neighbour of it that holds a good share too.
    const share = new Float64Array(k);
    for (let x = 0; x < w; x++) {
      share[label[x]]++;
      share[label[(h - 1) * w + x]]++;
    }
    for (let y = 0; y < h; y++) {
      share[label[y * w]]++;
      share[label[y * w + w - 1]]++;
    }
    let best = -1;
    for (let j = 0; j < k; j++) if (best < 0 || share[j] > share[best]) best = j;
    if (best >= 0) {
      palette[best].material = GOLD;
      for (let j = 0; j < k; j++) {
        if (j === best || share[j] < share[best] * 0.5) continue;
        const [l0, a0, b0] = swatchLab[best];
        const [l1, a1, b1] = swatchLab[j];
        if (Math.hypot(l1 - l0, a1 - a0, b1 - b0) < 13) palette[j].material = GOLD;
      }
    }
  }
  const ring = borderSwatches(style);
  const ringBase = palette.length;
  palette.push(...ring);

  // 7. The border, a whole number of cells around the picture.
  stage('Framing it');
  const ox = RING * cell;
  const oy = RING * cell;
  const NX = Math.round(w / cell) + 2 * RING;
  const NY = Math.round(h / cell) + 2 * RING;
  const ringTiles: { x: number; y: number; dark: boolean; ang: number }[] = [];
  const cxp = (NX * cell) / 2;
  const cyp = (NY * cell) / 2;
  for (let j = 0; j < NY; j++) {
    for (let i = 0; i < NX; i++) {
      const dl = i;
      const dr = NX - 1 - i;
      const dt = j;
      const db = NY - 1 - j;
      const depth = Math.min(dl, dr, dt, db);
      if (depth >= RING) continue;
      let dark: boolean;
      if (depth === 0 || depth === RING - 1) dark = true;
      else if (depth === 1 || depth === RING - 2) dark = false;
      else {
        const nearX = Math.min(dl, dr);
        const nearY = Math.min(dt, db);
        if (nearX >= 2 && nearX <= 6 && nearY >= 2 && nearY <= 6) {
          dark = CORNER[nearY - 2][nearX - 2] === '1';
        } else if (nearY >= 2 && nearY <= 6) {
          const u = i - 7;
          dark = MEANDER[nearY - 2][((u % 6) + 6) % 6] === '1';
        } else {
          const u = j - 7;
          dark = MEANDER[nearX - 2][((u % 6) + 6) % 6] === '1';
        }
      }
      const x = (i + 0.5) * cell;
      const y = (j + 0.5) * cell;
      ringTiles.push({ x, y, dark, ang: Math.atan2(y - cyp, x - cxp) });
    }
  }
  ringTiles.sort((a, b) => a.ang - b.ang);

  // Pack everything for the page.
  const count = polys.length + ringTiles.length;
  const poly = new Float32Array(count * 12);
  const sides = new Uint8Array(count);
  const centre = new Float32Array(count * 2);
  const size = new Float32Array(count);
  const swatch = new Uint16Array(count);
  const jitter = new Float32Array(count * 3);
  const rand = new Float32Array(count * 3);
  const phase = new Uint8Array(count);
  const shade = style === 'floor' ? 0.42 : 0.32;
  for (let t = 0; t < polys.length; t++) {
    const pl = polys[t];
    const m = Math.min(6, pl.length / 2);
    sides[t] = m;
    let cx = 0;
    let cy = 0;
    for (let i = 0; i < m; i++) {
      poly[t * 12 + i * 2] = pl[i * 2] + ox;
      poly[t * 12 + i * 2 + 1] = pl[i * 2 + 1] + oy;
      cx += pl[i * 2];
      cy += pl[i * 2 + 1];
    }
    cx /= m;
    cy /= m;
    centre[t * 2] = cx + ox;
    centre[t * 2 + 1] = cy + oy;
    size[t] = tSize[t];
    const sw = tSwatch[t];
    swatch[t] = sw;
    palette[sw].tiles++;
    const p = Math.min(h - 1, Math.max(0, Math.floor(cy))) * w + Math.min(w - 1, Math.max(0, Math.floor(cx)));
    const glass = palette[sw].material !== STONE;
    jitter[t * 3] = (L[p] - swatchLab[sw][0]) * shade + gauss() * (glass ? 3.2 : 2.4);
    jitter[t * 3 + 1] = gauss() * 1.4;
    jitter[t * 3 + 2] = gauss() * 1.4;
    rand[t * 3] = rnd();
    rand[t * 3 + 1] = rnd();
    rand[t * 3 + 2] = rnd();
    phase[t] = tPhase[t];
  }
  const gb = cell * 0.14;
  for (let q = 0; q < ringTiles.length; q++) {
    const t = polys.length + q;
    const rt = ringTiles[q];
    const ang = (rnd() - 0.5) * 0.07;
    const sz = (cell - gb) * (0.95 + rnd() * 0.07);
    const cs = Math.cos(ang) * sz * 0.5;
    const sn = Math.sin(ang) * sz * 0.5;
    const x = rt.x + (rnd() - 0.5) * cell * 0.06;
    const y = rt.y + (rnd() - 0.5) * cell * 0.06;
    const pts = [
      x - cs + sn,
      y - sn - cs,
      x + cs + sn,
      y + sn - cs,
      x + cs - sn,
      y + sn + cs,
      x - cs - sn,
      y - sn + cs,
    ];
    for (let i = 0; i < 8; i++) poly[t * 12 + i] = pts[i];
    sides[t] = 4;
    centre[t * 2] = x;
    centre[t * 2 + 1] = y;
    size[t] = cell;
    const sw = ringBase + (rt.dark ? 0 : 1);
    swatch[t] = sw;
    palette[sw].tiles++;
    jitter[t * 3] = gauss() * 2.2;
    jitter[t * 3 + 1] = gauss() * 1.0;
    jitter[t * 3 + 2] = gauss() * 1.0;
    rand[t * 3] = rnd();
    rand[t * 3 + 1] = rnd();
    rand[t * 3 + 2] = rnd();
    phase[t] = PHASE_BORDER;
  }

  return {
    width: NX * cell,
    height: NY * cell,
    ox,
    oy,
    pw: w,
    ph: h,
    count,
    poly,
    sides,
    centre,
    size,
    swatch,
    jitter,
    rand,
    phase,
    palette,
    sinopia: sinopiaOf(region, regionLabel, centres, w, h),
  };
}
