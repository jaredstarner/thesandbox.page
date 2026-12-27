// Entry stamps for the visa pages, one per experiment, drawn at build time.
// Every stamp is a link to its experiment. Its ink is white with
// mix-blend-mode: multiply until the link is :visited, when CSS swaps in a real
// ink colour; a :visited colour keeps the unvisited alpha, so it can't start
// transparent. The browser paints the result for the visitor and reports the
// unvisited style to scripts, so the page itself never learns which are inked.

import { mulberry32 } from './_emblem';

export interface StampSource {
  slug: string;
  href: string;
  title: string;
  date: Date;
  plot?: number;
}

export type Ink = 'violet' | 'blue' | 'red' | 'green' | 'black';

export interface Stamp {
  href: string;
  title: string;
  label: string;
  ink: Ink;
  /** Centre, as percentages of the page. */
  x: number;
  y: number;
  /** Width as a percentage of the page width. */
  w: number;
  rot: number;
  /** Offset into the shared grain mask, so no two stamps wear the same texture. */
  grain: [number, number];
  svg: string;
}

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const INKS: Ink[] = ['violet', 'blue', 'red', 'green', 'black'];
export const STAMPS_PER_PAGE = 10;

function stampDate(d: Date): string {
  return `${String(d.getUTCDate()).padStart(2, '0')} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Size a single line of condensed capitals to fit `width` units: font size, and a squeeze when it can't. */
function fit(text: string, width: number, max: number): { size: number; squeeze: string } {
  const per = 0.5; // average advance of IBM Plex Sans Condensed capitals, in ems
  const size = Math.min(max, width / (text.length * per));
  const floor = max * 0.62;
  if (size >= floor) return { size, squeeze: '' };
  return { size: floor, squeeze: ` textLength="${width.toFixed(1)}" lengthAdjust="spacingAndGlyphs"` };
}

function line(text: string, x: number, y: number, width: number, max: number, weight = 600, spacing = 0.04): string {
  const f = fit(text, width, max);
  return `<text class="f" x="${x}" y="${y}" font-size="${f.size.toFixed(1)}" font-weight="${weight}" letter-spacing="${spacing}em" text-anchor="middle"${f.squeeze}>${esc(text)}</text>`;
}

/** Text on a circular arc centred on (cx, cy); `top` runs over the top, otherwise along the bottom. */
function arcText(id: string, text: string, cx: number, cy: number, r: number, top: boolean, max: number): string {
  const len = Math.PI * r * 0.86;
  const f = fit(text, len, max);
  const d = top
    ? `M${cx - r} ${cy}A${r} ${r} 0 0 1 ${cx + r} ${cy}`
    : `M${cx - r} ${cy}A${r} ${r} 0 0 0 ${cx + r} ${cy}`;
  return (
    `<path id="${id}" d="${d}" fill="none" stroke="none"/>` +
    `<text class="f" font-size="${f.size.toFixed(1)}" font-weight="600" letter-spacing="0.06em"${f.squeeze}>` +
    `<textPath href="#${id}" startOffset="50%" text-anchor="middle">${esc(text)}</textPath></text>`
  );
}

type Shape = 'round' | 'rect' | 'oval' | 'octagon' | 'arrow';
const SHAPES: Shape[] = ['round', 'rect', 'oval', 'octagon', 'arrow', 'round', 'rect'];

/** One stamp's SVG, in a 200-unit box (rect stamps are 200 by 128). */
function drawStamp(
  id: string,
  shape: Shape,
  title: string,
  date: string,
  plot: string,
  rnd: () => number,
): {
  svg: string;
  aspect: number;
} {
  const t = title.toUpperCase();
  const arrowLeft = rnd() < 0.5;
  if (shape === 'round') {
    return {
      aspect: 1,
      svg:
        `<svg viewBox="0 0 200 200" aria-hidden="true">` +
        `<circle class="l" cx="100" cy="100" r="93" stroke-width="5"/>` +
        `<circle class="l" cx="100" cy="100" r="80" stroke-width="2"/>` +
        arcText(`${id}-t`, t, 100, 100, 64, true, 19) +
        arcText(`${id}-b`, plot, 100, 100, 76, false, 15) +
        `<path class="l" d="M30 82H170M30 118H170" stroke-width="2.5"/>` +
        line(date, 100, 108, 128, 22, 600, 0.02) +
        `</svg>`,
    };
  }
  if (shape === 'oval') {
    return {
      aspect: 200 / 140,
      svg:
        `<svg viewBox="0 0 200 140" aria-hidden="true">` +
        `<ellipse class="l" cx="100" cy="70" rx="95" ry="65" stroke-width="4.5"/>` +
        `<ellipse class="l" cx="100" cy="70" rx="84" ry="55" stroke-width="1.6"/>` +
        line(t, 100, 52, 128, 18) +
        line(date, 100, 82, 140, 24, 600, 0.02) +
        line(plot, 100, 106, 90, 13, 500, 0.12) +
        `</svg>`,
    };
  }
  if (shape === 'octagon') {
    const c = 28;
    const d = `M${c} 4H${200 - c}L196 ${c}V${132 - c}L${200 - c} 128H${c}L4 ${132 - c}V${c}Z`;
    return {
      aspect: 200 / 132,
      svg:
        `<svg viewBox="0 0 200 132" aria-hidden="true">` +
        `<path class="l" d="${d}" stroke-width="4.5" stroke-linejoin="round"/>` +
        line(t, 100, 40, 150, 19) +
        `<path class="l" d="M22 52H178M22 92H178" stroke-width="2"/>` +
        line(date, 100, 81, 150, 26, 600, 0.02) +
        line(`ADMITTED · ${plot}`, 100, 114, 150, 12, 500, 0.12) +
        `</svg>`,
    };
  }
  if (shape === 'arrow') {
    // A box with an arrow head on one side: the entry mark used at many borders.
    const d = arrowLeft ? 'M40 6H196V122H40L6 64Z' : 'M4 6H160L194 64L160 122H4Z';
    const cx = arrowLeft ? 116 : 84;
    return {
      aspect: 200 / 128,
      svg:
        `<svg viewBox="0 0 200 128" aria-hidden="true">` +
        `<path class="l" d="${d}" stroke-width="4.5" stroke-linejoin="round"/>` +
        line(t, cx, 40, 132, 18) +
        line(date, cx, 76, 140, 25, 600, 0.02) +
        line(plot, cx, 104, 120, 13, 500, 0.14) +
        `</svg>`,
    };
  }
  return {
    aspect: 200 / 128,
    svg:
      `<svg viewBox="0 0 200 128" aria-hidden="true">` +
      `<rect class="l" x="4" y="4" width="192" height="120" rx="10" stroke-width="4.5"/>` +
      `<rect class="l" x="13" y="13" width="174" height="102" rx="5" stroke-width="1.6"/>` +
      `<text class="f" x="100" y="34" font-size="11" font-weight="500" letter-spacing="0.3em" text-anchor="middle">ENTRY</text>` +
      line(t, 100, 58, 160, 19) +
      line(date, 100, 89, 160, 26, 600, 0.02) +
      line(plot, 100, 108, 120, 11, 500, 0.16) +
      `</svg>`,
  };
}

/** Lay the stamps out over visa pages, oldest plot first: a jittered grid with two empty cells a page. */
export function layoutStamps(sources: StampSource[]): Stamp[][] {
  const sorted = [...sources].sort((a, b) => (a.plot ?? 0) - (b.plot ?? 0));
  const pages: Stamp[][] = [];
  const cols = 4;
  const rows = 3;
  for (let p = 0; p * STAMPS_PER_PAGE < sorted.length; p++) {
    const rnd = mulberry32(9001 + p * 131);
    const cells = Array.from({ length: cols * rows }, (_, i) => i);
    for (let i = cells.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [cells[i], cells[j]] = [cells[j], cells[i]];
    }
    const chosen = cells.slice(0, STAMPS_PER_PAGE).sort((a, b) => a - b);
    const items = sorted.slice(p * STAMPS_PER_PAGE, (p + 1) * STAMPS_PER_PAGE);
    pages.push(
      items.map((src, i) => {
        const r = mulberry32(
          src.slug.split('').reduce((h, ch) => Math.imul(h ^ ch.charCodeAt(0), 16777619), 2166136261),
        );
        const cell = chosen[i];
        const col = cell % cols;
        const row = Math.floor(cell / cols);
        const shape = SHAPES[Math.floor(r() * SHAPES.length)];
        const plot = src.plot ? `PLOT ${src.plot}` : 'THE SURVEY';
        const { svg, aspect } = drawStamp(`st-${src.slug}`, shape, src.title, stampDate(src.date), plot, r);
        const base = shape === 'round' ? 20 : 25;
        const w = base + r() * 3.5;
        return {
          href: src.href,
          title: src.title,
          label: `${src.title}, plot ${src.plot ?? ''}, opened ${stampDate(src.date)}`,
          ink: INKS[Math.floor(r() * INKS.length)],
          x: 6 + ((col + 0.5) / cols) * 88 + (r() - 0.5) * 9,
          y: 15 + ((row + 0.5) / rows) * 74 + (r() - 0.5) * 12 * (aspect > 1.2 ? 1 : 0.6),
          w,
          rot: (r() - 0.5) * 36,
          grain: [Math.round(r() * 100), Math.round(r() * 100)],
          svg,
        };
      }),
    );
  }
  return pages;
}
