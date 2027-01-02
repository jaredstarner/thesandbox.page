// Pixel art for the ring's "GIFs". Each sprite is rows of palette letters,
// built at compile time into a small SVG: one path per colour, horizontal runs
// merged, crisp edges. Several frames become a self-contained animation (SMIL
// inside the SVG), so an <img> of it loops like an animated GIF, with no script.

export type Palette = Record<string, string>;

export interface Sprite {
  frames: string[][];
  palette: Palette;
  /** Frames per second for animated sprites. */
  fps?: number;
  /** Per-frame hold, in frames, when frames should not all last the same time. */
  holds?: number[];
}

function pathFor(rows: string[], ch: string): string {
  let d = '';
  rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      if (row[x] !== ch) {
        x++;
        continue;
      }
      let len = 1;
      while (row[x + len] === ch) len++;
      d += `M${x} ${y}h${len}v1h-${len}z`;
      x += len;
    }
  });
  return d;
}

function frameMarkup(rows: string[], palette: Palette): string {
  const used = new Set(rows.join(''));
  let out = '';
  for (const [ch, colour] of Object.entries(palette)) {
    if (!used.has(ch)) continue;
    const d = pathFor(rows, ch);
    if (d) out += `<path fill="${colour}" d="${d}"/>`;
  }
  return out;
}

export function size(s: Sprite): { w: number; h: number } {
  const rows = s.frames[0];
  const w = rows[0].length;
  // Hand-drawn rows are easy to miscount; fail the build rather than ship a torn sprite.
  for (const [i, frame] of s.frames.entries()) {
    if (frame.length !== rows.length) throw new Error(`Sprite frame ${i} has ${frame.length} rows, not ${rows.length}`);
    for (const [y, r] of frame.entries())
      if (r.length !== w) throw new Error(`Sprite frame ${i} row ${y} is ${r.length} wide, not ${w}: "${r}"`);
  }
  return { w, h: rows.length };
}

export function svg(s: Sprite): string {
  const { w, h } = size(s);
  const fps = s.fps ?? 4;
  const n = s.frames.length;
  let body = '';
  if (n === 1) {
    body = frameMarkup(s.frames[0], s.palette);
  } else {
    const holds = s.holds ?? s.frames.map(() => 1);
    const total = holds.reduce((a, b) => a + b, 0);
    const dur = total / fps;
    let start = 0;
    s.frames.forEach((rows, i) => {
      const a = start / total;
      const b = (start + holds[i]) / total;
      start += holds[i];
      const f = (x: number) => +x.toFixed(4);
      let values: string;
      let times: string;
      if (i === 0) {
        values = 'visible;hidden';
        times = `0;${f(b)}`;
      } else if (i === n - 1) {
        values = 'hidden;visible';
        times = `0;${f(a)}`;
      } else {
        values = 'hidden;visible;hidden';
        times = `0;${f(a)};${f(b)}`;
      }
      body +=
        `<g visibility="${i === 0 ? 'visible' : 'hidden'}">` +
        `<animate attributeName="visibility" values="${values}" keyTimes="${times}" dur="${dur}s" calcMode="discrete" repeatCount="indefinite"/>` +
        frameMarkup(rows, s.palette) +
        `</g>`;
    });
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" shape-rendering="crispEdges">${body}</svg>`;
}

/** A data URI for an SVG string, escaping only what must be escaped. */
export function uri(markup: string): string {
  return (
    'data:image/svg+xml,' +
    markup
      .replace(/"/g, "'")
      .replace(/[<>#%{}\n]/g, (c) => encodeURIComponent(c))
      .replace(/\s+/g, ' ')
  );
}

export interface Img {
  src: string;
  width: number;
  height: number;
}

/** A sprite ready for <img>, at an integer scale. */
export function img(s: Sprite, scale = 1): Img {
  const { w, h } = size(s);
  return { src: uri(svg(s)), width: w * scale, height: h * scale };
}

/** Mirror every frame left to right. */
export function flip(s: Sprite): Sprite {
  return { ...s, frames: s.frames.map((rows) => rows.map((r) => [...r].reverse().join(''))) };
}

/** Repeat a tile horizontally, frame by frame (dividers). */
export function repeatX(s: Sprite, times: number): Sprite {
  return { ...s, frames: s.frames.map((rows) => rows.map((r) => r.repeat(times))) };
}

// ---------------------------------------------------------------------------
// A 5x7 pixel font, for lettering inside images (counters, signs, the cam).

const GLYPHS: Record<string, string> = {
  A: '.###.|#...#|#...#|#####|#...#|#...#|#...#',
  B: '####.|#...#|#...#|####.|#...#|#...#|####.',
  C: '.###.|#...#|#....|#....|#....|#...#|.###.',
  D: '####.|#...#|#...#|#...#|#...#|#...#|####.',
  E: '#####|#....|#....|####.|#....|#....|#####',
  F: '#####|#....|#....|####.|#....|#....|#....',
  G: '.###.|#...#|#....|#.###|#...#|#...#|.####',
  H: '#...#|#...#|#...#|#####|#...#|#...#|#...#',
  I: '.###.|..#..|..#..|..#..|..#..|..#..|.###.',
  J: '..###|...#.|...#.|...#.|...#.|#..#.|.##..',
  K: '#...#|#..#.|#.#..|##...|#.#..|#..#.|#...#',
  L: '#....|#....|#....|#....|#....|#....|#####',
  M: '#...#|##.##|#.#.#|#.#.#|#...#|#...#|#...#',
  N: '#...#|#...#|##..#|#.#.#|#..##|#...#|#...#',
  O: '.###.|#...#|#...#|#...#|#...#|#...#|.###.',
  P: '####.|#...#|#...#|####.|#....|#....|#....',
  Q: '.###.|#...#|#...#|#...#|#.#.#|#..#.|.##.#',
  R: '####.|#...#|#...#|####.|#.#..|#..#.|#...#',
  S: '.####|#....|#....|.###.|....#|....#|####.',
  T: '#####|..#..|..#..|..#..|..#..|..#..|..#..',
  U: '#...#|#...#|#...#|#...#|#...#|#...#|.###.',
  V: '#...#|#...#|#...#|#...#|#...#|.#.#.|..#..',
  W: '#...#|#...#|#...#|#.#.#|#.#.#|#.#.#|.#.#.',
  X: '#...#|#...#|.#.#.|..#..|.#.#.|#...#|#...#',
  Y: '#...#|#...#|.#.#.|..#..|..#..|..#..|..#..',
  Z: '#####|....#|...#.|..#..|.#...|#....|#####',
  '0': '.###.|#...#|#..##|#.#.#|##..#|#...#|.###.',
  '1': '..#..|.##..|..#..|..#..|..#..|..#..|.###.',
  '2': '.###.|#...#|....#|...#.|..#..|.#...|#####',
  '3': '#####|...#.|..#..|...#.|....#|#...#|.###.',
  '4': '...#.|..##.|.#.#.|#..#.|#####|...#.|...#.',
  '5': '#####|#....|####.|....#|....#|#...#|.###.',
  '6': '..##.|.#...|#....|####.|#...#|#...#|.###.',
  '7': '#####|....#|...#.|..#..|.#...|.#...|.#...',
  '8': '.###.|#...#|#...#|.###.|#...#|#...#|.###.',
  '9': '.###.|#...#|#...#|.####|....#|...#.|.##..',
  ' ': '.....|.....|.....|.....|.....|.....|.....',
  '.': '.....|.....|.....|.....|.....|.##..|.##..',
  ',': '.....|.....|.....|.....|.##..|..#..|.#...',
  ':': '.....|.##..|.##..|.....|.##..|.##..|.....',
  '/': '.....|....#|...#.|..#..|.#...|#....|.....',
  '!': '..#..|..#..|..#..|..#..|..#..|.....|..#..',
  '?': '.###.|#...#|....#|...#.|..#..|.....|..#..',
  '-': '.....|.....|.....|#####|.....|.....|.....',
  "'": '..#..|..#..|.#...|.....|.....|.....|.....',
  '#': '.#.#.|.#.#.|#####|.#.#.|#####|.#.#.|.#.#.',
  '&': '.##..|#..#.|#.#..|.#...|#.#.#|#..#.|.##.#',
  '+': '.....|..#..|..#..|#####|..#..|..#..|.....',
  '*': '.....|..#..|#.#.#|.###.|#.#.#|..#..|.....',
  '(': '...#.|..#..|.#...|.#...|.#...|..#..|...#.',
  ')': '.#...|..#..|...#.|...#.|...#.|..#..|.#...',
};

export const FONT_W = 5;
export const FONT_H = 7;

/** Rows of '#' and '.' for a line of text, one blank column between glyphs. */
export function textRows(text: string, gap = 1): string[] {
  const rows = Array.from({ length: FONT_H }, () => '');
  const chars = [...text.toUpperCase()];
  chars.forEach((c, i) => {
    const g = (GLYPHS[c] ?? GLYPHS['?']).split('|');
    for (let y = 0; y < FONT_H; y++) rows[y] += g[y] + (i < chars.length - 1 ? '.'.repeat(gap) : '');
  });
  return rows;
}

/** The glyph table for the client (the LakeCam letters its own timestamp). */
export const GLYPH_TABLE = GLYPHS;

/** Paint text rows into a sprite frame at (x, y) with a palette letter. */
export function stamp(frame: string[], rows: string[], x: number, y: number, ch: string): string[] {
  const out = frame.slice();
  rows.forEach((r, dy) => {
    const line = [...out[y + dy]];
    [...r].forEach((p, dx) => {
      if (p === '#' && x + dx < line.length && x + dx >= 0) line[x + dx] = ch;
    });
    out[y + dy] = line.join('');
  });
  return out;
}

/** A blank frame filled with one palette letter. */
export function blank(w: number, h: number, ch = '.'): string[] {
  return Array.from({ length: h }, () => ch.repeat(w));
}
