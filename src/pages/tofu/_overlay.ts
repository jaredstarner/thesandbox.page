// What the map prints on top of itself: sheet titles, block names, and, close
// in, each character drawn crisp by the browser at full size (in colour, for
// emoji), with its code point under it.

import { drawString, hex, type Ucd } from './_data';
import { labelRect, PITCH, PLANE, PLANE_NAMES, PLANES, cpAt, sheetAt, type Layout, type LabelRect } from './_layout';
import { FONT } from './_scan';

export interface View {
  originX: number;
  originY: number;
  /** Device pixels per cell. */
  scale: number;
  dpr: number;
  width: number;
  height: number;
}

interface Label {
  /** The release that put the block's first character on the map. */
  age: number;
  rect: LabelRect;
  lines: string[];
  /** Font size as a share of the rectangle's width in cells. */
  size: number;
}

/** State codes shared with the shader. */
export const State = { Empty: 0, Pending: 1, Drawn: 2, Tofu: 3, Quiet: 4, Private: 5, Surrogate: 6 } as const;

let SANS = 'Helvetica Neue, Arial, sans-serif';
let MONO = 'ui-monospace, monospace';

/** Canvas can't read CSS variables, so the page passes its resolved font stacks in. */
export function setFonts(sans: string, mono: string): void {
  if (sans) SANS = sans;
  if (mono) MONO = mono;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export class Overlay {
  private ctx: CanvasRenderingContext2D;
  private labels: Label[] = [];
  private ucd: Ucd;

  constructor(
    private canvas: HTMLCanvasElement,
    ucd: Ucd,
  ) {
    this.ctx = canvas.getContext('2d')!;
    this.ucd = ucd;
  }

  /** Lay out every block's name once fonts are in, so widths are measured in the right face. */
  prepare(): void {
    const { ctx } = this;
    ctx.font = `600 100px ${SANS}`;
    // A block that fills its whole sheet is named by the sheet's title instead.
    const blocks = this.ucd.blocks.filter((b) => b.end - b.start < 0xffff);
    this.labels = blocks.map((b) => {
      const rect = labelRect(b.start, b.end);
      const words = b.name.split(' ');
      let age = 255;
      for (let cp = b.start; cp <= b.end; cp++) if (this.ucd.age[cp]) age = Math.min(age, this.ucd.age[cp]);
      let best: Label = { age, rect, lines: [b.name], size: 0 };
      for (let n = 1; n <= Math.min(3, words.length); n++) {
        const lines = balance(words, n, (s) => ctx.measureText(s).width);
        const widest = Math.max(...lines.map((l) => ctx.measureText(l).width)) / 100;
        // Size in cells: fit 86% of the width and 62% of the height.
        const size = Math.min((rect.w * 0.86) / widest, (rect.h * 0.62) / (n * 1.12));
        if (size > best.size * 1.08) best = { age, rect, lines, size };
      }
      return best;
    });
  }

  draw(
    view: View,
    layout: Layout,
    stateAt: (cp: number) => number,
    nameAt: (cp: number) => string | null,
    fontsMode: boolean,
    cutoff: number,
  ): number {
    const { ctx, canvas } = this;
    if (canvas.width !== view.width || canvas.height !== view.height) {
      canvas.width = view.width;
      canvas.height = view.height;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, view.width, view.height);
    const css = view.scale / view.dpr;
    const toX = (wx: number) => (wx - view.originX) * view.scale;
    const toY = (wy: number) => (wy - view.originY) * view.scale;

    // Close in, the browser draws each character itself.
    const glyphs = smooth(13, 19, css);
    let drawn = 0;
    if (glyphs > 0) drawn = this.drawGlyphs(view, layout, glyphs, stateAt, nameAt, fontsMode);

    // Block names, fading as the characters take over.
    const labelAlpha = 1 - smooth(9, 15, css);
    if (labelAlpha > 0) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      for (const l of this.labels) {
        if (l.age > cutoff) continue;
        const [sx, sy] = sheetAt(l.rect.plane, layout);
        let px = l.size * view.scale;
        const min = 8.5 * view.dpr;
        if (px < min) continue;
        px = Math.min(px, 22 * view.dpr);
        const cx = toX(sx + l.rect.x + l.rect.w / 2);
        const cy = toY(sy + l.rect.y + l.rect.h / 2);
        const half = (l.rect.w * view.scale) / 2;
        if (cx + half < 0 || cx - half > view.width || cy < -px * 3 || cy > view.height + px * 3) continue;
        const fade = smooth(min, min * 1.5, l.size * view.scale) * labelAlpha;
        ctx.font = `600 ${px}px ${SANS}`;
        const lh = px * 1.12;
        const top = cy - ((l.lines.length - 1) * lh) / 2;
        ctx.lineWidth = Math.max(2, px * 0.22);
        ctx.strokeStyle = `rgba(248, 245, 238, ${0.72 * fade})`;
        ctx.fillStyle = `rgba(31, 29, 26, ${0.86 * fade})`;
        l.lines.forEach((line, i) => {
          ctx.strokeText(line, cx, top + i * lh);
          ctx.fillText(line, cx, top + i * lh);
        });
      }
    }

    // Sheets with nothing to show say how much room they hold.
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let p = 4; p < PLANES; p++) {
      if (p === 14) continue;
      const [sx, sy] = sheetAt(p, layout);
      const w = PLANE * view.scale;
      const x = toX(sx) + w / 2;
      const y = toY(sy) + w / 2;
      if (x + w < 0 || x - w > view.width || y + w < 0 || y - w > view.height) continue;
      const size = Math.min(15, Math.max(9.5, (PLANE * css) / 17)) * view.dpr;
      if (w < size * 9) continue;
      const lines =
        p < 15
          ? ['65,536 code points', 'not one assigned yet']
          : ['65,534 code points', 'left for private use'];
      ctx.font = `500 ${size}px ${SANS}`;
      ctx.fillStyle = p < 15 ? 'rgba(31, 29, 26, 0.38)' : 'rgba(31, 29, 26, 0.55)';
      lines.forEach((l, i) => ctx.fillText(l, x, y + (i - 0.5) * size * 1.3));
    }

    // Sheet titles, printed in the margin above each sheet.
    ctx.textBaseline = 'alphabetic';
    for (let p = 0; p < PLANES; p++) {
      const [sx, sy] = sheetAt(p, layout);
      const x = toX(sx);
      const y = toY(sy);
      const w = PLANE * view.scale;
      if (x > view.width || x + w < 0 || y - 40 * view.dpr > view.height || y + w < 0) continue;
      const size = Math.min(13, Math.max(9.5, ((PITCH - PLANE) * css) / 3.4)) * view.dpr;
      const base = y - Math.min(10 * view.dpr, (PITCH - PLANE) * view.scale * 0.22);
      const lo = (p << 16).toString(16).toUpperCase().padStart(4, '0');
      const hi = ((p << 16) | 0xffff).toString(16).toUpperCase().padStart(4, '0');
      ctx.fillStyle = 'rgba(31, 29, 26, 0.86)';
      ctx.textAlign = 'left';
      ctx.font = `700 ${size}px ${MONO}`;
      let tag = `PLANE ${p}`;
      if (ctx.measureText(tag).width > w) tag = String(p);
      const tagW = ctx.measureText(tag).width;
      if (tagW > w) continue;
      ctx.fillText(tag, x, base);
      const room = w - tagW;
      ctx.font = `500 ${size}px ${SANS}`;
      const name = PLANE_NAMES[p];
      const nameW = ctx.measureText(name).width;
      if (room > nameW + size * 1.5) {
        ctx.fillStyle = 'rgba(31, 29, 26, 0.72)';
        ctx.fillText(name, x + tagW + size * 0.8, base);
      }
      ctx.font = `400 ${size * 0.92}px ${MONO}`;
      const span = `U+${lo}–${hi}`;
      const spanW = ctx.measureText(span).width;
      if (room > nameW + spanW + size * 3) {
        ctx.textAlign = 'right';
        ctx.fillStyle = 'rgba(31, 29, 26, 0.5)';
        ctx.fillText(span, x + w, base);
      }
    }
    return drawn;
  }

  private drawGlyphs(
    view: View,
    layout: Layout,
    alpha: number,
    stateAt: (cp: number) => number,
    nameAt: (cp: number) => string | null,
    fontsMode: boolean,
  ): number {
    const { ctx } = this;
    const s = view.scale;
    const css = s / view.dpr;
    const x0 = view.originX;
    const y0 = view.originY;
    const x1 = x0 + view.width / s;
    const y1 = y0 + view.height / s;
    const showCode = smooth(40, 52, css);
    const showName = smooth(96, 120, css);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    const glyphPx = s * 0.56;
    const glyphFont = `${glyphPx}px ${FONT}`;
    let count = 0;
    for (let p = 0; p < PLANES; p++) {
      const [sx, sy] = sheetAt(p, layout);
      const cx0 = Math.max(0, Math.floor(x0 - sx));
      const cy0 = Math.max(0, Math.floor(y0 - sy));
      const cx1 = Math.min(PLANE - 1, Math.floor(x1 - sx));
      const cy1 = Math.min(PLANE - 1, Math.floor(y1 - sy));
      if (cx0 > cx1 || cy0 > cy1) continue;
      for (let cy = cy0; cy <= cy1; cy++)
        for (let cx = cx0; cx <= cx1; cx++) {
          const cp = cpAt(p, cx, cy);
          const st = stateAt(cp);
          if (st !== State.Drawn && st !== State.Tofu) continue;
          const px = (sx + cx - x0) * s;
          const py = (sy + cy - y0) * s;
          const tofu = st === State.Tofu;
          ctx.globalAlpha = alpha;
          ctx.font = glyphFont;
          ctx.fillStyle = tofu ? (fontsMode ? '#fbf3e9' : '#c63a20') : '#1f1d1a';
          ctx.fillText(drawString(cp, this.ucd), px + s / 2, py + s * (showCode > 0 ? 0.62 : 0.7));
          if (showCode > 0) {
            ctx.globalAlpha = alpha * showCode;
            ctx.font = `500 ${Math.max(9 * view.dpr, s * 0.1)}px ${MONO}`;
            ctx.fillStyle = tofu && fontsMode ? 'rgba(251, 243, 233, 0.8)' : 'rgba(31, 29, 26, 0.55)';
            ctx.fillText(hex(cp), px + s / 2, py + s * 0.9);
          }
          if (showName > 0) {
            const name = nameAt(cp);
            if (name) {
              ctx.globalAlpha = alpha * showName;
              const np = Math.max(8 * view.dpr, s * 0.055);
              ctx.font = `500 ${np}px ${SANS}`;
              ctx.fillStyle = tofu && fontsMode ? 'rgba(251, 243, 233, 0.85)' : 'rgba(31, 29, 26, 0.62)';
              const lines = wrap(name, s * 0.86, (t) => ctx.measureText(t).width).slice(0, 2);
              lines.forEach((l, i) => ctx.fillText(l, px + s / 2, py + s * 0.1 + np * (1 + i * 1.15)));
            }
          }
          count++;
        }
    }
    ctx.globalAlpha = 1;
    return count;
  }
}

/** Split words into n lines of roughly equal width. */
function balance(words: string[], n: number, width: (s: string) => number): string[] {
  if (n <= 1) return [words.join(' ')];
  const total = width(words.join(' '));
  const target = total / n;
  const lines: string[] = [];
  let line: string[] = [];
  for (const w of words) {
    const next = [...line, w].join(' ');
    if (line.length && width(next) > target * 1.08 && lines.length < n - 1) {
      lines.push(line.join(' '));
      line = [w];
    } else line.push(w);
  }
  lines.push(line.join(' '));
  return lines;
}

function wrap(text: string, max: number, width: (s: string) => number): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (line && width(next) > max) {
      lines.push(line);
      line = w;
    } else line = next;
  }
  if (line) lines.push(line);
  if (lines.length > 2) lines[1] = lines[1] + '…';
  return lines;
}
