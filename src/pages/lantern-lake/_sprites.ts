// The ring's clip art: every little GIF on every page, drawn here in pixels.
// Hand-drawn sprites are rows of palette letters; the rest (tiles, badges,
// flames, counters) are generated, so they tile and letter exactly.

import { blank, stamp, textRows, type Palette, type Sprite } from './_pix';

// The 216-colour web-safe palette most of these came from, by name.
const WS = {
  black: '#000000',
  white: '#ffffff',
  silver: '#cccccc',
  grey: '#999999',
  dim: '#666666',
  dark: '#333333',
  red: '#ff0000',
  maroon: '#990000',
  orange: '#ff6600',
  amber: '#ff9900',
  gold: '#ffcc00',
  yellow: '#ffff00',
  cream: '#ffffcc',
  lime: '#00ff00',
  green: '#009900',
  forest: '#006600',
  navy: '#000066',
  blue: '#0000ff',
  sky: '#3399ff',
  cyan: '#00ffff',
  pink: '#ff99cc',
  hot: '#ff0099',
  purple: '#9933cc',
  brown: '#996633',
  tan: '#cc9966',
  choc: '#663300',
};

/** A sprite from rows written with '|' between them. */
function art(palette: Palette, ...frames: string[]): Sprite {
  return { palette, frames: frames.map((f) => f.trim().split(/\s*\|\s*/)) };
}

// ---------------------------------------------------------------------------
// The ring's lantern: brass cap, glass, and a flame that won't sit still.

const lanternPal: Palette = {
  K: '#333333',
  B: '#cc9933',
  b: '#996600',
  G: '#ffcc66',
  Y: '#ffff66',
  W: '#ffffcc',
  O: '#ff9900',
  R: '#ff3300',
};
const lanternTop = ['.....KK.....', '....K..K....', '....K..K....', '...KKKKKK...', '..KBBBBBBK..', '.KBBBBBBBBK.'];
const lanternBottom = ['.K.GGGGGG.K.', '.KbbbbbbbbK.', '..KKKKKKKK..', '....KbbK....'];
const flames = [
  ['.K.GGYYGG.K.', '.K.GYWWYG.K.', '.K.GYWOYG.K.', '.K.GYORYG.K.', '.K.GGYYGG.K.'],
  ['.K.GGGYGG.K.', '.K.GYWWGG.K.', '.K.GYOWYG.K.', '.K.GYORYG.K.', '.K.GGYYGG.K.'],
  ['.K.GGYGGG.K.', '.K.GGWYGG.K.', '.K.GYWOYG.K.', '.K.GYROYG.K.', '.K.GGYYGG.K.'],
];
export const LANTERN: Sprite = {
  palette: lanternPal,
  fps: 6,
  holds: [3, 1, 2],
  frames: flames.map((f) => [...lanternTop, ...f, ...lanternBottom]),
};

// ---------------------------------------------------------------------------
// A twinkling star.

const starPal: Palette = { W: '#ffffff', Y: '#ffff99' };
export const TWINKLE: Sprite = {
  ...art(
    starPal,
    '.......|.......|...W...|..WYW..|...W...|.......|.......',
    '.......|...W...|...W...|.WWYWW.|...W...|...W...|.......',
    '...W...|.W.W.W.|..WYW..|WWYYYWW|..WYW..|.W.W.W.|...W...',
    '.......|...W...|...W...|.WWYWW.|...W...|...W...|.......',
  ),
  fps: 8,
  holds: [9, 1, 2, 1],
};

// ---------------------------------------------------------------------------
// Biscuit: small, brown, one white ear, curly tail.

const dogPal: Palette = { B: '#996633', D: '#663300', W: '#ffffff', K: '#000000', P: '#ff6699' };
export const DOG_RUN: Sprite = {
  palette: dogPal,
  fps: 8,
  frames: [
    [
      '................W...',
      '.DD............WBB..',
      'D..D..........BBKBB.',
      '.DD.BBBBBBBBBBBBBBK.',
      '....BBBBBBBBBBBBBB..',
      '....BBBBBBBBBBBB....',
      '....BB.D.....BB.D...',
      '...B....D...B....D..',
      '..B......D.B......D.',
    ],
    [
      '................W...',
      '.DD............WBB..',
      'D..D..........BBKBB.',
      '.DD.BBBBBBBBBBBBBBK.',
      '....BBBBBBBBBBBBBB..',
      '....BBBBBBBBBBBB....',
      '.....BD.....BBD.....',
      '.....B.D....B.D.....',
      '....B..D...B...D....',
    ],
    [
      '................W...',
      '..DD...........WBB..',
      '.D..D.........BBKBB.',
      '..DDBBBBBBBBBBBBBBK.',
      '....BBBBBBBBBBBBBB..',
      '....BBBBBBBBBBBB....',
      '....DBB......DBB....',
      '...D...B....D...B...',
      '..D.....B..D.....B..',
    ],
    [
      '................W...',
      '.DD............WBB..',
      'D..D..........BBKBB.',
      '.DD.BBBBBBBBBBBBBBK.',
      '....BBBBBBBBBBBBBB..',
      '....BBBBBBBBBBBB....',
      '.....BD.....BBD.....',
      '.....B.D....B.D.....',
      '....B..D...B...D....',
    ],
  ],
};

export const DOG_SIT: Sprite = {
  ...art(
    dogPal,
    `.......W..BB..|
     ......WWBBBBB.|
     ......WBBKBKB.|
     .......BBBBBBD|
     .......BBBKKBB|
     ...DD..BBBBPB.|
     ..D..DBBBBBB..|
     ..D...BBBBBBB.|
     ...D.BBBBBBBB.|
     ....BBBBBBBBB.|
     ....BBBBBBBBB.|
     ....BB.BB.BB..|
     ....DD.DD.DD..`,
    `.......W..BB..|
     ......WWBBBBB.|
     ......WBBKBKB.|
     .......BBBBBBD|
     .......BBBKKBB|
     ..DD...BBBBPB.|
     .D..D.BBBBBB..|
     .D...DBBBBBBB.|
     ..D..BBBBBBBB.|
     ....BBBBBBBBB.|
     ....BBBBBBBBB.|
     ....BB.BB.BB..|
     ....DD.DD.DD..`,
  ),
  fps: 4,
  holds: [1, 1],
};

// ---------------------------------------------------------------------------
// Little clip art.

export const PIE: Sprite = art(
  { C: '#cc9966', D: '#996633', F: '#993333', S: '#cccccc', K: '#666666' },
  `.....DDDDDD.....|
   ...DDCCDCCDD....|
   ..DCCDCCDCCDCD..|
   .DCDCCDCCDCCDCD.|
   DCCDCCDCCDCCDCCD|
   DDDDDDDDDDDDDDDD|
   .SSSSSSSSSSSSSS.|
   ..SKKKKKKKKKKS..|
   ...SSSSSSSSSS...`,
);

export const BOOKS: Sprite = art(
  { R: '#cc0000', r: '#990000', B: '#0033cc', b: '#000099', G: '#009933', g: '#006600', Y: '#ffcc00', W: '#ffffcc' },
  `...GGGGGGGGGGG..|
   ...GYGGGGGGGGg..|
   ...GGGGGGGGGGgW.|
   ...ggggggggggg..|
   .RRRRRRRRRRRRR..|
   .RYYRRRRRRRRRr..|
   .RRRRRRRRRRRRrW.|
   .rrrrrrrrrrrrr..|
   ..BBBBBBBBBBBBB.|
   ..BYBBBBBYYYBBb.|
   ..BBBBBBBBBBBBbW|
   ..bbbbbbbbbbbbb.`,
);

export const FISH: Sprite = art(
  { O: '#999933', o: '#666600', Y: '#cccc66', W: '#ffffff', K: '#000000', F: '#cc9933' },
  `......oooo..........|
   ....oOOOOOoo.....oo.|
   ..oOOOOOOOOOOo..oFo.|
   .OOWKOOOOOOOOOOoFFo.|
   OOOOOOOYYYYYYYYYYFFo|
   .YYYYYYYYYYYYYYo.oFo|
   ..oYYYYYYYYYYo....oo|
   ....oooFoo..........`,
);

export const SNOWFLAKE: Sprite = art(
  { W: '#ffffff', C: '#ccffff' },
  `...W...|.W.W.W.|..WCW..|WWCCCWW|..WCW..|.W.W.W.|...W...`,
);

export const BULLET_RED: Sprite = art(
  { R: '#ff0000', r: '#990000', W: '#ffcccc', K: '#660000' },
  `..KKKK..|.KRRRRK.|KRWWRRrK|KRWRRRrK|KRRRRRrK|KRRRrrrK|.KrrrrK.|..KKKK..`,
);
export const BULLET_BLUE: Sprite = art(
  { R: '#3399ff', r: '#0033cc', W: '#ccffff', K: '#000066' },
  `..KKKK..|.KRRRRK.|KRWWRRrK|KRWRRRrK|KRRRRRrK|KRRRrrrK|.KrrrrK.|..KKKK..`,
);
export const BULLET_GREEN: Sprite = art(
  { R: '#33cc33', r: '#006600', W: '#ccffcc', K: '#003300' },
  `...KK...|..KRRK..|.KRWRrK.|KRWRRRrK|KrRRRrrK|.KrRrrK.|..KrrK..|...KK...`,
);

export const SKULL: Sprite = {
  ...art(
    { W: '#ffffff', G: '#cccccc', K: '#000000', R: '#ff0000' },
    `...WWWWWWWW...|
     ..WWWWWWWWWW..|
     .WWWWWWWWWWWG.|
     .WWWWWWWWWWWG.|
     .WWKKKWWKKKWG.|
     .WWKKKWWKKKWG.|
     .WWKKKWWKKKWG.|
     ..WWWWKKWWWG..|
     ...WWWKKWWG...|
     ...WKWKWKWG...|
     ...WWWWWWWG...|
     ....KWKWKW....`,
    `...WWWWWWWW...|
     ..WWWWWWWWWW..|
     .WWWWWWWWWWWG.|
     .WWWWWWWWWWWG.|
     .WWKKKWWKKKWG.|
     .WWKRKWWKRKWG.|
     .WWKKKWWKKKWG.|
     ..WWWWKKWWWG..|
     ...WWWKKWWG...|
     ...WKWKWKWG...|
     ...WWWWWWWG...|
     ....KWKWKW....`,
  ),
  fps: 2,
  holds: [3, 1],
};

export const TELESCOPE: Sprite = art(
  { W: '#ffffff', G: '#cccccc', D: '#666666', K: '#333333', B: '#3366cc' },
  `...................DD.|
   .................DWWD.|
   ...............DWWWGD.|
   .............DWWWGGD..|
   ...........DWWWGGD....|
   .........DWWWGGD......|
   .......DBBBGGD........|
   .....DBBBBGD..........|
   ....DBBBBD............|
   .....DDKD.............|
   ......KKK.............|
   .....K.K.K............|
   ....K..K..K...........|
   ...K...K...K..........|
   ..K....K....K.........|
   .K.....K.....K........`,
);

// A battery, nearly flat, its last bar blinking.
const battFrame = (bar: boolean) => [
  '.WWWWWWWWWWWWWWWWWWWWWW...',
  '.W....................W...',
  '.W.' + (bar ? 'RR' : '..') + '.................WWW.',
  '.W.' + (bar ? 'RR' : '..') + '.................W.W.',
  '.W.' + (bar ? 'RR' : '..') + '.................W.W.',
  '.W.' + (bar ? 'RR' : '..') + '.................WWW.',
  '.W....................W...',
  '.WWWWWWWWWWWWWWWWWWWWWW...',
];
export const BATTERY: Sprite = {
  palette: { W: '#cccccc', R: '#ff0000' },
  fps: 2,
  frames: [battFrame(true), battFrame(false)],
};

// ---------------------------------------------------------------------------
// The railroad: a little 2-8-0 with a tender, rods turning, smoke puffing.

const trainPal: Palette = {
  K: '#000000',
  D: '#333333',
  R: '#cc0000',
  Y: '#ffcc00',
  G: '#999999',
  W: '#ffffff',
  S: '#cccccc',
};
function loco(smoke: string[], wheels: string[]): string[] {
  const body = [
    '.....DD.................................',
    '....DDDD......DDDDDDDD..................',
    '....DDDD......DRRRRRRD......DDDDDDDDDDD.',
    '..DDDDDDDDDDDDDRWWRWWD......DDDDDDDDDDD.',
    '.DDDDDDDDDDDDDDRWWRWWD......DRRRRRRRRRD.',
    'YDDDDDDDDDDDDDDRRRRRRD......DRYYRRRRRRD.',
    'DDDDDDDDDDDDDDDDDDDDDD......DDDDDDDDDDD.',
    'DKDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDD',
  ];
  return [...smoke, ...body, ...wheels];
}
const smokeA = [
  '........SS..............................',
  '......SSSSS.............................',
  '.......SSS..............................',
  '....W...................................',
];
const smokeB = [
  '.........SSS............................',
  '.......SSSSSS...........................',
  '.....S..SSS.............................',
  '....S...................................',
];
const smokeC = [
  '..........SS............................',
  '........SSSSS...........................',
  '......SS..SSS...........................',
  '.....S..................................',
];
const wheelsA = [
  '..KGK.KGK.KGK.KGK...........KGK...KGK...',
  '.KGWGKGWGKGWGKGWGK.........KGWGK.KGWGK..',
  '..KKK.KKK.KKK.KKK...........KKK...KKK...',
];
const wheelsB = [
  '..KKK.KKK.KKK.KKK...........KKK...KKK...',
  '.KWGWKWGWKWGWKWGWK.........KWGWK.KWGWK..',
  '..KGK.KGK.KGK.KGK...........KGK...KGK...',
];
export const TRAIN: Sprite = {
  palette: trainPal,
  fps: 6,
  frames: [loco(smokeA, wheelsA), loco(smokeB, wheelsB), loco(smokeC, wheelsA), loco(smokeB, wheelsB)],
};

// ---------------------------------------------------------------------------
// A red rotating warning light, for Earl.

const beaconPal: Palette = { K: '#333333', G: '#666666', R: '#cc0000', r: '#ff3333', W: '#ffcccc', Y: '#ffff66' };
const beaconBase = ['..KKKKKKKKKK..', '.KGGGGGGGGGGK.', 'KKKKKKKKKKKKKK'];
export const BEACON: Sprite = {
  palette: beaconPal,
  fps: 8,
  frames: [
    [
      'Y....KKKK....Y',
      '.Y.KRRRRRK.Y..',
      '..KWRRRRRRK...',
      '.KWWRRRRRRRK..',
      '.KRRRRRRRRRK..',
      '.KRRRRRRRRRK..',
      ...beaconBase,
    ].map((r) => r.padEnd(14, '.').slice(0, 14)),
    [
      '.....KKKK.....',
      '...KRRRRRK....',
      '..KRRWWRRRK...',
      '.KRRRWWRRRRK..',
      '.KRRRRRRRRRK..',
      '.KRRRRRRRRRK..',
      ...beaconBase,
    ].map((r) => r.padEnd(14, '.').slice(0, 14)),
    [
      '.....KKKK.....',
      '...KRRRRRK.Y..',
      '..KRRRRRWWK..Y',
      '.KRRRRRRWWRK..',
      '.KRRRRRRRRRK..',
      '.KRRRRRRRRRK..',
      ...beaconBase,
    ].map((r) => r.padEnd(14, '.').slice(0, 14)),
    [
      '.....KKKK.....',
      '...KRRRRRK....',
      '..KRRRRRRRK...',
      '.KRRRRRRRRRK..',
      '.KRRRRRRRRRK..',
      '.KrrrrrrrrrK..',
      ...beaconBase,
    ].map((r) => r.padEnd(14, '.').slice(0, 14)),
  ],
};

// ---------------------------------------------------------------------------
// Generated sprites.

/** The UNDER CONSTRUCTION sign: striped barrier, black letters, blinking lamps. */
export function construction(): Sprite {
  const w = 80;
  const h = 34;
  const base = blank(w, h);
  const draw = (lit: boolean) => {
    let f = base.map((r, y) =>
      [...r]
        .map((_, x) => {
          if (y >= 30) return x === 12 || x === 13 || x === 66 || x === 67 ? 'K' : '.';
          if (y < 4) {
            // lamp posts with amber lamps
            if ((x >= 10 && x <= 15) || (x >= 64 && x <= 69)) {
              if (y === 3) return 'K';
              const cx = x < 40 ? 12.5 : 66.5;
              if (Math.abs(x - cx) < 2.6) return lit === x < 40 ? 'L' : 'l';
            }
            return '.';
          }
          if (y === 4 || y === 29 || x === 0 || x === w - 1) return 'K';
          if (y < 9 || y > 24) return (x + y) % 10 < 5 ? 'K' : 'Y';
          if (y === 9 || y === 24) return 'K';
          return 'Y';
        })
        .join(''),
    );
    const l1 = textRows('UNDER');
    const l2 = textRows('CONSTRUCTION');
    f = stamp(f, l1, Math.round((w - l1[0].length) / 2), 10, 'K');
    f = stamp(f, l2, Math.round((w - l2[0].length) / 2), 17, 'K');
    return f;
  };
  return {
    palette: { K: '#000000', Y: '#ffcc00', L: '#ff9900', l: '#663300' },
    fps: 2,
    frames: [draw(true), draw(false)],
  };
}

/** An animated row of flames, for dark pages. */
export function flameTile(): Sprite {
  const w = 16;
  const h = 14;
  const frames: string[][] = [];
  for (let f = 0; f < 4; f++) {
    const rows = blank(w, h);
    const grid = rows.map((r) => [...r]);
    for (let x = 0; x < w; x++) {
      const k = (2 * Math.PI) / w;
      const hgt =
        7 +
        3.2 * Math.sin(k * 2 * x + f * 1.57) +
        1.6 * Math.sin(k * 3 * x - f * 1.57 + 1.1) +
        (x % 4 === f % 4 ? 1 : 0);
      for (let t = 0; t < h; t++) {
        const y = h - 1 - t;
        if (t > hgt) continue;
        const r = t / Math.max(1, hgt);
        grid[y][x] = r > 0.78 ? 'R' : r > 0.45 ? 'O' : t < 2 ? 'R' : 'Y';
      }
    }
    frames.push(grid.map((r) => r.join('')));
  }
  return { palette: { R: '#cc0000', O: '#ff6600', Y: '#ffcc00' }, fps: 8, frames };
}

/** Yellow and black hazard stripes. */
export function hazardTile(w = 16, h = 8): Sprite {
  const rows = Array.from({ length: h }, (_, y) =>
    Array.from({ length: w }, (_, x) => ((x + y) % 8 < 4 ? 'Y' : 'K')).join(''),
  );
  return { palette: { Y: '#ffcc00', K: '#000000' }, frames: [rows] };
}

/** A rainbow rule, the way a 256-colour GIF banded it. */
export function rainbow(w: number, h = 4): Sprite {
  const hues = [
    '#ff0000',
    '#ff6600',
    '#ffcc00',
    '#ffff00',
    '#99ff00',
    '#00ff00',
    '#00ffcc',
    '#00ccff',
    '#0066ff',
    '#6600ff',
    '#cc00ff',
    '#ff00cc',
  ];
  const letters = 'abcdefghijkl';
  const pal: Palette = {};
  hues.forEach((c, i) => (pal[letters[i]] = c));
  const row = Array.from(
    { length: w },
    (_, x) => letters[Math.min(hues.length - 1, Math.floor((x / w) * hues.length))],
  ).join('');
  return { palette: pal, frames: [Array.from({ length: h }, () => row)] };
}

/** A "NEW!" starburst, blinking. */
export function newBurst(): Sprite {
  const w = 37;
  const h = 17;
  const frame = (a: string, b: string) => {
    let f = blank(w, h);
    const g = f.map((r) => [...r]);
    const cx = (w - 1) / 2;
    const cy = (h - 1) / 2;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const dx = (x - cx) / (w / 2);
        const dy = (y - cy) / (h / 2);
        const ang = Math.atan2(dy, dx);
        const rr = 0.78 + 0.22 * Math.cos(ang * 9);
        if (Math.hypot(dx, dy) <= rr) g[y][x] = a;
      }
    f = g.map((r) => r.join(''));
    return stamp(f, textRows('NEW!', 1), 7, 5, b);
  };
  return { palette: { R: '#ff0000', Y: '#ffff00' }, fps: 3, frames: [frame('R', 'Y'), frame('Y', 'R')] };
}

export type BadgeStyle = 'grey' | 'navy' | 'black' | 'green' | 'pink' | 'hazard';

/** An 88x31 button, two lines of pixel letters. */
export function badge(line1: string, line2: string, style: BadgeStyle = 'grey'): Sprite {
  const w = 88;
  const h = 31;
  const looks: Record<BadgeStyle, { face: string; hi: string; lo: string; ink: string; ink2: string }> = {
    grey: { face: '#c0c0c0', hi: '#ffffff', lo: '#808080', ink: '#000080', ink2: '#000000' },
    navy: { face: '#000066', hi: '#3366cc', lo: '#000033', ink: '#ffcc00', ink2: '#ffffff' },
    black: { face: '#000000', hi: '#666666', lo: '#000000', ink: '#ff0000', ink2: '#ffffff' },
    green: { face: '#006600', hi: '#33cc33', lo: '#003300', ink: '#ffffff', ink2: '#ccffcc' },
    pink: { face: '#ffccff', hi: '#ffffff', lo: '#cc66cc', ink: '#cc0066', ink2: '#660066' },
    hazard: { face: '#ffcc00', hi: '#ffff99', lo: '#996600', ink: '#000000', ink2: '#cc0000' },
  };
  const L = looks[style];
  let f = Array.from({ length: h }, (_, y) =>
    Array.from({ length: w }, (_, x) => {
      if (y === 0 || x === 0) return 'H';
      if (y === h - 1 || x === w - 1) return 'L';
      if (style === 'hazard' && (y < 3 || y > h - 4)) return (x + y) % 6 < 3 ? 'I' : 'F';
      return 'F';
    }).join(''),
  );
  const a = textRows(line1);
  const b = textRows(line2);
  f = stamp(f, a, Math.max(1, Math.round((w - a[0].length) / 2)), 5, 'I');
  f = stamp(f, b, Math.max(1, Math.round((w - b[0].length) / 2)), 17, 'J');
  return { palette: { F: L.face, H: L.hi, L: L.lo, I: L.ink, J: L.ink2 }, frames: [f] };
}

/** Counter digits: each digit in its own little box, the way counter CGIs drew them. */
export type CounterStyle = 'odometer' | 'led' | 'green';
export function counterDigit(d: string, style: CounterStyle): Sprite {
  const w = 9;
  const h = 11;
  const looks: Record<CounterStyle, Palette> = {
    odometer: { B: '#000000', I: '#ffffff', E: '#333333' },
    led: { B: '#000000', I: '#ff0000', E: '#330000' },
    green: { B: '#001100', I: '#00ff00', E: '#003300' },
  };
  let f = Array.from({ length: h }, (_, y) =>
    Array.from({ length: w }, (_, x) => (x === w - 1 || y === 0 || y === h - 1 ? 'E' : 'B')).join(''),
  );
  f = stamp(f, textRows(d), 2, 2, 'I');
  return { palette: looks[style], frames: [f] };
}

// ---------------------------------------------------------------------------
// Background tiles.

function hash(x: number, y: number, s = 0): number {
  let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** A starry night tile: the amateur web's favourite background, twinkling. */
export function starsTile(): Sprite {
  const w = 64;
  const h = 64;
  const stars: [number, number, number][] = [];
  for (let i = 0; i < 26; i++) stars.push([Math.floor(hash(i, 1) * w), Math.floor(hash(i, 2) * h), hash(i, 3)]);
  const frame = (f: number) => {
    const g = blank(w, h, 'N').map((r) => [...r]);
    stars.forEach(([x, y, b], i) => {
      const twinkle = i % 5 === f;
      g[y][x] = b > 0.75 || twinkle ? 'W' : b > 0.4 ? 'G' : 'D';
      if (twinkle || (b > 0.93 && f % 2 === 0)) {
        if (x > 0) g[y][x - 1] = 'D';
        if (x < w - 1) g[y][x + 1] = 'D';
        if (y > 0) g[y - 1][x] = 'D';
        if (y < h - 1) g[y + 1][x] = 'D';
      }
    });
    return g.map((r) => r.join(''));
  };
  return {
    palette: { N: '#000022', W: '#ffffff', G: '#9999cc', D: '#333366' },
    fps: 3,
    frames: [0, 1, 2, 3, 4].map(frame),
  };
}

/** Red gingham. */
export function ginghamTile(): Sprite {
  const w = 16;
  const h = 16;
  const rows = Array.from({ length: h }, (_, y) =>
    Array.from({ length: w }, (_, x) => {
      const a = x % 16 < 8;
      const b = y % 16 < 8;
      if (a && b) return 'R';
      if (a || b) return (x + y) % 2 ? 'P' : 'p';
      return 'W';
    }).join(''),
  );
  return { palette: { R: '#cc3333', P: '#ee9999', p: '#f2aaaa', W: '#fff8f0' }, frames: [rows] };
}

/** Knotty pine paneling: vertical boards, wavy grain, a knot or two. */
export function pineTile(): Sprite {
  const w = 64;
  const h = 96;
  const rows = Array.from({ length: h }, (_, y) =>
    Array.from({ length: w }, (_, x) => {
      const plank = Math.floor(x / 16);
      const px = x % 16;
      if (px === 0) return 'K';
      if (px === 15) return 'D';
      const ky = [20, 70, 44, 8][plank];
      const kx = [7, 9, 6, 10][plank];
      const dy = Math.min(Math.abs(y - ky), h - Math.abs(y - ky));
      const d = Math.hypot((px - kx) * 1.5, dy * 0.8);
      if (d < 1.8) return 'K';
      if (d < 3.2) return 'D';
      // grain runs down the board and bends round the knot
      const bend = (3.2 * (px - kx)) / (1 + d * 0.35) / Math.max(1, Math.abs(px - kx));
      const u = px + 1.3 * Math.sin(((2 * Math.PI) / h) * y * 2 + plank * 1.7) + (d < 9 ? bend : 0);
      const ring = Math.sin(u * 1.05 + plank * 2.1);
      if (ring > 0.9) return 'd';
      if (ring > 0.55 && hash(x, y, plank) > 0.55) return 'd';
      return hash(x, y, plank + 9) > 0.985 ? 'd' : 'W';
    }).join(''),
  );
  return { palette: { W: '#e3b877', d: '#c9985a', D: '#a8763a', K: '#7a4e1f' }, frames: [rows] };
}

/** Woodland camouflage, for the fallout shelter look. */
export function camoTile(): Sprite {
  const w = 48;
  const h = 48;
  const blob = (x: number, y: number, s: number) => {
    let v = 0;
    for (let i = 0; i < 6; i++) {
      const cx = hash(i, s, 11) * w;
      const cy = hash(i, s, 12) * h;
      const r = 6 + hash(i, s, 13) * 8;
      for (const ox of [-w, 0, w])
        for (const oy of [-h, 0, h]) {
          const dx = x - cx - ox;
          const dy = (y - cy - oy) * 1.4;
          v = Math.max(v, 1 - Math.hypot(dx, dy) / r + 0.25 * Math.sin(x * 0.9 + y * 0.6 + i));
        }
    }
    return v;
  };
  const rows = Array.from({ length: h }, (_, y) =>
    Array.from({ length: w }, (_, x) => {
      if (blob(x, y, 3) > 0.45) return 'K';
      if (blob(x, y, 2) > 0.4) return 'B';
      if (blob(x, y, 1) > 0.35) return 'G';
      return 'T';
    }).join(''),
  );
  return { palette: { T: '#999966', G: '#556b2f', B: '#6b4f2a', K: '#222211' }, frames: [rows] };
}

/** Blue graph paper. */
export function graphTile(): Sprite {
  const rows = Array.from({ length: 20 }, (_, y) =>
    Array.from({ length: 20 }, (_, x) => (x === 0 || y === 0 ? 'B' : x % 5 === 0 || y % 5 === 0 ? 'b' : 'W')).join(''),
  );
  return { palette: { W: '#f4f8ff', b: '#d6e4f7', B: '#a9c4ea' }, frames: [rows] };
}

/** A winter night tile with faint snowflakes. */
export function winterTile(): Sprite {
  const w = 48;
  const h = 48;
  const g = blank(w, h, 'N').map((r) => [...r]);
  const flake = ['..a..', 'a.a.a', '.aaa.', 'a.a.a', '..a..'];
  const spots: [number, number][] = [
    [4, 6],
    [30, 14],
    [16, 30],
    [38, 38],
  ];
  spots.forEach(([sx, sy]) =>
    flake.forEach((r, dy) => [...r].forEach((p, dx) => p === 'a' && (g[sy + dy][sx + dx] = 'F'))),
  );
  for (let i = 0; i < 9; i++) g[Math.floor(hash(i, 5) * h)][Math.floor(hash(i, 6) * w)] = 'f';
  return { palette: { N: '#000044', F: '#1a1a66', f: '#333388' }, frames: [g.map((r) => r.join(''))] };
}

/** Paw prints on lime, Maya's choice. */
export function pawTile(): Sprite {
  const w = 40;
  const h = 40;
  const g = blank(w, h, 'L').map((r) => [...r]);
  const paw = ['.t.t.', 't...t', '..P..', '.PPP.', '.PPP.'];
  [
    [6, 6],
    [26, 24],
  ].forEach(([sx, sy]) =>
    paw.forEach((r, dy) =>
      [...r].forEach((p, dx) => {
        if (p !== '.') g[sy + dy][sx + dx] = 'P';
      }),
    ),
  );
  return { palette: { L: '#ccff99', P: '#99dd66' }, frames: [g.map((r) => r.join(''))] };
}

export { WS };

/** Saturn, its bands drifting round. */
export function saturn(): Sprite {
  const w = 30;
  const h = 18;
  const frames: string[][] = [];
  for (let f = 0; f < 4; f++) {
    const g = blank(w, h).map((r) => [...r]);
    const cx = 14.5;
    const cy = 8.5;
    // back half of the ring
    for (let x = 0; x < w; x++)
      for (let y = 0; y < h; y++) {
        const e = ((x - cx) / 14.5) ** 2 + ((y - cy) / 4.2) ** 2;
        if (e <= 1 && e >= 0.62 && y < cy) g[y][x] = e > 0.82 ? 'r' : 'R';
      }
    // the planet
    for (let x = 0; x < w; x++)
      for (let y = 0; y < h; y++) {
        const d = Math.hypot(x - cx, (y - cy) * 1.05);
        if (d <= 6.6) {
          const band = Math.floor((y + f * 0.5) / 2) % 3;
          g[y][x] = x - cx + (y - cy) > 4 ? 'S' : band === 0 ? 'B' : band === 1 ? 'Y' : 'T';
        }
      }
    // front half of the ring
    for (let x = 0; x < w; x++)
      for (let y = 0; y < h; y++) {
        const e = ((x - cx) / 14.5) ** 2 + ((y - cy) / 4.2) ** 2;
        if (e <= 1 && e >= 0.62 && y >= cy) g[y][x] = e > 0.82 ? 'r' : 'R';
      }
    frames.push(g.map((r) => r.join('')));
  }
  return {
    palette: { R: '#ffeebb', r: '#cc9966', Y: '#ffdd88', B: '#cc9955', T: '#eebb77', S: '#996633' },
    fps: 3,
    frames,
  };
}

/** A flying saucer with lights going round. */
export function ufo(): Sprite {
  const w = 26;
  const h = 11;
  const frames: string[][] = [];
  for (let f = 0; f < 3; f++) {
    const g = [
      '.........cccccccc.........',
      '.......ccCCCCCCCCcc.......',
      '......cCCWWCCCCCCCCc......',
      '..gggggggggggggggggggggg..',
      '.gg...gg...gg...gg...ggg..',
      'gggggggggggggggggggggggggg',
      '..gggggggggggggggggggggg..',
      '......G.............G.....',
      '..........................',
      '..........................',
      '..........................',
    ].map((r) => [...r]);
    for (let k = 0; k < 5; k++) {
      const x = 3 + k * 4;
      g[4][x] = k % 3 === f ? 'L' : 'l';
      g[4][x + 1] = k % 3 === f ? 'L' : 'l';
    }
    frames.push(g.map((r) => r.join('')));
  }
  return {
    palette: { c: '#66ccff', C: '#99eeff', W: '#ffffff', g: '#999999', G: '#666666', L: '#ffff00', l: '#996600' },
    fps: 6,
    frames,
  };
}
