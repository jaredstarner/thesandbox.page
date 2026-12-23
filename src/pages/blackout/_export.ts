// Saves the blacked-out page as a picture: the type redrawn word by word where
// the browser set it, the rules, the halftones, and the ink and pencil layers
// laid over the top.

import type { Layer } from './_ink';
import type { SetPaper } from './_set';

interface Ctx {
  g: CanvasRenderingContext2D;
  ox: number;
  oy: number;
  s: number;
}

const fontOf = (cs: CSSStyleDeclaration, size: number) =>
  `${cs.fontStyle} ${cs.fontWeight} ${size.toFixed(2)}px ${cs.fontFamily}`;

/** Draw one string into a box the browser laid out for it, fitting its width. */
function drawFitted(c: Ctx, text: string, cs: CSSStyleDeclaration, r: DOMRect, fit: boolean) {
  const { g } = c;
  const size = parseFloat(cs.fontSize) || 16;
  g.font = fontOf(cs, size);
  g.letterSpacing = cs.letterSpacing === 'normal' ? '0px' : cs.letterSpacing;
  const w = (r.width / c.s) * 1;
  let m = g.measureText(text);
  let used = size;
  // text-fit scales the drawn type without changing the computed size.
  if (fit && m.width > 0 && Math.abs(w / m.width - 1) > 0.04) {
    used = size * (w / m.width);
    g.font = fontOf(cs, used);
    m = g.measureText(text);
  }
  const asc = m.fontBoundingBoxAscent;
  const desc = m.fontBoundingBoxDescent;
  const h = r.height / c.s;
  const y = (r.top - c.oy) / c.s + (h - (asc + desc)) / 2 + asc;
  g.fillStyle = cs.color;
  g.fillText(text, (r.left - c.ox) / c.s, y);
}

function drawWord(c: Ctx, el: HTMLElement, text: string) {
  const cs = getComputedStyle(el);
  const t = cs.textTransform === 'uppercase' ? text.toUpperCase() : text;
  const rects = [...el.getClientRects()].filter((r) => r.width > 0.5);
  if (rects.length === 0) return;
  const fit = Boolean(el.closest('.headline, .nameplate'));
  if (rects.length === 1) {
    drawFitted(c, t, cs, rects[0], fit);
    return;
  }
  // A drop cap: the first letter stands in its own tall box.
  const tallest = rects.reduce((a, b) => (b.height > a.height ? b : a));
  const others = rects.filter((r) => r !== tallest);
  if (tallest.height > others[0].height * 1.8) {
    const capCs = getComputedStyle(el.closest('p') ?? el, '::first-letter');
    const capSize = (tallest.height / c.s) * 0.98;
    c.g.font = `${capCs.fontStyle} ${capCs.fontWeight} ${capSize}px ${cs.fontFamily}`;
    const m = c.g.measureText(t[0]);
    c.g.fillStyle = cs.color;
    c.g.fillText(t[0], (tallest.left - c.ox) / c.s, (tallest.bottom - c.oy) / c.s - (m.actualBoundingBoxDescent || 0));
    drawFitted(c, t.slice(1), cs, others[0], false);
    return;
  }
  // Hyphenated across a line end: find where the break fell.
  c.g.font = fontOf(cs, parseFloat(cs.fontSize) || 16);
  const target = rects[0].width / c.s;
  let k = 1;
  while (k < t.length - 1 && c.g.measureText(`${t.slice(0, k + 1)}-`).width <= target + 0.5) k++;
  drawFitted(c, `${t.slice(0, k)}-`, cs, rects[0], false);
  drawFitted(c, t.slice(k), cs, rects[1], false);
}

/** Every text node under an element, word by word. */
function drawText(c: Ctx, root: Element) {
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const text = n.textContent ?? '';
    const parent = n.parentElement;
    if (!parent) continue;
    const re = /\S+/g;
    for (let m = re.exec(text); m; m = re.exec(text)) {
      range.setStart(n, m.index);
      range.setEnd(n, m.index + m[0].length);
      const r = range.getBoundingClientRect();
      if (r.width < 0.5) continue;
      const cs = getComputedStyle(parent);
      const t = cs.textTransform === 'uppercase' ? m[0].toUpperCase() : m[0];
      drawFitted(c, t, cs, r, Boolean(parent.closest('.nameplate')));
    }
  }
}

function line(c: Ctx, x0: number, y0: number, x1: number, y1: number, w: number, dash?: number[]) {
  const { g } = c;
  g.save();
  g.strokeStyle = 'rgba(29,28,33,0.85)';
  g.lineWidth = w;
  if (dash) g.setLineDash(dash);
  g.beginPath();
  g.moveTo(x0, y0);
  g.lineTo(x1, y1);
  g.stroke();
  g.restore();
}

const box = (c: Ctx, el: Element) => {
  const r = el.getBoundingClientRect();
  return {
    x: (r.left - c.ox) / c.s,
    y: (r.top - c.oy) / c.s,
    w: r.width / c.s,
    h: r.height / c.s,
  };
};

function drawRules(c: Ctx, paperEl: HTMLElement, paper: SetPaper) {
  const dl = paperEl.querySelector('.dateline');
  if (dl) {
    const b = box(c, dl);
    line(c, b.x, b.y + 0.5, b.x + b.w, b.y + 0.5, 1);
    line(c, b.x, b.y + b.h - 3.5, b.x + b.w, b.y + b.h - 3.5, 1);
    line(c, b.x, b.y + b.h - 0.5, b.x + b.w, b.y + b.h - 0.5, 1);
  }
  for (const k of paperEl.querySelectorAll('.kicker')) {
    const b = box(c, k);
    line(c, b.x, b.y + 1.5, b.x + b.w, b.y + 1.5, 3);
  }
  // The page grid: rules between stories side by side, and between rows.
  const boxes = paper.blocks.map((b) => box(c, b));
  const sheet = paperEl.querySelector('.sheet');
  const sb = sheet ? box(c, sheet) : null;
  const tops = [...new Set(boxes.map((b) => Math.round(b.y)))].sort((p, q) => p - q);
  boxes.forEach((b, k) => {
    const right = boxes.find((o, j) => j !== k && Math.abs(o.y - b.y) < 2 && o.x > b.x + b.w);
    if (right) {
      const x = (b.x + b.w + right.x) / 2;
      const rowBottom = Math.max(...boxes.filter((o) => Math.abs(o.y - b.y) < 2).map((o) => o.y + o.h));
      line(c, x, b.y, x, rowBottom, 1);
    }
  });
  if (sb) {
    tops.slice(1).forEach((t, k) => {
      const above = boxes.filter((b) => Math.round(b.y) === tops[k]);
      const y = (Math.max(...above.map((b) => b.y + b.h)) + t) / 2;
      const last = k === tops.length - 2 && paperEl.querySelector('.mostread');
      if (last) {
        line(c, sb.x, y - 1.5, sb.x + sb.w, y - 1.5, 1);
        line(c, sb.x, y + 1.5, sb.x + sb.w, y + 1.5, 1);
      } else line(c, sb.x, y, sb.x + sb.w, y, 1);
    });
  }
  // Column rules inside the multicol stories.
  for (const g of paperEl.querySelectorAll<HTMLElement>('[data-group="columns"]')) {
    const b = box(c, g);
    const cs = getComputedStyle(g);
    const gap = parseFloat(cs.columnGap) || 0;
    const cw = parseFloat(cs.columnWidth);
    const n = Number.isFinite(cw) && cw > 0 ? Math.max(1, Math.floor((b.w + gap) / (cw + gap))) : 1;
    const step = (b.w + gap) / n;
    for (let k = 1; k < n; k++) {
      const x = b.x + k * step - gap / 2;
      line(c, x, b.y, x, b.y + b.h, 0.6);
    }
  }
  const cells = [...paperEl.querySelectorAll('.ranks li')].map((li) => box(c, li));
  cells.forEach((b) => {
    const right = cells.find((o) => Math.abs(o.y - b.y) < 2 && o.x > b.x + b.w);
    if (right) line(c, (b.x + b.w + right.x) / 2, b.y, (b.x + b.w + right.x) / 2, b.y + b.h, 0.6);
    const below = cells.find((o) => Math.abs(o.x - b.x) < 2 && o.y > b.y + b.h);
    if (below) line(c, b.x, (b.y + b.h + below.y) / 2, b.x + b.w, (b.y + b.h + below.y) / 2, 0.6);
  });
  const hooks = [...paperEl.querySelectorAll('.hooks li')].map((li) => box(c, li));
  for (let k = 1; k < hooks.length; k++) {
    const y = (hooks[k - 1].y + hooks[k - 1].h + hooks[k].y) / 2;
    line(c, hooks[k].x, y, hooks[k].x + hooks[k].w, y, 0.8, [1, 2]);
  }
  const cr = paperEl.querySelector('.credits');
  if (cr) {
    const b = box(c, cr);
    line(c, b.x, b.y + 0.5, b.x + b.w, b.y + 0.5, 1);
  }
}

export async function savePage(paperEl: HTMLElement, paper: SetPaper, layers: Layer[], caption: string, name: string) {
  const pr = paperEl.getBoundingClientRect();
  const s = pr.width / paperEl.offsetWidth || 1;
  const W = paperEl.offsetWidth;
  const H = paperEl.offsetHeight + 44;
  const k = Math.min(2, 12000 / H);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(W * k);
  canvas.height = Math.round(H * k);
  const g = canvas.getContext('2d');
  if (!g) return;
  g.scale(k, k);
  g.fillStyle = getComputedStyle(paperEl).backgroundColor || '#f3efe5';
  g.fillRect(0, 0, W, H);
  g.textBaseline = 'alphabetic';
  const c: Ctx = { g, ox: pr.left, oy: pr.top, s };

  drawRules(c, paperEl, paper);
  for (const sel of ['.nameplate', '.dateline', '.credit', '.credits']) {
    for (const el of paperEl.querySelectorAll(sel)) drawText(c, el);
  }
  for (const w of paper.words) drawWord(c, w.el, w.text);

  for (const ph of paper.photos) {
    const cv = ph.box.querySelector('canvas');
    if (!cv || ph.box.dataset.failed !== undefined) continue;
    try {
      cv.getContext('2d')?.getImageData(0, 0, 1, 1);
    } catch {
      continue;
    }
    const b = box(c, ph.box);
    g.save();
    g.globalCompositeOperation = 'multiply';
    g.drawImage(cv, b.x, b.y, b.w, b.h);
    g.restore();
  }
  paper.blocks.forEach((bl, i) => {
    const b = box(c, bl);
    const layer = layers[i];
    if (layer) g.drawImage(layer.canvas, b.x, b.y, layer.w, layer.h);
  });

  g.font = `italic 400 15px ${getComputedStyle(paperEl).fontFamily}`;
  g.fillStyle = 'rgba(29,28,33,0.7)';
  g.textAlign = 'center';
  g.fillText(caption, W / 2, H - 22);

  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
  if (!blob) return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
