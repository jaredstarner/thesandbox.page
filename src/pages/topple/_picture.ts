// /topple/: turns a word, or an emoji, into the colours on the backs of a
// field of dominoes: lettered large, sampled a domino at a time, and matched to
// the colours dominoes come in.

import { RAINBOW, WHITE, nearestColour } from './_palette';

const PICTOGRAPHIC = /\p{Extended_Pictographic}/u;

/**
 * A picture function for fieldPlan: palette index at (u, v), u across the
 * field left to right, v from the near edge to the far edge.
 */
export function makePicture(
  word: string,
  cols: number,
  rows: number,
  family: string,
  colour: number | 'rainbow',
): (u: number, v: number) => number {
  const text = word.trim() || ' ';
  const S = 8;
  const w = cols * S;
  const h = rows * S;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const grid = new Uint8Array(cols * rows).fill(WHITE);
  if (!ctx) return () => WHITE;
  const emoji = PICTOGRAPHIC.test(text);
  const font = (px: number) =>
    emoji ? `${px}px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif` : `900 ${px}px ${family}`;
  let px = h * 0.86;
  ctx.font = font(px);
  const m = ctx.measureText(text);
  const fit = Math.min(1, (w * 0.92) / Math.max(1, m.width));
  px *= fit;
  ctx.font = font(px);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#000';
  const mm = ctx.measureText(text);
  const asc = mm.actualBoundingBoxAscent;
  const desc = mm.actualBoundingBoxDescent;
  ctx.fillText(emoji ? text : text.toUpperCase(), w / 2, h / 2 + (asc - desc) / 2);
  const img = ctx.getImageData(0, 0, w, h).data;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      let a = 0;
      let rr = 0;
      let gg = 0;
      let bb = 0;
      for (let y = 0; y < S; y++) {
        for (let x = 0; x < S; x++) {
          const k = ((r * S + y) * w + c * S + x) * 4;
          const al = img[k + 3] / 255;
          a += al;
          rr += (img[k] / 255) * al;
          gg += (img[k + 1] / 255) * al;
          bb += (img[k + 2] / 255) * al;
        }
      }
      const cover = a / (S * S);
      if (cover < 0.42) continue;
      let idx: number;
      if (emoji) idx = nearestColour(rr / a, gg / a, bb / a);
      else if (colour === 'rainbow') idx = RAINBOW[Math.floor((c / cols) * RAINBOW.length)];
      else idx = colour;
      grid[r * cols + c] = idx;
    }
  }
  return (u, v) => {
    const c = Math.min(cols - 1, Math.max(0, Math.floor(u * cols)));
    const r = Math.min(rows - 1, Math.max(0, Math.floor((1 - v) * rows)));
    return grid[r * cols + c];
  };
}
