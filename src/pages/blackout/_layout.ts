// Where every printed word sits: each word's boxes, gathered into the lines
// the browser actually set, block by block. Coordinates are in CSS pixels from
// each block's top left, which is also where that block's ink layer starts.

import type { SetPaper } from './_set';

export interface Piece {
  /** Word index. */
  w: number;
  x0: number;
  x1: number;
}

export interface Line {
  block: number;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  /** Left to right. */
  pieces: Piece[];
  /** A drop cap, standing several lines tall. */
  cap: boolean;
}

export interface Layout {
  lines: Line[];
  /** For each block, its lines. */
  byBlock: number[][];
  /** For each word, the lines it has a piece on (two when hyphenated across lines). */
  wordLines: number[][];
  /** Block boxes in page coordinates (scroll included). */
  blockBoxes: { x: number; y: number; w: number; h: number }[];
}

interface Box {
  w: number;
  /** Which column of which group the box sits in. */
  key: number;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

export function measure(paper: SetPaper): Layout {
  const lines: Line[] = [];
  const byBlock: number[][] = paper.blocks.map(() => []);
  const wordLines: number[][] = paper.words.map(() => []);
  const blockBoxes = paper.blocks.map((b) => {
    const r = b.getBoundingClientRect();
    return { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height };
  });

  // Each group's columns: a multicol box's used column width and gap, so a
  // word's column comes from where it sits, not from how wide a space is.
  const groups = new Map<HTMLElement, { id: number; left: number; n: number; step: number }>();
  const groupOf = (g: HTMLElement) => {
    let info = groups.get(g);
    if (!info) {
      const r = g.getBoundingClientRect();
      const cs = getComputedStyle(g);
      const padL = parseFloat(cs.paddingLeft) || 0;
      const u = g.clientWidth - padL - (parseFloat(cs.paddingRight) || 0);
      let n = 1;
      let step = u;
      if (g.dataset.group === 'columns') {
        const gap = parseFloat(cs.columnGap) || 0;
        const cw = parseFloat(cs.columnWidth);
        n = Number.isFinite(cw) && cw > 0 ? Math.max(1, Math.floor((u + gap) / (cw + gap))) : 1;
        step = (u + gap) / n;
      }
      info = { id: groups.size, left: r.left + scrollX + padL, n, step };
      groups.set(g, info);
    }
    return info;
  };

  const boxes: Box[][] = paper.blocks.map(() => []);
  for (const word of paper.words) {
    const origin = blockBoxes[word.block];
    const g = groupOf(word.group);
    for (const r of word.el.getClientRects()) {
      if (r.width < 0.5 || r.height < 0.5) continue;
      const col = Math.min(g.n - 1, Math.max(0, Math.floor((r.left + scrollX - g.left + 2) / g.step)));
      boxes[word.block].push({
        w: word.i,
        key: g.id * 64 + col,
        x0: r.left + scrollX - origin.x,
        x1: r.right + scrollX - origin.x,
        y0: r.top + scrollY - origin.y,
        y1: r.bottom + scrollY - origin.y,
      });
    }
  }

  boxes.forEach((list, b) => {
    if (list.length === 0) return;
    const heights = list.map((x) => x.y1 - x.y0).sort((p, q) => p - q);
    const usual = heights[heights.length >> 1];
    list.sort((p, q) => p.y0 - q.y0 || p.x0 - q.x0);
    // Gather boxes that share a top into rows, then split rows at column gaps.
    const rows: Box[][] = [];
    // Mixed faces on one line (a bold year, then text) have different boxes,
    // so rows match on the middle of the box, not its edges.
    const mid = (x: Box) => (x.y0 + x.y1) / 2;
    for (const box of list) {
      const h = box.y1 - box.y0;
      const row = rows.find((r) => {
        const rh = r[0].y1 - r[0].y0;
        return (
          r[0].key === box.key &&
          Math.abs(mid(r[0]) - mid(box)) < Math.min(h, rh) * 0.35 &&
          Math.max(h, rh) < Math.min(h, rh) * 1.9
        );
      });
      if (row) row.push(box);
      else rows.push([box]);
    }
    for (const row of rows) {
      row.sort((p, q) => p.x0 - q.x0);
      let line: Line | null = null;
      for (const box of row) {
        if (!line) {
          line = {
            block: b,
            x0: box.x0,
            x1: box.x1,
            y0: box.y0,
            y1: box.y1,
            pieces: [],
            cap: box.y1 - box.y0 > usual * 1.9 && row.length === 1,
          };
          byBlock[b].push(lines.length);
          lines.push(line);
        }
        line.pieces.push({ w: box.w, x0: box.x0, x1: box.x1 });
        line.x1 = Math.max(line.x1, box.x1);
        line.y0 = Math.min(line.y0, box.y0);
        line.y1 = Math.max(line.y1, box.y1);
        const li = lines.length - 1;
        const wl = wordLines[box.w];
        if (wl[wl.length - 1] !== li) wl.push(li);
      }
    }
  });

  return { lines, byBlock, wordLines, blockBoxes };
}

/** The line under a page point, if any, with some give above and below. */
export function lineAt(layout: Layout, px: number, py: number): number {
  let best = -1;
  let bestD = Infinity;
  layout.blockBoxes.forEach((box, b) => {
    if (px < box.x - 16 || px > box.x + box.w + 16 || py < box.y - 16 || py > box.y + box.h + 16) return;
    const x = px - box.x;
    const y = py - box.y;
    for (const li of layout.byBlock[b]) {
      const line = layout.lines[li];
      if (line.cap) continue;
      const h = line.y1 - line.y0;
      const give = Math.max(3, h * 0.22);
      if (x < line.x0 - 14 || x > line.x1 + 14) continue;
      if (y < line.y0 - give || y > line.y1 + give) continue;
      const d = Math.abs(y - (line.y0 + line.y1) / 2);
      if (d < bestD) {
        bestD = d;
        best = li;
      }
    }
  });
  return best;
}

/** The pieces of a line that a span of x covers by at least the given share of their width. */
export function covered(line: Line, xa: number, xb: number, share = 0.4): Piece[] {
  const lo = Math.min(xa, xb);
  const hi = Math.max(xa, xb);
  return line.pieces.filter((p) => {
    const overlap = Math.min(hi, p.x1) - Math.max(lo, p.x0);
    return overlap >= (p.x1 - p.x0) * share;
  });
}
