// /tofu/: every Unicode code point on one map, drawn by this device's fonts.

import ucdUrl from './_ucd.txt?url';
import namesUrl from './_names.txt?url';
import {
  Kind,
  MAX,
  YEARS,
  catName,
  drawString,
  nameOf,
  parseNames,
  parseUcd,
  uplus,
  type Names,
  type Ucd,
} from './_data';
import {
  PLANE,
  TEX_H,
  TEX_W,
  cellOf,
  cpAt,
  hit,
  labelRect,
  layoutFor,
  sheetAt,
  texIndex,
  type Layout,
} from './_layout';
import { MapGL } from './_gl';
import { Overlay, State, setFonts, type View } from './_overlay';
import {
  CREAM,
  INK,
  PRIVATE,
  QUIET,
  REGIONS,
  SHEET,
  SURROGATE,
  TOFU,
  ageTint,
  drawnTint,
  mixRgb,
  rampCss,
  scriptTints,
  type RGB,
} from './_palette';
import { CHUNK, PER_LAYER, SAME_LIMIT, Scanner, type ScanInput, type ScanMessage } from './_scan';

type Mode = 'fonts' | 'scripts' | 'age';

const fmt = new Intl.NumberFormat('en');
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function start(root: HTMLElement): void {
  const q = <T extends Element>(sel: string) => root.querySelector<T>(sel)!;
  const mapEl = q<HTMLElement>('[data-map]');
  const glCanvas = q<HTMLCanvasElement>('[data-gl]');
  const inkCanvas = q<HTMLCanvasElement>('[data-ink]');
  const card = q<HTMLElement>('[data-card]');

  let ucd: Ucd;
  let names: Names | null = null;
  let namesLoading: Promise<Names> | null = null;
  let mode: Mode = 'fonts';
  let cutoff = 1;
  let layout: Layout = layoutFor(1440, 900);
  let dpr = Math.min(2, window.devicePixelRatio || 1);
  const view = { cx: 0, cy: 0, scale: 1 };
  let width = 1;
  let height = 1;

  let scanCps = new Int32Array(0);
  const slotOf = new Int32Array(MAX).fill(-1);
  let inkOf = new Uint8Array(0);
  let tofuOf = new Uint8Array(0);
  /** 1 once a slot has been drawn, and each drawing's hash. */
  let seen = new Uint8Array(0);
  let hashes = new Uint32Array(0);
  let scanned = 0;
  let scanDone = false;

  const texOf = new Int32Array(MAX);
  const tint = new Uint8Array(TEX_W * TEX_H * 4);
  const far = new Uint8Array(TEX_W * TEX_H * 4);
  const cells = new Uint32Array(TEX_W * TEX_H);
  let dirty: [number, number] | null = null;

  let gl: MapGL | null = null;
  let overlay: Overlay | null = null;
  let fontCols: RGB[] = [];
  let scriptCols: RGB[] = [];
  let ageCols: RGB[] = [];

  let hoverCp = -1;
  let pinnedCp = -1;
  let flash: { cp: number; t0: number } | null = null;
  let fly: { t0: number; dur: number; at: (t: number) => [number, number, number] } | null = null;
  let raf = 0;
  let playing = 0;
  /** Set once the visitor pans, zooms, or flies somewhere: after that the view is theirs. */
  let touched = false;

  const stateAt = (cp: number) => tint[texOf[cp] * 4 + 3];

  // ---- Colour -----------------------------------------------------------

  const put = (arr: Uint8Array, i: number, c: RGB, a: number) => {
    arr[i] = c[0];
    arr[i + 1] = c[1];
    arr[i + 2] = c[2];
    arr[i + 3] = a;
  };

  function colour(cp: number): void {
    const i = texOf[cp] * 4;
    const k = ucd.kind[cp];
    const a = ucd.age[cp];
    if (k === Kind.Unassigned || k === Kind.Noncharacter || a > cutoff) {
      put(tint, i, SHEET, State.Empty);
      put(far, i, SHEET, 255);
    } else if (k === Kind.Private) {
      put(tint, i, PRIVATE, State.Private);
      put(far, i, mixRgb(PRIVATE, SHEET, 0.42), 255);
    } else if (k === Kind.Surrogate) {
      put(tint, i, SURROGATE, State.Surrogate);
      put(far, i, mixRgb(SURROGATE, SHEET, 0.22), 255);
    } else {
      const s = ucd.script[cp];
      const base = mode === 'age' ? ageCols[a] : mode === 'scripts' ? scriptCols[s] : fontCols[s];
      if (k === Kind.Quiet) {
        const c = mode === 'fonts' ? QUIET : mixRgb(base, SHEET, 0.55);
        put(tint, i, c, State.Quiet);
        put(far, i, c, 255);
      } else {
        const slot = slotOf[cp];
        if (!seen[slot]) {
          const c = mixRgb(base, SHEET, 0.6);
          put(tint, i, c, State.Pending);
          put(far, i, c, 255);
        } else {
          const t = tofuOf[slot] === 1;
          const c = t && mode === 'fonts' ? TOFU : base;
          const ink = t ? (mode === 'fonts' ? CREAM : TOFU) : INK;
          put(tint, i, c, t ? State.Tofu : State.Drawn);
          put(far, i, mixRgb(c, ink, (inkOf[slot] / 255) * 0.92), 255);
        }
      }
    }
    const row = Math.floor(texOf[cp] / TEX_W);
    if (!dirty) dirty = [row, row];
    else {
      if (row < dirty[0]) dirty[0] = row;
      if (row > dirty[1]) dirty[1] = row;
    }
  }

  function recolour(): void {
    for (let cp = 0; cp < MAX; cp++) colour(cp);
    dirty = [0, TEX_H - 1];
    request();
  }

  // ---- View -------------------------------------------------------------

  const origin = (): [number, number] => [view.cx - width / 2 / view.scale, view.cy - height / 2 / view.scale];

  /** The part of the screen the map can use without hiding under the panels, in CSS px. */
  function insets(): { l: number; t: number; r: number; b: number } {
    const w = width / dpr;
    if (w <= 720) {
      const title = q<HTMLElement>('.title').getBoundingClientRect();
      return { l: 10, t: title.bottom + 34, r: 10, b: 184 };
    }
    return { l: w > 980 ? 384 : 380, t: 70, r: 24, b: 76 };
  }

  function fitScale(): number {
    const ins = insets();
    const aw = Math.max(50, width / dpr - ins.l - ins.r);
    const ah = Math.max(50, height / dpr - ins.t - ins.b);
    return Math.min(aw / layout.width, ah / layout.height) * dpr;
  }

  function fit(animate = false): void {
    const ins = insets();
    const s = fitScale();
    const cssW = width / dpr;
    const cssH = height / dpr;
    // Centre the layout in the free area, then convert to a centre for the whole screen.
    const midX = (ins.l + (cssW - ins.r)) / 2;
    const midY = (ins.t + (cssH - ins.b)) / 2;
    const cx = layout.width / 2 + ((cssW / 2 - midX) * dpr) / s;
    const cy = layout.height / 2 + ((cssH / 2 - midY) * dpr) / s;
    if (animate) flyTo(cx, cy, s);
    else {
      view.cx = cx;
      view.cy = cy;
      view.scale = s;
      request();
    }
  }

  const minScale = () => fitScale() * 0.55;
  const maxScale = () => 260 * dpr;

  function clampView(): void {
    view.scale = Math.min(maxScale(), Math.max(minScale(), view.scale));
    const mx = width / 2 / view.scale;
    const my = height / 2 / view.scale;
    view.cx = Math.min(layout.width + mx * 0.6, Math.max(-mx * 0.6, view.cx));
    view.cy = Math.min(layout.height + my * 0.6, Math.max(-my * 0.6, view.cy));
  }

  function zoomAt(sx: number, sy: number, factor: number): void {
    const [ox, oy] = origin();
    const wx = ox + sx / view.scale;
    const wy = oy + sy / view.scale;
    view.scale = Math.min(maxScale(), Math.max(minScale(), view.scale * factor));
    view.cx = wx - (sx - width / 2) / view.scale;
    view.cy = wy - (sy - height / 2) / view.scale;
    clampView();
    fly = null;
    touched = true;
    request();
  }

  /** Van Wijk and Nuij's smooth zoom and pan: pull out, travel, drop in. */
  function flyTo(cx: number, cy: number, scale: number): void {
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const w0 = width / view.scale;
    const w1 = width / scale;
    const x0 = view.cx;
    const y0 = view.cy;
    const dx = cx - x0;
    const dy = cy - y0;
    const u1 = Math.hypot(dx, dy);
    const rho = 1.42;
    let S: number;
    let at: (t: number) => [number, number, number];
    if (u1 < 1e-6) {
      S = Math.abs(Math.log(w1 / w0)) / rho;
      at = (t) => {
        const w = w0 * Math.exp(Math.log(w1 / w0) * t);
        return [x0, y0, width / w];
      };
    } else {
      const b = (i: number) =>
        (w1 * w1 - w0 * w0 + (i ? -1 : 1) * rho ** 4 * u1 * u1) / (2 * (i ? w1 : w0) * rho * rho * u1);
      const r = (i: number) => Math.log(Math.sqrt(b(i) ** 2 + 1) - b(i));
      const r0 = r(0);
      S = (r(1) - r0) / rho;
      at = (t) => {
        const s = t * S;
        const u = (w0 / (rho * rho)) * (Math.cosh(r0) * Math.tanh(rho * s + r0) - Math.sinh(r0));
        const w = (w0 * Math.cosh(r0)) / Math.cosh(rho * s + r0);
        return [x0 + (dx * u) / u1, y0 + (dy * u) / u1, width / w];
      };
    }
    if (reduce || !Number.isFinite(S)) {
      view.cx = cx;
      view.cy = cy;
      view.scale = scale;
      fly = null;
      request();
      return;
    }
    fly = { t0: performance.now(), dur: Math.min(2600, Math.max(500, S * 700)), at };
    touched = true;
    request();
  }

  function flyToCp(cp: number, pin = true): void {
    const c = cellOf(cp);
    const [sx, sy] = sheetAt(c.plane, layout);
    flyTo(sx + c.x + 0.5, sy + c.y + 0.5, Math.max(view.scale, 64 * dpr));
    flash = { cp, t0: performance.now() + (fly ? fly.dur : 0) };
    if (pin) pinCard(cp);
  }

  function flyToBlock(index: number): void {
    const b = ucd.blocks[index];
    const r = labelRect(b.start, b.end);
    const [sx, sy] = sheetAt(r.plane, layout);
    const ins = insets();
    const aw = width / dpr - ins.l - ins.r;
    const ah = height / dpr - ins.t - ins.b;
    // The whole block, not just its label rectangle: measure its extent in cells.
    let x0 = PLANE;
    let y0 = PLANE;
    let x1 = 0;
    let y1 = 0;
    for (let cp = b.start; cp <= b.end; cp += 16) {
      const c = cellOf(cp);
      x0 = Math.min(x0, c.x);
      y0 = Math.min(y0, c.y);
      x1 = Math.max(x1, c.x + 16);
      y1 = Math.max(y1, c.y + 1);
    }
    const s = Math.min(maxScale(), Math.min((aw * 0.8) / (x1 - x0), (ah * 0.8) / (y1 - y0)) * dpr);
    const midX = (ins.l + (width / dpr - ins.r)) / 2;
    const midY = (ins.t + (height / dpr - ins.b)) / 2;
    flyTo(
      sx + (x0 + x1) / 2 + ((width / dpr / 2 - midX) * dpr) / s,
      sy + (y0 + y1) / 2 + ((height / dpr / 2 - midY) * dpr) / s,
      s,
    );
  }

  // ---- Drawing ----------------------------------------------------------

  function request(): void {
    if (!raf) raf = requestAnimationFrame(frame);
  }

  function frame(now: number): void {
    raf = 0;
    let again = false;
    if (fly) {
      const t = Math.min(1, (now - fly.t0) / fly.dur);
      const e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
      const [cx, cy, s] = fly.at(e);
      view.cx = cx;
      view.cy = cy;
      view.scale = s;
      if (t >= 1) fly = null;
      else again = true;
    }
    if (gl && dirty) {
      gl.colours(tint, far, dirty[0], dirty[1]);
      dirty = null;
    }
    const [ox, oy] = origin();
    const css = view.scale / dpr;
    let flashW = 0;
    let flashCell: [number, number, number] = [-1, 0, 0];
    if (flash) {
      const age = (now - flash.t0) / 1600;
      if (age > 1) flash = null;
      else {
        flashW = age < 0 ? 1 : 1 - age;
        const c = cellOf(flash.cp);
        flashCell = [c.plane, c.x, c.y];
        again = true;
      }
    }
    const focus = pinnedCp >= 0 ? pinnedCp : hoverCp;
    const fc = focus >= 0 ? cellOf(focus) : null;
    if (gl) {
      gl.draw({
        originX: ox,
        originY: oy,
        scale: view.scale,
        cols: layout.cols,
        mode: mode === 'fonts' ? 0 : mode === 'scripts' ? 1 : 2,
        hoverBlock: focus >= 0 && css < 40 ? ucd.block[focus] : 0,
        hoverCell: fc ? [fc.plane, fc.x, fc.y] : [-1, 0, 0],
        flash: [flashCell[0], flashCell[1], flashCell[2], flashW],
        glyphs: 1 - smooth(13, 19, css),
      });
    }
    if (overlay) {
      const v: View = { originX: ox, originY: oy, scale: view.scale, dpr, width, height };
      overlay.draw(v, layout, stateAt, (cp) => nameOf(cp, ucd, names), mode === 'fonts', cutoff);
    }
    if (again) request();
  }

  // ---- The card ---------------------------------------------------------

  const cardEls = {
    glyph: q<HTMLElement>('[data-card-glyph]'),
    cp: q<HTMLElement>('[data-card-cp]'),
    name: q<HTMLElement>('[data-card-name]'),
    block: q<HTMLElement>('[data-card-block]'),
    script: q<HTMLElement>('[data-card-script]'),
    kind: q<HTMLElement>('[data-card-kind]'),
    age: q<HTMLElement>('[data-card-age]'),
    state: q<HTMLElement>('[data-card-state]'),
  };

  function fillCard(cp: number): void {
    const k = ucd.kind[cp];
    const a = ucd.age[cp];
    const slot = slotOf[cp];
    const g = cardEls.glyph;
    g.className = 'glyph';
    if (k === Kind.Visible) {
      g.textContent = drawString(cp, ucd);
      if (seen[slot] && tofuOf[slot]) g.classList.add('tofu-g');
    } else {
      g.classList.add('quiet');
      g.textContent =
        k === Kind.Quiet
          ? catName(ucd.cats[ucd.cat[cp]])
          : k === Kind.Private
            ? 'Private use'
            : k === Kind.Surrogate
              ? 'Surrogate'
              : k === Kind.Noncharacter
                ? 'Noncharacter'
                : 'Unassigned';
    }
    cardEls.cp.textContent = uplus(cp);
    const name = nameOf(cp, ucd, names);
    if (!names && (k === Kind.Visible || k === Kind.Quiet)) {
      cardEls.name.textContent = name ?? '…';
      loadNames().then(() => {
        if ((pinnedCp >= 0 ? pinnedCp : hoverCp) === cp) fillCard(cp);
      });
    } else cardEls.name.textContent = name ?? (k === Kind.Noncharacter ? 'NONCHARACTER' : 'UNASSIGNED');
    const b = ucd.block[cp];
    cardEls.block.textContent = b ? ucd.blocks[b - 1].name : 'No block yet';
    const script = ucd.scripts[ucd.script[cp]];
    cardEls.script.textContent =
      script.name === 'Common'
        ? 'Common, shared by many scripts'
        : script.name === 'Inherited'
          ? 'Inherited from the letter it marks'
          : script.name === 'Unknown'
            ? '—'
            : script.name;
    cardEls.kind.textContent = catName(ucd.cats[ucd.cat[cp]]);
    const version = a ? ucd.ages[a - 1] : '';
    cardEls.age.textContent = a ? `Unicode ${version}, ${YEARS[version] ?? ''}` : '—';
    let note: string;
    if (a > cutoff && k !== Kind.Unassigned)
      note = `Not yet assigned in the release you're looking at: it arrives in ${YEARS[version]}.`;
    else if (k === Kind.Visible) {
      if (!seen[slot]) note = "Not drawn yet: the census hasn't reached it.";
      else if (tofuOf[slot]) note = '<b>Tofu.</b> No font on this device has a shape for this character.';
      else note = 'Drawn by this browser, from a font on this device.';
    } else if (k === Kind.Quiet)
      note =
        ucd.cats[ucd.cat[cp]] === 'Cc'
          ? 'A control code from the days of teleprinters. It draws nothing.'
          : 'Meant to draw nothing: it spaces, joins, or steers the characters around it.';
    else if (k === Kind.Private) note = 'Unicode leaves this one to whoever makes the font, so it means what they say.';
    else if (k === Kind.Surrogate)
      note = 'Half of a pair UTF-16 uses to reach past U+FFFF. Never a character on its own.';
    else if (k === Kind.Noncharacter) note = 'Set aside for programs to use internally. It will never be assigned.';
    else note = 'Not assigned to anything yet.';
    cardEls.state.innerHTML = note;
  }

  function placeCard(clientX: number, clientY: number): void {
    const r = root.getBoundingClientRect();
    const w = card.offsetWidth;
    const h = card.offsetHeight;
    let x = clientX - r.left + 18;
    let y = clientY - r.top + 18;
    if (x + w > r.width - 10) x = clientX - r.left - w - 18;
    if (y + h > r.height - 10) y = Math.max(10, r.height - h - 10);
    card.style.left = `${Math.max(10, x)}px`;
    card.style.top = `${Math.max(10, y)}px`;
  }

  function pinCard(cp: number): void {
    pinnedCp = cp;
    fillCard(cp);
    card.hidden = false;
    card.classList.add('pinned');
    const c = cellOf(cp);
    const [sx, sy] = sheetAt(c.plane, layout);
    const [ox, oy] = origin();
    const r = root.getBoundingClientRect();
    if (width / dpr > 720) {
      // Beside the character, where it will be once any flight lands.
      const px = ((sx + c.x + 1 - ox) * view.scale) / dpr;
      const py = ((sy + c.y - oy) * view.scale) / dpr;
      placeCard(px + r.left, py + r.top);
      if (fly) {
        const wcss = width / dpr;
        card.style.left = `${Math.min(wcss - card.offsetWidth - 20, wcss / 2 + 60)}px`;
        card.style.top = `${Math.max(80, height / dpr / 2 - card.offsetHeight / 2)}px`;
      }
    }
    history.replaceState(null, '', `#${uplus(cp)}`);
    request();
  }

  function unpin(): void {
    pinnedCp = -1;
    card.hidden = true;
    card.classList.remove('pinned');
    if (location.hash) history.replaceState(null, '', location.pathname);
    request();
  }

  q<HTMLButtonElement>('[data-card-close]').addEventListener('click', unpin);
  q<HTMLButtonElement>('[data-card-copy]').addEventListener('click', async (e) => {
    if (pinnedCp < 0) return;
    const btn = e.currentTarget as HTMLButtonElement;
    try {
      await navigator.clipboard.writeText(String.fromCodePoint(pinnedCp));
      btn.textContent = 'Copied';
    } catch {
      btn.textContent = 'No access';
    }
    setTimeout(() => (btn.textContent = 'Copy'), 1400);
  });

  // ---- Input ------------------------------------------------------------

  const pointers = new Map<number, { x: number; y: number }>();
  let drag: { x: number; y: number; cx: number; cy: number; moved: boolean; type: string } | null = null;
  let pinch: { d: number; scale: number; wx: number; wy: number } | null = null;

  const local = (e: PointerEvent | WheelEvent | MouseEvent) => {
    const r = mapEl.getBoundingClientRect();
    return [(e.clientX - r.left) * dpr, (e.clientY - r.top) * dpr] as const;
  };

  function cpAtScreen(sx: number, sy: number): number {
    const [ox, oy] = origin();
    const h = hit(ox + sx / view.scale, oy + sy / view.scale, layout);
    return h ? cpAt(h.plane, h.x, h.y) : -1;
  }

  mapEl.addEventListener('pointerdown', (e) => {
    try {
      mapEl.setPointerCapture(e.pointerId);
    } catch {}
    const [x, y] = local(e);
    pointers.set(e.pointerId, { x, y });
    fly = null;
    if (pointers.size === 1) drag = { x, y, cx: view.cx, cy: view.cy, moved: false, type: e.pointerType };
    else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const [ox, oy] = origin();
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      pinch = {
        d: Math.hypot(a.x - b.x, a.y - b.y),
        scale: view.scale,
        wx: ox + mx / view.scale,
        wy: oy + my / view.scale,
      };
      if (drag) drag.moved = true;
    }
  });

  mapEl.addEventListener('pointermove', (e) => {
    const [x, y] = local(e);
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x, y });
    if (pinch && pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      view.scale = Math.min(maxScale(), Math.max(minScale(), (pinch.scale * d) / pinch.d));
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      view.cx = pinch.wx - (mx - width / 2) / view.scale;
      view.cy = pinch.wy - (my - height / 2) / view.scale;
      clampView();
      request();
      return;
    }
    if (drag && pointers.has(e.pointerId)) {
      const dx = x - drag.x;
      const dy = y - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) > 5 * dpr) {
        drag.moved = true;
        mapEl.classList.add('dragging');
      }
      if (drag.moved) {
        touched = true;
        view.cx = drag.cx - dx / view.scale;
        view.cy = drag.cy - dy / view.scale;
        clampView();
        request();
      }
      return;
    }
    if (e.pointerType === 'mouse') hover(cpAtScreen(x, y), e.clientX, e.clientY);
  });

  const endPointer = (e: PointerEvent) => {
    const [x, y] = local(e);
    const wasTap = drag && !drag.moved && pointers.size === 1;
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (wasTap && e.type === 'pointerup') {
      const cp = cpAtScreen(x, y);
      if (cp >= 0) {
        pinCard(cp);
        if (e.pointerType === 'mouse' && width / dpr > 720) placeCard(e.clientX, e.clientY);
      } else unpin();
    }
    if (pointers.size === 0) {
      drag = null;
      mapEl.classList.remove('dragging');
    } else if (pointers.size === 1) {
      const [p] = [...pointers.values()];
      drag = { x: p.x, y: p.y, cx: view.cx, cy: view.cy, moved: true, type: e.pointerType };
    }
  };
  mapEl.addEventListener('pointerup', endPointer);
  mapEl.addEventListener('pointercancel', endPointer);
  mapEl.addEventListener('pointerleave', (e) => {
    if (e.pointerType === 'mouse' && !pointers.size) hover(-1, 0, 0);
  });

  mapEl.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const [x, y] = local(e);
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
      zoomAt(x, y, Math.exp((-e.deltaY * unit) / 500));
    },
    { passive: false },
  );

  mapEl.addEventListener('dblclick', (e) => {
    const [x, y] = local(e);
    const [ox, oy] = origin();
    const wx = ox + x / view.scale;
    const wy = oy + y / view.scale;
    const s = Math.min(maxScale(), view.scale * 3);
    flyTo(wx - (x - width / 2) / s, wy - (y - height / 2) / s, s);
  });

  function hover(cp: number, clientX: number, clientY: number): void {
    if (cp !== hoverCp) {
      hoverCp = cp;
      request();
    }
    if (pinnedCp >= 0) return;
    if (cp < 0) {
      card.hidden = true;
      return;
    }
    fillCard(cp);
    card.hidden = false;
    placeCard(clientX, clientY);
  }

  root.querySelectorAll<HTMLButtonElement>('[data-zoom]').forEach((b) =>
    b.addEventListener('click', () => {
      const z = b.dataset.zoom;
      if (z === 'fit') fit(true);
      else {
        const s = Math.min(maxScale(), Math.max(minScale(), view.scale * (z === 'in' ? 2 : 0.5)));
        flyTo(view.cx, view.cy, s);
      }
    }),
  );

  window.addEventListener('keydown', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('input, textarea, select')) {
      if (e.key === 'Escape') {
        (t as HTMLInputElement).blur();
        results.hidden = true;
      }
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const step = (width / view.scale) * 0.15;
    if (e.key === '/') {
      e.preventDefault();
      qInput.focus();
    } else if (e.key === 'Escape') unpin();
    else if (e.key === '+' || e.key === '=') zoomAt(width / 2, height / 2, 1.6);
    else if (e.key === '-' || e.key === '_') zoomAt(width / 2, height / 2, 1 / 1.6);
    else if (e.key === '0') fit(true);
    else if (e.key.startsWith('Arrow')) {
      if (t.closest('button, [type=range], [type=radio]')) return;
      e.preventDefault();
      if (e.key === 'ArrowLeft') view.cx -= step;
      if (e.key === 'ArrowRight') view.cx += step;
      if (e.key === 'ArrowUp') view.cy -= step;
      if (e.key === 'ArrowDown') view.cy += step;
      clampView();
      request();
    }
  });

  // ---- Modes, legend, timeline -------------------------------------------

  root.querySelectorAll<HTMLInputElement>('[name="tofu-mode"]').forEach((r) =>
    r.addEventListener('change', () => {
      if (!r.checked) return;
      mode = r.value as Mode;
      root.dataset.mode = mode;
      if (ucd) recolour();
    }),
  );

  q<HTMLElement>('[data-regions]').innerHTML = REGIONS.filter((r) => r.id !== 'other')
    .map((r) => `<li><i class="sw" style="background:${r.color}"></i>${r.label}</li>`)
    .join('');
  q<HTMLElement>('[data-ramp]').style.background = rampCss();

  const yearInput = q<HTMLInputElement>('[data-year]');
  const when = q<HTMLElement>('[data-when]');
  let totals: number[] = [];

  function setCutoff(v: number): void {
    cutoff = v;
    yearInput.value = String(v);
    const version = ucd.ages[v - 1];
    when.innerHTML = `<b>Unicode ${version}</b> <span>${YEARS[version]} · ${fmt.format(totals[v])} characters</span>`;
    recolour();
    if (pinnedCp >= 0) fillCard(pinnedCp);
  }

  yearInput.addEventListener('input', () => {
    stopPlaying();
    setCutoff(Number(yearInput.value));
  });

  const playBtn = q<HTMLButtonElement>('[data-play]');
  function stopPlaying(): void {
    if (!playing) return;
    clearTimeout(playing);
    playing = 0;
    root.classList.remove('playing');
    playBtn.setAttribute('aria-label', 'Play the history of Unicode');
  }
  playBtn.addEventListener('click', () => {
    if (!ucd) return;
    if (playing) return stopPlaying();
    root.classList.add('playing');
    playBtn.setAttribute('aria-label', 'Pause');
    let v = cutoff >= ucd.ages.length ? 1 : cutoff + 1;
    const step = () => {
      setCutoff(v);
      if (v >= ucd.ages.length) {
        playing = 0;
        root.classList.remove('playing');
        playBtn.setAttribute('aria-label', 'Play the history of Unicode');
        return;
      }
      // Linger a little on the big early releases.
      const gap = v <= 3 ? 900 : 520;
      v++;
      playing = window.setTimeout(step, gap);
    };
    step();
  });

  // ---- Search -----------------------------------------------------------

  const qInput = q<HTMLInputElement>('[data-q]');
  const results = q<HTMLOListElement>('[data-results]');
  let searchSeq = 0;

  function loadNames(): Promise<Names> {
    if (!namesLoading)
      namesLoading = fetch(namesUrl)
        .then((r) => {
          if (!r.ok) throw new Error(`names: ${r.status}`);
          return r.text();
        })
        .then((t) => (names = parseNames(t)));
    return namesLoading;
  }

  const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

  async function search(text: string): Promise<void> {
    const seq = ++searchSeq;
    const raw = text.trim();
    if (!raw) {
      results.hidden = true;
      return;
    }
    const found: number[] = [];
    const add = (cp: number) => {
      if (cp >= 0 && cp < MAX && !found.includes(cp)) found.push(cp);
    };
    const m = raw.match(/^(?:u\+|0x|\\u)?([0-9a-f]{2,6})$/i);
    if (m && /^(u\+|0x|\\u)/i.test(raw)) add(parseInt(m[1], 16));
    const chars = [...raw];
    if (chars.length <= 6 && /[^\x20-\x7e]/.test(raw)) chars.forEach((c) => add(c.codePointAt(0)!));
    else if (chars.length === 1) add(raw.codePointAt(0)!);
    if (m && !/^(u\+|0x|\\u)/i.test(raw) && m[1].length >= 4) add(parseInt(m[1], 16));
    if (raw.length >= 2 && /[a-z]/i.test(raw)) {
      const n = await loadNames().catch(() => null);
      if (seq !== searchSeq) return;
      if (n) {
        const words = raw.toUpperCase().split(/\s+/).filter(Boolean);
        const hits: { cp: number; score: number }[] = [];
        for (let i = 0; i < n.names.length; i++) {
          const name = n.names[i];
          if (!words.every((w) => name.includes(w))) continue;
          const parts = name.split(/[ -]/);
          const whole = words.every((w) => parts.includes(w));
          const score = (name === words.join(' ') ? 0 : 20) + (whole ? 0 : 10) + name.length / 10;
          hits.push({ cp: n.cps[i], score });
        }
        hits.sort((a, b) => a.score - b.score);
        hits.slice(0, 40).forEach((h) => add(h.cp));
      }
    }
    if (seq !== searchSeq) return;
    results.innerHTML = found.length
      ? found
          .slice(0, 40)
          .map((cp) => {
            const name = nameOf(cp, ucd, names) ?? 'UNASSIGNED';
            const b = ucd.block[cp];
            const g = ucd.kind[cp] === Kind.Visible ? esc(drawString(cp, ucd)) : '';
            return `<li><button type="button" data-cp="${cp}"><span class="g">${g}</span><span class="t">${esc(name)}<small>${uplus(cp)}${b ? ' · ' + esc(ucd.blocks[b - 1].name) : ''}</small></span></button></li>`;
          })
          .join('')
      : `<li class="none">Nothing by that name. Try one word, a code point like U+1F419, or paste the character.</li>`;
    results.hidden = false;
  }

  let searchTimer = 0;
  qInput.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => search(qInput.value), 120);
  });
  q<HTMLFormElement>('[data-search]').addEventListener('submit', async (e) => {
    e.preventDefault();
    await search(qInput.value);
    const first = results.querySelector<HTMLButtonElement>('button[data-cp]');
    if (first) first.click();
  });
  results.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-cp]');
    if (!b) return;
    results.hidden = true;
    qInput.blur();
    flyToCp(Number(b.dataset.cp));
  });
  qInput.addEventListener('focus', () => {
    if (qInput.value.trim() && results.innerHTML) results.hidden = false;
  });
  document.addEventListener('pointerdown', (e) => {
    if (!(e.target as HTMLElement).closest('[data-search]')) results.hidden = true;
  });

  // ---- Census -------------------------------------------------------------

  const scanLabel = q<HTMLElement>('[data-scan-label]');
  const scanBar = q<HTMLElement>('[data-scan-bar]');

  function progress(): void {
    const total = scanCps.length;
    scanLabel.textContent = `Drawing character ${fmt.format(scanned)} of ${fmt.format(total)}`;
    scanBar.style.width = `${((scanned / total) * 100).toFixed(1)}%`;
  }

  let started = 0;
  let pending = 0;

  function onScan(m: ScanMessage): void {
    if (m.type === 'chunk') {
      gl?.glyphs(m.start, m.levels);
      inkOf.set(m.ink, m.start);
      tofuOf.set(m.tofu, m.start);
      hashes.set(m.hashes, m.start);
      seen.fill(1, m.start, m.start + m.count);
      scanned += m.count;
      for (let s = m.start; s < m.start + m.count; s++) colour(scanCps[s]);
      progress();
      request();
    } else if (--pending === 0) finish();
  }

  /** Every worker is in: anything drawn the same as many others is a stand-in. */
  function finish(): void {
    const counts = new Map<number, number>();
    for (const h of hashes) counts.set(h, (counts.get(h) ?? 0) + 1);
    for (let s = 0; s < hashes.length; s++) if ((counts.get(hashes[s]) ?? 0) >= SAME_LIMIT) tofuOf[s] = 1;
    scanDone = true;
    recolour();
    census(performance.now() - started);
    if (pinnedCp >= 0) fillCard(pinnedCp);
  }

  function census(ms: number): void {
    const n = ucd.ages.length;
    const byAge = Array.from({ length: n + 1 }, () => [0, 0]);
    const byBlock = ucd.blocks.map(() => [0, 0]);
    let drawn = 0;
    for (let s = 0; s < scanCps.length; s++) {
      const cp = scanCps[s];
      const ok = tofuOf[s] ? 0 : 1;
      drawn += ok;
      byAge[ucd.age[cp]][0]++;
      byAge[ucd.age[cp]][1] += ok;
      const b = ucd.block[cp] - 1;
      if (b >= 0) {
        byBlock[b][0]++;
        byBlock[b][1] += 1 - ok;
      }
    }
    const missing = scanCps.length - drawn;
    q<HTMLElement>('[data-drawn]').textContent = fmt.format(drawn);
    q<HTMLElement>('[data-missing]').textContent = fmt.format(missing);
    q<HTMLElement>('[data-figure]').hidden = false;
    q<HTMLElement>('[data-scan]').hidden = true;
    root.dataset.phase = 'ready';
    root.dataset.scanMs = String(Math.round(ms));

    let caught = 0;
    for (let v = 1; v <= n; v++) if (byAge[v][0] && byAge[v][1] / byAge[v][0] >= 0.5) caught = v;
    const caughtEl = q<HTMLElement>('[data-caught]');
    if (caught === n)
      caughtEl.textContent = `Your fonts are up to date: they drew most of what Unicode ${ucd.ages[n - 1]} added.`;
    else if (caught > 0) {
      let since = 0;
      let sinceDrawn = 0;
      for (let v = caught + 1; v <= n; v++) {
        since += byAge[v][0];
        sinceDrawn += byAge[v][1];
      }
      const version = ucd.ages[caught - 1];
      caughtEl.textContent = `Your fonts have caught up to about Unicode ${version}, from ${YEARS[version]}. Of the ${fmt.format(since)} characters added since, they drew ${fmt.format(sinceDrawn)}.`;
    } else caughtEl.textContent = 'Your fonts drew less than half of every Unicode release.';
    caughtEl.hidden = false;

    const chart = q<HTMLElement>('[data-chart]');
    chart.innerHTML = '';
    for (let v = 1; v <= n; v++) {
      const [t, d] = byAge[v];
      const b = document.createElement('button');
      b.type = 'button';
      const version = ucd.ages[v - 1];
      b.title = `Unicode ${version} (${YEARS[version]}): ${fmt.format(t)} added, ${fmt.format(d)} drawn`;
      b.setAttribute('aria-label', b.title);
      // Bar height grows with the size of the release, on a gentle curve so small ones still show.
      b.style.height = `${(18 + 82 * Math.sqrt(t / Math.max(...byAge.slice(1).map((x) => x[0])))).toFixed(1)}%`;
      const i = document.createElement('i');
      i.style.height = `${t ? ((d / t) * 100).toFixed(1) : 0}%`;
      b.append(i);
      b.addEventListener('click', () => {
        stopPlaying();
        setCutoff(v);
      });
      chart.append(b);
    }

    const gaps = byBlock
      .map(([t, m], i) => ({ i, t, m }))
      .filter((g) => g.m > 0)
      .sort((a, b) => b.m - a.m)
      .slice(0, 12);
    q<HTMLElement>('[data-gaps]').innerHTML = gaps.length
      ? gaps
          .map(
            (g) =>
              `<li><button type="button" data-block="${g.i}"><span>${esc(ucd.blocks[g.i].name)}</span><span class="n">${fmt.format(g.m)} of ${fmt.format(g.t)}</span></button></li>`,
          )
          .join('')
      : '<li>None. This device drew every character it was asked to.</li>';
    const more = q<HTMLButtonElement>('[data-more]');
    more.hidden = false;
  }

  q<HTMLElement>('[data-gaps]').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-block]');
    if (b) flyToBlock(Number(b.dataset.block));
  });

  const more = q<HTMLButtonElement>('[data-more]');
  const panel = q<HTMLElement>('[data-panel]');
  more.addEventListener('click', () => {
    const open = panel.hidden;
    panel.hidden = !open;
    more.setAttribute('aria-expanded', String(open));
  });

  // ---- Start --------------------------------------------------------------

  function resize(): void {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    const r = mapEl.getBoundingClientRect();
    const w = Math.max(1, Math.round(r.width * dpr));
    const h = Math.max(1, Math.round(r.height * dpr));
    const changed = w !== width || h !== height;
    width = w;
    height = h;
    glCanvas.width = w;
    glCanvas.height = h;
    const ins = insets();
    const next = layoutFor(r.width - ins.l - ins.r, r.height - ins.t - ins.b);
    const refit = next.cols !== layout.cols || !ready;
    layout = next;
    if (refit) fit(false);
    else if (changed) clampView();
    request();
  }

  let ready = false;

  async function boot(): Promise<void> {
    const text = await fetch(ucdUrl).then((r) => {
      if (!r.ok) throw new Error(`database: ${r.status}`);
      return r.text();
    });
    ucd = parseUcd(text);
    cutoff = ucd.ages.length;
    yearInput.max = String(ucd.ages.length);

    for (let cp = 0; cp < MAX; cp++) texOf[cp] = texIndex(cp);
    const scan: number[] = [];
    let assigned = 0;
    totals = new Array(ucd.ages.length + 1).fill(0);
    for (let cp = 0; cp < MAX; cp++) {
      const k = ucd.kind[cp];
      if (k === Kind.Visible) {
        slotOf[cp] = scan.length;
        scan.push(cp);
      }
      if (k === Kind.Visible || k === Kind.Quiet) {
        assigned++;
        totals[ucd.age[cp]]++;
      }
    }
    for (let v = 1; v < totals.length; v++) totals[v] += totals[v - 1];
    scanCps = Int32Array.from(scan);
    inkOf = new Uint8Array(scanCps.length);
    tofuOf = new Uint8Array(scanCps.length);
    seen = new Uint8Array(scanCps.length);
    hashes = new Uint32Array(scanCps.length);
    for (let cp = 0; cp < MAX; cp++) cells[texOf[cp]] = ((slotOf[cp] + 1) & 0xfffff) | (ucd.block[cp] << 20);
    q<HTMLElement>('[data-assigned]').textContent = fmt.format(assigned);

    const tints = scriptTints(ucd.scripts);
    scriptCols = tints;
    fontCols = tints.map(drawnTint);
    ageCols = [SHEET, ...ucd.ages.map((_, i) => ageTint(i + 1, ucd.ages.length))];

    const ticks = q<HTMLElement>('[data-ticks]');
    const marks = ['1.1', '4.0', '6.0', '10.0', '15.0', ucd.ages[ucd.ages.length - 1]];
    ticks.innerHTML = marks
      .map((v) => {
        const i = ucd.ages.indexOf(v);
        return i < 0 ? '' : `<span style="left:${((i / (ucd.ages.length - 1)) * 100).toFixed(2)}%">${YEARS[v]}</span>`;
      })
      .join('');
    when.innerHTML = `<b>Unicode ${ucd.ages[ucd.ages.length - 1]}</b> <span>${YEARS[ucd.ages[ucd.ages.length - 1]]} · ${fmt.format(totals[ucd.ages.length])} characters</span>`;

    try {
      gl = new MapGL(glCanvas, Math.ceil(scanCps.length / PER_LAYER));
      const cs = getComputedStyle(root);
      setFonts(cs.getPropertyValue('--sans').trim(), cs.getPropertyValue('--mono').trim());
      overlay = new Overlay(inkCanvas, ucd);
      overlay.prepare();
      gl.cellInfo(cells);
    } catch (err) {
      console.error(err);
      gl = null;
      q<HTMLElement>('[data-unsupported]').hidden = false;
    }
    recolour();
    ready = true;
    resize();
    root.dataset.phase = 'scanning';
    progress();

    document.fonts?.ready.then(() => {
      const cs = getComputedStyle(root);
      setFonts(cs.getPropertyValue('--sans').trim(), cs.getPropertyValue('--mono').trim());
      overlay?.prepare();
      request();
    });

    const hash = decodeURIComponent(location.hash.slice(1));
    const deep = hash.match(/^U\+([0-9A-F]{4,6})$/i);
    if (deep) {
      const cp = parseInt(deep[1], 16);
      if (cp < MAX) setTimeout(() => flyToCp(cp), 400);
    }

    census0();
  }

  /**
   * Start the census. The chunks are dealt out to several workers in turn, so
   * the map still fills in roughly in order; a worker that can't draw text
   * hands its share back to the page, which draws it in short slices.
   */
  function census0(): void {
    // Runs of four unassigned neighbours, from blocks in several planes and scripts.
    const probes: number[] = [];
    for (const base of [0x0370, 0x0590, 0x1ab0, 0x10000, 0x10780, 0x1f650, 0x2fa20, 0x30000, 0xe0080, 0x40000]) {
      let found = 0;
      for (let cp = base; cp < base + 0x1000 && found < 4; cp++)
        if (ucd.kind[cp] === Kind.Unassigned) {
          probes.push(cp);
          found++;
        }
    }
    const marks = Uint8Array.from(scanCps, (cp) => ucd.mark[cp]);
    const chunkCount = Math.ceil(scanCps.length / CHUNK);
    const input = (chunks: number[]): ScanInput => ({
      cps: scanCps,
      marks,
      probes: Int32Array.from(probes),
      chunks: Int32Array.from(chunks),
    });
    started = performance.now();

    const inPage = (chunks: number[]) => {
      if (!chunks.length) return;
      pending++;
      const scanner = new Scanner(input(chunks), document.createElement('canvas'));
      const tick = () => {
        for (const m of scanner.step(12)) onScan(m);
        if (!scanner.done) setTimeout(tick, 0);
      };
      tick();
    };
    const all = Array.from({ length: chunkCount }, (_, i) => i);
    if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') return inPage(all);

    const n = Math.max(1, Math.min(6, (navigator.hardwareConcurrency || 4) - 1, chunkCount));
    for (let w = 0; w < n; w++) {
      const mine = all.filter((c) => c % n === w);
      pending++;
      let handedBack = false;
      const handBack = (worker?: Worker) => {
        if (handedBack) return;
        handedBack = true;
        worker?.terminate();
        pending--;
        inPage(mine.filter((c) => !seen[c * CHUNK]));
      };
      try {
        const worker = new Worker(new URL('./_worker.ts', import.meta.url), { type: 'module', name: `census-${w}` });
        worker.onmessage = (e: MessageEvent<ScanMessage | { type: 'error'; message: string }>) => {
          const m = e.data;
          if (m.type === 'error') {
            console.warn('census worker:', m.message);
            handBack(worker);
            return;
          }
          if (m.type === 'done') worker.terminate();
          onScan(m);
        };
        worker.onerror = () => handBack(worker);
        worker.postMessage(input(mine));
      } catch {
        handBack();
      }
    }
  }

  new ResizeObserver(() => resize()).observe(mapEl);
  new ResizeObserver(() => {
    // The drawer covers the map for a moment; it doesn't move it.
    if (ready && !touched && width / dpr <= 720 && panel.hidden) fit(false);
  }).observe(q<HTMLElement>('.title'));
  boot().catch((err) => {
    console.error(err);
    scanLabel.textContent = 'The character database did not load. Reload the page to try again.';
  });

  // Exposed for checks.
  (window as unknown as { __tofu: unknown }).__tofu = {
    view,
    get layout() {
      return layout;
    },
    get scanned() {
      return scanned;
    },
    get done() {
      return scanDone;
    },
    get counts() {
      let t = 0;
      for (let s = 0; s < tofuOf.length; s++) t += tofuOf[s];
      return { total: scanCps.length, tofu: t };
    },
    tofuAt: (cp: number) => (slotOf[cp] >= 0 ? tofuOf[slotOf[cp]] : -1),
    why: (cp: number) => {
      const s = slotOf[cp];
      if (s < 0) return null;
      let same = 0;
      for (const h of hashes) if (h === hashes[s]) same++;
      return { slot: s, tofu: tofuOf[s], ink: inkOf[s], hash: hashes[s], same };
    },
    clusters: () => {
      const m = new Map<number, number[]>();
      hashes.forEach((h, s) => {
        if (!m.has(h)) m.set(h, []);
        m.get(h)!.push(s);
      });
      return [...m.values()]
        .filter((v) => v.length >= 6)
        .sort((a, b) => b.length - a.length)
        .map((v) => ({
          n: v.length,
          tofu: tofuOf[v[0]],
          ink: inkOf[v[0]],
          cps: v.slice(0, 6).map((s) => scanCps[s].toString(16)),
        }));
    },
    flyToCp,
    flyToBlock,
    blockIndex: (name: string) => ucd.blocks.findIndex((b) => b.name === name),
    fit,
    zoomAt,
    setCutoff,
  };
}
