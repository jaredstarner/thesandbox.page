// Blackout: sets the day's paper and hands over the marker.

import { type Edition, frontPageDate, loadEdition } from './_edition';
import { FALLBACK } from './_fallback';
import { halftone } from './_halftone';
import { Layer, drawBar, drawLoop, mix } from './_ink';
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
export interface LoopMark {
  kind: 'loop';
  words: number[];
  seed: number;
}
export type Mark = InkMark | LoopMark;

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
  const restBtn = $<HTMLButtonElement>(root, '[data-act="rest"]');
  const toolBtns = [...root.querySelectorAll<HTMLButtonElement>('[data-tool-btn]')];
  if (!sheet || !credits || !dateEl || !sourceEl || !editionEl || !hint || !undoBtn || !restBtn) return;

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
      marks = list.filter(
        (m) => (m.kind === 'ink' || m.kind === 'loop') && m.words.every((w) => w >= 0 && w < n),
      );
    } catch {
      marks = [];
    }
  };

  const syncTray = () => {
    undoBtn.disabled = history.length === 0;
    restBtn.disabled = !marks.some((m) => m.kind === 'loop');
    hint.toggleAttribute('data-gone', marks.length > 0);
  };

  let tool: 'marker' | 'pencil' = 'marker';
  const setTool = (t: 'marker' | 'pencil') => {
    tool = t;
    root.dataset.tool = t;
    for (const b of toolBtns) b.setAttribute('aria-pressed', String(b.dataset.toolBtn === t));
    hint.textContent =
      t === 'pencil'
        ? 'Circle the words you want to keep, then let the marker black out the rest.'
        : "Run the marker along a line to black it out. What's left is your poem.";
  };
  for (const b of toolBtns) b.addEventListener('click', () => setTool(b.dataset.toolBtn === 'pencil' ? 'pencil' : 'marker'));

  /** Redraw every block's committed ink from the marks. */
  const renderAll = () => {
    if (!layout) return;
    const ctxs = layers.map((l) => l.beginBase());
    // Pencil first: the marker goes over it.
    for (const m of marks) {
      if (m.kind !== 'loop') continue;
      for (const run of runsOf(layout, m.words)) drawLoop(ctxs[run.block], run, mix(m.seed, run.first));
    }
    for (const m of marks) {
      if (m.kind !== 'ink') continue;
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

  // The pencil: a tap rings one word, a drag along a line rings a phrase, and
  // ringing a ringed word again rubs the ring out.
  interface Ring {
    id: number;
    line: number;
    x0: number;
    x1: number;
    seed: number;
  }
  let ring: Ring | null = null;

  const ringWords = (rg: Ring): number[] => {
    if (!layout) return [];
    const line = layout.lines[rg.line];
    const lo = Math.min(rg.x0, rg.x1);
    const hi = Math.max(rg.x0, rg.x1);
    const hit = (hi - lo > 4 ? covered(line, lo - 2, hi + 2, 0.3) : []).map((p) => p.w);
    if (hit.length) return [...new Set(hit)];
    let best = -1;
    let bestD = 12;
    for (const p of line.pieces) {
      const d = rg.x0 < p.x0 ? p.x0 - rg.x0 : rg.x0 > p.x1 ? rg.x0 - p.x1 : 0;
      if (d < bestD) {
        bestD = d;
        best = p.w;
      }
    }
    return best >= 0 ? [best] : [];
  };

  const drawRing = () => {
    if (!ring || !layout) return;
    const line = layout.lines[ring.line];
    const ctx = layers[line.block].present();
    const words = ringWords(ring);
    for (const run of runsOf(layout, words)) drawLoop(ctx, run, mix(ring.seed, run.first));
  };

  const finishRing = () => {
    if (!ring) return;
    const words = ringWords(ring);
    ring = null;
    if (!words.length) {
      renderAll();
      return;
    }
    const key = [...words].sort((p, q) => p - q).join(',');
    const same = marks.findIndex(
      (m) =>
        m.kind === 'loop' &&
        ([...m.words].sort((p, q) => p - q).join(',') === key || (words.length === 1 && m.words.includes(words[0]))),
    );
    if (same >= 0) commit(marks.filter((_, k) => k !== same));
    else commit([...marks, { kind: 'loop', words, seed: (Math.random() * 2 ** 32) >>> 0 }]);
  };

  sheet.addEventListener('pointerdown', (e) => {
    if (root.dataset.state !== 'marking' || e.button !== 0 || !layout || sweeping) return;
    if (tool === 'pencil') {
      const li = lineAt(layout, e.pageX, e.pageY);
      if (li < 0) return;
      const x = e.pageX - layout.blockBoxes[layout.lines[li].block].x;
      ring = { id: e.pointerId, line: li, x0: x, x1: x, seed: (Math.random() * 2 ** 32) >>> 0 };
      try {
        sheet.setPointerCapture(e.pointerId);
      } catch {
        /* synthetic pointers can't be captured */
      }
      drawRing();
      e.preventDefault();
      return;
    }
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
    if (ring && e.pointerId === ring.id && layout) {
      const x = e.pageX - layout.blockBoxes[layout.lines[ring.line].block].x;
      ring.x1 = x;
      drawRing();
      return;
    }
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
    if (ring && e.pointerId === ring.id) {
      finishRing();
      return;
    }
    if (!live || e.pointerId !== live.id) return;
    const done = live;
    live = null;
    if (done.order.length) {
      commit([...marks, { kind: 'ink', words: done.order, seed: done.seed, dir: done.dir || 1 }]);
    } else renderAll();
  };
  sheet.addEventListener('pointerup', finish);
  sheet.addEventListener('pointercancel', finish);

  // Black out the rest: the marker goes down the page line by line, round
  // every word that is kept.
  let sweeping = false;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');

  const blackoutRest = (keep: Set<number>, then?: () => void) => {
    if (!layout || sweeping) return;
    const L = layout;
    const inked = new Set<number>();
    for (const m of marks) if (m.kind === 'ink') for (const w of m.words) inked.add(w);
    const added: { mark: InkMark; y: number; width: number }[] = [];
    L.lines.forEach((line) => {
      let run: number[] = [];
      let x0 = 0;
      let x1 = 0;
      const flush = () => {
        if (run.length && run.some((w) => !inked.has(w))) {
          const box = L.blockBoxes[line.block];
          added.push({
            mark: { kind: 'ink', words: [...new Set(run)], seed: (Math.random() * 2 ** 32) >>> 0, dir: 1 },
            y: box.y + line.y0,
            width: x1 - x0,
          });
        }
        run = [];
      };
      for (const p of line.pieces) {
        if (keep.has(p.w)) flush();
        else {
          if (!run.length) x0 = p.x0;
          run.push(p.w);
          x1 = p.x1;
        }
      }
      flush();
    });
    if (!added.length) {
      then?.();
      return;
    }
    history.push(marks);
    marks = [...marks, ...added.map((a) => a.mark)];
    save();
    syncTray();
    if (reduced.matches) {
      renderAll();
      then?.();
      return;
    }
    // Time each line by how far down the page it is, so the black runs down the sheet.
    const ys = added.map((a) => a.y);
    const top = Math.min(...ys);
    const span = Math.max(1, Math.max(...ys) - top);
    const total = Math.min(3.4, Math.max(1.3, span / 1100));
    const items = added
      .map((a, k) => ({
        mark: a.mark,
        runs: runsOf(L, a.mark.words),
        t0: ((a.y - top) / span) * total + (k % 3) * 0.012,
        dur: Math.min(0.32, Math.max(0.07, a.width / 1900)),
        done: false,
      }))
      .sort((p, q) => p.t0 - q.t0);
    sweeping = true;
    root.dataset.busy = '';
    const t0 = performance.now();
    const tick = (now: number) => {
      if (layout !== L) {
        sweeping = false;
        delete root.dataset.busy;
        renderAll();
        return;
      }
      const t = (now - t0) / 1000;
      const touched = new Set<number>();
      const active: (typeof items)[number][] = [];
      for (const it of items) {
        if (it.done || t < it.t0) continue;
        if (t >= it.t0 + it.dur) {
          for (const run of it.runs) {
            drawBar(layers[run.block].bctx, run, mix(it.mark.seed, run.first), 1, layers[run.block].scale);
            touched.add(run.block);
          }
          it.done = true;
        } else {
          active.push(it);
          for (const run of it.runs) touched.add(run.block);
        }
      }
      for (const b of touched) {
        const ctx = layers[b].present();
        for (const it of active) {
          const p = (t - it.t0) / it.dur;
          const eased = 1 - (1 - p) * (1 - p);
          for (const run of it.runs) {
            if (run.block === b) drawBar(ctx, run, mix(it.mark.seed, run.first), 1, layers[b].scale, eased);
          }
        }
      }
      if (items.every((it) => it.done)) {
        sweeping = false;
        delete root.dataset.busy;
        renderAll();
        then?.();
      } else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };

  restBtn.addEventListener('click', () => {
    const keep = new Set<number>();
    for (const m of marks) if (m.kind === 'loop') for (const w of m.words) keep.add(w);
    if (keep.size) blackoutRest(keep);
  });

  undoBtn.addEventListener('click', () => {
    if (!sweeping) undo();
  });
  window.addEventListener('keydown', (e) => {
    const t = e.target as HTMLElement | null;
    if (t?.closest('input, textarea, [popover]:popover-open')) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
      e.preventDefault();
      if (!sweeping) undo();
    } else if (!e.ctrlKey && !e.metaKey && !e.altKey) {
      if (e.key === 'm' || e.key === 'M') setTool('marker');
      else if (e.key === 'p' || e.key === 'P') setTool('pencil');
    }
  });

  const print = (ed: Edition, label: string, note?: string) => {
    edition = ed;
    paper = setPaper(sheet, ed, credits);
    layers = paper.blocks.map((b) => new Layer(b));
    for (const ph of paper.photos) halftone(ph.box, ph.picture);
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
      blackout: { layout: () => layout, marks: () => marks, paper: () => paper, runsOf, setTool, blackoutRest },
    });
  }
}
