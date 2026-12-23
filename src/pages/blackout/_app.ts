// Blackout: sets the day's paper and hands over the marker.

import { type Edition, frontPageDate, loadEdition } from './_edition';
import { FALLBACK } from './_fallback';
import { Layer, drawBar, mix } from './_ink';
import { type Layout, covered, lineAt, measure } from './_layout';
import { type SetPaper, longDate, setPaper } from './_set';

const $ = <T extends Element>(root: ParentNode, sel: string) => root.querySelector<T>(sel);

export interface InkMark {
  kind: 'ink';
  /** Words in the order the marker reached them. */
  words: number[];
  seed: number;
  dir: 1 | -1;
}
export type Mark = InkMark;

/** A run of neighbouring pieces on one line that a mark covers. */
export interface Run {
  line: number;
  block: number;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  first: number;
}

/** Group a set of words into runs, line by line. */
export function runsOf(layout: Layout, words: Iterable<number>): Run[] {
  const set = new Set(words);
  const lines = new Set<number>();
  for (const w of set) for (const li of layout.wordLines[w] ?? []) lines.add(li);
  const runs: Run[] = [];
  for (const li of [...lines].sort((p, q) => p - q)) {
    const line = layout.lines[li];
    let run: Run | null = null;
    for (const p of line.pieces) {
      if (set.has(p.w)) {
        if (run) run.x1 = p.x1;
        else {
          run = { line: li, block: line.block, x0: p.x0, x1: p.x1, y0: line.y0, y1: line.y1, first: p.w };
          runs.push(run);
        }
      } else run = null;
    }
  }
  return runs;
}

export function start(root: HTMLElement) {
  const sheet = $<HTMLElement>(root, '[data-sheet]');
  const credits = $<HTMLElement>(root, '[data-credits]');
  const dateEl = $<HTMLElement>(root, '[data-date]');
  const sourceEl = $<HTMLElement>(root, '[data-source]');
  const editionEl = $<HTMLElement>(root, '[data-edition]');
  const hint = $<HTMLElement>(root, '[data-hint]');
  const undoBtn = $<HTMLButtonElement>(root, '[data-act="undo"]');
  if (!sheet || !credits || !dateEl || !sourceEl || !editionEl || !hint || !undoBtn) return;

  let paper: SetPaper | null = null;
  let layout: Layout | null = null;
  let layers: Layer[] = [];
  let edition: Edition | null = null;
  let marks: Mark[] = [];
  const history: Mark[][] = [];

  const storeKey = () => (edition && paper ? `blackout:v1:${edition.date}:${paper.checksum}` : '');

  const save = () => {
    const key = storeKey();
    if (!key) return;
    try {
      if (marks.length) localStorage.setItem(key, JSON.stringify(marks));
      else localStorage.removeItem(key);
    } catch {
      /* storage may be full or off */
    }
  };

  const restore = () => {
    try {
      const raw = localStorage.getItem(storeKey());
      if (!raw) return;
      const list = JSON.parse(raw) as Mark[];
      const n = paper?.words.length ?? 0;
      marks = list.filter((m) => m.kind === 'ink' && m.words.every((w) => w >= 0 && w < n));
    } catch {
      marks = [];
    }
  };

  const syncTray = () => {
    undoBtn.disabled = history.length === 0;
    hint.toggleAttribute('data-gone', marks.length > 0);
  };

  /** Redraw every block's committed ink from the marks. */
  const renderAll = () => {
    if (!layout) return;
    const ctxs = layers.map((l) => l.beginBase());
    for (const m of marks) {
      for (const run of runsOf(layout, m.words)) {
        drawBar(ctxs[run.block], run, mix(m.seed, run.first), m.dir, layers[run.block].scale);
      }
    }
    layers.forEach((l) => l.present());
  };

  const relayout = () => {
    if (!paper) return;
    layout = measure(paper);
    layers.forEach((l, b) => {
      const box = layout?.blockBoxes[b];
      if (box) l.resize(box.w, box.h);
    });
    renderAll();
  };

  const commit = (next: Mark[]) => {
    history.push(marks);
    if (history.length > 300) history.shift();
    marks = next;
    renderAll();
    save();
    syncTray();
  };

  const undo = () => {
    const prev = history.pop();
    if (!prev) return;
    marks = prev;
    renderAll();
    save();
    syncTray();
  };

  // The marker. Each line it passes over keeps the span of x the nib covered;
  // on release, the words it covered well enough are blacked out whole.
  interface Live {
    id: number;
    seed: number;
    dir: 0 | 1 | -1;
    ranges: Map<number, [number, number]>;
    order: number[];
    x: number;
    y: number;
  }
  let live: Live | null = null;
  const NIB = 4;

  const touch = (px: number, py: number) => {
    if (!live || !layout) return;
    const li = lineAt(layout, px, py);
    if (li < 0) return;
    const line = layout.lines[li];
    const x = px - layout.blockBoxes[line.block].x;
    const r = live.ranges.get(li);
    if (r) {
      r[0] = Math.min(r[0], x);
      r[1] = Math.max(r[1], x);
    } else live.ranges.set(li, [x, x]);
    const range = live.ranges.get(li) ?? [x, x];
    for (const p of covered(line, range[0] - NIB, range[1] + NIB)) {
      if (!live.order.includes(p.w)) live.order.push(p.w);
    }
  };

  const drawLive = () => {
    if (!live || !layout) return;
    const blocks = new Set<number>();
    for (const li of live.ranges.keys()) blocks.add(layout.lines[li].block);
    const ctxs = new Map<number, CanvasRenderingContext2D>();
    for (const b of blocks) ctxs.set(b, layers[b].present());
    for (const [li, [lo, hi]] of live.ranges) {
      const line = layout.lines[li];
      const ctx = ctxs.get(line.block);
      if (!ctx) continue;
      const run = { x0: lo - NIB, x1: hi + NIB, y0: line.y0, y1: line.y1 };
      drawBar(ctx, run, mix(live.seed, li), live.dir || 1, layers[line.block].scale, 0.999);
    }
  };

  sheet.addEventListener('pointerdown', (e) => {
    if (root.dataset.state !== 'marking' || e.button !== 0 || !layout) return;
    live = {
      id: e.pointerId,
      seed: (Math.random() * 2 ** 32) >>> 0,
      dir: 0,
      ranges: new Map(),
      order: [],
      x: e.pageX,
      y: e.pageY,
    };
    try {
      sheet.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic pointers can't be captured */
    }
    touch(e.pageX, e.pageY);
    drawLive();
    e.preventDefault();
  });

  sheet.addEventListener('pointermove', (e) => {
    if (!live || e.pointerId !== live.id) return;
    const events = e.getCoalescedEvents?.() ?? [];
    for (const ev of events.length ? events : [e]) {
      const dx = ev.pageX - live.x;
      const dy = ev.pageY - live.y;
      if (!live.dir && Math.abs(dx) > 3) live.dir = dx > 0 ? 1 : -1;
      const n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 3));
      for (let s = 1; s <= n; s++) touch(live.x + (dx * s) / n, live.y + (dy * s) / n);
      live.x = ev.pageX;
      live.y = ev.pageY;
    }
    drawLive();
  });

  const finish = (e: PointerEvent) => {
    if (!live || e.pointerId !== live.id) return;
    const done = live;
    live = null;
    if (done.order.length) {
      commit([...marks, { kind: 'ink', words: done.order, seed: done.seed, dir: done.dir || 1 }]);
    } else renderAll();
  };
  sheet.addEventListener('pointerup', finish);
  sheet.addEventListener('pointercancel', finish);

  undoBtn.addEventListener('click', undo);
  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
      e.preventDefault();
      undo();
    }
  });

  const print = (ed: Edition, label: string, note?: string) => {
    edition = ed;
    paper = setPaper(sheet, ed, credits);
    layers = paper.blocks.map((b) => new Layer(b));
    dateEl.textContent = longDate(ed.date);
    editionEl.textContent = label;
    sourceEl.textContent = note ?? 'Set from the front page of the English Wikipedia';
    root.dataset.state = 'marking';
    marks = [];
    history.length = 0;
    restore();
    relayout();
    syncTray();
    void document.fonts.ready.then(relayout);
  };

  let timer = 0;
  new ResizeObserver(() => {
    clearTimeout(timer);
    timer = window.setTimeout(relayout, 120);
  }).observe(sheet);

  const today = frontPageDate();
  loadEdition(today)
    .then((ed) => print(ed, 'Late edition'))
    .catch(() =>
      print(FALLBACK, 'From the files', "Wikipedia couldn't be reached, so this is an earlier front page"),
    );

  // For checks: the layout, marks, and words.
  if (new URLSearchParams(location.search).has('debug')) {
    Object.assign(window, {
      blackout: { layout: () => layout, marks: () => marks, paper: () => paper, runsOf },
    });
  }
}
