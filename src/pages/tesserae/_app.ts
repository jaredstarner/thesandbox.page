// Tesserae: the page. Loads a picture, hands it to the layout worker, times the laying, carries the
// lamp, and keeps the bench's controls and tray in step.

import { labToCss, labToLinear } from './_colour';
import { FlatRenderer } from './_flat';
import { GLRenderer } from './_gl';
import { GLASS, GOLD, PHASE_BORDER, PHASE_COURSES, PHASE_FILL, PHASE_OUTLINE, PHASE_ROWS, STONE } from './_lay';
import type { Laid, Style, Swatch } from './_lay';
import { PICTURES, artworkUrl, drawnPicture, imageUrl, loadImage, type Picture } from './_pictures';
import type { DrawState, Look, Renderer } from './_view';

const TILE = { large: 22, medium: 15, small: 10 } as const;
type Size = keyof typeof TILE;
/** Border tessera, in picture pixels; the picture is fitted to a whole number of them. */
const CELL = 9;
/** Longest side of the picture as laid, in border cells (before fitting the meander's repeat). */
const LONG_CELLS = 105;
const MATERIAL_NAMES = ['stone', 'glass', 'gold'];

const root = document.querySelector<HTMLElement>('[data-tess]');
if (root) start(root);

function start(root: HTMLElement) {
  const $ = <T extends Element>(sel: string) => root.querySelector<T>(sel)!;
  const canvas = $<HTMLCanvasElement>('[data-canvas]');
  const stageEl = $<HTMLElement>('[data-stage]');
  const thumbs = $<HTMLElement>('[data-thumbs]');
  const fileInput = $<HTMLInputElement>('[data-file]');
  const ownLabel = fileInput.closest('label')!;
  const tray = $<HTMLElement>('[data-tray]');
  const status = $<HTMLElement>('[data-status]');
  const caption = $<HTMLElement>('[data-caption]');
  const finishBtn = $<HTMLButtonElement>('[data-finish]');
  const againBtn = $<HTMLButtonElement>('[data-again]');
  const saveBtn = $<HTMLButtonElement>('[data-save]');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const stacked = matchMedia('(max-width: 820px)');
  const debug = new URLSearchParams(location.search).has('debug');

  let renderer: Renderer;
  try {
    renderer = new GLRenderer(canvas);
  } catch {
    renderer = new FlatRenderer(canvas);
  }
  root.dataset.renderer = renderer.kind;

  const worker = new Worker(new URL('./_worker.ts', import.meta.url), { type: 'module' });
  let job = 0;

  // What is on the bench.
  interface Source {
    kind: 'preset' | 'own' | 'drawn';
    picture?: Picture;
    image: CanvasImageSource;
    w: number;
    h: number;
    name?: string;
  }
  let source: Source | null = null;
  let size: Size = stageEl.clientWidth < 520 ? 'large' : 'medium';
  let style: Style = 'wall';
  let seed = 1;
  let laid: Laid | null = null;
  let palette: Swatch[] = [];
  let born = new Float32Array(0);
  let phaseStart: number[] = [];
  let layEnd = 0;
  let startedAt = 0;
  let timeOffset = 0;
  let busy = false;

  // The view: panel pixels to CSS pixels, with zoom and pan.
  let cssW = 1;
  let cssH = 1;
  let fit = { scale: 1, tx: 0, ty: 0 };
  let zoom = 1;
  let panX = 0;
  let panY = 0;
  const lamp: [number, number, number] = [0, 0, 300];
  const lampTarget = [0, 0];
  let lastPointer = -1e9;

  const radios = (name: string) => [...root.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`)];
  const sizeRadios = radios('tess-size');
  const styleRadios = radios('tess-style');
  const syncRadios = () => {
    for (const r of sizeRadios) r.checked = r.value === size;
    for (const r of styleRadios) r.checked = r.value === style;
  };
  syncRadios();

  // Thumbnails of the museum's pictures.
  const thumbButtons = PICTURES.map((p) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('aria-pressed', 'false');
    b.setAttribute('aria-label', `${p.artist}, ${p.title}`);
    b.title = `${p.artist}, ${p.title}, ${p.date}`;
    // A word for the picture shows if the museum's thumbnail can't be fetched.
    const alt = document.createElement('span');
    alt.className = 'alt';
    alt.textContent = p.short;
    b.append(alt);
    const img = document.createElement('img');
    img.alt = '';
    img.loading = 'lazy';
    img.crossOrigin = 'anonymous';
    img.src = imageUrl(p, 200);
    img.onerror = () => img.remove();
    b.append(img);
    b.addEventListener('click', () => choosePreset(p));
    thumbs.append(b);
    return b;
  });

  const markChoice = (kind: Source['kind'], picture?: Picture) => {
    thumbButtons.forEach((b, i) =>
      b.setAttribute('aria-pressed', String(kind === 'preset' && PICTURES[i] === picture)),
    );
    ownLabel.setAttribute('aria-pressed', String(kind === 'own'));
  };

  const setStatus = (text: string) => {
    if (status.textContent !== text) status.textContent = text;
  };

  const esc = (s: string) =>
    s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

  const setCaption = () => {
    if (!source) {
      caption.textContent = '';
      return;
    }
    if (source.kind === 'preset' && source.picture) {
      const p = source.picture;
      caption.innerHTML = `After <a href="${artworkUrl(p)}" target="_blank" rel="noopener">${esc(p.artist)}, <i>${esc(p.title)}</i>, ${esc(p.date)}</a>`;
    } else if (source.kind === 'own') {
      caption.innerHTML = source.name ? `After <i>${esc(source.name)}</i>` : 'After your picture';
    } else {
      caption.textContent = 'After a drawing of a boat under a low sun';
    }
  };

  // Loading pictures.
  async function choosePreset(p: Picture) {
    markChoice('preset', p);
    style = p.style;
    syncRadios();
    setStatus('Fetching the picture');
    lockControls(true);
    try {
      const img = await loadImage(imageUrl(p));
      source = { kind: 'preset', picture: p, image: img, w: img.naturalWidth, h: img.naturalHeight };
    } catch {
      const c = drawnPicture();
      source = { kind: 'drawn', image: c, w: c.width, h: c.height };
      markChoice('drawn');
      setStatus("The museum's picture didn't arrive, so the workshop drew one");
      await new Promise((r) => setTimeout(r, 900));
    }
    seed = 1;
    relay();
  }

  async function chooseFile(file: File) {
    if (!file.type.startsWith('image/')) {
      setStatus('That file is not a picture the workshop can read');
      return;
    }
    markChoice('own');
    lockControls(true);
    setStatus('Reading your picture');
    try {
      const bmp = await createImageBitmap(file);
      source = {
        kind: 'own',
        image: bmp,
        w: bmp.width,
        h: bmp.height,
        name: file.name.replace(/\.[a-z0-9]+$/i, '').slice(0, 60),
      };
      seed = 1;
      relay();
    } catch {
      lockControls(false);
      setStatus('That picture could not be opened');
    }
  }

  fileInput.addEventListener('change', () => {
    const f = fileInput.files?.[0];
    if (f) chooseFile(f);
    fileInput.value = '';
  });
  root.addEventListener('dragover', (e) => {
    if (e.dataTransfer?.types.includes('Files')) {
      e.preventDefault();
      root.dataset.drop = 'true';
    }
  });
  root.addEventListener('dragleave', (e) => {
    if (e.target === root || !root.contains(e.relatedTarget as Node)) delete root.dataset.drop;
  });
  root.addEventListener('drop', (e) => {
    const f = e.dataTransfer?.files?.[0];
    delete root.dataset.drop;
    if (!f) return;
    e.preventDefault();
    chooseFile(f);
  });

  function lockControls(on: boolean) {
    busy = on;
    for (const r of [...sizeRadios, ...styleRadios]) r.disabled = on;
    againBtn.disabled = on || !laid;
    saveBtn.disabled = on || !laid;
  }

  // Fit the picture to a whole number of border cells, 6k - 3 a side so the meander closes evenly.
  function fitCells(n: number) {
    const k = Math.max(3, Math.round((n + 3) / 6));
    return 6 * k - 3;
  }

  function relay() {
    if (!source) return;
    const a = source.w / source.h;
    const cw = fitCells(a >= 1 ? LONG_CELLS : LONG_CELLS * a);
    const ch = fitCells(a >= 1 ? LONG_CELLS / a : LONG_CELLS);
    const w = cw * CELL;
    const h = ch * CELL;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    // Cover: crop the picture's long edge to the panel's proportions.
    const target = w / h;
    let sx = 0;
    let sy = 0;
    let sw = source.w;
    let sh = source.h;
    if (sw / sh > target) {
      sw = sh * target;
      sx = (source.w - sw) / 2;
    } else {
      sh = sw / target;
      sy = (source.h - sh) / 2;
    }
    g.imageSmoothingQuality = 'high';
    g.drawImage(source.image, sx, sy, sw, sh, 0, 0, w, h);
    let rgba: Uint8ClampedArray;
    try {
      rgba = g.getImageData(0, 0, w, h).data;
    } catch {
      lockControls(false);
      setStatus('That picture could not be read');
      return;
    }
    lockControls(true);
    job++;
    setStatus('Sorting the colours');
    worker.postMessage({ job, rgba, width: w, height: h, tile: TILE[size], cell: CELL, style, seed }, [rgba.buffer]);
  }

  worker.onmessage = (e: MessageEvent) => {
    const msg = e.data;
    if (msg.job !== job) return;
    if (msg.type === 'stage') setStatus(msg.label);
    else if (msg.type === 'error') {
      lockControls(false);
      setStatus('The workshop dropped that one; try again');
    } else if (msg.type === 'done') {
      receive(msg.laid as Laid);
    }
  };

  // The laying, timed phase by phase.
  function receive(l: Laid) {
    laid = l;
    palette = l.palette;
    const n = l.count;
    const counts = [0, 0, 0, 0, 0];
    for (let t = 0; t < n; t++) counts[l.phase[t]]++;
    const picture = n - counts[PHASE_BORDER];
    const sketch = 1.1;
    const body = Math.min(15, Math.max(7, picture / 800));
    const frame = 2.6;
    born = new Float32Array(n);
    phaseStart = [];
    let seen = 0;
    let lastPhase = -1;
    let b = 0;
    for (let t = 0; t < n; t++) {
      const ph = l.phase[t];
      if (ph !== lastPhase) {
        phaseStart[ph] = ph === PHASE_BORDER ? sketch + body : sketch + (body * seen) / Math.max(1, picture);
        lastPhase = ph;
      }
      if (ph === PHASE_BORDER) {
        born[t] = sketch + body + 0.2 + (frame * b) / Math.max(1, counts[PHASE_BORDER]);
        b++;
      } else {
        born[t] = sketch + (body * seen) / Math.max(1, picture);
        seen++;
      }
    }
    layEnd = sketch + body + 0.2 + frame;
    renderer.setMosaic({ laid: l, born }, look());
    startedAt = performance.now();
    timeOffset = reduced ? layEnd + 3 : 0;
    resetView();
    lamp[0] = lampTarget[0] = l.width * 0.3;
    lamp[1] = lampTarget[1] = l.height * 0.28;
    lamp[2] = Math.max(l.width, l.height) * 0.27;
    buildTray();
    setCaption();
    lockControls(false);
    finishBtn.disabled = reduced;
    root.dataset.phase = 'laying';
  }

  function look(): Look {
    const l = laid!;
    const colour = new Float32Array(l.count * 3);
    const material = new Float32Array(l.count);
    for (let t = 0; t < l.count; t++) {
      const sw = palette[l.swatch[t]];
      const [r, g, b] = labToLinear(
        sw.lab[0] + l.jitter[t * 3],
        sw.lab[1] + l.jitter[t * 3 + 1],
        sw.lab[2] + l.jitter[t * 3 + 2],
      );
      colour[t * 3] = r;
      colour[t * 3 + 1] = g;
      colour[t * 3 + 2] = b;
      material[t] = sw.material;
    }
    return { colour, material };
  }

  // The tray: one little heap of each colour; tapping one cuts it from the next material.
  function drawSwatch(c: HTMLCanvasElement, sw: Swatch) {
    const dpr = Math.min(2, devicePixelRatio || 1);
    c.width = 34 * dpr;
    c.height = 34 * dpr;
    const g = c.getContext('2d')!;
    g.scale(dpr, dpr);
    g.clearRect(0, 0, 34, 34);
    g.fillStyle = '#4a443c';
    g.fillRect(0, 0, 34, 34);
    g.fillStyle = 'rgba(0, 0, 0, 0.25)';
    g.fillRect(0, 31, 34, 3);
    const base = sw.material === GOLD ? 'rgb(214, 170, 78)' : labToCss(sw.lab[0], sw.lab[1], sw.lab[2]);
    const pieces = [
      [3, 4, 13, 12, -0.06],
      [18, 3, 13, 13, 0.08],
      [4, 18, 12, 13, 0.05],
      [18, 19, 13, 12, -0.04],
    ];
    for (const [x, y, w, h, a] of pieces) {
      g.save();
      g.translate(x + w / 2, y + h / 2);
      g.rotate(a);
      g.fillStyle = base;
      g.fillRect(-w / 2, -h / 2, w, h);
      if (sw.material !== STONE) {
        const hl = g.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2);
        hl.addColorStop(0, 'rgba(255,255,255,0.45)');
        hl.addColorStop(0.45, 'rgba(255,255,255,0.05)');
        hl.addColorStop(1, 'rgba(0,0,0,0.2)');
        g.fillStyle = hl;
        g.fillRect(-w / 2, -h / 2, w, h);
      } else {
        g.fillStyle = 'rgba(0,0,0,0.12)';
        g.fillRect(-w / 2, h / 2 - 2, w, 2);
      }
      g.restore();
    }
  }

  function swatchLabel(sw: Swatch) {
    return `${MATERIAL_NAMES[sw.material]}, ${sw.tiles.toLocaleString()} tesserae`;
  }

  function buildTray() {
    tray.replaceChildren();
    let sep = false;
    palette.forEach((sw) => {
      if (sw.tiles === 0) return;
      if (sw.border && !sep) {
        const s = document.createElement('span');
        s.className = 'sep';
        tray.append(s);
        sep = true;
      }
      const b = document.createElement('button');
      b.type = 'button';
      const c = document.createElement('canvas');
      b.append(c);
      const label = () => {
        b.title = `${sw.border ? 'Border' : 'Colour'}: ${swatchLabel(sw)}`;
        b.setAttribute('aria-label', b.title);
      };
      drawSwatch(c, sw);
      label();
      b.addEventListener('click', () => {
        sw.material = sw.material === STONE ? GLASS : sw.material === GLASS ? GOLD : STONE;
        drawSwatch(c, sw);
        label();
        renderer.setLook(look());
        summarise();
      });
      tray.append(b);
    });
  }

  function summarise() {
    if (!laid) return;
    const used = palette.filter((s) => s.tiles > 0 && !s.border);
    const mats = new Set(palette.filter((s) => s.tiles > 0).map((s) => s.material));
    const names = [STONE, GLASS, GOLD].filter((m) => mats.has(m)).map((m) => MATERIAL_NAMES[m]);
    const list =
      names.length > 2 ? `${names.slice(0, -1).join(', ')}, and ${names[names.length - 1]}` : names.join(' and ');
    setStatus(`${laid.count.toLocaleString()} tesserae in ${used.length} colours of ${list}`);
  }

  // Controls.
  for (const r of sizeRadios) {
    r.addEventListener('change', () => {
      if (!r.checked || busy) return;
      size = r.value as Size;
      relay();
    });
  }
  for (const r of styleRadios) {
    r.addEventListener('change', () => {
      if (!r.checked || busy) return;
      style = r.value as Style;
      relay();
    });
  }
  againBtn.addEventListener('click', () => {
    if (busy) return;
    seed++;
    relay();
  });
  finishBtn.addEventListener('click', () => {
    timeOffset = layEnd + 1.6 - (performance.now() - startedAt) / 1000;
  });
  saveBtn.addEventListener('click', async () => {
    if (!laid) return;
    saveBtn.disabled = true;
    const blob = await renderer.snapshot(state(performance.now()), 2400);
    saveBtn.disabled = false;
    if (!blob) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'tesserae.png';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  });

  // The view.
  function resize() {
    const r = stageEl.getBoundingClientRect();
    cssW = Math.max(1, r.width);
    cssH = Math.max(1, r.height);
    renderer.resize(cssW, cssH, Math.min(2, devicePixelRatio || 1));
    resetView(false);
  }

  function resetView(full = true) {
    if (full) {
      zoom = 1;
      panX = 0;
      panY = 0;
    }
    if (!laid) return;
    const narrow = cssW < 600;
    const marginX = narrow ? 12 : 40;
    const marginTop = narrow ? 34 : 56;
    const marginBottom = narrow ? 34 : 56;
    // Stacked on a phone, the stage is as tall as the mosaic needs and no taller.
    if (stacked.matches) {
      const want = Math.round(((cssW - marginX * 2) * laid.height) / laid.width + marginTop + marginBottom);
      const cap = Math.round(innerHeight * 0.8);
      const hgt = Math.min(want, cap);
      if (Math.abs(hgt - cssH) > 1) {
        stageEl.style.height = `${hgt}px`;
        return;
      }
    } else if (stageEl.style.height) {
      stageEl.style.height = '';
      return;
    }
    const s = Math.min((cssW - marginX * 2) / laid.width, (cssH - marginTop - marginBottom) / laid.height);
    fit = {
      scale: s,
      tx: (cssW - laid.width * s) / 2,
      ty: marginTop + (cssH - marginTop - marginBottom - laid.height * s) / 2,
    };
    clampPan();
    if (zoom > 1.001) root.dataset.zoomed = 'true';
    else delete root.dataset.zoomed;
  }

  function view() {
    const scale = fit.scale * zoom;
    // Zoom about the panel's centre, then pan.
    const cx = fit.tx + (laid ? (laid.width * fit.scale) / 2 : 0);
    const cy = fit.ty + (laid ? (laid.height * fit.scale) / 2 : 0);
    const tx = cx - (cx - fit.tx) * zoom + panX;
    const ty = cy - (cy - fit.ty) * zoom + panY;
    return { scale, tx, ty };
  }

  function clampPan() {
    if (!laid) return;
    const extraX = Math.max(0, (laid.width * fit.scale * zoom - cssW) / 2 + 40);
    const extraY = Math.max(0, (laid.height * fit.scale * zoom - cssH) / 2 + 40);
    const limX = zoom > 1 ? extraX + (laid.width * fit.scale * (zoom - 1)) / 2 : 0;
    const limY = zoom > 1 ? extraY + (laid.height * fit.scale * (zoom - 1)) / 2 : 0;
    panX = Math.max(-limX, Math.min(limX, panX));
    panY = Math.max(-limY, Math.min(limY, panY));
  }

  function toPanel(clientX: number, clientY: number): [number, number] {
    const r = canvas.getBoundingClientRect();
    const v = view();
    return [(clientX - r.left - v.tx) / v.scale, (clientY - r.top - v.ty) / v.scale];
  }

  function zoomAt(clientX: number, clientY: number, next: number) {
    if (!laid) return;
    next = Math.max(1, Math.min(5, next));
    const [px, py] = toPanel(clientX, clientY);
    zoom = next;
    if (zoom <= 1.001) {
      zoom = 1;
      panX = 0;
      panY = 0;
    } else {
      // Keep the panel point under the pointer where it was.
      const r = canvas.getBoundingClientRect();
      const v = view();
      const sx = px * v.scale + v.tx;
      const sy = py * v.scale + v.ty;
      panX += clientX - r.left - sx;
      panY += clientY - r.top - sy;
    }
    clampPan();
    if (zoom > 1.001) root.dataset.zoomed = 'true';
    else delete root.dataset.zoomed;
  }

  // The lamp and the hands.
  const pointers = new Map<number, { x: number; y: number }>();
  let pinch: { dist: number; zoom: number; mx: number; my: number } | null = null;
  let pan: { x: number; y: number; px: number; py: number } | null = null;

  const moveLamp = (clientX: number, clientY: number) => {
    const [x, y] = toPanel(clientX, clientY);
    lampTarget[0] = x;
    lampTarget[1] = y;
    lastPointer = performance.now();
    delete root.dataset.hintOn;
  };

  canvas.addEventListener('pointerdown', (e) => {
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic pointers can't be captured */
    }
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
      pan = null;
    } else if (e.pointerType === 'mouse' && zoom > 1.001 && e.button === 0) {
      pan = { x: e.clientX, y: e.clientY, px: panX, py: panY };
      root.dataset.panning = 'true';
    } else {
      moveLamp(e.clientX, e.clientY);
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      zoomAt(mx, my, (pinch.zoom * d) / Math.max(1, pinch.dist));
      panX += mx - pinch.mx;
      panY += my - pinch.my;
      pinch.mx = mx;
      pinch.my = my;
      clampPan();
      return;
    }
    if (pan) {
      panX = pan.px + e.clientX - pan.x;
      panY = pan.py + e.clientY - pan.y;
      clampPan();
      return;
    }
    if (e.pointerType === 'mouse' || e.pointerType === 'pen' || pointers.has(e.pointerId))
      moveLamp(e.clientX, e.clientY);
  });
  const release = (e: PointerEvent) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (pan) {
      pan = null;
      delete root.dataset.panning;
    }
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener(
    'wheel',
    (e) => {
      if (!laid) return;
      e.preventDefault();
      zoomAt(e.clientX, e.clientY, zoom * Math.exp(-e.deltaY * 0.0015));
    },
    { passive: false },
  );
  canvas.addEventListener('dblclick', (e) => zoomAt(e.clientX, e.clientY, zoom > 1.5 ? 1 : 2.6));

  // The frame loop.
  function time(now: number) {
    return (now - startedAt) / 1000 + timeOffset;
  }

  function state(now: number): DrawState {
    const v = view();
    const t = time(now);
    const grout = Math.min(1, Math.max(0, (t - layEnd) / 1.4));
    const sketch = Math.min(1, t / 0.9);
    return { time: t, lamp, scale: v.scale, tx: v.tx, ty: v.ty, sinopia: sketch * (1 - grout) };
  }

  let hinted = false;
  function frame(now: number) {
    requestAnimationFrame(frame);
    if (!laid) return;
    const t = time(now);
    // When no one is holding it, the lamp drifts slowly over the panel.
    if (now - lastPointer > 5000) {
      const s = now / 1000;
      lampTarget[0] = laid.width * (0.5 + 0.4 * Math.sin(s * 0.13));
      lampTarget[1] = laid.height * (0.5 + 0.36 * Math.sin(s * 0.21 + 1.1));
    }
    const ease = now - lastPointer > 5000 ? 0.02 : 0.22;
    lamp[0] += (lampTarget[0] - lamp[0]) * ease;
    lamp[1] += (lampTarget[1] - lamp[1]) * ease;
    renderer.draw(state(now));
    if (root.dataset.phase === 'laying') {
      if (t < 1.1) setStatus('Drawing the design on the setting bed');
      else if (t < layEnd + 0.4) {
        let ph = PHASE_OUTLINE;
        for (const p of [PHASE_OUTLINE, PHASE_ROWS, PHASE_COURSES, PHASE_FILL, PHASE_BORDER]) {
          if (phaseStart[p] !== undefined && t >= phaseStart[p]) ph = p;
        }
        setStatus(
          [
            'Setting the outlines',
            'Following them row by row',
            'Filling the ground with straight courses',
            'Cutting pieces for the gaps',
            'Setting the border',
          ][ph],
        );
      } else if (t < layEnd + 1.4) setStatus('Grouting');
      else {
        root.dataset.phase = 'done';
        finishBtn.disabled = true;
        summarise();
        if (!hinted && now - lastPointer > 5000) {
          hinted = true;
          root.dataset.hintOn = 'true';
          setTimeout(() => delete root.dataset.hintOn, 6000);
        }
      }
    }
  }

  new ResizeObserver(resize).observe(stageEl);
  resize();
  requestAnimationFrame(frame);
  choosePreset(PICTURES[0]);

  if (debug) {
    (window as unknown as { tesserae: unknown }).tesserae = {
      get laid() {
        return laid;
      },
      get palette() {
        return palette;
      },
      get renderer() {
        return renderer.kind;
      },
      phase: () => root.dataset.phase,
      finish: () => finishBtn.click(),
      lamp: (x: number, y: number) => {
        lampTarget[0] = lamp[0] = x;
        lampTarget[1] = lamp[1] = y;
        lastPointer = performance.now() + 1e9;
      },
      pick: (id: string) => {
        const p = PICTURES.find((q) => q.id === id);
        if (p) choosePreset(p);
      },
      set: (s: Size, st: Style) => {
        size = s;
        style = st;
        syncRadios();
        relay();
      },
      snapshot: async () => (await renderer.snapshot(state(performance.now()), 1200))?.size ?? 0,
      zoom: (z: number) => {
        zoom = z;
        clampPan();
      },
    };
  }
}
