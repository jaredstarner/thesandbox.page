// The ring's bigger pictures, built as SVG at compile time: Maya's drawings in
// the look of a paint program (hard edges, flat fills, blocky lettering), and
// the map of town she drew to ask where people saw her dog.

import { textRows } from './_pix';

/** Blocky pixel lettering, the paint program's text tool at a small size. */
export function ptext(str: string, x: number, y: number, scale: number, fill: string): string {
  const rows = textRows(str);
  let d = '';
  rows.forEach((r, dy) => {
    let dx = 0;
    while (dx < r.length) {
      if (r[dx] !== '#') {
        dx++;
        continue;
      }
      let len = 1;
      while (r[dx + len] === '#') len++;
      d += `M${x + dx * scale} ${y + dy * scale}h${len * scale}v${scale}h-${len * scale}z`;
      dx += len;
    }
  });
  return `<path fill="${fill}" d="${d}"/>`;
}

export const textWidth = (str: string, scale: number) => (str.length * 6 - 1) * scale;

const open = (w: number, h: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" shape-rendering="crispEdges">`;

const K = '#000000';
const BROWN = '#996633';
const DARK = '#663300';

/** The dog as Maya draws him, at an offset. */
function paintDog(ox: number, oy: number, hat = false): string {
  const t = (x: number, y: number) => `${x + ox} ${y + oy}`;
  let s = '';
  // curly tail
  s += `<path d="M${t(100, 125)} C${t(78, 112)} ${t(72, 84)} ${t(94, 82)} C${t(112, 80)} ${t(110, 104)} ${t(92, 100)}" fill="none" stroke="${BROWN}" stroke-width="8" stroke-linecap="round"/>`;
  // legs
  for (const x of [122, 146, 196, 220])
    s += `<path d="M${t(x, 160)}L${t(x + (x % 3) - 1, 204)}" stroke="${BROWN}" stroke-width="11" stroke-linecap="square"/><ellipse cx="${x + ox + 2}" cy="${206 + oy}" rx="9" ry="4" fill="${K}"/>`;
  // body
  s += `<ellipse cx="${170 + ox}" cy="${140 + oy}" rx="72" ry="38" fill="${BROWN}" stroke="${K}" stroke-width="3"/>`;
  // spots
  s += `<ellipse cx="${150 + ox}" cy="${128 + oy}" rx="14" ry="9" fill="${DARK}"/>`;
  // ears and head
  s += `<path d="M${t(229, 84)} L${t(220, 48)} L${t(250, 74)} Z" fill="#ffffff" stroke="${K}" stroke-width="3"/>`;
  s += `<path d="M${t(262, 74)} L${t(288, 50)} L${t(282, 88)} Z" fill="${DARK}" stroke="${K}" stroke-width="3"/>`;
  s += `<circle cx="${250 + ox}" cy="${106 + oy}" r="33" fill="${BROWN}" stroke="${K}" stroke-width="3"/>`;
  s += `<circle cx="${246 + ox}" cy="${99 + oy}" r="5" fill="${K}"/><circle cx="${264 + ox}" cy="${99 + oy}" r="5" fill="${K}"/>`;
  s += `<circle cx="${245 + ox}" cy="${97 + oy}" r="1.5" fill="#ffffff"/><circle cx="${263 + ox}" cy="${97 + oy}" r="1.5" fill="#ffffff"/>`;
  s += `<ellipse cx="${272 + ox}" cy="${113 + oy}" rx="7" ry="5" fill="${K}"/>`;
  s += `<path d="M${t(248, 122)} Q${t(258, 132)} ${t(272, 122)}" fill="none" stroke="${K}" stroke-width="3"/>`;
  s += `<path d="M${t(256, 127)} h10 v9 a5 5 0 0 1 -10 0 z" fill="#ff6699" stroke="${K}" stroke-width="2"/>`;
  if (hat) {
    s += `<path d="M${t(236, 76)} L${t(256, 26)} L${t(276, 76)} Z" fill="#ff0099" stroke="${K}" stroke-width="3"/>`;
    s += `<path d="M${t(242, 62)} L${t(270, 62)} M${t(248, 46)} L${t(264, 46)}" stroke="#ffff00" stroke-width="5"/>`;
    s += `<circle cx="${256 + ox}" cy="${24 + oy}" r="7" fill="#ffff00" stroke="${K}" stroke-width="2"/>`;
  }
  return s;
}

/** Maya's drawing of Biscuit, since the camera was out of film. */
export function biscuitDrawing(): string {
  let s = open(320, 240);
  s += `<rect width="320" height="240" fill="#ffffff"/>`;
  s += `<circle cx="36" cy="36" r="20" fill="#ffff00" stroke="#ff9900" stroke-width="3"/>`;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    s += `<path d="M${36 + Math.cos(a) * 26} ${36 + Math.sin(a) * 26}L${36 + Math.cos(a) * 36} ${36 + Math.sin(a) * 36}" stroke="#ff9900" stroke-width="3"/>`;
  }
  let grass = 'M0 240 L0 206 ';
  for (let x = 0; x <= 320; x += 8) grass += `L${x} ${x % 16 ? 200 : 208} `;
  s += `<path d="${grass} L320 240 Z" fill="#00cc00"/>`;
  s += paintDog(0, 0);
  s += ptext('BISCUIT', 96, 8, 3, '#cc0000');
  s += ptext('WHITE EAR', 88, 50, 2, '#0000cc');
  s += `<path d="M196 58 L216 60" stroke="#0000cc" stroke-width="3"/><path d="M216 60 l-8 -5 l0 10 z" fill="#0000cc"/>`;
  s += ptext('BY MAYA', 262, 228, 1, '#000000');
  return s + '</svg>';
}

/** Biscuit home, in a party hat, drawn on New Year's morning. */
export function homeDrawing(): string {
  let s = open(320, 240);
  s += `<rect width="320" height="240" fill="#ffffff"/>`;
  const confetti = ['#ff0000', '#00cc00', '#0000ff', '#ff00ff', '#ff9900', '#00cccc'];
  for (let i = 0; i < 46; i++) {
    const x = (i * 71) % 316;
    const y = (i * 37) % 236;
    if ((x > 150 && x < 300 && y > 30 && y < 200) || (x < 150 && y < 70)) continue;
    s += `<rect x="${x}" y="${y}" width="5" height="5" fill="${confetti[i % confetti.length]}"/>`;
  }
  s += `<rect x="0" y="206" width="320" height="34" fill="#3366ff"/>`;
  s += `<path d="M0 206 h320" stroke="#000000" stroke-width="3"/>`;
  s += paintDog(0, 2, true);
  s += ptext('HOME!!!', 18, 10, 4, '#cc0000');
  s += ptext('HAPPY 2000', 18, 48, 2, '#009900');
  s += ptext('BY MAYA', 262, 228, 1, '#ffffff');
  return s + '</svg>';
}

// ---------------------------------------------------------------------------
// The map. Coordinates are shared with the image map on Maya's page.

export interface Place {
  id: string;
  label: string;
  /** Image map rectangle: x1, y1, x2, y2. */
  rect: [number, number, number, number];
}

const FISH: { n: number; x: number; y: number; fill: string }[] = [
  { n: 1, x: 298, y: 104, fill: '#cc0000' },
  { n: 2, x: 318, y: 98, fill: '#cc0000' },
  { n: 3, x: 338, y: 106, fill: '#cc0000' },
  { n: 4, x: 304, y: 126, fill: '#cc0000' },
  { n: 5, x: 324, y: 130, fill: '#cc0000' },
  { n: 6, x: 344, y: 124, fill: '#cc0000' },
  { n: 7, x: 412, y: 114, fill: '#009900' },
  { n: 8, x: 374, y: 156, fill: '#0033cc' },
  { n: 9, x: 434, y: 166, fill: '#ffcc00' },
];

export const PLACES: Place[] = [
  { id: 'home', label: 'My house', rect: [20, 44, 80, 98] },
  { id: 'library', label: 'Library', rect: [128, 106, 180, 148] },
  { id: 'iga', label: 'IGA', rect: [128, 156, 174, 184] },
  { id: 'dot', label: "Dot's house", rect: [10, 140, 84, 186] },
  { id: 'church', label: 'Church', rect: [132, 234, 182, 284] },
  { id: 'depot', label: 'Old train station', rect: [148, 276, 218, 320] },
  { id: 'ramp', label: 'Boat ramp', rect: [240, 300, 330, 320] },
  { id: 'dock', label: 'Public dock', rect: [240, 220, 330, 238] },
  { id: 'boathouse', label: 'Boathouse', rect: [244, 340, 334, 368] },
  { id: 'sven', label: "Sven's", rect: [124, 362, 216, 392] },
  { id: 'rink', label: 'Rink', rect: [16, 266, 94, 304] },
  { id: 'school', label: 'School', rect: [16, 316, 74, 364] },
  ...FISH.map((f) => ({
    id: `fish${f.n}`,
    label: `Fish house ${f.n}`,
    rect: [f.x - 3, f.y - 8, f.x + 15, f.y + 20] as [number, number, number, number],
  })),
];

function house(x: number, y: number, w: number, h: number, wall: string, roof: string): string {
  return (
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${wall}" stroke="${K}" stroke-width="2"/>` +
    `<path d="M${x - 4} ${y} L${x + w / 2} ${y - h * 0.6} L${x + w + 4} ${y} Z" fill="${roof}" stroke="${K}" stroke-width="2"/>`
  );
}

export function townMap(): string {
  const W = 480;
  const H = 400;
  let s = open(W, H);
  s += `<rect width="${W}" height="${H}" fill="#ffffff"/>`;
  s += ptext('MAP OF LANTERN LAKE', 10, 8, 2, '#000000');
  s += ptext('BY MAYA L. AGE 10', 10, 28, 1, '#666666');
  // compass
  s += `<path d="M452 40 L452 12" stroke="${K}" stroke-width="3"/><path d="M452 6 l-7 10 h14 z" fill="${K}"/>`;
  s += ptext('N', 460, 20, 2, '#000000');
  // the lake
  s += `<path d="M262 80 L300 62 L380 58 L450 70 L472 110 L470 220 L462 300 L440 370 L380 390 L300 392 L262 380 L256 340 L254 280 L258 210 L252 150 L256 100 Z" fill="#99ccff" stroke="#3366cc" stroke-width="3"/>`;
  s += ptext('LAKE', 372, 270, 3, '#3366cc');
  s += ptext('(FROZEN)', 376, 296, 1, '#3366cc');
  // streets
  const road = (d: string) => `<path d="${d}" stroke="#999999" stroke-width="7" fill="none"/>`;
  s += road('M10 100 H238') + road('M10 230 H238') + road('M120 60 V392') + road('M238 60 V392');
  s += ptext('BIRCH ST', 14, 108, 1, '#666666');
  s += ptext('CHURCH ST', 30, 238, 1, '#666666');
  s += ptext('MAIN ST', 126, 60, 1, '#666666');
  s += ptext('LAKE ST', 186, 60, 1, '#666666');
  // railroad
  s += `<path d="M222 150 V392" stroke="${K}" stroke-width="2"/>`;
  for (let y = 154; y < 392; y += 8) s += `<path d="M216 ${y} h12" stroke="${K}" stroke-width="2"/>`;
  // my house
  s += house(32, 76, 26, 20, '#ffff99', '#cc0000');
  s += `<rect x="41" y="84" width="8" height="12" fill="${DARK}"/>`;
  s += ptext('MY HOUSE', 22, 46, 1, '#000000');
  // a heart over my house
  s += `<path d="M70 70 c-4 -6 -12 -2 -8 4 l8 8 l8 -8 c4 -6 -4 -10 -8 -4 z" fill="#ff3399"/>`;
  // library
  s += `<rect x="132" y="110" width="44" height="24" fill="#cc6633" stroke="${K}" stroke-width="2"/>`;
  s += ptext('BOOKS', 140, 118, 1, '#ffffff');
  s += ptext('LIBRARY', 134, 140, 1, '#000000');
  // IGA
  s += `<rect x="132" y="160" width="38" height="20" fill="#cccccc" stroke="${K}" stroke-width="2"/>`;
  s += ptext('IGA', 143, 167, 1, '#cc0000');
  // Dot's house on the hill
  s += `<path d="M10 186 Q30 150 50 172 Q64 146 84 186 Z" fill="#66cc66" stroke="#339933" stroke-width="2"/>`;
  s += house(36, 156, 22, 16, '#ffccff', '#9933cc');
  s += ptext("DOT'S HOUSE", 12, 190, 1, '#000000');
  // church
  s += `<rect x="140" y="244" width="34" height="26" fill="#ffffff" stroke="${K}" stroke-width="2"/>`;
  s += `<path d="M150 244 L157 226 L164 244 Z" fill="#ffffff" stroke="${K}" stroke-width="2"/>`;
  s += `<path d="M157 212 V224 M152 217 H162" stroke="${K}" stroke-width="2"/>`;
  s += ptext('CHURCH', 138, 276, 1, '#000000');
  // the old depot
  s += house(186, 284, 28, 16, '#996633', '#663300');
  s += ptext('OLD TRAIN', 150, 304, 1, '#000000');
  s += ptext('STATION', 150, 312, 1, '#000000');
  // boat ramp
  s += `<path d="M238 304 L272 306 L272 316 L238 314 Z" fill="#999999" stroke="${K}" stroke-width="2"/>`;
  s += ptext('BOAT RAMP', 276, 308, 1, '#000000');
  // public dock
  s += `<path d="M240 230 H290" stroke="#663300" stroke-width="6"/>`;
  s += ptext('DOCK', 294, 227, 1, '#000000');
  // boathouse
  s += `<rect x="248" y="346" width="24" height="16" fill="#cc3333" stroke="${K}" stroke-width="2"/>`;
  s += `<path d="M244 346 L260 336 L276 346 Z" fill="#666666" stroke="${K}" stroke-width="2"/>`;
  s += ptext('BOATHOUSE', 278, 350, 1, '#000000');
  // Sven's
  s += `<rect x="180" y="368" width="32" height="20" fill="#cc9966" stroke="${K}" stroke-width="2"/>`;
  s += ptext('BAIT', 185, 375, 1, '#000000');
  s += ptext("SVEN'S", 128, 376, 1, '#000000');
  // rink and school
  s += `<rect x="20" y="270" width="70" height="30" rx="8" fill="#ccffff" stroke="#3399cc" stroke-width="2"/>`;
  s += ptext('RINK', 44, 282, 1, '#3399cc');
  s += `<rect x="20" y="322" width="50" height="26" fill="#ffcc00" stroke="${K}" stroke-width="2"/>`;
  s += `<path d="M45 322 V312" stroke="${K}" stroke-width="2"/><path d="M45 312 h8 v5 h-8" fill="#ff0000"/>`;
  s += ptext('SCHOOL', 20, 354, 1, '#000000');
  // fish houses
  s += ptext('FISH HOUSES', 300, 84, 1, '#000000');
  for (const f of FISH) {
    s += `<rect x="${f.x}" y="${f.y}" width="12" height="10" fill="${f.fill}" stroke="${K}" stroke-width="1.5"/>`;
    s += `<path d="M${f.x - 1} ${f.y} L${f.x + 6} ${f.y - 5} L${f.x + 13} ${f.y} Z" fill="#666666" stroke="${K}" stroke-width="1"/>`;
    s += ptext(String(f.n), f.x + 4, f.y + 12, 1, '#000000');
  }
  // the question
  s += ptext('WHERE IS', 268, 184, 2, '#ff0000');
  s += ptext('BISCUIT???', 268, 202, 2, '#ff0000');
  return s + '</svg>';
}

// ---------------------------------------------------------------------------
// Marlene's quilts: blocks pieced from printed fabrics, quilted with a running
// stitch. Vector, since her scanner made everything look like this anyway.

interface Fabric {
  id: string;
  base: string;
  ink: string;
  kind: 'calico' | 'dots' | 'stripe' | 'solid' | 'check';
}

const FABRICS: Fabric[] = [
  { id: 'red', base: '#b22234', ink: '#f4c2c2', kind: 'calico' },
  { id: 'cream', base: '#fbf3dc', ink: '#e3cfa0', kind: 'dots' },
  { id: 'green', base: '#2e6b3a', ink: '#9fd3a8', kind: 'calico' },
  { id: 'navy', base: '#1f2f6b', ink: '#8ea2e0', kind: 'dots' },
  { id: 'gold', base: '#e7b416', ink: '#fff2b0', kind: 'calico' },
  { id: 'rose', base: '#e88aa5', ink: '#fbd5e0', kind: 'stripe' },
  { id: 'brown', base: '#7a4b2a', ink: '#c99b72', kind: 'check' },
  { id: 'sky', base: '#8fbfe3', ink: '#e1f0fb', kind: 'dots' },
  { id: 'plum', base: '#6b2d5c', ink: '#d9a0c9', kind: 'calico' },
  { id: 'white', base: '#ffffff', ink: '#eeeeee', kind: 'solid' },
];

function fabricDefs(): string {
  let s = '<defs>';
  for (const f of FABRICS) {
    s += `<pattern id="f-${f.id}" width="8" height="8" patternUnits="userSpaceOnUse"><rect width="8" height="8" fill="${f.base}"/>`;
    if (f.kind === 'calico')
      s += `<circle cx="2" cy="2" r="1.1" fill="${f.ink}"/><circle cx="6" cy="6" r="1.1" fill="${f.ink}"/><circle cx="6.2" cy="1.6" r="0.5" fill="${f.ink}"/><circle cx="1.6" cy="6.2" r="0.5" fill="${f.ink}"/>`;
    else if (f.kind === 'dots') s += `<circle cx="4" cy="4" r="0.9" fill="${f.ink}"/>`;
    else if (f.kind === 'stripe') s += `<rect width="2" height="8" fill="${f.ink}"/>`;
    else if (f.kind === 'check')
      s += `<rect width="4" height="4" fill="${f.ink}" opacity="0.5"/><rect x="4" y="4" width="4" height="4" fill="${f.ink}" opacity="0.5"/>`;
    s += '</pattern>';
  }
  return s + '</defs>';
}

const fab = (id: string) => `url(#f-${id})`;
const seam = 'stroke="#5a4a3a" stroke-width="0.6"';

type BlockKind = 'logcabin' | 'ohiostar' | 'ninepatch' | 'geese';

/** One block, 60 units square, at (x, y). */
function block(kind: BlockKind, x: number, y: number, c: string[]): string {
  let s = '';
  const r = (rx: number, ry: number, w: number, h: number, f: string) =>
    `<rect x="${x + rx}" y="${y + ry}" width="${w}" height="${h}" fill="${fab(f)}" ${seam}/>`;
  const tri = (pts: [number, number][], f: string) =>
    `<path d="M${pts.map(([px, py]) => `${x + px} ${y + py}`).join(' L')} Z" fill="${fab(f)}" ${seam}/>`;
  if (kind === 'logcabin') {
    // light logs on two sides, dark on the other two, around a lantern-gold centre
    const w = 7.5;
    let a = 22.5;
    let b = 15;
    s += r(a, a, b, b, c[0]);
    let ring = 0;
    while (a > 0) {
      const light = c[1 + (ring % 2)];
      const dark = c[3 + (ring % 2)];
      s += r(a, a - w, b, w, light); // top
      s += r(a - w, a - w, w, b + w, light); // left
      s += r(a - w, a + b, b + w, w, dark); // bottom
      s += r(a + b, a - w, w, b + 2 * w, dark); // right
      a -= w;
      b += 2 * w;
      ring++;
    }
  } else if (kind === 'ohiostar') {
    const u = 20;
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 3; j++) s += r(i * u, j * u, u, u, i === 1 && j === 1 ? c[0] : c[1]);
    // the four side units are quarter-square triangles; the star points are the
    // two triangles that face the neighbouring corners
    for (const [i, j] of [
      [1, 0],
      [0, 1],
      [2, 1],
      [1, 2],
    ]) {
      const X = i * u;
      const Y = j * u;
      const m: [number, number] = [X + u / 2, Y + u / 2];
      const top = tri([[X, Y], [X + u, Y], m], i === 1 ? c[1] : c[2]);
      const bottom = tri([[X, Y + u], [X + u, Y + u], m], i === 1 ? c[1] : c[2]);
      const left = tri([[X, Y], [X, Y + u], m], i === 1 ? c[2] : c[1]);
      const right = tri([[X + u, Y], [X + u, Y + u], m], i === 1 ? c[2] : c[1]);
      s += top + bottom + left + right;
    }
  } else if (kind === 'ninepatch') {
    const u = 20;
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) s += r(i * u, j * u, u, u, (i + j) % 2 ? c[1] : c[0]);
  } else {
    // flying geese, four rows
    const h = 15;
    for (let k = 0; k < 4; k++) {
      const Y = k * h;
      s += r(0, Y, 60, h, c[1]);
      s += tri(
        [
          [0, Y + h],
          [30, Y],
          [60, Y + h],
        ],
        c[k % 2 ? 2 : 0],
      );
    }
  }
  return s;
}

/** A whole quilt: blocks in a grid, sashing, a border, and quilting stitches. */
export function quilt(
  kind: BlockKind,
  cols: number,
  rows: number,
  colours: string[],
  border: string,
  scale = 2,
): string {
  const B = 60;
  const sash = 6;
  const edge = 14;
  const W = edge * 2 + cols * B + (cols - 1) * sash;
  const H = edge * 2 + rows * B + (rows - 1) * sash;
  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${W * scale}" height="${H * scale}" viewBox="0 0 ${W} ${H}">`;
  s += fabricDefs();
  s += `<rect width="${W}" height="${H}" fill="${fab(border)}"/>`;
  s += `<rect x="${edge - sash}" y="${edge - sash}" width="${W - 2 * (edge - sash)}" height="${H - 2 * (edge - sash)}" fill="${fab('cream')}" ${seam}/>`;
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const rot = kind === 'logcabin' ? ((i + j) % 2) * 180 : 0;
      const x = edge + i * (B + sash);
      const y = edge + j * (B + sash);
      s += `<g transform="rotate(${rot} ${x + B / 2} ${y + B / 2})">${block(kind, x, y, colours)}</g>`;
    }
  // quilting: a running stitch around each block and in the border
  s += `<g fill="none" stroke="#fffaf0" stroke-width="0.5" stroke-dasharray="2 1.5" opacity="0.8">`;
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++)
      s += `<rect x="${edge + i * (B + sash) + 3}" y="${edge + j * (B + sash) + 3}" width="${B - 6}" height="${B - 6}"/>`;
  s += `<rect x="4" y="4" width="${W - 8}" height="${H - 8}"/></g>`;
  // binding
  s += `<rect x="0.6" y="0.6" width="${W - 1.2}" height="${H - 1.2}" fill="none" stroke="#3a2a1a" stroke-width="1.2"/>`;
  return s + '</svg>';
}

/** A small pastel tile for Marlene's background: one tiny Ohio star. */
export function quiltTile(): string {
  const S = 48;
  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}">`;
  s += `<rect width="${S}" height="${S}" fill="#ffe4ec"/>`;
  s += `<path d="M24 10 L28 20 L38 24 L28 28 L24 38 L20 28 L10 24 L20 20 Z" fill="#ffd0de"/>`;
  s += `<rect x="20" y="20" width="8" height="8" fill="#fff4f7"/>`;
  return s + '</svg>';
}

// ---------------------------------------------------------------------------
// Hank's track plan: pencil on blue graph paper, scanned. One square is a foot.

export function trackPlan(): string {
  const W = 560;
  const H = 400;
  const sq = 28; // one foot
  let s = open(W, H).replace('shape-rendering="crispEdges"', '');
  s += `<rect width="${W}" height="${H}" fill="#f7faff"/>`;
  for (let x = 0; x <= W; x += sq / 4)
    s += `<path d="M${x} 0V${H}" stroke="${x % sq ? '#e1ebf8' : '#b9cdea'}" stroke-width="${x % sq ? 0.6 : 1}"/>`;
  for (let y = 0; y <= H; y += sq / 4)
    s += `<path d="M0 ${y}H${W}" stroke="${y % sq ? '#e1ebf8' : '#b9cdea'}" stroke-width="${y % sq ? 0.6 : 1}"/>`;
  const pencil = 'stroke="#2b2b2b" fill="none" stroke-linecap="round" stroke-linejoin="round"';
  const lettering = (t: string, x: number, y: number, size = 11, anchor = 'start') =>
    `<text x="${x}" y="${y}" font-family="Courier New, Courier, monospace" font-size="${size}" fill="#2b2b2b" text-anchor="${anchor}">${t}</text>`;
  // benchwork: an L, 14 x 10 feet
  s += `<path d="M${sq} ${sq} H${13 * sq} V${5 * sq} H${6 * sq} V${13 * sq} H${sq} Z" ${pencil} stroke-width="1.6" stroke-dasharray="6 3"/>`;
  // the lake, shaded
  s += `<path d="M${8.2 * sq} ${3.6 * sq} C${9 * sq} ${4.6 * sq} ${11.5 * sq} ${4.7 * sq} ${12.6 * sq} ${4.2 * sq} L${12.6 * sq} ${1.6 * sq} C${11 * sq} ${1.3 * sq} ${9 * sq} ${1.5 * sq} ${8.2 * sq} ${3.6 * sq} Z" fill="#cfe3f7" stroke="#5b87b8" stroke-width="1"/>`;
  for (let i = 0; i < 7; i++)
    s += `<path d="M${(9 + i * 0.5) * sq} ${(2.2 + (i % 3) * 0.6) * sq} q6 -3 12 0" stroke="#5b87b8" fill="none" stroke-width="0.8"/>`;
  s += lettering('LANTERN LAKE', 10.4 * sq, 2.7 * sq, 11, 'middle');
  // mainline: a folded dogbone round the L
  const main = `M${2.2 * sq} ${3.2 * sq} Q${2.2 * sq} ${2 * sq} ${3.4 * sq} ${2 * sq} H${11 * sq} Q${12 * sq} ${2 * sq} ${12 * sq} ${3 * sq} Q${12 * sq} ${3.8 * sq} ${11 * sq} ${3.8 * sq} H${5.4 * sq} Q${4.6 * sq} ${3.8 * sq} ${4.6 * sq} ${4.8 * sq} V${11 * sq} Q${4.6 * sq} ${12 * sq} ${3.4 * sq} ${12 * sq} Q${2.2 * sq} ${12 * sq} ${2.2 * sq} ${11 * sq} Z`;
  s += `<path d="${main}" ${pencil} stroke-width="2.4"/>`;
  // ties along the main, drawn as short ticks
  s += `<path d="${main}" stroke="#2b2b2b" stroke-width="6" fill="none" stroke-dasharray="1 7" opacity="0.5"/>`;
  // sidings
  s += `<path d="M${6 * sq} ${2 * sq} Q${6.6 * sq} ${2.5 * sq} ${7.6 * sq} ${2.55 * sq} H${9.6 * sq}" ${pencil} stroke-width="2"/>`;
  s += `<path d="M${4.6 * sq} ${6.5 * sq} Q${4 * sq} ${7 * sq} ${3.4 * sq} ${7.2 * sq} V${9.8 * sq}" ${pencil} stroke-width="2"/>`;
  s += `<path d="M${2.2 * sq} ${5 * sq} Q${1.7 * sq} ${5.6 * sq} ${1.6 * sq} ${6.4 * sq} V${8.6 * sq}" ${pencil} stroke-width="2"/>`;
  // structures
  const bldg = (x: number, y: number, w: number, h: number, label: string, lx: number, ly: number) =>
    `<rect x="${x * sq}" y="${y * sq}" width="${w * sq}" height="${h * sq}" fill="#ffffff" stroke="#2b2b2b" stroke-width="1.3"/>` +
    `<path d="M${x * sq} ${y * sq} L${(x + w) * sq} ${(y + h) * sq} M${(x + w) * sq} ${y * sq} L${x * sq} ${(y + h) * sq}" stroke="#2b2b2b" stroke-width="0.5"/>` +
    lettering(label, lx * sq, ly * sq, 10);
  s += bldg(7.6, 1.15, 1.6, 0.7, 'DEPOT (1911)', 7.2, 1.0);
  s += bldg(2.6, 7.6, 0.6, 1.8, 'GRAIN', 2.55, 7.35);
  s += bldg(0.9, 8.9, 0.6, 0.9, 'ICE', 0.85, 10.15);
  s += bldg(5.1, 8.5, 0.9, 1.4, 'CREAMERY', 5.0, 10.3);
  // town block
  s += `<path d="M${6.4 * sq} ${4.2 * sq} h${1.8 * sq} v${0.6 * sq} h-${1.8 * sq} z" fill="none" stroke="#2b2b2b" stroke-width="1"/>`;
  s += lettering('MAIN ST', 6.55 * sq, 4.64 * sq, 10);
  // title block
  s += `<rect x="${7.2 * sq}" y="${9.4 * sq}" width="${5.8 * sq}" height="${3.6 * sq}" fill="#ffffff" stroke="#2b2b2b" stroke-width="1.3"/>`;
  s += lettering('LANTERN LAKE &amp; NORTHERN', 7.45 * sq, 10.1 * sq, 12);
  s += lettering('HO SCALE - SUMMER 1956', 7.45 * sq, 10.75 * sq, 11);
  s += lettering('14 x 10 FT, L-SHAPED', 7.45 * sq, 11.35 * sq, 11);
  s += lettering('1 SQUARE = 1 FOOT', 7.45 * sq, 11.95 * sq, 11);
  s += lettering('H. SORENSEN 11/99', 7.45 * sq, 12.55 * sq, 11);
  s += lettering('TO STAGING', 2.5 * sq, 13.55 * sq, 10);
  return s + '</svg>';
}

// ---------------------------------------------------------------------------
// The Dead Batteries flyer for the Midnight Skate, photocopied one too many times.

export function flyer(): string {
  const W = 300;
  const H = 390;
  let s = open(W, H).replace('shape-rendering="crispEdges"', '');
  s += `<defs><filter id="xerox"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="1" seed="4"/><feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -2.6 1.2"/><feComposite in2="SourceGraphic" operator="in"/></filter></defs>`;
  s += `<g transform="rotate(-2 150 195)">`;
  s += `<rect x="14" y="12" width="272" height="366" fill="#f4f4ee" stroke="#999999"/>`;
  const big = (t: string, y: number, size: number, extra = '') =>
    `<text x="150" y="${y}" text-anchor="middle" font-family="Impact, Arial Black, sans-serif" font-size="${size}" fill="#111111" ${extra}>${t}</text>`;
  s += big('DEAD', 78, 64, 'letter-spacing="2"');
  s += big('BATTERIES', 132, 46, 'letter-spacing="1"');
  // a skull, drawn in marker
  s += `<g transform="translate(150 196)" fill="#111111"><ellipse cx="0" cy="-6" rx="34" ry="30"/><rect x="-18" y="14" width="36" height="20" rx="4"/><ellipse cx="-13" cy="-6" rx="9" ry="10" fill="#f4f4ee"/><ellipse cx="13" cy="-6" rx="9" ry="10" fill="#f4f4ee"/><path d="M0 6 l-5 9 h10z" fill="#f4f4ee"/><path d="M-10 22v12M-3 22v12M4 22v12M11 22v12" stroke="#f4f4ee" stroke-width="2"/></g>`;
  s += big('LIVE AT THE', 262, 22);
  s += big('MIDNIGHT SKATE', 292, 32);
  s += big('DEC 31 - 11 PM - TOWN RINK', 322, 17);
  s += `<text x="150" y="350" text-anchor="middle" font-family="Courier New, monospace" font-size="12" fill="#111111">opening 4 the accordion kings</text>`;
  s += `<text x="150" y="366" text-anchor="middle" font-family="Courier New, monospace" font-size="12" fill="#111111">FREE (cocoa $1)</text>`;
  s += `<rect x="14" y="12" width="272" height="366" fill="#f4f4ee" filter="url(#xerox)" opacity="0.5"/>`;
  s += `</g>`;
  // tape
  s += `<rect x="112" y="2" width="76" height="22" fill="#fffbe0" opacity="0.75" transform="rotate(-4 150 13)"/>`;
  return s + '</svg>';
}

// ---------------------------------------------------------------------------
// Tommy's pencil sketch of Jupiter and its moons, from the eyepiece.

export function jupiterSketch(): string {
  const W = 300;
  const H = 180;
  let s = open(W, H).replace('shape-rendering="crispEdges"', '');
  s += `<rect width="${W}" height="${H}" fill="#fbfbf6"/>`;
  s += `<circle cx="150" cy="86" r="70" fill="none" stroke="#bbbbbb" stroke-width="1"/>`;
  s += `<circle cx="150" cy="86" r="15" fill="#eeeeee" stroke="#444444" stroke-width="1.2"/>`;
  s += `<path d="M136 80 h28 M135.5 90 h29" stroke="#777777" stroke-width="2"/>`;
  [
    [100, 'Callisto'],
    [172, 'Io'],
    [190, 'Europa'],
    [212, 'Ganymede'],
  ].forEach(([x, label], i) => {
    s += `<circle cx="${x}" cy="86" r="2" fill="#333333"/>`;
    s += `<text x="${x}" y="${i % 2 ? 104 : 74}" text-anchor="middle" font-family="Comic Sans MS, Arial, sans-serif" font-size="9" fill="#555555">${label}?</text>`;
  });
  s += `<text x="12" y="20" font-family="Comic Sans MS, Arial, sans-serif" font-size="11" fill="#333333">JUPITER 12/30/99 7:05 PM</text>`;
  s += `<text x="12" y="170" font-family="Comic Sans MS, Arial, sans-serif" font-size="10" fill="#555555">25mm eyepiece, 36x. 3 moons on one side!</text>`;
  s += `<text x="288" y="20" text-anchor="end" font-family="Comic Sans MS, Arial, sans-serif" font-size="10" fill="#555555">N up?</text>`;
  return s + '</svg>';
}
