// The Linnet's display: a 320x200 bitmap in sixteen colours with a border,
// text drawn into it in 40 columns and 25 rows. Text and graphics share the
// one bitmap, so printing scrolls pictures off the top like everything else.

import { GLYPHS } from './_font';

export const W = 320;
export const H = 200;
export const COLS = 40;
export const ROWS = 25;
export const BORDER_X = 32;
export const BORDER_Y = 24;
export const FULL_W = W + BORDER_X * 2;
export const FULL_H = H + BORDER_Y * 2;

/** The Linnet palette, by number, with the names the manual gives them. */
export const PALETTE: { name: string; rgb: [number, number, number] }[] = [
  { name: 'Black', rgb: [16, 16, 22] },
  { name: 'Navy', rgb: [34, 46, 108] },
  { name: 'Brick', rgb: [184, 64, 47] },
  { name: 'Rose', rgb: [214, 99, 140] },
  { name: 'Moss', rgb: [63, 125, 52] },
  { name: 'Teal', rgb: [36, 136, 138] },
  { name: 'Ochre', rgb: [201, 154, 46] },
  { name: 'Cream', rgb: [239, 230, 207] },
  { name: 'Slate', rgb: [93, 98, 112] },
  { name: 'Sky', rgb: [111, 163, 224] },
  { name: 'Coral', rgb: [239, 138, 90] },
  { name: 'Lilac', rgb: [169, 139, 217] },
  { name: 'Leaf', rgb: [143, 209, 106] },
  { name: 'Aqua', rgb: [127, 224, 216] },
  { name: 'Lemon', rgb: [242, 227, 107] },
  { name: 'White', rgb: [255, 255, 255] },
];

export const DEFAULT_INK = 7;
export const DEFAULT_PAPER = 1;
export const DEFAULT_BORDER = 5;

export class Screen {
  pix = new Uint8Array(W * H);
  ink = DEFAULT_INK;
  paper = DEFAULT_PAPER;
  border = DEFAULT_BORDER;
  /** Text cursor, in character cells. */
  row = 0;
  col = 0;
  /** Last point plotted, for DRAW. */
  lastX = 0;
  lastY = 0;
  /** Bumped on every change, so the renderer can skip still frames. */
  version = 0;
  /** Lines scrolled off the top since the counter was last reset. */
  scrolled = 0;

  reset(): void {
    this.ink = DEFAULT_INK;
    this.paper = DEFAULT_PAPER;
    this.border = DEFAULT_BORDER;
    this.cls();
  }

  cls(): void {
    this.pix.fill(this.paper);
    this.row = 0;
    this.col = 0;
    this.lastX = 0;
    this.lastY = 0;
    this.version++;
  }

  /** Draw one character cell at the cursor without moving it. */
  putChar(code: number, row = this.row, col = this.col, ink = this.ink, paper = this.paper): void {
    const g = GLYPHS[code & 255];
    const x0 = col * 8;
    const y0 = row * 8;
    for (let r = 0; r < 8; r++) {
      const bits = g[r];
      const o = (y0 + r) * W + x0;
      for (let c = 0; c < 8; c++) this.pix[o + c] = bits & (0x80 >> c) ? ink : paper;
    }
    this.version++;
  }

  scroll(): void {
    this.pix.copyWithin(0, W * 8);
    this.pix.fill(this.paper, W * (H - 8));
    this.scrolled++;
    this.version++;
  }

  newline(): void {
    this.col = 0;
    this.row++;
    if (this.row >= ROWS) {
      this.scroll();
      this.row = ROWS - 1;
    }
  }

  /** Print text at the cursor, wrapping at the right edge and scrolling at the foot. */
  print(text: string): void {
    for (const ch of text) {
      const code = ch.charCodeAt(0);
      if (ch === '\n') {
        this.newline();
        continue;
      }
      if (this.col >= COLS) this.newline();
      this.putChar(code);
      this.col++;
    }
  }

  /** Move to the start of a fresh line unless already at one. */
  freshLine(): void {
    if (this.col > 0) this.newline();
  }

  locate(row: number, col: number): void {
    this.row = clamp(Math.floor(row), 0, ROWS - 1);
    this.col = clamp(Math.floor(col), 0, COLS - 1);
  }

  plot(x: number, y: number, colour = this.ink): void {
    x = Math.round(x);
    y = Math.round(y);
    this.lastX = x;
    this.lastY = y;
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    this.pix[y * W + x] = colour;
    this.version++;
  }

  point(x: number, y: number): number {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= W || y >= H) return -1;
    return this.pix[y * W + x];
  }

  /** A line from the last point plotted; returns how many pixels it set. */
  draw(x1: number, y1: number, colour = this.ink): number {
    let x0 = this.lastX;
    let y0 = this.lastY;
    x1 = Math.round(x1);
    y1 = Math.round(y1);
    const dx = Math.abs(x1 - x0);
    const dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    let n = 0;
    for (let guard = 0; guard < 4000; guard++) {
      if (x0 >= 0 && y0 >= 0 && x0 < W && y0 < H) this.pix[y0 * W + x0] = colour;
      n++;
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) {
        err += dy;
        x0 += sx;
      }
      if (e2 <= dx) {
        err += dx;
        y0 += sy;
      }
    }
    this.lastX = x1;
    this.lastY = y1;
    this.version++;
    return n;
  }

  circle(cx: number, cy: number, r: number, colour = this.ink): number {
    cx = Math.round(cx);
    cy = Math.round(cy);
    r = Math.round(Math.abs(r));
    let x = r;
    let y = 0;
    let err = 1 - r;
    let n = 0;
    const set = (px: number, py: number) => {
      if (px >= 0 && py >= 0 && px < W && py < H) this.pix[py * W + px] = colour;
    };
    while (x >= y) {
      set(cx + x, cy + y);
      set(cx + y, cy + x);
      set(cx - y, cy + x);
      set(cx - x, cy + y);
      set(cx - x, cy - y);
      set(cx - y, cy - x);
      set(cx + y, cy - x);
      set(cx + x, cy - y);
      n += 8;
      y++;
      if (err < 0) err += 2 * y + 1;
      else {
        x--;
        err += 2 * (y - x) + 1;
      }
    }
    this.lastX = cx;
    this.lastY = cy;
    this.version++;
    return n;
  }

  /** A filled box between two corners. */
  box(x0: number, y0: number, x1: number, y1: number, colour = this.ink): number {
    const ax = clamp(Math.round(Math.min(x0, x1)), 0, W - 1);
    const bx = clamp(Math.round(Math.max(x0, x1)), 0, W - 1);
    const ay = clamp(Math.round(Math.min(y0, y1)), 0, H - 1);
    const by = clamp(Math.round(Math.max(y0, y1)), 0, H - 1);
    if (Math.max(x0, x1) < 0 || Math.min(x0, x1) >= W || Math.max(y0, y1) < 0 || Math.min(y0, y1) >= H) return 0;
    for (let y = ay; y <= by; y++) this.pix.fill(colour, y * W + ax, y * W + bx + 1);
    this.version++;
    return (bx - ax + 1) * (by - ay + 1);
  }

  /** Flood fill the region of one colour around a point; returns its size. */
  fill(x: number, y: number, colour = this.ink): number {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= W || y >= H) return 0;
    const target = this.pix[y * W + x];
    if (target === colour) return 0;
    const stack = [y * W + x];
    let n = 0;
    while (stack.length) {
      const p = stack.pop()!;
      if (this.pix[p] !== target) continue;
      let l = p;
      const rowStart = p - (p % W);
      while (l > rowStart && this.pix[l - 1] === target) l--;
      let r = p;
      while (r < rowStart + W - 1 && this.pix[r + 1] === target) r++;
      for (let q = l; q <= r; q++) {
        this.pix[q] = colour;
        n++;
        if (q >= W && this.pix[q - W] === target) stack.push(q - W);
        if (q < W * (H - 1) && this.pix[q + W] === target) stack.push(q + W);
      }
    }
    this.version++;
    return n;
  }
}

function clamp(v: number, a: number, b: number): number {
  return v < a ? a : v > b ? b : v;
}

export interface Overlay {
  /** Text drawn in a box at the top right, for the proofreader. */
  proof?: string;
  /** Text cell to show the blinking cursor in, or null. */
  cursor?: { row: number; col: number } | null;
  cursorOn?: boolean;
  /** Border stripes while the tape plays: a phase and a mode. */
  tape?: { phase: number; mode: 'leader' | 'data' } | null;
}

/** Paint the screen, its border, and any overlay into an ImageData of FULL_W x FULL_H. */
export function paint(screen: Screen, img: ImageData, overlay: Overlay = {}): void {
  const d = img.data;
  const rgb = PALETTE.map((p) => p.rgb);
  // Border.
  for (let y = 0; y < FULL_H; y++) {
    let c = screen.border;
    if (overlay.tape) {
      const band = overlay.tape.mode === 'leader' ? 9 : 3;
      const stripe = Math.floor((y + overlay.tape.phase) / band) % 2;
      c = overlay.tape.mode === 'leader' ? (stripe ? 5 : 2) : stripe ? 14 : 1;
    }
    const [r, g, b] = rgb[c];
    for (let x = 0; x < FULL_W; x++) {
      if (y >= BORDER_Y && y < BORDER_Y + H && x >= BORDER_X && x < BORDER_X + W) {
        x = BORDER_X + W - 1;
        continue;
      }
      const o = (y * FULL_W + x) * 4;
      d[o] = r;
      d[o + 1] = g;
      d[o + 2] = b;
      d[o + 3] = 255;
    }
  }
  // Bitmap.
  for (let y = 0; y < H; y++) {
    let o = ((y + BORDER_Y) * FULL_W + BORDER_X) * 4;
    const row = y * W;
    for (let x = 0; x < W; x++) {
      const [r, g, b] = rgb[screen.pix[row + x]];
      d[o] = r;
      d[o + 1] = g;
      d[o + 2] = b;
      d[o + 3] = 255;
      o += 4;
    }
  }
  if (overlay.cursor && overlay.cursorOn) {
    const { row, col } = overlay.cursor;
    if (row >= 0 && row < ROWS && col >= 0 && col < COLS) {
      for (let y = 0; y < 8; y++) {
        let o = ((row * 8 + y + BORDER_Y) * FULL_W + col * 8 + BORDER_X) * 4;
        for (let x = 0; x < 8; x++) {
          d[o] = 255 - d[o];
          d[o + 1] = 255 - d[o + 1];
          d[o + 2] = 255 - d[o + 2];
          o += 4;
        }
      }
    }
  }
  if (overlay.proof) {
    const text = ` ${overlay.proof} `;
    const col0 = COLS - text.length;
    for (let i = 0; i < text.length; i++) {
      const g = GLYPHS[text.charCodeAt(i)];
      for (let y = 0; y < 8; y++) {
        let o = ((y + BORDER_Y) * FULL_W + (col0 + i) * 8 + BORDER_X) * 4;
        for (let x = 0; x < 8; x++) {
          const on = g[y] & (0x80 >> x);
          const [r, gg, b] = on ? rgb[0] : rgb[14];
          d[o] = r;
          d[o + 1] = gg;
          d[o + 2] = b;
          o += 4;
        }
      }
    }
  }
}
