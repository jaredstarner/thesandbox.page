// The deck, drawn for this page: pips, courts, and backs painted once into bitmaps at twice their largest size. The
// performer is an eye, and it promises not to look, so the backs carry a closed one and the courts sleep too. Only the
// two one-eyed jacks are peeking.

import type { Card, Suit } from './_tricks';

/** Card art is laid out on a 250 by 350 sheet, the proportions of a poker card. */
const W = 250;
const H = 350;
export const RATIO = H / W;
const SCALE = 1.5;

export const INK = {
  stock: '#fcf9f1',
  red: '#d9202b',
  black: '#17151f',
  yellow: '#f7b42c',
  blue: '#2c40d2',
  pink: '#f6b3ba',
  rose: '#f9d5d3',
  sky: '#cdd6f8',
};

type Ctx = CanvasRenderingContext2D;

const PIPS: readonly Path2D[] = (() => {
  const club = new Path2D();
  for (const [x, y] of [
    [0, -0.25],
    [-0.255, 0.12],
    [0.255, 0.12],
  ]) {
    club.moveTo(x + 0.245, y);
    club.arc(x, y, 0.245, 0, Math.PI * 2);
  }
  club.addPath(new Path2D('M-.09 -.1 H.09 V.2 H-.09 Z'));
  club.addPath(new Path2D('M-.035 .08 H.035 C.04 .36 .08 .46 .18 .52 H-.18 C-.08 .46 -.04 .36 -.035 .08 Z'));
  const heart = new Path2D(
    'M0 .52 C-.1 .33 -.5 .1 -.5 -.18 C-.5 -.38 -.37 -.48 -.245 -.48 C-.12 -.48 -.03 -.4 0 -.27 C.03 -.4 .12 -.48 .245 -.48 C.37 -.48 .5 -.38 .5 -.18 C.5 .1 .1 .33 0 .52 Z',
  );
  const spade = new Path2D(
    'M0 -.54 C.1 -.34 .5 -.1 .5 .15 C.5 .33 .385 .41 .27 .41 C.165 .41 .075 .35 .035 .25 C.045 .4 .08 .47 .18 .52 H-.18 C-.08 .47 -.045 .4 -.035 .25 C-.075 .35 -.165 .41 -.27 .41 C-.385 .41 -.5 .33 -.5 .15 C-.5 -.1 -.1 -.34 0 -.54 Z',
  );
  const diamond = new Path2D('M0 -.56 Q.13 -.21 .41 0 Q.13 .21 0 .56 Q-.13 .21 -.41 0 Q-.13 -.21 0 -.56 Z');
  return [club, heart, spade, diamond];
})();

const inkOf = (s: Suit) => (s === 1 || s === 3 ? INK.red : INK.black);
export const rankGlyph = (rank: number) => ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'][rank];

function pip(g: Ctx, suit: Suit, x: number, y: number, size: number, ink: string = inkOf(suit)) {
  g.save();
  g.translate(x, y);
  g.scale(size, size);
  g.fillStyle = ink;
  g.fill(PIPS[suit]);
  g.restore();
}

function shape(g: Ctx, d: string, fill: string) {
  g.fillStyle = fill;
  g.fill(new Path2D(d));
}

function line(g: Ctx, d: string, ink: string, width: number) {
  g.strokeStyle = ink;
  g.lineWidth = width;
  g.stroke(new Path2D(d));
}

/** A closed eye: one heavy lid and seven lashes, or an open one for the jacks who cheat. */
export function lid(g: Ctx, x: number, y: number, w: number, ink: string, weight = 1) {
  g.save();
  g.translate(x, y);
  g.scale(w / 100, w / 100);
  g.lineCap = 'round';
  g.strokeStyle = ink;
  g.lineWidth = 9 * weight;
  g.beginPath();
  g.moveTo(-50, -6);
  g.quadraticCurveTo(0, 42, 50, -6);
  g.stroke();
  g.lineWidth = 6.5 * weight;
  for (let i = -3; i <= 3; i++) {
    const t = (i + 3.5) / 7;
    const px = -50 + 100 * t;
    const py = (1 - t) * (1 - t) * -6 + 2 * t * (1 - t) * 42 + t * t * -6;
    const a = (i / 3) * 0.95;
    const l = 25 - Math.abs(i) * 1.6;
    g.beginPath();
    g.moveTo(px, py + 3);
    g.lineTo(px + Math.sin(a) * l, py + 3 + Math.cos(a) * l);
    g.stroke();
  }
  g.restore();
}

/* ------------------------------------------------------------------------------------------------------- courts */

interface Cloth {
  cape: string;
  trim: string;
  front: string;
  hair: string;
  ground: string;
  mark: string;
}

const CLOTH: readonly Cloth[] = [
  { cape: INK.black, trim: INK.yellow, front: INK.blue, hair: INK.red, ground: INK.sky, mark: INK.red },
  { cape: INK.red, trim: INK.yellow, front: INK.black, hair: INK.yellow, ground: INK.rose, mark: INK.blue },
  { cape: INK.blue, trim: INK.red, front: INK.black, hair: INK.black, ground: INK.sky, mark: INK.yellow },
  { cape: INK.yellow, trim: INK.red, front: INK.blue, hair: INK.black, ground: INK.rose, mark: INK.red },
];

const PANEL = { x: 50, y: 32, w: 150, h: 286 };

function face(g: Ctx, peeking: boolean) {
  const skull = 'M103 80 H147 V104 C147 121 136 133 125 133 C114 133 103 121 103 104 Z';
  shape(g, skull, INK.stock);
  g.save();
  g.clip(new Path2D(skull));
  g.fillStyle = INK.pink;
  g.fillRect(126, 70, 40, 80);
  g.restore();
  g.lineCap = 'round';
  g.lineJoin = 'round';
  line(g, 'M107.5 91 Q113 87.5 119.5 90.5 M130.5 90.5 Q137 87.5 142.5 91', INK.black, 2.6);
  line(g, 'M107.5 98 Q113.5 103.5 119.5 98', INK.black, 2.2);
  if (peeking) {
    shape(g, 'M130 99 Q136.5 93 143 99 Q136.5 105 130 99 Z', INK.stock);
    line(g, 'M130 99 Q136.5 93 143 99 Q136.5 105 130 99 Z', INK.black, 1.8);
    g.fillStyle = INK.black;
    g.beginPath();
    g.arc(134.6, 98.8, 2.7, 0, Math.PI * 2);
    g.fill();
  } else line(g, 'M130.5 98 Q136.5 103.5 142.5 98', INK.black, 2.2);
  line(g, 'M124.5 92 L120.8 110.5 Q123 112.5 126.5 111', INK.black, 2);
  shape(g, 'M117.5 119 Q121.5 115.6 125 117.6 Q128.5 115.6 132.5 119 Q125 124.5 117.5 119 Z', INK.red);
}

function kingHead(g: Ctx, c: Cloth) {
  // Hair in three rolls a side, a beard cut square, and a crown with a band of stones.
  for (const s of [-1, 1])
    for (let i = 0; i < 3; i++) {
      g.fillStyle = c.hair;
      g.beginPath();
      g.arc(125 + s * (28 + i * 1.4), 90 + i * 14, 9.4, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = INK.stock;
      g.lineWidth = 1.8;
      g.beginPath();
      g.arc(125 + s * (28 + i * 1.4), 90 + i * 14, 4.6, s < 0 ? 0 : Math.PI, (s < 0 ? 0 : Math.PI) + 4.6);
      g.stroke();
    }
  face(g, false);
  const beard =
    'M103 108 C108 116 113 113.5 125 113 C137 113.5 142 116 147 108 L146 128 L137 152 L125 158 L113 152 L104 128 Z';
  shape(g, beard, c.hair);
  g.save();
  g.clip(new Path2D(beard));
  for (let x = 107; x < 147; x += 6) line(g, `M${x} 122 L${125 + (x - 125) * 0.55} 162`, INK.stock, 1.5);
  g.restore();
  shape(g, 'M116.5 119 Q125 115.5 133.5 119 Q125 125.5 116.5 119 Z', INK.red);
  shape(g, 'M98 81 L92 49 L108 64 L125 42 L142 64 L158 49 L152 81 Z', INK.yellow);
  shape(g, 'M98 81 L96.5 72 H153.5 L152 81 Z', c.mark === INK.yellow ? INK.red : c.mark);
  for (const x of [107, 116, 125, 134, 143]) {
    g.fillStyle = INK.stock;
    g.beginPath();
    g.arc(x, 76.5, 2.1, 0, Math.PI * 2);
    g.fill();
  }
  for (const [x, y] of [
    [92, 47],
    [125, 41],
    [158, 47],
  ]) {
    g.fillStyle = INK.red;
    g.beginPath();
    g.arc(x, y, 4.4, 0, Math.PI * 2);
    g.fill();
  }
}

function queenHead(g: Ctx, c: Cloth) {
  shape(
    g,
    'M125 62 C98 60 87 80 89 108 C90 126 84 136 80 146 L170 146 C166 136 160 126 161 108 C163 80 152 60 125 62 Z',
    c.hair,
  );
  for (const s of [-1, 1])
    for (let i = 0; i < 2; i++)
      line(
        g,
        `M${125 + s * (27 + i * 5)} ${84 + i * 4} C${125 + s * (31 + i * 5)} 108 ${125 + s * (27 + i * 6)} 124 ${125 + s * (31 + i * 7)} 142`,
        INK.stock,
        1.5,
      );
  shape(g, 'M117 124 H133 V142 H117 Z', INK.pink);
  face(g, false);
  shape(g, 'M102 94 C103 80 113 77 125 76 C137 77 147 80 148 94 C150 74 142 66 125 66 C108 66 100 74 102 94 Z', c.hair);
  // A low crown of three arches.
  shape(
    g,
    'M101 69 L98 52 Q106 46 111.5 54 Q116 41 125 41 Q134 41 138.5 54 Q144 46 152 52 L149 69 Q125 61 101 69 Z',
    INK.yellow,
  );
  for (const [x, y, r] of [
    [125, 53, 4.6],
    [106.5, 58.5, 2.6],
    [143.5, 58.5, 2.6],
  ]) {
    g.fillStyle = INK.red;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
}

function jackHead(g: Ctx, c: Cloth, peeking: boolean) {
  shape(g, 'M96 78 H154 L158 122 Q152 127 145 124 L143 96 H107 L105 124 Q98 127 92 122 Z', c.hair);
  for (const s of [-1, 1]) line(g, `M${125 + s * 25} 96 L${125 + s * 27.5} 121`, INK.stock, 1.5);
  shape(g, 'M117 124 H133 V142 H117 Z', INK.pink);
  face(g, peeking);
  shape(g, 'M103 80 H147 V86 Q136 83 125 88 Q114 83 103 86 Z', c.hair);
  // A soft cap pulled to one side, with a feather.
  shape(g, 'M92 79 C88 56 112 47 134 50 C156 53 166 66 159 79 Z', c.cape === INK.yellow ? INK.blue : c.trim);
  shape(g, 'M93 72 H158.5 Q161 76 159 81 H92 Q90 76 93 72 Z', c.front);
  shape(g, 'M143 73 C139 56 146 42 160 35 C168 48 164 64 150 77 Z', c.mark);
  line(g, 'M147 74 C148 60 152 48 158 39', INK.stock, 1.8);
}

/** The top half of a court, down to the slanting join where its twin begins. */
function half(g: Ctx, rank: number, suit: Suit) {
  const c = CLOTH[suit];
  // What each of them holds stands behind the shoulder.
  if (rank === 13) {
    shape(g, 'M66.5 62 L72 50 L77.5 62 V164 H66.5 Z', INK.stock);
    shape(g, 'M72 50 L77.5 62 V164 H72 Z', c.ground === INK.sky ? '#9fb0f0' : INK.pink);
    shape(g, 'M55 138 H89 V144.5 H55 Z', c.trim);
  } else if (rank === 12) {
    line(g, 'M73 92 C70 120 72 150 78 190', INK.black, 2.6);
    for (let i = 0; i < 6; i++) {
      g.save();
      g.translate(72.5, 88);
      g.rotate((i * Math.PI) / 3);
      shape(g, 'M0 0 C-8.5 -6 -7 -18 0 -19 C7 -18 8.5 -6 0 0 Z', c.mark === INK.yellow ? INK.red : c.mark);
      g.restore();
    }
    g.fillStyle = INK.yellow;
    g.beginPath();
    g.arc(72.5, 88, 5.6, 0, Math.PI * 2);
    g.fill();
    shape(g, 'M72 128 C60 122 57 112 59 106 C69 110 73 118 72 128 Z', INK.black);
  } else {
    line(g, 'M72 48 V200', INK.black, 3.2);
    shape(g, 'M73 68 C84 62 92 68 93 82 C86 79 80 82 73 92 Z', c.mark);
    shape(g, 'M71 70 L58 79 L71 88 Z', INK.stock);
    shape(g, 'M72 38 L77 58 H67 Z', c.mark);
  }

  // The cape, its edging, and the front panel.
  const cape = 'M125 128 C98 132 66 142 46 168 V240 H204 V168 C184 142 152 132 125 128 Z';
  shape(g, cape, c.cape);
  g.save();
  g.clip(new Path2D(cape));
  for (let i = 0; i < 5; i++) {
    const d = i * 13;
    line(g, `M${40 - d * 0.2} ${186 + d} C${66} ${152 + d} 98 ${146 + d} 113 ${142 + d}`, c.trim, i % 2 ? 2 : 4.6);
    line(g, `M${210 + d * 0.2} ${186 + d} C${184} ${152 + d} 152 ${146 + d} 137 ${142 + d}`, c.trim, i % 2 ? 2 : 4.6);
  }
  shape(g, 'M106 120 H144 L150 250 H100 Z', INK.stock);
  shape(g, 'M109.5 120 H140.5 L146 250 H104 Z', c.front);
  for (let y = 150; y < 240; y += 17) {
    shape(
      g,
      `M125 ${y} L133 ${y + 8.5} L125 ${y + 17} L117 ${y + 8.5} Z`,
      c.trim === INK.yellow ? INK.yellow : INK.stock,
    );
    g.fillStyle = c.cape === INK.red ? INK.red : c.mark;
    g.beginPath();
    g.arc(125, y + 8.5, 2.6, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();

  // A collar each: ermine, a ruff, a folded kerchief.
  if (rank === 13) {
    shape(
      g,
      'M125 130 C104 132 84 138 74 148 L88 166 C98 156 112 152 125 168 C138 152 152 156 162 166 L176 148 C166 138 146 132 125 130 Z',
      INK.stock,
    );
    for (const [x, y] of [
      [88, 148],
      [100, 144],
      [93, 157],
      [162, 148],
      [150, 144],
      [157, 157],
    ])
      shape(g, `M${x} ${y - 4} L${x + 2.2} ${y + 4} L${x} ${y + 2.4} L${x - 2.2} ${y + 4} Z`, INK.black);
  }
  if (rank === 11) {
    shape(g, 'M113 132 L125 160 L96 150 Q98 138 113 132 Z', INK.stock);
    shape(g, 'M137 132 L125 160 L154 150 Q152 138 137 132 Z', INK.pink);
  }
  if (rank === 13) kingHead(g, c);
  else if (rank === 12) {
    queenHead(g, c);
    for (let i = 0; i < 9; i++) {
      const a = Math.PI * (0.06 + (0.88 * i) / 8);
      const b = a + 0.17;
      const r = 33;
      shape(
        g,
        `M125 134 L${125 + Math.cos(a - 0.17) * r} ${136 + Math.sin(a - 0.17) * r * 0.72} Q${125 + Math.cos(a) * r * 1.18} ${136 + Math.sin(a) * r * 0.86} ${125 + Math.cos(b) * r} ${136 + Math.sin(b) * r * 0.72} Z`,
        i % 2 ? INK.pink : INK.stock,
      );
    }
    shape(g, 'M117 128 H133 L130 137 Q125 140 120 137 Z', INK.pink);
  } else jackHead(g, c, suit === 1 || suit === 2);

  // The hand, over whatever it holds.
  const grip = rank === 13 ? 154 : 158;
  g.save();
  g.translate(72, grip);
  shape(g, 'M-12 -6 Q-13 -10 -8 -10 H8 Q13 -10 12 -5 L11 10 Q10 13 6 13 H-7 Q-11 13 -11 9 Z', INK.stock);
  shape(g, 'M4 -10 H8 Q13 -10 12 -5 L11 10 Q10 13 6 13 H3 Z', INK.pink);
  line(g, 'M-11 -4 H6 M-11 1.5 H6 M-11 7 H6', INK.black, 1.3);
  shape(g, 'M-14 13 H14 L16 21 H-16 Z', INK.stock);
  shape(g, 'M-14 13 H14 L14.6 16 H-14.6 Z', c.trim);
  g.restore();
}

function court(g: Ctx, rank: number, suit: Suit) {
  const { x, y, w, h } = PANEL;
  const c = CLOTH[suit];
  g.save();
  g.beginPath();
  g.roundRect(x, y, w, h, 5);
  g.clip();
  g.fillStyle = c.ground;
  g.fillRect(x, y, w, h);
  for (const turn of [0, 1]) {
    g.save();
    if (turn) {
      g.translate(W, H);
      g.rotate(Math.PI);
    }
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + w, y);
    g.lineTo(x + w, 175 - 27);
    g.lineTo(x, 175 + 27);
    g.clip();
    half(g, rank, suit);
    g.restore();
  }
  // The sash that hides the join.
  line(g, `M${x - 6} ${203.1} L${x + w + 6} ${146.9}`, INK.stock, 11);
  line(g, `M${x - 6} ${203.1} L${x + w + 6} ${146.9}`, inkOf(suit), 5);
  g.restore();
  g.strokeStyle = INK.black;
  g.lineWidth = 2;
  g.beginPath();
  g.roundRect(x, y, w, h, 5);
  g.stroke();
  for (const turn of [0, 1]) {
    g.save();
    if (turn) {
      g.translate(W, H);
      g.rotate(Math.PI);
    }
    pip(g, suit, 180, 60, 27);
    g.restore();
  }
}

/* -------------------------------------------------------------------------------------------------- whole cards */

const L = 82;
const C = 125;
const R = 168;
const SPOTS: Record<number, readonly (readonly [number, number])[]> = (() => {
  const t = 66;
  const b = H - t;
  const m = H / 2;
  const third = t + (b - t) / 3;
  const twoThird = b - (b - t) / 3;
  const ends = [
    [L, t],
    [R, t],
    [L, b],
    [R, b],
  ] as const;
  const eight = [...ends, [L, third], [R, third], [L, twoThird], [R, twoThird]] as const;
  return {
    2: [
      [C, t],
      [C, b],
    ],
    3: [
      [C, t],
      [C, m],
      [C, b],
    ],
    4: ends,
    5: [...ends, [C, m]],
    6: [...ends, [L, m], [R, m]],
    7: [...ends, [L, m], [R, m], [C, (t + m) / 2]],
    8: [...ends, [L, m], [R, m], [C, (t + m) / 2], [C, (b + m) / 2]],
    9: [...eight, [C, m]],
    10: [...eight, [C, (t + third) / 2], [C, (b + twoThird) / 2]],
  };
})();

function sheet(g: Ctx) {
  g.fillStyle = INK.stock;
  g.beginPath();
  g.roundRect(0.5, 0.5, W - 1, H - 1, 13);
  g.fill();
  g.strokeStyle = 'rgb(23 21 31 / 0.16)';
  g.lineWidth = 1;
  g.stroke();
}

function index(g: Ctx, font: string, rank: number, suit: Suit, size = 40, x = 26, y = 41) {
  g.save();
  g.translate(x, y);
  g.fillStyle = inkOf(suit);
  g.font = `${size}px ${font}`;
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  if (rank === 10) g.scale(0.8, 1);
  g.letterSpacing = rank === 10 ? `${-size * 0.05}px` : '0px';
  g.fillText(rankGlyph(rank), 0, 0);
  g.restore();
  pip(g, suit, x, y + size * 0.5, size * 0.56);
}

function ace(g: Ctx, suit: Suit) {
  if (suit !== 2) {
    pip(g, suit, C, H / 2, 92);
    return;
  }
  // The ace of spades carries the maker's mark, as it always has.
  pip(g, 2, C, H / 2 - 2, 172);
  lid(g, C, H / 2 - 8, 74, INK.stock);
  for (let i = -3; i <= 3; i++) {
    const a = -Math.PI / 2 + i * 0.3;
    line(
      g,
      `M${C + Math.cos(a) * 26} ${H / 2 - 4 + Math.sin(a) * 26} L${C + Math.cos(a) * (i % 2 ? 33 : 39)} ${H / 2 - 4 + Math.sin(a) * (i % 2 ? 33 : 39)}`,
      INK.stock,
      2.6,
    );
  }
}

export function paintFace(g: Ctx, c: Card, font: string) {
  sheet(g);
  for (const turn of [0, 1]) {
    g.save();
    if (turn) {
      g.translate(W, H);
      g.rotate(Math.PI);
    }
    index(g, font, c.rank, c.suit);
    if (c.rank > 1 && c.rank < 11)
      for (const [x, y] of SPOTS[c.rank]) {
        // Pips below the middle stand on their heads, so each half of the card draws its own.
        const below = y > H / 2 + 1;
        if (below === (turn === 1)) pip(g, c.suit, below ? W - x : x, below ? H - y : y, 47);
      }
    g.restore();
  }
  if (c.rank === 1) ace(g, c.suit);
  if (c.rank > 10) court(g, c.rank, c.suit);
}

/** A face for cards too small to read: one huge index and one huge pip, kept left where an overlap won't hide them. */
export function paintMini(g: Ctx, c: Card, font: string) {
  sheet(g);
  const x = W * 0.335;
  g.fillStyle = inkOf(c.suit);
  g.font = `136px ${font}`;
  g.textAlign = 'center';
  g.save();
  g.translate(x, 138);
  if (c.rank === 10) g.scale(0.72, 1);
  g.letterSpacing = c.rank === 10 ? '-9px' : '0px';
  g.fillText(rankGlyph(c.rank), 0, 0);
  g.restore();
  pip(g, c.suit, x, 244, 122);
}

export function paintBack(g: Ctx) {
  sheet(g);
  const m = 13;
  g.save();
  g.beginPath();
  g.roundRect(m, m, W - 2 * m, H - 2 * m, 6);
  g.clip();
  g.fillStyle = INK.red;
  g.fillRect(0, 0, W, H);
  // Rays from the middle, then a lattice of lozenges that thins toward the two eyes.
  g.save();
  g.translate(W / 2, H / 2);
  g.strokeStyle = INK.stock;
  const dx = 16;
  const dy = 22.4;
  for (let j = -15; j <= 15; j++)
    for (let i = -9; i <= 9; i++) {
      const x = (i + (j & 1 ? 0.5 : 0)) * dx;
      const y = j * (dy / 2);
      const near = Math.min(Math.hypot(x, (y - 78) * 0.98), Math.hypot(x, (y + 78) * 0.98));
      if (near < 57) continue;
      const s = 0.4 + 0.42 * Math.min(1, (near - 50) / 70);
      g.fillStyle = INK.stock;
      g.beginPath();
      g.moveTo(x, y - (dy / 2) * s);
      g.lineTo(x + (dx / 2) * s, y);
      g.lineTo(x, y + (dy / 2) * s);
      g.lineTo(x - (dx / 2) * s, y);
      g.fill();
    }
  for (const turn of [0, 1]) {
    g.save();
    if (turn) g.rotate(Math.PI);
    g.translate(0, -78);
    g.lineWidth = 2.4;
    g.beginPath();
    g.arc(0, 0, 53, 0, Math.PI * 2);
    g.stroke();
    g.lineWidth = 1.2;
    g.beginPath();
    g.arc(0, 0, 48.5, 0, Math.PI * 2);
    g.stroke();
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const up = Math.sin(a) < 0.15;
      if (!up) continue;
      g.lineWidth = i % 2 ? 1.8 : 3.2;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(Math.cos(a) * 31, Math.sin(a) * 31 + 2);
      g.lineTo(Math.cos(a) * (i % 2 ? 38 : 43), Math.sin(a) * (i % 2 ? 38 : 43) + 2);
      g.stroke();
    }
    lid(g, 0, 0, 50, INK.stock, 1.05);
    g.restore();
  }
  g.restore();
  g.restore();
  g.strokeStyle = INK.red;
  g.lineWidth = 1.2;
  g.beginPath();
  g.roundRect(m - 4, m - 4, W - 2 * m + 8, H - 2 * m + 8, 9);
  g.stroke();
}

/* ------------------------------------------------------------------------------------------------------ bitmaps */

function bitmap(paint: (g: Ctx) => void, scale = SCALE): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.round(W * scale);
  c.height = Math.round(H * scale);
  const g = c.getContext('2d')!;
  g.scale(scale, scale);
  paint(g);
  return c;
}

/** Tear a painted card across the middle. Both halves get the same ragged line and their own rim of bare paper. */
export function tear(
  source: HTMLCanvasElement,
  random: () => number,
  /** The same tear seen from the other side of the card. */
  behind = false,
): [HTMLCanvasElement, HTMLCanvasElement] {
  const w = source.width;
  const h = source.height;
  const n = 46;
  const ragged: number[] = [];
  let drift = 0;
  for (let i = 0; i <= n; i++) {
    drift = drift * 0.86 + (random() - 0.5) * h * 0.011;
    ragged.push(h / 2 + drift + (random() - 0.5) * h * 0.006);
  }
  const fibre = ragged.map((y) => y + h * (0.006 + random() * 0.011));
  if (behind) {
    ragged.reverse();
    fibre.reverse();
  }
  const make = (top: boolean) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = Math.ceil(h * 0.54);
    const g = c.getContext('2d')!;
    const lift = top ? 0 : c.height - h;
    const trace = (edge: readonly number[]) => {
      g.beginPath();
      g.moveTo(0, (top ? 0 : h) + lift);
      edge.forEach((y, i) => g.lineTo((i / n) * w, y + lift));
      g.lineTo(w, (top ? 0 : h) + lift);
      g.closePath();
    };
    // Bare paper shows past the print on the upper half; the lower half keeps its print to the edge.
    g.save();
    trace(top ? fibre : ragged);
    g.clip();
    g.drawImage(source, 0, lift);
    if (top) {
      g.globalCompositeOperation = 'source-atop';
      g.beginPath();
      ragged.forEach((y, i) => g.lineTo((i / n) * w, y + lift));
      for (let i = n; i >= 0; i--) g.lineTo((i / n) * w, fibre[i] + lift + 2);
      g.closePath();
      g.fillStyle = '#fffdf7';
      g.fill();
    }
    g.restore();
    return c;
  };
  return [make(true), make(false)];
}

export interface Deck {
  face(c: Card): HTMLCanvasElement;
  mini(c: Card): HTMLCanvasElement;
  back: HTMLCanvasElement;
}

/** Paint on demand and keep the result; a whole deck is about forty milliseconds' work. */
export function makeDeck(font: string): Deck {
  const faces = new Map<number, HTMLCanvasElement>();
  const minis = new Map<number, HTMLCanvasElement>();
  const keep = (store: Map<number, HTMLCanvasElement>, c: Card, make: () => HTMLCanvasElement) => {
    let b = store.get(c.id);
    if (!b) store.set(c.id, (b = make()));
    return b;
  };
  return {
    face: (c) => keep(faces, c, () => bitmap((g) => paintFace(g, c, font))),
    mini: (c) => keep(minis, c, () => bitmap((g) => paintMini(g, c, font), 0.6)),
    back: bitmap(paintBack),
  };
}
