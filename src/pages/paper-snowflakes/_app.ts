import {
  compose,
  det,
  ease,
  fitView,
  foldStates,
  mixView,
  mul,
  reflect,
  RAD,
  SPECS,
  squash,
  SQUARE,
  statePolys,
  toScreen,
  toWorld,
  viewAffine,
  type Affine,
  type Facet,
  type FoldSpec,
  type Mat,
  type Pt,
  type Rect,
  type View,
} from './_geom';
import { PAPERS, Sheet, sheetToWorldPixels, tracePoly } from './_paper';
import {
  cutPoly,
  decode,
  encode,
  pathLength,
  PUNCH_SIZES,
  simplify,
  smooth,
  suggest,
  type Cut,
  type Design,
  type Step,
} from './_cuts';
import { drawGlass, frostLayer, layout, Outside, type Hung, type Layout } from './_scene';
import { Sound } from './_sound';

type Phase = 'loading' | 'flat' | 'folding' | 'cutting' | 'unfolding' | 'done' | 'hanging' | 'viewing' | 'empty';
type Tool = 'free' | 'straight' | 'punch';

interface Anim {
  type: 'fold' | 'unfold' | 'move';
  k: number;
  start: number;
  dur: number;
  from?: View;
  to?: View;
  arc?: number;
  done: () => void;
}

interface Piece {
  img: HTMLCanvasElement;
  x: number;
  y: number;
  w: number;
  h: number;
  vx: number;
  vy: number;
  rot: number;
  vr: number;
  age: number;
}

const KEY_WINDOW = 'paper-snowflakes:window';
const KEY_WORK = 'paper-snowflakes:work';
const KEY_MUTE = 'paper-snowflakes:muted';

function store(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* private mode */
  }
}

function load(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** The finished flake on its own canvas, for the window and for saving. */
function flakeImage(design: Design, size: number): HTMLCanvasElement {
  const spec = SPECS[design.fold] ?? SPECS[0];
  const paper = PAPERS[design.paper] ?? PAPERS[0];
  const states = foldStates(spec);
  const sheet = new Sheet(Math.max(64, Math.round(size)));
  sheet.render(spec, states[states.length - 1], paper, design.steps.flat(), true);
  return sheet.front;
}

export function start(root: HTMLElement) {
  const q = <T extends Element>(s: string) => root.querySelector<T>(s)!;
  const outsideCanvas = q<HTMLCanvasElement>('[data-outside]');
  const glassCanvas = q<HTMLCanvasElement>('[data-glass]');
  const paperCanvas = q<HTMLCanvasElement>('[data-paper]');
  const overlayCanvas = q<HTMLCanvasElement>('[data-overlay]');
  const caption = q<HTMLElement>('[data-caption]');
  const dock = q<HTMLElement>('[data-dock]');
  const peek = q<HTMLElement>('[data-peek]');
  const peekCanvas = q<HTMLCanvasElement>('[data-peek-canvas]');
  const toast = q<HTMLElement>('[data-toast]');
  const muteBtn = q<HTMLButtonElement>('[data-mute]');
  const mast = q<HTMLElement>('.mast');
  const pctx = paperCanvas.getContext('2d')!;
  const octx = overlayCanvas.getContext('2d')!;

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const sound = new Sound();
  const outside = new Outside(outsideCanvas);

  let phase: Phase = 'loading';
  let specIndex = 0;
  let paperIndex = 0;
  let spec: FoldSpec = SPECS[0];
  let states: Facet[][] = foldStates(spec);
  let steps: Step[] = [];
  let redo: Step[] = [];
  let creased = false;
  let level = 0;
  let anim: Anim | null = null;
  let tool: Tool = 'free';
  let punchSize = 1;
  let peekOn = false;
  let sheet = new Sheet(1024);
  let L: Layout = layout(1, 1, 0, 0);
  let dpr = 1;
  let views: View[] = [];
  let heldView: View | null = null;
  let frost: HTMLCanvasElement | null = null;
  let hungCodes: (string | null)[] = [];
  let hungImages: (HTMLCanvasElement | null)[] = [];
  let viewing: number | null = null;
  let shared = false;
  let paperDirty = true;
  let overlayDirty = true;
  const pieces: Piece[] = [];

  // In-progress cut input.
  let free: { id: number; pts: Pt[] } | null = null;
  let corners: Pt[] = [];
  let hover: Pt | null = null;

  const n = () => spec.folds.length;
  const folded = () => states[n()];
  const allCuts = () => steps.flat();
  const design = (): Design => ({ fold: specIndex, paper: paperIndex, steps });
  const short = () => (reduced.matches ? 0.12 : 1);

  // --- Layout ------------------------------------------------------------------

  function relayout() {
    const W = root.clientWidth;
    const H = root.clientHeight;
    dpr = Math.min(2, window.devicePixelRatio || 1);
    const phone = W <= 640;
    const mastBottom = mast.getBoundingClientRect().bottom - root.getBoundingClientRect().top;
    const reserve = (phone ? 168 : 132) + 46;
    const frameGuess = Math.round(Math.min(34, Math.max(14, Math.min(W, H) * 0.028)));
    L = layout(W, H, reserve + frameGuess * 1.5, mastBottom + 10);
    root.style.setProperty('--frame', `${L.frame}px`);
    root.style.setProperty('--sill', `${Math.round(L.frame * 1.5)}px`);
    for (const c of [paperCanvas, overlayCanvas]) {
      c.width = Math.round(W * dpr);
      c.height = Math.round(H * dpr);
    }
    outside.resize(W, H);
    frost = frostLayer(L, dpr);
    computeViews();
    const need = Math.min(2048, Math.max(1024, Math.round(views[n()].s * 2 * dpr)));
    if (need > sheet.N * 1.25 || need < sheet.N * 0.6) {
      sheet = new Sheet(need);
      renderSheet();
    }
    rebuildHungImages();
    redrawGlass();
    updateDockHeight();
    paperDirty = overlayDirty = true;
    if (reduced.matches) outside.frame(0, 0, true);
  }

  function updateDockHeight() {
    const r = dock.getBoundingClientRect();
    const top = root.getBoundingClientRect();
    root.style.setProperty('--dock-h', `${Math.round(top.bottom - r.top)}px`);
  }

  function computeViews() {
    const work: Rect = L.work;
    const flat = fitView([SQUARE], 0, work, 0.8);
    views = [flat];
    const bis = (spec.wedge[0] + spec.wedge[1]) / 2;
    for (let k = 1; k <= n(); k++) {
      const polys = statePolys(states[k]);
      if (k < n()) {
        // Same scale as the flat sheet, re-centred: the paper gets smaller as it folds.
        const v = fitView(polys, 0, work, 0.8);
        const c = toWorld(v, work.x + work.w / 2, work.y + work.h / 2);
        views.push({ s: flat.s, rot: 0, tx: work.x + work.w / 2 - flat.s * c[0], ty: work.y + work.h / 2 + flat.s * c[1] });
      } else {
        views.push(fitView(polys, 90 - bis, work, 0.94));
      }
    }
  }

  // --- Sheet and glass ---------------------------------------------------------

  function renderSheet() {
    sheet.render(spec, folded(), PAPERS[paperIndex], allCuts(), creased);
    paperDirty = true;
    drawPeek();
  }

  function setSpec(i: number) {
    specIndex = i;
    spec = SPECS[i] ?? SPECS[0];
    states = foldStates(spec);
    computeViews();
  }

  function rebuildHungImages() {
    hungImages = L.slots.map((s, i) => {
      const code = hungCodes[i];
      return code ? (cache.get(`${code}@${Math.round(s.size * dpr)}`) ?? null) : null;
    });
    hungCodes.forEach((code, i) => {
      const s = L.slots[i];
      if (!code || !s) return;
      const key = `${code}@${Math.round(s.size * dpr)}`;
      if (cache.has(key)) return;
      decode(code)
        .then((d) => {
          const img = flakeImage(d, s.size * dpr);
          cache.set(key, img);
          if (hungCodes[i] === code) {
            hungImages[i] = img;
            redrawGlass();
          }
        })
        .catch(() => {
          hungCodes[i] = null;
          saveWindow();
        });
    });
  }
  const cache = new Map<string, HTMLCanvasElement>();

  function redrawGlass() {
    const list: (Hung | null)[] = L.slots.map((_, i) => {
      const img = hungImages[i];
      const code = hungCodes[i];
      return img && code && i !== viewing ? { code, image: img } : null;
    });
    drawGlass(glassCanvas, L, dpr, list, frost);
  }

  function saveWindow() {
    store(KEY_WINDOW, JSON.stringify(hungCodes.slice(0, 6)));
  }

  async function saveWork() {
    if (phase === 'cutting' || phase === 'done' || phase === 'flat') {
      const code = await encode(design());
      store(KEY_WORK, JSON.stringify({ code, phase }));
    }
  }

  // --- Drawing the paper -------------------------------------------------------

  interface Item {
    f: Facet;
    m: Mat;
    shade: number;
    lift: number;
  }

  function scaled(v: View): Affine {
    const A = viewAffine(v);
    return A.map((x) => x * dpr) as Affine;
  }

  function drawFacet(ctx: CanvasRenderingContext2D, A: Affine, item: Item, shadowOnly = false) {
    const T = compose(A, item.m);
    const back = det(item.m) < 0;
    ctx.save();
    if (shadowOnly) {
      const o = item.lift * dpr;
      ctx.setTransform(T[0], T[1], T[2], T[3], T[4] + o * 9, T[5] + o * 15);
    } else {
      ctx.setTransform(...T);
    }
    ctx.beginPath();
    tracePoly(ctx, item.f.poly);
    ctx.clip();
    ctx.transform(...sheetToWorldPixels(sheet.N));
    if (shadowOnly) {
      ctx.globalAlpha = 0.2 * item.lift;
      ctx.drawImage(sheet.sil, 0, 0);
    } else {
      ctx.drawImage(back ? sheet.back : sheet.front, 0, 0);
      if (item.shade > 0.002) {
        ctx.globalAlpha = Math.min(0.6, item.shade);
        ctx.drawImage(sheet.sil, 0, 0);
      }
    }
    ctx.restore();
  }

  function currentScene(now: number): { view: View; items: Item[] } | null {
    if (phase === 'empty' || phase === 'loading') return null;
    const still = (k: number) => states[k].map((f) => ({ f, m: f.m, shade: 0, lift: 0 }));
    if (anim && (anim.type === 'fold' || anim.type === 'unfold')) {
      const k = anim.k;
      const raw = Math.min(1, (now - anim.start) / anim.dur);
      const e = ease(raw);
      const p = anim.type === 'fold' ? e : 1 - e;
      const c = Math.cos(Math.PI * p);
      const fold = spec.folds[k - 1];
      const R = reflect(fold.angle);
      const S = squash(fold.angle, c);
      const st = states[k];
      const stay = st.filter((f) => !f.moved[k - 1]);
      const move = st.filter((f) => f.moved[k - 1]);
      const order = c > 0 ? [...move].reverse() : move;
      const lift = Math.sin(Math.PI * p);
      const items: Item[] = [
        ...stay.map((f) => ({ f, m: f.m, shade: 0, lift: 0 })),
        ...order.map((f) => ({
          f,
          m: mul(S, mul(R, f.m)),
          shade: 0.2 * (1 - Math.abs(c)) * (c < 0 ? 1.2 : 1),
          lift,
        })),
      ];
      const view = anim.type === 'fold' ? mixView(views[k - 1], views[k], e) : mixView(views[k], views[k - 1], e);
      return { view, items };
    }
    if (anim && anim.type === 'move' && anim.from && anim.to) {
      const raw = Math.min(1, (now - anim.start) / anim.dur);
      const e = ease(raw);
      const view = mixView(anim.from, anim.to, e);
      view.ty -= Math.sin(Math.PI * e) * (anim.arc ?? 0);
      return { view, items: still(level) };
    }
    return { view: heldView ?? views[level], items: still(level) };
  }

  function drawPaper(now: number) {
    pctx.setTransform(1, 0, 0, 1, 0, 0);
    pctx.clearRect(0, 0, paperCanvas.width, paperCanvas.height);
    const scene = currentScene(now);
    if (!scene) return;
    const A = scaled(scene.view);
    for (const it of scene.items) if (it.lift > 0.01) drawFacet(pctx, A, it, true);
    for (const it of scene.items) drawFacet(pctx, A, it);
  }

  // --- Overlay: cut previews and falling scraps --------------------------------

  function drawOverlay() {
    octx.setTransform(1, 0, 0, 1, 0, 0);
    octx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
    octx.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (const p of pieces) {
      octx.save();
      octx.globalAlpha = Math.max(0, Math.min(1, 1.6 - p.age));
      octx.translate(p.x + p.w / 2, p.y + p.h / 2);
      octx.rotate(p.rot);
      octx.drawImage(p.img, -p.w / 2, -p.h / 2, p.w, p.h);
      octx.restore();
    }
    if (phase !== 'cutting' || anim) return;
    const v = views[n()];
    const S = (p: Pt) => toScreen(v, p);
    const outline = (pts: Pt[], close: boolean) => {
      octx.beginPath();
      pts.forEach((p, i) => {
        const s = S(p);
        if (i) octx.lineTo(s[0], s[1]);
        else octx.moveTo(s[0], s[1]);
      });
      if (close) octx.closePath();
    };
    const ink = (dashed: boolean) => {
      octx.lineJoin = 'round';
      octx.lineCap = 'round';
      octx.setLineDash([]);
      octx.strokeStyle = 'rgba(10,16,30,0.55)';
      octx.lineWidth = 3;
      octx.stroke();
      octx.setLineDash(dashed ? [6, 5] : []);
      octx.strokeStyle = '#ffd79a';
      octx.lineWidth = 1.5;
      octx.stroke();
      octx.setLineDash([]);
    };
    if (free && free.pts.length > 1) {
      outline(free.pts, true);
      octx.fillStyle = 'rgba(8,14,28,0.32)';
      octx.fill('nonzero');
      outline(free.pts, false);
      ink(false);
      const a = S(free.pts[0]);
      const b = S(free.pts[free.pts.length - 1]);
      octx.beginPath();
      octx.moveTo(b[0], b[1]);
      octx.lineTo(a[0], a[1]);
      ink(true);
    }
    if (tool === 'straight' && corners.length) {
      const pts = hover ? [...corners, hover] : corners;
      if (pts.length > 2) {
        outline(pts, true);
        octx.fillStyle = 'rgba(8,14,28,0.32)';
        octx.fill('nonzero');
      }
      outline(pts, false);
      ink(false);
      const first = S(corners[0]);
      const near = hover && corners.length > 2 && Math.hypot(S(hover)[0] - first[0], S(hover)[1] - first[1]) < 16;
      octx.beginPath();
      octx.arc(first[0], first[1], near ? 8 : 5, 0, Math.PI * 2);
      octx.fillStyle = near ? '#ffd79a' : 'rgba(255,215,154,0.35)';
      octx.fill();
      octx.strokeStyle = '#ffd79a';
      octx.lineWidth = 1.5;
      octx.stroke();
    }
    if (tool === 'punch' && hover) {
      const c = S(hover);
      const r = PUNCH_SIZES[punchSize] * v.s;
      octx.beginPath();
      octx.arc(c[0], c[1], r, 0, Math.PI * 2);
      octx.fillStyle = 'rgba(8,14,28,0.28)';
      octx.fill();
      ink(false);
    }
  }

  function dropPiece(cut: Cut) {
    const v = views[n()];
    const poly = cutPoly(cut).map((p) => toScreen(v, p));
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const [x, y] of poly) {
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
    x0 = Math.max(0, Math.floor(x0) - 2);
    y0 = Math.max(0, Math.floor(y0) - 2);
    x1 = Math.min(L.W, Math.ceil(x1) + 2);
    y1 = Math.min(L.H, Math.ceil(y1) + 2);
    const w = x1 - x0;
    const h = y1 - y0;
    if (w < 2 || h < 2) return;
    const img = document.createElement('canvas');
    img.width = Math.round(w * dpr);
    img.height = Math.round(h * dpr);
    const g = img.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, -x0 * dpr, -y0 * dpr);
    g.beginPath();
    tracePoly(g, poly);
    g.clip('nonzero');
    g.setTransform(1, 0, 0, 1, -x0 * dpr, -y0 * dpr);
    g.drawImage(paperCanvas, 0, 0);
    pieces.push({
      img,
      x: x0,
      y: y0,
      w,
      h,
      vx: (Math.random() - 0.5) * 60,
      vy: -20 - Math.random() * 40,
      rot: 0,
      vr: (Math.random() - 0.5) * 2.4,
      age: 0,
    });
    if (pieces.length > 24) pieces.shift();
  }

  // --- Cutting -----------------------------------------------------------------

  function commit(cut: Cut) {
    dropPiece(cut);
    steps.push([cut]);
    redo = [];
    afterCuts();
    const v = views[n()];
    if (cut.k === 'punch') sound.punch();
    else {
      const len = pathLength(cut.pts.map((p) => toScreen(v, p)), true);
      const count = cut.k === 'straight' ? Math.min(6, cut.pts.length) : Math.max(1, Math.min(8, Math.round(len / 90)));
      for (let i = 0; i < count; i++) sound.snip(i * 0.085, i === count - 1 ? 1 : 0.8);
    }
  }

  function afterCuts() {
    renderSheet();
    updateButtons();
    void saveWork();
  }

  function undo() {
    const s = steps.pop();
    if (!s) return;
    redo.push(s);
    afterCuts();
  }

  function redoStep() {
    const s = redo.pop();
    if (!s) return;
    steps.push(s);
    afterCuts();
  }

  function closeCorners() {
    if (corners.length < 3) return;
    commit({ k: 'straight', pts: corners });
    corners = [];
    overlayDirty = true;
  }

  // --- Phases ------------------------------------------------------------------

  function layers() {
    return folded().length;
  }

  function setCaption() {
    const paper = PAPERS[paperIndex];
    const text: Record<Phase, string> = {
      loading: '',
      flat: `A square of ${paper.name.toLowerCase()}. Fold it into a wedge and every cut goes through ${layers()} layers at once.`,
      folding: '',
      cutting:
        tool === 'free'
          ? 'Drag to cut a shape away. Start beyond an edge to take a notch out of the fold, or sweep across the top to trim it.'
          : tool === 'straight'
            ? 'Tap the corners of a shape, then tap the first corner again to cut along them.'
            : 'Tap the paper to punch a hole through every layer.',
      unfolding: '',
      done: shared
        ? `Someone cut this one and sent it to you. Every cut is there ${layers()} times, mirrored at each fold.`
        : `Every cut, ${layers()} times over, mirrored at each fold.`,
      hanging: '',
      viewing: 'Down off the glass for a closer look.',
      empty: "Taped up. There's more paper.",
    };
    caption.textContent = text[phase];
  }

  function updateButtons() {
    const undoBtn = root.querySelector<HTMLButtonElement>('[data-act="undo"]');
    const redoBtn = root.querySelector<HTMLButtonElement>('[data-act="redo"]');
    if (undoBtn) undoBtn.disabled = steps.length === 0;
    if (redoBtn) redoBtn.disabled = redo.length === 0;
    peek.hidden = !(peekOn && phase === 'cutting');
  }

  function setPhase(p: Phase) {
    phase = p;
    root.dataset.phase = p;
    if (p !== 'cutting') {
      free = null;
      corners = [];
      hover = null;
    }
    setCaption();
    updateButtons();
    requestAnimationFrame(updateDockHeight);
    paperDirty = overlayDirty = true;
    root.dataset.hover = '';
  }

  function run(a: Omit<Anim, 'start'>) {
    anim = { ...a, start: performance.now() };
  }

  function foldFrom(k: number) {
    if (k >= n()) {
      level = n();
      if (!creased) {
        creased = true;
        renderSheet();
      }
      setPhase('cutting');
      void saveWork();
      return;
    }
    const dur = 620 * short();
    sound.fold(dur / 1000);
    run({
      type: 'fold',
      k: k + 1,
      dur,
      done: () => {
        level = k + 1;
        sound.crease();
        setTimeout(() => foldFrom(k + 1), 110 * short());
      },
    });
  }

  function fold() {
    sound.wake();
    shared = false;
    heldView = null;
    setPhase('folding');
    foldFrom(level);
  }

  function unfoldFrom(k: number) {
    if (k <= 0) {
      level = 0;
      setPhase('done');
      void saveWork();
      return;
    }
    const dur = 700 * short();
    sound.fold(dur / 1000);
    run({
      type: 'unfold',
      k,
      dur,
      done: () => {
        level = k - 1;
        setTimeout(() => unfoldFrom(k - 1), 140 * short());
      },
    });
  }

  function unfold() {
    free = null;
    corners = [];
    setPhase('unfolding');
    unfoldFrom(level);
  }

  function slotView(i: number): View {
    const s = L.slots[i];
    return { s: s.size / 2, rot: -s.rot, tx: s.x, ty: s.y };
  }

  async function hang() {
    let slot = hungCodes.findIndex((c, i) => !c && i < L.slots.length);
    if (slot < 0) {
      // Window full: the flake that has been up longest comes down.
      slot = order.shift() ?? 0;
    }
    const code = await encode(design());
    const img = flakeImage(design(), L.slots[slot].size * dpr);
    cache.set(`${code}@${Math.round(L.slots[slot].size * dpr)}`, img);
    setPhase('hanging');
    run({
      type: 'move',
      k: 0,
      dur: 900 * short(),
      from: views[0],
      to: slotView(slot),
      arc: 50,
      done: () => {
        hungCodes[slot] = code;
        hungImages[slot] = img;
        order = order.filter((i) => i !== slot);
        order.push(slot);
        saveWindow();
        store(KEY_ORDER, JSON.stringify(order));
        redrawGlass();
        sound.tape();
        steps = [];
        redo = [];
        creased = false;
        level = 0;
        heldView = null;
        store(KEY_WORK, null);
        renderSheet();
        setPhase('empty');
      },
    });
  }

  function newSheet() {
    steps = [];
    redo = [];
    creased = false;
    level = 0;
    shared = false;
    heldView = null;
    viewing = null;
    redrawGlass();
    renderSheet();
    setPhase('flat');
    const to = views[0];
    run({
      type: 'move',
      k: 0,
      dur: 650 * short(),
      from: { ...to, rot: -10, ty: L.H + to.s * 1.6 },
      to,
      done: () => void saveWork(),
    });
  }

  async function viewHung(i: number) {
    const code = hungCodes[i];
    if (!code) return;
    try {
      const d = await decode(code);
      setSpec(Math.min(SPECS.length - 1, d.fold));
      paperIndex = Math.min(PAPERS.length - 1, d.paper);
      steps = d.steps;
      redo = [];
      creased = true;
      level = 0;
      viewing = i;
      renderSheet();
      redrawGlass();
      setPhase('viewing');
      run({ type: 'move', k: 0, dur: 700 * short(), from: slotView(i), to: views[0], arc: -30, done: () => {} });
    } catch {
      /* unreadable entry */
    }
  }

  function putBack() {
    if (viewing === null) return;
    const i = viewing;
    setPhase('hanging');
    run({
      type: 'move',
      k: 0,
      dur: 800 * short(),
      from: views[0],
      to: slotView(i),
      arc: 40,
      done: () => {
        viewing = null;
        redrawGlass();
        sound.tape();
        steps = [];
        creased = false;
        renderSheet();
        setPhase('empty');
      },
    });
  }

  function takeDown() {
    if (viewing === null) return;
    hungCodes[viewing] = null;
    hungImages[viewing] = null;
    order = order.filter((i) => i !== viewing);
    viewing = null;
    saveWindow();
    store(KEY_ORDER, JSON.stringify(order));
    redrawGlass();
    setPhase('done');
    void saveWork();
  }

  function flash(msg: string) {
    toast.textContent = msg;
    toast.classList.add('show');
    clearTimeout(flashTimer);
    flashTimer = window.setTimeout(() => toast.classList.remove('show'), 2200);
  }
  let flashTimer = 0;

  async function share() {
    const code = await encode(design());
    const url = `${location.origin}${location.pathname}#s=${code}`;
    try {
      await navigator.clipboard.writeText(url);
      flash('Link copied');
    } catch {
      history.replaceState(null, '', `#s=${code}`);
      flash('The link is in the address bar');
    }
  }

  function save() {
    const size = 1600;
    const img = flakeImage(design(), size * 0.86);
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d')!;
    const bg = g.createRadialGradient(size / 2, size * 0.45, 0, size / 2, size / 2, size * 0.75);
    bg.addColorStop(0, '#1d2c4c');
    bg.addColorStop(1, '#0a1224');
    g.fillStyle = bg;
    g.fillRect(0, 0, size, size);
    g.shadowColor = 'rgba(0,0,0,0.5)';
    g.shadowBlur = 30;
    g.shadowOffsetY = 12;
    const o = (size - img.width) / 2;
    g.drawImage(img, o, o);
    c.toBlob((blob) => {
      if (!blob) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'paper-snowflake.png';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    }, 'image/png');
  }

  function drawPeek() {
    if (!peekOn) return;
    const size = Math.round(peekCanvas.clientWidth * dpr) || 148;
    peekCanvas.width = peekCanvas.height = size;
    const g = peekCanvas.getContext('2d')!;
    g.clearRect(0, 0, size, size);
    g.drawImage(sheet.front, 0, 0, size, size);
  }

  // --- Input -------------------------------------------------------------------

  const local = (e: PointerEvent | MouseEvent): [number, number] => {
    const r = root.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };

  function slotAt(x: number, y: number): number {
    if (!(phase === 'empty' || (phase === 'flat' && steps.length === 0 && !anim))) return -1;
    for (let i = 0; i < L.slots.length; i++) {
      const s = L.slots[i];
      if (hungCodes[i] && Math.hypot(x - s.x, y - s.y) < s.size * 0.46) return i;
    }
    return -1;
  }

  paperCanvas.addEventListener('pointerdown', (e) => {
    sound.wake();
    if (e.button !== 0) return;
    const [x, y] = local(e);
    const hit = slotAt(x, y);
    if (hit >= 0) {
      void viewHung(hit);
      return;
    }
    if (phase !== 'cutting' || anim) return;
    const w = toWorld(views[n()], x, y);
    if (tool === 'free') {
      free = { id: e.pointerId, pts: [w] };
      try {
        paperCanvas.setPointerCapture(e.pointerId);
      } catch {
        /* synthetic pointer */
      }
    } else if (tool === 'straight') {
      const v = views[n()];
      if (corners.length > 2) {
        const f = toScreen(v, corners[0]);
        if (Math.hypot(f[0] - x, f[1] - y) < 16) {
          closeCorners();
          return;
        }
      }
      const last = corners[corners.length - 1];
      if (last) {
        const l = toScreen(v, last);
        if (Math.hypot(l[0] - x, l[1] - y) < 4) return;
      }
      corners.push(w);
      sound.snip(0, 0.35);
    } else {
      commit({ k: 'punch', c: w, r: PUNCH_SIZES[punchSize] });
    }
    overlayDirty = true;
  });

  paperCanvas.addEventListener('pointermove', (e) => {
    const [x, y] = local(e);
    root.dataset.hover = slotAt(x, y) >= 0 ? 'flake' : '';
    if (phase !== 'cutting') return;
    const v = views[n()];
    hover = toWorld(v, x, y);
    if (free && e.pointerId === free.id) {
      const list = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
      const evs = list.length ? list : [e];
      for (const ev of evs) {
        const [cx, cy] = local(ev);
        const last = toScreen(v, free.pts[free.pts.length - 1]);
        if (Math.hypot(cx - last[0], cy - last[1]) >= 2.5) free.pts.push(toWorld(v, cx, cy));
      }
    }
    overlayDirty = true;
  });

  const endFree = (e: PointerEvent, cancel: boolean) => {
    if (!free || e.pointerId !== free.id) return;
    const pts = free.pts;
    free = null;
    overlayDirty = true;
    if (cancel) return;
    const v = views[n()];
    const len = pathLength(pts.map((p) => toScreen(v, p)));
    if (pts.length < 3 || len < 14) return;
    const simple = simplify(pts, 0.7 / v.s);
    if (simple.length < 3) return;
    commit({ k: 'free', pts: smooth(simple, 2) });
  };
  paperCanvas.addEventListener('pointerup', (e) => endFree(e, false));
  paperCanvas.addEventListener('pointercancel', (e) => endFree(e, true));
  paperCanvas.addEventListener('pointerleave', () => {
    hover = null;
    overlayDirty = true;
  });
  paperCanvas.addEventListener('dblclick', () => {
    if (phase === 'cutting' && tool === 'straight') closeCorners();
  });

  window.addEventListener('keydown', (e) => {
    sound.wake();
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') && (t as HTMLInputElement).type === 'text') return;
    if (phase !== 'cutting') return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) redoStep();
      else undo();
    } else if (mod && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      redoStep();
    } else if (tool === 'straight') {
      if (e.key === 'Enter') closeCorners();
      else if (e.key === 'Escape') corners = [];
      else if (e.key === 'Backspace') corners.pop();
      overlayDirty = true;
    }
  });

  root.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.name === 'psf-paper') {
      paperIndex = Number(t.value);
      renderSheet();
      setCaption();
      void saveWork();
    } else if (t.name === 'psf-fold') {
      setSpec(Number(t.value));
      renderSheet();
      setCaption();
      paperDirty = true;
      void saveWork();
    } else if (t.name === 'psf-tool') {
      tool = t.value as Tool;
      root.dataset.tool = tool;
      corners = [];
      free = null;
      setCaption();
      overlayDirty = true;
      requestAnimationFrame(updateDockHeight);
    } else if (t.name === 'psf-size') {
      punchSize = Number(t.value);
      overlayDirty = true;
    }
  });

  root.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-act]');
    if (!btn || anim) return;
    sound.wake();
    switch (btn.dataset.act) {
      case 'fold':
        fold();
        break;
      case 'undo':
        undo();
        break;
      case 'redo':
        redoStep();
        break;
      case 'suggest':
        steps.push(suggest(spec, Math.floor(Math.random() * 1e9)));
        redo = [];
        afterCuts();
        for (let i = 0; i < 5; i++) sound.snip(i * 0.08, 0.7);
        break;
      case 'peek':
        peekOn = !peekOn;
        btn.setAttribute('aria-pressed', String(peekOn));
        updateButtons();
        drawPeek();
        break;
      case 'unfold':
        unfold();
        break;
      case 'hang':
        void hang();
        break;
      case 'refold':
        fold();
        break;
      case 'share':
        void share();
        break;
      case 'save':
        save();
        break;
      case 'new':
        newSheet();
        break;
      case 'putback':
        putBack();
        break;
      case 'takedown':
        takeDown();
        break;
    }
  });

  muteBtn.addEventListener('click', () => {
    sound.wake();
    const on = sound.muted;
    sound.setMuted(!on);
    muteBtn.setAttribute('aria-pressed', String(on));
    muteBtn.textContent = on ? 'Sound on' : 'Sound off';
    store(KEY_MUTE, on ? '0' : '1');
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) sound.suspend();
  });

  // --- Loop --------------------------------------------------------------------

  let last = performance.now();
  function frame(now: number) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!reduced.matches) outside.frame(dt, now / 1000, false);
    if (anim) {
      paperDirty = true;
      overlayDirty = true;
      if (now - anim.start >= anim.dur) {
        const a = anim;
        drawPaper(a.start + a.dur);
        anim = null;
        a.done();
      }
    }
    if (paperDirty) {
      paperDirty = false;
      drawPaper(now);
    }
    if (pieces.length) {
      for (const p of pieces) {
        p.vy += 900 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.vr * dt;
        p.age += dt * (reduced.matches ? 3 : 1);
      }
      for (let i = pieces.length - 1; i >= 0; i--) if (pieces[i].age > 1.6 || pieces[i].y > L.H + 40) pieces.splice(i, 1);
      overlayDirty = true;
    }
    if (overlayDirty) {
      overlayDirty = false;
      drawOverlay();
    }
    requestAnimationFrame(frame);
  }

  // --- Start -------------------------------------------------------------------

  const KEY_ORDER = 'paper-snowflakes:order';
  let order: number[] = [];

  async function boot() {
    if (load(KEY_MUTE) === '1') {
      sound.setMuted(true);
      muteBtn.setAttribute('aria-pressed', 'false');
      muteBtn.textContent = 'Sound off';
    }
    try {
      order = JSON.parse(load(KEY_ORDER) ?? '[]') as number[];
    } catch {
      order = [];
    }
    const saved = load(KEY_WINDOW);
    if (saved === null) {
      // A first visit finds a few already up.
      const seeds: [number, number, number][] = [
        [0, 0, 41],
        [0, 1, 7],
        [2, 0, 1225],
      ];
      hungCodes = await Promise.all(
        seeds.map(([fold, paper, seed]) => encode({ fold, paper, steps: [suggest(SPECS[fold], seed)] })),
      );
      order = [0, 1, 2];
      saveWindow();
      store(KEY_ORDER, JSON.stringify(order));
    } else {
      try {
        hungCodes = (JSON.parse(saved) as (string | null)[]).slice(0, 6);
      } catch {
        hungCodes = [];
      }
    }

    let start: Phase = 'flat';
    const hash = location.hash.match(/[#&]s=([A-Za-z0-9_-]+)/);
    let loaded: Design | null = null;
    if (hash) {
      try {
        loaded = await decode(hash[1]);
        shared = true;
        start = 'done';
      } catch {
        loaded = null;
      }
      history.replaceState(null, '', location.pathname + location.search);
    }
    if (!loaded) {
      try {
        const work = JSON.parse(load(KEY_WORK) ?? 'null') as { code: string; phase: Phase } | null;
        if (work) {
          loaded = await decode(work.code);
          start = work.phase === 'cutting' ? 'cutting' : work.phase === 'done' ? 'done' : 'flat';
        }
      } catch {
        loaded = null;
      }
    }
    if (loaded) {
      setSpec(Math.min(SPECS.length - 1, loaded.fold));
      paperIndex = Math.min(PAPERS.length - 1, loaded.paper);
      steps = loaded.steps;
      creased = start !== 'flat' || steps.length > 0;
      if (start === 'flat' && steps.length) start = 'done';
    }
    level = start === 'cutting' ? n() : 0;
    const paperInput = root.querySelector<HTMLInputElement>(`input[name="psf-paper"][value="${paperIndex}"]`);
    const foldInput = root.querySelector<HTMLInputElement>(`input[name="psf-fold"][value="${specIndex}"]`);
    if (paperInput) paperInput.checked = true;
    if (foldInput) foldInput.checked = true;

    relayout();
    renderSheet();
    setPhase(start);
    new ResizeObserver(() => relayout()).observe(root);
    reduced.addEventListener('change', () => relayout());
    requestAnimationFrame(frame);

    if (!new URLSearchParams(location.search).has('debug')) return;
    (window as unknown as { __psf?: unknown }).__psf = {
      state: () => ({ phase, steps: steps.length, level, spec: spec.id, paper: PAPERS[paperIndex].id }),
      commit,
      suggest: (seed: number) => {
        steps.push(suggest(spec, seed));
        afterCuts();
      },
      views: () => views,
      layout: () => L,
      design,
      encode,
      RAD,
    };
  }

  void boot();
}
