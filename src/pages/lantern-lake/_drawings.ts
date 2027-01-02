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
    if (x > 150 && x < 300 && y > 30 && y < 200) continue;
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
