// Where each code point sits on the map.
//
// Each of the 17 planes is a 256 x 256 sheet of cells. A sheet is cut into 256
// squares of 16 x 16 code points, which follow a Hilbert curve so that a block
// spanning several squares stays in one piece, like a country on a map. Inside
// a square the code points run in reading order, sixteen to a row, so an
// alphabet still reads left to right.

export const PLANE = 256;
export const PLANES = 17;
/** Space between sheets, in cells: room for each sheet's title. */
export const GAP = 44;
export const PITCH = PLANE + GAP;
/** The display textures hold the sheets four across and five down. */
export const TEX_W = 1024;
export const TEX_H = 1280;

const N = 16;
const D2X = new Uint8Array(N * N);
const D2Y = new Uint8Array(N * N);
const XY2D = new Uint8Array(N * N);

for (let d = 0; d < N * N; d++) {
  let x = 0;
  let y = 0;
  let t = d;
  for (let s = 1; s < N; s *= 2) {
    const rx = 1 & (t >> 1);
    const ry = 1 & (t ^ rx);
    if (ry === 0) {
      if (rx === 1) {
        x = s - 1 - x;
        y = s - 1 - y;
      }
      const tmp = x;
      x = y;
      y = tmp;
    }
    x += s * rx;
    y += s * ry;
    t >>= 2;
  }
  D2X[d] = x;
  D2Y[d] = y;
  XY2D[y * N + x] = d;
}

export const PLANE_NAMES = [
  'Basic Multilingual Plane',
  'Supplementary Multilingual Plane',
  'Supplementary Ideographic Plane',
  'Tertiary Ideographic Plane',
  'Unassigned',
  'Unassigned',
  'Unassigned',
  'Unassigned',
  'Unassigned',
  'Unassigned',
  'Unassigned',
  'Unassigned',
  'Unassigned',
  'Unassigned',
  'Supplementary Special-purpose Plane',
  'Supplementary Private Use Area-A',
  'Supplementary Private Use Area-B',
];

/** A code point's cell inside its plane's sheet. */
export function cellOf(cp: number): { plane: number; x: number; y: number } {
  const plane = cp >> 16;
  const g = (cp >> 8) & 255;
  return { plane, x: D2X[g] * 16 + (cp & 15), y: D2Y[g] * 16 + ((cp >> 4) & 15) };
}

/** The code point in a cell of a plane's sheet. */
export function cpAt(plane: number, x: number, y: number): number {
  const g = XY2D[(y >> 4) * N + (x >> 4)];
  return (plane << 16) | (g << 8) | ((y & 15) << 4) | (x & 15);
}

/** Index of a code point's cell in the display textures. */
export function texIndex(cp: number): number {
  const { plane, x, y } = cellOf(cp);
  return ((plane >> 2) * PLANE + y) * TEX_W + (plane & 3) * PLANE + x;
}

/** How many sheets go across, and the size of the whole arrangement in cells. */
export interface Layout {
  cols: number;
  rows: number;
  width: number;
  height: number;
}

/** The column count that shows the sheets largest in a free area of this size. */
export function layoutFor(freeW: number, freeH: number): Layout {
  let best: Layout | null = null;
  let bestScale = 0;
  for (let cols = 3; cols <= 6; cols++) {
    const rows = Math.ceil(PLANES / cols);
    const l = { cols, rows, width: cols * PITCH - GAP, height: rows * PITCH - GAP };
    const scale = Math.min(freeW / l.width, freeH / l.height);
    if (scale > bestScale * 1.02) {
      best = l;
      bestScale = scale;
    }
  }
  return best!;
}

/** The top-left corner of a plane's sheet in map space. */
export const sheetAt = (plane: number, layout: Layout): [number, number] => [
  (plane % layout.cols) * PITCH,
  Math.floor(plane / layout.cols) * PITCH,
];

/** The plane and cell under a map-space point, or null between sheets. */
export function hit(wx: number, wy: number, layout: Layout): { plane: number; x: number; y: number } | null {
  const sx = Math.floor(wx / PITCH);
  const sy = Math.floor(wy / PITCH);
  if (sx < 0 || sy < 0 || sx >= layout.cols) return null;
  const plane = sy * layout.cols + sx;
  if (plane >= PLANES) return null;
  const x = Math.floor(wx - sx * PITCH);
  const y = Math.floor(wy - sy * PITCH);
  if (x < 0 || y < 0 || x >= PLANE || y >= PLANE) return null;
  return { plane, x, y };
}

/**
 * Where to print each block's name: the largest rectangle of whole 16 x 16
 * squares it fills, or the rows it holds when it fits inside one square.
 */
export interface LabelRect {
  plane: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export function labelRect(start: number, end: number): LabelRect {
  const plane = start >> 16;
  const full = new Uint8Array(N * N);
  let any = false;
  for (let g = 0; g < N * N; g++) {
    const a = (plane << 16) | (g << 8);
    if (a >= start && a + 255 <= end) {
      full[D2Y[g] * N + D2X[g]] = 1;
      any = true;
    }
  }
  if (any) {
    // Largest rectangle of full squares, by brute force over a 16 x 16 grid.
    let best = { x: 0, y: 0, w: 0, h: 0, area: 0 };
    for (let y0 = 0; y0 < N; y0++)
      for (let x0 = 0; x0 < N; x0++) {
        if (!full[y0 * N + x0]) continue;
        let maxW = N - x0;
        for (let y1 = y0; y1 < N; y1++) {
          let w = 0;
          while (w < maxW && full[y1 * N + x0 + w]) w++;
          if (!w) break;
          maxW = w;
          const h = y1 - y0 + 1;
          // Prefer wide rectangles a little: names read across.
          const area = w * h * (w >= h ? 1.15 : 1);
          if (area > best.area) best = { x: x0, y: y0, w, h, area };
        }
      }
    return { plane, x: best.x * 16, y: best.y * 16, w: best.w * 16, h: best.h * 16 };
  }
  // A block inside one square: whole rows of sixteen.
  const a = cellOf(start);
  const b = (start >> 8) === (end >> 8) ? cellOf(end) : cellOf(start | 255);
  return { plane, x: a.x - (a.x & 15), y: a.y, w: 16, h: b.y - a.y + 1 };
}
