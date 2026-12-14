// /conchology/: the bench. Builds the shell's form, runs the lip's pigment
// cells one growth line at a time, and draws both: the shell in WebGL and
// the lip's record unrolled on a strip of paper.

import { Lip, rng, type PatternParams } from './_pattern';
import { buildShell, type ShellMesh, type ShellParams } from './_shell';
import { Renderer, PATTERN_W } from './_render';
import { FORMS, PATTERNS, PALETTES, binomial, lookFor, type Form, type PatternKind, type Palette } from './_species';

interface Specimen {
  form: string;
  shell: ShellParams;
  pattern: string;
  p: PatternParams;
  palette: string;
  wash: number;
  seed: number;
}

interface Kept extends Specimen {
  name: string;
  thumb: string;
}

const STORE = 'conchology-drawer';
const MAX_KEPT = 8;

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const inv = (a: number, b: number, v: number) => (b === a ? 0 : Math.min(1, Math.max(0, (v - a) / (b - a))));

// Coiling dials: slider position (0 to 1) to parameter and back.
const SHELL_DIALS: Record<string, { to: (x: number) => number; from: (v: number) => number; show: (v: number) => string }> = {
  W: {
    to: (x) => Math.exp(lerp(Math.log(1.12), Math.log(30), x)),
    from: (v) => inv(Math.log(1.12), Math.log(30), Math.log(v)),
    show: (v) => `×${v < 10 ? v.toFixed(2) : v.toFixed(1)}`,
  },
  T: { to: (x) => lerp(0, 5, x), from: (v) => inv(0, 5, v), show: (v) => v.toFixed(2) },
  D: { to: (x) => lerp(0, 0.6, x), from: (v) => inv(0, 0.6, v), show: (v) => v.toFixed(2) },
  elong: {
    to: (x) => Math.exp(lerp(Math.log(0.6), Math.log(12), x)),
    from: (v) => inv(Math.log(0.6), Math.log(12), Math.log(v)),
    show: (v) => v.toFixed(v < 10 ? 2 : 1),
  },
  whorls: { to: (x) => lerp(1.5, 14, x), from: (v) => inv(1.5, 14, v), show: (v) => v.toFixed(1) },
  ribs: { to: (x) => Math.round(lerp(0, 12, x)), from: (v) => inv(0, 12, v), show: (v) => (v ? String(v) : 'none') },
};

export function start(root: HTMLElement): void {
  const $ = <T extends Element>(sel: string) => root.querySelector<T>(sel)!;
  const $$ = <T extends Element>(sel: string) => Array.from(root.querySelectorAll<T>(sel));
  const canvas = $<HTMLCanvasElement>('[data-view]');
  const strip = $<HTMLCanvasElement>('[data-strip]');
  const sctx = strip.getContext('2d')!;
  const nameEl = $<HTMLElement>('[data-name]');
  const dataEl = $<HTMLElement>('[data-data]');
  const barEl = $<HTMLElement>('[data-bar]');
  const mmEl = $<HTMLElement>('[data-mm]');
  const hintEl = $<HTMLElement>('[data-hint]');
  const howEl = $<HTMLElement>('[data-how]');
  const keptEl = $<HTMLOListElement>('[data-kept]');
  const emptyEl = $<HTMLElement>('[data-empty]');

  let renderer: Renderer;
  try {
    renderer = new Renderer(canvas);
  } catch (err) {
    $<HTMLElement>('[data-nogl]').hidden = false;
    root.dataset.state = 'nogl';
    console.error(err);
    return;
  }

  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // The specimen on the bench.
  let form: Form = FORMS[0];
  let kind: PatternKind = PATTERNS.find((p) => p.id === form.pattern)!;
  let palette: Palette = PALETTES.find((p) => p.id === form.palette)!;
  let shell: ShellParams = { ...form.shell };
  let pat: PatternParams = { ...kind.p };
  let wash = 0.55;
  let seed = 1 + Math.floor(Math.random() * 1e6);

  let mesh: ShellMesh = buildShell(shell, 160, PATTERN_W);
  let lip: Lip = new Lip(PATTERN_W, pat, seed);
  let rg = new Uint8Array(mesh.patternRows * PATTERN_W * 2);
  let laid = 0;
  let grown = 0;
  let growing = false;
  let growStart = 0;
  let growFrom = 0;
  let duration = 16;
  const line = new Float32Array(PATTERN_W);
  const fill = new Float32Array(PATTERN_W);

  const view = { yaw: 0.6, pitch: 0.3, zoom: 1 };
  let spinUntil = 0;
  let dirty = true;

  // The record: every row the lip has laid, coloured, in an offscreen canvas.
  let record = document.createElement('canvas');
  let rctx = record.getContext('2d')!;
  let recordImg: ImageData;

  function resetRecord() {
    record = document.createElement('canvas');
    record.width = PATTERN_W;
    record.height = mesh.patternRows;
    rctx = record.getContext('2d')!;
    recordImg = rctx.createImageData(PATTERN_W, mesh.patternRows);
  }

  const toRgb = (h: string) => {
    const n = parseInt(h.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };

  function paintRecord(from: number, to: number) {
    const g = toRgb(palette.ground);
    const f = toRgb(palette.fill);
    const l = toRgb(palette.line);
    const d = recordImg.data;
    for (let r = from; r < to; r++) {
      for (let i = 0; i < PATTERN_W; i++) {
        const o = (r * PATTERN_W + i) * 2;
        const lv = rg[o] / 255;
        const fv = (rg[o + 1] / 255) * wash;
        const q = (r * PATTERN_W + i) * 4;
        for (let c = 0; c < 3; c++) {
          const base = g[c] + (f[c] - g[c]) * fv;
          d[q + c] = base + (l[c] - base) * lv;
        }
        d[q + 3] = 255;
      }
    }
    if (to > from) rctx.putImageData(recordImg, 0, 0, 0, from, PATTERN_W, to - from);
  }

  function drawStrip() {
    const w = strip.width;
    const h = strip.height;
    sctx.fillStyle = '#e6dcc7';
    sctx.fillRect(0, 0, w, h);
    if (laid <= 0) return;
    sctx.imageSmoothingEnabled = true;
    if (growing && laid > h) {
      // While growing: the newest rows, one pixel each, the lip at the bottom.
      sctx.drawImage(record, 0, laid - h, PATTERN_W, h, 0, 0, w, h);
    } else if (growing) {
      sctx.drawImage(record, 0, 0, PATTERN_W, laid, 0, h - laid, w, laid);
    } else {
      // Grown: the whole life, squeezed to fit.
      sctx.drawImage(record, 0, 0, PATTERN_W, laid, 0, 0, w, h);
    }
    // The lip.
    sctx.fillStyle = 'rgba(140, 59, 31, 0.9)';
    sctx.fillRect(0, h - 2, w, 2);
  }

  /** Lay pattern rows up to `target`. */
  function layTo(target: number) {
    target = Math.min(mesh.patternRows, target);
    if (target <= laid) return;
    const from = laid;
    for (let r = laid; r < target; r++) {
      lip.grow(line, fill);
      const o = r * PATTERN_W * 2;
      for (let i = 0; i < PATTERN_W; i++) {
        rg[o + i * 2] = Math.round(line[i] * 255);
        rg[o + i * 2 + 1] = Math.round(fill[i] * 255);
      }
    }
    laid = target;
    renderer.putPattern(from, target - from, rg.subarray(from * PATTERN_W * 2, target * PATTERN_W * 2));
    paintRecord(from, target);
  }

  function rebuild(keepGrowth: boolean) {
    mesh = buildShell(shell, 160, PATTERN_W);
    renderer.setMesh(mesh);
    restartPattern();
    if (!keepGrowth) grown = 1;
    layTo(Math.ceil(grown * mesh.patternRows));
    dirty = true;
  }

  function restartPattern() {
    lip = new Lip(PATTERN_W, pat, seed);
    rg = new Uint8Array(mesh.patternRows * PATTERN_W * 2);
    laid = 0;
    resetRecord();
  }

  function grow() {
    growing = true;
    grown = 0;
    growFrom = 0;
    growStart = performance.now();
    duration = Math.min(24, 13 + shell.whorls * 0.8);
    rebuild(true);
    root.dataset.state = 'growing';
  }

  function finish() {
    growing = false;
    grown = 1;
    layTo(mesh.patternRows);
    root.dataset.state = 'grown';
    dirty = true;
    describe();
  }

  // Controls.
  const shellInputs = $$<HTMLInputElement>('[data-dial]');
  const pigInputs = $$<HTMLInputElement>('[data-pdial]');

  function syncControls() {
    for (const b of $$<HTMLButtonElement>('[data-form]')) b.setAttribute('aria-pressed', String(b.dataset.form === form.id));
    for (const b of $$<HTMLButtonElement>('[data-pattern]'))
      b.setAttribute('aria-pressed', String(b.dataset.pattern === kind.id));
    for (const b of $$<HTMLButtonElement>('[data-palette]'))
      b.setAttribute('aria-pressed', String(b.dataset.palette === palette.id));
    for (const input of shellInputs) {
      const id = input.dataset.dial as keyof ShellParams;
      const d = SHELL_DIALS[id];
      input.value = String(Math.round(d.from(shell[id]) * 1000));
      root.querySelector(`[data-out="${id}"]`)!.textContent = d.show(shell[id]);
    }
    for (const input of pigInputs) {
      const id = input.dataset.pdial!;
      input.value = String(Math.round(pigmentDial(id) * 1000));
      input.disabled = kind.id === 'plain' && id !== 'wash';
    }
    showPigmentDials();
    howEl.textContent = kind.how;
  }

  function pigmentDial(id: string): number {
    if (id === 'spread') {
      const [k, a, b] = kind.dials.spread;
      return inv(a, b, pat[k]);
    }
    if (id === 'recovery') {
      const [k, a, b] = kind.dials.recovery;
      // Faster recovery to the right: inhibitor decay and substrate production both speed it.
      return inv(a, b, pat[k]);
    }
    if (id === 'noise') return inv(0, 0.35, pat.noise);
    return wash;
  }

  function showPigmentDials() {
    for (const input of pigInputs) {
      const id = input.dataset.pdial!;
      const out = root.querySelector(`[data-pout="${id}"]`)!;
      out.textContent = kind.id === 'plain' && id !== 'wash' ? '–' : `${Math.round(Number(input.value) / 10)}`;
    }
  }

  function setForm(f: Form, withPattern: boolean) {
    form = f;
    shell = { ...f.shell };
    if (withPattern) {
      kind = PATTERNS.find((p) => p.id === f.pattern)!;
      pat = { ...kind.p };
      palette = PALETTES.find((p) => p.id === f.palette)!;
    }
  }

  for (const b of $$<HTMLButtonElement>('[data-form]')) {
    b.addEventListener('click', () => {
      setForm(FORMS.find((f) => f.id === b.dataset.form)!, true);
      syncControls();
      grow();
    });
  }
  for (const b of $$<HTMLButtonElement>('[data-pattern]')) {
    b.addEventListener('click', () => {
      kind = PATTERNS.find((p) => p.id === b.dataset.pattern)!;
      pat = { ...kind.p };
      syncControls();
      grow();
    });
  }
  for (const b of $$<HTMLButtonElement>('[data-palette]')) {
    b.addEventListener('click', () => {
      palette = PALETTES.find((p) => p.id === b.dataset.palette)!;
      syncControls();
      paintRecord(0, laid);
      dirty = true;
    });
  }

  let pendingShell = false;
  let pendingPattern = false;
  for (const input of shellInputs) {
    input.addEventListener('input', () => {
      const id = input.dataset.dial as keyof ShellParams;
      const d = SHELL_DIALS[id];
      (shell[id] as number) = d.to(Number(input.value) / 1000);
      if (id === 'ribs' && shell.ribs > 0 && shell.ribHeight === 0) shell.ribHeight = 0.4;
      root.querySelector(`[data-out="${id}"]`)!.textContent = d.show(shell[id]);
      pendingShell = true;
    });
  }
  for (const input of pigInputs) {
    input.addEventListener('input', () => {
      const id = input.dataset.pdial!;
      const x = Number(input.value) / 1000;
      if (id === 'spread') {
        const [k, a, b] = kind.dials.spread;
        pat[k] = lerp(a, b, x);
      } else if (id === 'recovery') {
        const [k, a, b] = kind.dials.recovery;
        pat[k] = lerp(a, b, x);
      } else if (id === 'noise') pat.noise = lerp(0, 0.35, x);
      else {
        wash = x;
        paintRecord(0, laid);
        dirty = true;
        showPigmentDials();
        return;
      }
      showPigmentDials();
      pendingPattern = true;
    });
  }

  $<HTMLButtonElement>('[data-grow]').addEventListener('click', () => grow());
  $<HTMLButtonElement>('[data-surprise]').addEventListener('click', () => {
    const r = rng(Date.now() & 0xffffff);
    setForm(FORMS[Math.floor(r() * FORMS.length)], false);
    const kinds = PATTERNS.filter((p) => p.id !== 'plain');
    kind = kinds[Math.floor(r() * kinds.length)];
    pat = { ...kind.p };
    palette = PALETTES[Math.floor(r() * PALETTES.length)];
    // Nudge the form and the pigment off their defaults.
    shell.W = Math.max(1.15, shell.W * Math.exp((r() - 0.5) * 0.5));
    shell.T = Math.max(0, shell.T * (0.75 + r() * 0.5));
    shell.elong = Math.max(0.7, shell.elong * (0.85 + r() * 0.3));
    const [sk, sa, sb] = kind.dials.spread;
    pat[sk] = lerp(sa, sb, 0.15 + r() * 0.7);
    const [rk, ra, rb] = kind.dials.recovery;
    pat[rk] = lerp(ra, rb, 0.15 + r() * 0.7);
    pat.noise = lerp(0.05, 0.3, r());
    wash = lerp(0.25, 0.9, r());
    seed = 1 + Math.floor(r() * 1e6);
    syncControls();
    grow();
  });

  // The drawer.
  function readKept(): Kept[] {
    try {
      const v = JSON.parse(localStorage.getItem(STORE) ?? '[]');
      return Array.isArray(v) ? (v as Kept[]) : [];
    } catch {
      return [];
    }
  }

  function showKept() {
    const list = readKept();
    keptEl.replaceChildren(
      ...list.map((k, i) => {
        const li = document.createElement('li');
        const b = document.createElement('button');
        b.type = 'button';
        b.title = `Grow ${k.name} again`;
        const img = document.createElement('img');
        img.src = k.thumb;
        img.alt = '';
        const span = document.createElement('span');
        span.textContent = k.name;
        b.append(img, span);
        b.addEventListener('click', () => load(list[i]));
        li.append(b);
        return li;
      }),
    );
    emptyEl.hidden = list.length > 0;
  }

  function load(k: Specimen) {
    form = FORMS.find((f) => f.id === k.form) ?? FORMS[0];
    shell = { ...form.shell, ...k.shell };
    kind = PATTERNS.find((p) => p.id === k.pattern) ?? PATTERNS[0];
    pat = { ...kind.p, ...k.p };
    palette = PALETTES.find((p) => p.id === k.palette) ?? PALETTES[0];
    wash = k.wash;
    seed = k.seed;
    syncControls();
    grow();
  }

  $<HTMLButtonElement>('[data-keep]').addEventListener('click', () => {
    if (growing) finish();
    frame(performance.now(), true);
    // Crop the middle of the frame for the drawer.
    const t = document.createElement('canvas');
    t.width = t.height = 160;
    const tc = t.getContext('2d')!;
    const s = Math.min(canvas.width, canvas.height) * 0.8;
    tc.drawImage(canvas, (canvas.width - s) / 2, (canvas.height - s) / 2, s, s, 0, 0, 160, 160);
    const k: Kept = {
      form: form.id,
      shell: { ...shell },
      pattern: kind.id,
      p: { ...pat },
      palette: palette.id,
      wash,
      seed,
      name: binomial(form, kind, seed),
      thumb: t.toDataURL('image/jpeg', 0.82),
    };
    const list = [k, ...readKept()].slice(0, MAX_KEPT);
    try {
      localStorage.setItem(STORE, JSON.stringify(list));
    } catch {
      // Storage full or off: the drawer just does not keep it.
    }
    showKept();
  });

  // Turning the specimen.
  let drag: { id: number; x: number; y: number; yaw: number; pitch: number } | null = null;
  canvas.addEventListener('pointerdown', (e) => {
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, yaw: view.yaw, pitch: view.pitch };
    canvas.setPointerCapture(e.pointerId);
    hintEl.classList.add('gone');
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    view.yaw = drag.yaw + (e.clientX - drag.x) * 0.008;
    view.pitch = Math.min(1.25, Math.max(0.02, drag.pitch + (e.clientY - drag.y) * 0.005));
    spinUntil = performance.now() + 5000;
    dirty = true;
  });
  const end = (e: PointerEvent) => {
    if (drag && e.pointerId === drag.id) drag = null;
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      view.zoom = Math.min(4, Math.max(0.5, view.zoom * Math.exp(-e.deltaY * 0.001)));
      dirty = true;
    },
    { passive: false },
  );

  // Sizing.
  let cssW = 1;
  let cssH = 1;
  let dpr = 1;
  const resize = () => {
    const r = canvas.getBoundingClientRect();
    dpr = Math.min(2, window.devicePixelRatio || 1);
    cssW = Math.max(1, r.width);
    cssH = Math.max(1, r.height);
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    dirty = true;
  };
  new ResizeObserver(resize).observe(canvas);
  resize();

  function niceScale(mmPerPx: number): [number, string] {
    const steps = [0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200];
    let best = steps[0];
    for (const s of steps) if (s / mmPerPx <= 150) best = s;
    const label = best >= 10 ? `${best / 10} cm` : `${best} mm`;
    return [best / mmPerPx, label];
  }

  function currentLength(): number {
    const row = Math.max(1, Math.min(mesh.rows, Math.ceil(grown * mesh.rows)));
    const b = mesh.bounds.subarray(row * 6, row * 6 + 6);
    return Math.max(b[3] - b[0], b[4] - b[1], b[5] - b[2]);
  }

  function describe() {
    nameEl.textContent = binomial(form, kind, seed);
    const len = currentLength();
    const size = len >= 10 ? `${Math.round(len)} mm` : `${len.toFixed(len < 1 ? 2 : 1)} mm`;
    if (growing) {
      const w = Math.min(shell.whorls, Math.floor(grown * shell.whorls) + 1);
      dataEl.textContent = `Growing: whorl ${w} of ${Math.ceil(shell.whorls)}, ${size} long`;
    } else {
      const whorls = Number.isInteger(shell.whorls) ? shell.whorls : shell.whorls.toFixed(1);
      dataEl.textContent = `${size} · ${whorls} whorls · ${kind.name.toLowerCase()}`;
    }
  }

  let last = performance.now();
  function frame(now: number, force = false) {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (pendingShell) {
      pendingShell = false;
      growing = false;
      rebuild(false);
      root.dataset.state = 'grown';
      describe();
    }
    if (pendingPattern) {
      pendingPattern = false;
      growing = false;
      grown = 1;
      restartPattern();
      layTo(mesh.patternRows);
      root.dataset.state = 'grown';
      dirty = true;
      describe();
    }
    if (growing) {
      const t = (now - growStart) / 1000 / duration;
      // Ease in: the first speck appears quickly, the adult takes its time.
      grown = Math.min(1, growFrom + (1 - growFrom) * (1 - Math.pow(1 - Math.min(1, t), 1.6)));
      layTo(Math.ceil(grown * mesh.patternRows));
      if (t >= 1) finish();
      dirty = true;
      describe();
    }
    if (!reduce && !drag && now > spinUntil) {
      view.yaw += dt * 0.16;
      dirty = true;
    }
    if (dirty || force) {
      dirty = false;
      renderer.draw(grown, laid, lookFor(form, palette, wash), view, shell.whorls, cssW, cssH, dpr);
      drawStrip();
      const [px, label] = niceScale(renderer.mmPerPx);
      barEl.style.width = `${px.toFixed(1)}px`;
      mmEl.textContent = label;
    }
  }

  function loop(now: number) {
    frame(now);
    requestAnimationFrame(loop);
  }

  syncControls();
  showKept();
  grow();
  requestAnimationFrame(loop);

  // A handle for checks: finish growth, or set it to a fraction.
  (window as unknown as { __conch: unknown }).__conch = {
    finish,
    grownTo(x: number) {
      growing = false;
      grown = x;
      layTo(Math.ceil(x * mesh.patternRows));
      dirty = true;
      describe();
    },
    view,
    state: () => ({ form: form.id, kind: kind.id, palette: palette.id, grown, laid, rows: mesh.patternRows, seed }),
  };
}
