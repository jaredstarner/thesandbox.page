// Blackout: sets the day's paper and hands over the marker.

import { type Edition, frontPageDate, loadEdition } from './_edition';
import { savePage } from './_export';
import { FALLBACK } from './_fallback';
import { halftone } from './_halftone';
import { Layer, drawBar, drawLoop, mix } from './_ink';
import { type Layout, covered, lineAt, measure } from './_layout';
import { type Shared, decodePoem, encodePoem, placePoem, poemOf } from './_poem';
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
  const paperEl = $<HTMLElement>(root, '[data-paper]');
  const reading = $<HTMLElement>(root, '[data-reading]');
  const verse = $<HTMLElement>(root, '[data-verse]');
  const rKicker = $<HTMLElement>(root, '[data-r-kicker]');
  const rNote = $<HTMLElement>(root, '[data-r-note]');
  const readBtn = $<HTMLButtonElement>(root, '[data-act="read"]');
  const copyBtn = $<HTMLButtonElement>(root, '[data-act="copy"]');
  const saveBtn = $<HTMLButtonElement>(root, '[data-act="save"]');
  const backBtn = $<HTMLButtonElement>(root, '[data-act="back"]');
  const days = $<HTMLElement>(root, '#blackout-days');
  const daysForm = $<HTMLFormElement>(root, '[data-days]');
  const dateInput = $<HTMLInputElement>(root, '[data-date-input]');
  const todayBtn = $<HTMLButtonElement>(root, '[data-act="today"]');
  const freshBtn = $<HTMLButtonElement>(root, '[data-act="fresh"]');
  if (!sheet || !credits || !dateEl || !sourceEl || !editionEl || !hint || !undoBtn || !restBtn) return;
  if (!paperEl || !reading || !verse || !rKicker || !rNote || !readBtn || !copyBtn || !saveBtn || !backBtn) return;
  if (!days || !daysForm || !dateInput || !todayBtn || !freshBtn) return;

  let paper: SetPaper | null = null;
  let layout: Layout | null = null;
  let layers: Layer[] = [];
  let edition: Edition | null = null;
  let marks: Mark[] = [];
  const undoStack: Mark[][] = [];
  /** Opened from someone's link: their poem, not saved over this browser's own work until it is changed. */
  let shared: Shared | null = null;
  let staleLayout = false;

  const storeKey = () => (edition && paper ? `blackout:v1:${edition.date}:${paper.checksum}` : '');

  const save = () => {
    const key = storeKey();
    if (!key || shared) return;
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
    undoBtn.disabled = undoStack.length === 0;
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
    if (root.dataset.state === 'reading') {
      staleLayout = true;
      return;
    }
    layout = measure(paper);
    layers.forEach((l, b) => {
      const box = layout?.blockBoxes[b];
      if (box) l.resize(box.w, box.h);
    });
    renderAll();
  };

  const commit = (next: Mark[]) => {
    if (shared) {
      // Changing a shared page makes it this visitor's own.
      shared = null;
      window.history.replaceState(null, '', location.pathname + location.search);
    }
    undoStack.push(marks);
    if (undoStack.length > 300) undoStack.shift();
    marks = next;
    renderAll();
    save();
    syncTray();
  };

  const undo = () => {
    const prev = undoStack.pop();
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
      const li = lineAt(layout, (e.clientX + scrollX), (e.clientY + scrollY));
      if (li < 0) return;
      const x = (e.clientX + scrollX) - layout.blockBoxes[layout.lines[li].block].x;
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
      x: (e.clientX + scrollX),
      y: (e.clientY + scrollY),
    };
    try {
      sheet.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic pointers can't be captured */
    }
    touch((e.clientX + scrollX), (e.clientY + scrollY));
    drawLive();
    e.preventDefault();
  });

  sheet.addEventListener('pointermove', (e) => {
    if (ring && e.pointerId === ring.id && layout) {
      const x = (e.clientX + scrollX) - layout.blockBoxes[layout.lines[ring.line].block].x;
      ring.x1 = x;
      drawRing();
      return;
    }
    if (!live || e.pointerId !== live.id) return;
    const events = e.getCoalescedEvents?.() ?? [];
    for (const ev of events.length ? events : [e]) {
      const dx = (ev.clientX + scrollX) - live.x;
      const dy = (ev.clientY + scrollY) - live.y;
      if (!live.dir && Math.abs(dx) > 3) live.dir = dx > 0 ? 1 : -1;
      const n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 3));
      for (let s = 1; s <= n; s++) touch(live.x + (dx * s) / n, live.y + (dy * s) / n);
      live.x = (ev.clientX + scrollX);
      live.y = (ev.clientY + scrollY);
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
    undoStack.push(marks);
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
        // The page was set again under the marker (a font arrived, the window
        // changed): finish at once.
        sweeping = false;
        delete root.dataset.busy;
        renderAll();
        then?.();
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

  // Reading: the page steps back so the whole sheet shows, the kept words
  // light up, and the poem is set beside it.
  const inkedSet = () => {
    const set = new Set<number>();
    for (const m of marks) if (m.kind === 'ink') for (const w of m.words) set.add(w);
    return set;
  };
  let kept: number[] = [];

  const placePaper = () => {
    if (root.dataset.state !== 'reading' || innerWidth <= 700) {
      paperEl.style.transform = '';
      return;
    }
    const W = paperEl.offsetWidth;
    const H = paperEl.offsetHeight;
    const availW = reading.getBoundingClientRect().left - 48;
    const availH = innerHeight - 48;
    const s = Math.min(1, availW / W, availH / H);
    const tx = 24 + (availW - W * s) / 2 - paperEl.offsetLeft;
    const ty = 24 + (availH - H * s) / 2 - paperEl.offsetTop;
    paperEl.style.transform = `translate(${tx.toFixed(1)}px, ${ty.toFixed(1)}px) scale(${s.toFixed(4)})`;
  };
  window.addEventListener('resize', placePaper);

  const verseLine = (text: string, cls = '') => {
    const p = document.createElement('p');
    p.textContent = text;
    if (cls) p.className = cls;
    verse.append(p);
  };

  const openReading = (lostWords?: string[]) => {
    if (!paper || !edition || sweeping) return;
    const inked = inkedSet();
    const poem = poemOf(paper, inked);
    kept = poem.kept;
    for (const w of paper.words) w.el.classList.toggle('kept', !inked.has(w.i));
    verse.replaceChildren();
    rKicker.textContent = `Found in The Blackout, ${longDate(edition.date)}`;
    const total = paper.words.length;
    let ok = true;
    if (lostWords) {
      for (const wd of lostWords.join(' ').split(/(?<=[.?!;:])\s+/)) verseLine(wd);
      rNote.textContent = 'The page has changed since this poem was found, so here are its words on their own.';
      ok = false;
    } else if (kept.length === 0) {
      verseLine('Nothing is left showing.', 'lots');
      rNote.textContent = 'Undo a stroke to bring some words back.';
      ok = false;
    } else if (kept.length > 150) {
      verseLine(`${kept.length} of ${total} words are still showing.`, 'lots');
      rNote.textContent = 'Black out more, or ring the words you want in pencil and let the marker take the rest.';
      ok = false;
    } else {
      for (const line of poem.lines) verseLine(line.words.join(' '), line.gap ? 'gap' : '');
      rNote.textContent = `${kept.length} ${kept.length === 1 ? 'word' : 'words'} kept from the ${total} on the page.`;
    }
    copyBtn.disabled = !ok;
    saveBtn.disabled = Boolean(lostWords);
    reading.hidden = false;
    window.scrollTo({ top: 0, behavior: 'instant' });
    root.dataset.state = 'reading';
    placePaper();
    readBtn.blur();
  };

  const closeReading = () => {
    if (root.dataset.state !== 'reading') return;
    root.dataset.state = 'marking';
    reading.hidden = true;
    placePaper();
    copyBtn.textContent = 'Copy the link';
    if (staleLayout) {
      staleLayout = false;
      relayout();
    }
  };

  readBtn.addEventListener('click', () => openReading());
  backBtn.addEventListener('click', closeReading);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeReading();
  });

  const linkFor = async () => {
    if (!paper || !edition) return '';
    const q = new URLSearchParams({ d: edition.date });
    if (edition.mostread) q.set('m', edition.mostread.date);
    q.set('k', await encodePoem(paper, kept));
    return `${location.origin}${location.pathname}#${q}`;
  };

  copyBtn.addEventListener('click', async () => {
    const url = await linkFor();
    if (!url) return;
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
      try {
        await navigator.share({ title: 'A blackout poem', url });
        return;
      } catch {
        /* cancelled, or not allowed: copy instead */
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      copyBtn.textContent = 'Link copied';
    } catch {
      const field = document.createElement('input');
      field.readOnly = true;
      field.value = url;
      field.className = 'r-link';
      rNote.after(field);
      field.select();
    }
  });

  saveBtn.addEventListener('click', () => {
    if (!paper || !edition) return;
    void savePage(
      paperEl,
      paper,
      layers,
      `A blackout poem from the front page of ${longDate(edition.date)} · thesandbox.page/blackout/`,
      `blackout-${edition.date}.png`,
    );
  });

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

  const setting = (text: string) => {
    root.dataset.state = 'setting';
    const p = document.createElement('p');
    p.className = 'setting';
    p.textContent = text;
    sheet.replaceChildren(p);
    credits.replaceChildren();
  };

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
    undoStack.length = 0;
    if (!shared) restore();
    dateInput.value = ed.date;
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
  dateInput.max = today;
  dateInput.min = '2016-01-01';

  const openDate = (date: string, mostread?: string) => {
    const label = date === today ? 'Late edition' : 'From the archive';
    setting(date === today ? 'Setting the front page…' : `Setting the front page for ${longDate(date)}…`);
    return loadEdition(date, mostread)
      .then((ed) => print(ed, label))
      .catch(() => {
        if (edition && date !== today) {
          print(edition, editionEl.textContent ?? '', `There is no front page on file for ${longDate(date)}`);
        } else print(FALLBACK, 'From the files', "Wikipedia couldn't be reached, so this is an earlier front page");
      });
  };

  daysForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const d = dateInput.value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d > today) return;
    days.hidePopover();
    shared = null;
    window.history.replaceState(null, '', d === today ? location.pathname : `#d=${d}`);
    void openDate(d);
  });
  todayBtn.addEventListener('click', () => {
    days.hidePopover();
    shared = null;
    window.history.replaceState(null, '', location.pathname);
    void openDate(today);
  });
  freshBtn.addEventListener('click', () => {
    days.hidePopover();
    if (marks.length) commit([]);
  });

  // A link may name a day, and carry a poem found on it. One pasted into a
  // tab already on this page changes only the hash, so start over for it.
  window.addEventListener('hashchange', () => {
    const h = new URLSearchParams(location.hash.slice(1));
    if (h.has('k') || (h.has('d') && h.get('d') !== edition?.date)) location.reload();
  });
  const hash = new URLSearchParams(location.hash.slice(1));
  const hd = hash.get('d');
  const date = hd && /^\d{4}-\d{2}-\d{2}$/.test(hd) && hd <= today && hd >= '2016-01-01' ? hd : today;
  const code = hash.get('k');
  const mostread = hash.get('m') ?? undefined;
  void (async () => {
    if (code) {
      try {
        shared = await decodePoem(code);
      } catch {
        shared = null;
      }
    }
    await openDate(date, shared ? mostread : undefined);
    if (!shared || !paper) return;
    const place = placePoem(paper, shared);
    const words = shared.words;
    // Let the fonts land and the page settle before the marker starts.
    await document.fonts.ready;
    await new Promise((r) => setTimeout(r, 400));
    if (place) blackoutRest(new Set(place), () => openReading());
    else openReading(words);
  })();

  // For checks: the layout, marks, and words.
  if (new URLSearchParams(location.search).has('debug')) {
    Object.assign(window, {
      blackout: { layout: () => layout, marks: () => marks, paper: () => paper, runsOf, setTool, blackoutRest },
    });
  }
}
