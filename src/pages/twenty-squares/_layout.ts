// Fits the table to the window. Everything on the table is measured in board
// squares (u). Landscape lays the board long-ways with the dice in front of it;
// portrait stands the board on end with the dice beside it.

/** Margin of mosaic border around the squares, in squares. */
export const MARGIN = 0.14;
/** Height of the board box, in squares. */
export const THICK = 0.3;
export const BOARD_W = 8 + 2 * MARGIN;
export const BOARD_H = 3 + 2 * MARGIN;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Layout {
  u: number;
  portrait: boolean;
  tilt: number;
  /** Table size and placement in the room, px. */
  table: Rect;
  /** Board frame centre on the table, px, and its turn in degrees. */
  frame: { cx: number; cy: number; turn: number };
  /** Where the dice come to rest, table px. */
  dice: Rect;
  /** Where thrown dice come from, for each side, table px. */
  throwFrom: [{ x: number; y: number }, { x: number; y: number }];
  /** Unit vector from the lamp across the board, in board coordinates. */
  light: { x: number; y: number };
  /** Perspective origin, as a fraction of the room height. */
  originY: number;
}

const rotate = (x: number, y: number, deg: number) => {
  const r = (deg * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return { x: x * c - y * s, y: x * s + y * c };
};

/**
 * Lays the table out for a window. `scale` corrects the first guess at the
 * square size once the projected table has been measured.
 */
export function fit(width: number, height: number, top: number, bottom: number, scale = 1): Layout {
  const portrait = width < 760 && height > width;
  const tilt = portrait ? 16 : 30;
  const cos = Math.cos((tilt * Math.PI) / 180);
  const availH = Math.max(160, height - top - bottom);
  // Screen light falls from the upper left; shadows run down and right.
  const screenLight = { x: 0.62, y: 0.78 };

  if (!portrait) {
    const diceW = 4.6;
    const diceH = 1.75;
    const gap = 0.32;
    const tw = BOARD_W;
    const th = BOARD_H + gap + diceH;
    const u = scale * Math.max(34, Math.min(152, (width * 0.9) / tw, availH / (th * cos + THICK + 0.35)));
    const table = { w: tw * u, h: th * u, x: 0, y: 0 };
    table.x = (width - table.w) / 2;
    table.y = top + (availH - table.h) / 2;
    const dice = { x: ((tw - diceW) / 2) * u, y: (BOARD_H + gap) * u, w: diceW * u, h: diceH * u };
    return {
      u,
      portrait,
      tilt,
      table,
      frame: { cx: (BOARD_W / 2) * u, cy: (BOARD_H / 2) * u, turn: 0 },
      dice,
      // Both throw in from the sides, so no die passes through the board.
      throwFrom: [
        { x: dice.x + dice.w + 2.2 * u, y: dice.y + dice.h + 1.6 * u },
        { x: dice.x - 2.2 * u, y: dice.y + dice.h + 1.2 * u },
      ],
      light: screenLight,
      originY: (table.y + table.h / 2) / height,
    };
  }

  const diceW = 1.95;
  const gap = 0.3;
  const tw = BOARD_H + gap + diceW;
  const th = BOARD_W;
  const u = scale * Math.max(30, Math.min(110, (width * 0.94) / tw, availH / (th * cos + THICK + 0.3)));
  const table = { w: tw * u, h: th * u, x: 0, y: 0 };
  table.x = (width - table.w) / 2;
  table.y = top + (availH - table.h) / 2;
  const diceH = 4.4;
  const dice = { x: 0, y: ((th - diceH) / 2) * u, w: diceW * u, h: diceH * u };
  // Standing the board on end turns it a quarter left: the near row goes right.
  const turn = -90;
  return {
    u,
    portrait,
    tilt,
    table,
    frame: { cx: (diceW + gap + BOARD_H / 2) * u, cy: (th / 2) * u, turn },
    dice,
    throwFrom: [
      { x: dice.x + dice.w / 2, y: table.h + 2.4 * u },
      { x: dice.x - 1.6 * u, y: -2.4 * u },
    ],
    light: rotate(screenLight.x, screenLight.y, -turn),
    originY: (table.y + table.h / 2) / height,
  };
}

/** A table point to a board point, undoing the frame's turn. */
export function boardToTable(l: Layout, bx: number, by: number) {
  const ox = bx - (BOARD_W * l.u) / 2;
  const oy = by - (BOARD_H * l.u) / 2;
  const p = rotate(ox, oy, l.frame.turn);
  return { x: l.frame.cx + p.x, y: l.frame.cy + p.y };
}
