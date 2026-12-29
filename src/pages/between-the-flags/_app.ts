// Wiring: the day's beach, the board of calls, looking around, and what happens when you find someone.

import { generate, WORLD_H, WORLD_W, type Item, type Person, type World } from './_world';
import { makeCalls, type Call } from './_calls';
import { Scene, step } from './_scene';
import { Rng, clamp, dayKey, hashString, parseDayKey, shiftDay } from './_rng';
import * as S from './_sound';

const OPEN_AT_ONCE = 3;

interface Progress {
  /** Index of each call's current stage; equal to its stage count when done. */
  stage: Record<string, number>;
  /** Ids found so far in stages that need every id. */
  partial: Record<string, number[]>;
  /** Ids found per call, to restore the rings. */
  found: Record<string, number[]>;
  revealed: number;
  elapsed: number;
  hints: number;
  started: boolean;
  finished: boolean;
}

function freshProgress(): Progress {
  return {
    stage: {},
    partial: {},
    found: {},
    revealed: OPEN_AT_ONCE,
    elapsed: 0,
    hints: 0,
    started: false,
    finished: false,
  };
}

function storageKey(day: string): string {
  return 'between-the-flags:' + day;
}

function loadProgress(day: string): Progress {
  try {
    const raw = localStorage.getItem(storageKey(day));
    if (!raw) return freshProgress();
    return { ...freshProgress(), ...(JSON.parse(raw) as Partial<Progress>) };
  } catch {
    return freshProgress();
  }
}

function saveProgress(day: string, p: Progress): void {
  try {
    localStorage.setItem(storageKey(day), JSON.stringify(p));
  } catch {
    // Private mode: progress lasts as long as the tab.
  }
}

function fmtTime(sec: number): string {
  const s = Math.floor(sec);
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

function fmtDay(key: string): string {
  const d = parseDayKey(key);
  if (!d) return key;
  return d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
}

export function start(root: HTMLElement): void {
  const canvas = root.querySelector<HTMLCanvasElement>('[data-beach]');
  const board = root.querySelector<HTMLElement>('[data-board]');
  const list = root.querySelector<HTMLOListElement>('[data-calls]');
  const map = root.querySelector<HTMLCanvasElement>('[data-map]');
  if (!canvas || !board || !list || !map) return;

  const today = dayKey(new Date());
  const params = new URLSearchParams(location.search);
  const asked = params.get('day');
  const day = asked && parseDayKey(asked) && asked <= today ? asked : today;

  const world = generate(day);
  const calls = makeCalls(world, new Rng(hashString('calls:' + day)));
  const scene = new Scene(canvas, world);
  const markerFamily = getComputedStyle(root).getPropertyValue('--font-flags-marker').trim();
  if (markerFamily) scene.messageFont = markerFamily;
  scene.sortItems();

  const progress = loadProgress(day);
  const found = new Set<number>();
  const debug = params.has('debug');

  // ----- Board: date, conditions, and the calls -----
  const set = (sel: string, text: string) => {
    const el = root.querySelector<HTMLElement>(sel);
    if (el) el.textContent = text;
  };
  set('[data-date]', fmtDay(day));
  set('[data-air]', `${world.cond.air}°C`);
  set('[data-water]', `${world.cond.water}°C`);
  set('[data-wind]', `${world.cond.windFrom} ${world.cond.windKnots} kn`);
  set('[data-tide]', world.cond.tideTime);
  set('[data-crowd]', `about ${Math.round(world.people.length / 10) * 10}`);
  set('[data-total]', String(calls.length));
  const prev = root.querySelector<HTMLAnchorElement>('[data-prev]');
  const next = root.querySelector<HTMLAnchorElement>('[data-next]');
  if (prev) prev.href = `?day=${shiftDay(day, -1)}`;
  if (next) {
    if (day < today) {
      const n = shiftDay(day, 1);
      next.href = n === today ? location.pathname : `?day=${n}`;
      next.hidden = false;
    } else {
      next.hidden = true;
    }
  }
  if (day !== today) root.dataset.past = '';

  const isDone = (c: Call) => (progress.stage[c.id] ?? 0) >= c.stages.length;
  const openCalls = () => calls.slice(0, progress.revealed).filter((c) => !isDone(c));

  let t = 0;
  const callEls = new Map<string, HTMLLIElement>();
  const renderCalls = (fresh?: string) => {
    list.replaceChildren();
    callEls.clear();
    calls.slice(0, progress.revealed).forEach((c, i) => {
      const li = document.createElement('li');
      li.className = 'call';
      li.dataset.call = c.id;
      const num = document.createElement('span');
      num.className = 'num';
      num.textContent = String(i + 1);
      const text = document.createElement('p');
      text.className = 'text';
      const stageIndex = Math.min(progress.stage[c.id] ?? 0, c.stages.length - 1);
      const done = isDone(c);
      if (done) {
        li.classList.add('done');
        text.textContent = c.done;
      } else {
        text.textContent = c.stages[stageIndex].text;
        const need = c.stages[stageIndex];
        if (need.all && need.ids.length > 1) {
          const got = (progress.partial[c.id] ?? []).length;
          const tally = document.createElement('span');
          tally.className = 'tally';
          tally.textContent = ` (${got} of ${need.ids.length})`;
          text.append(tally);
        }
      }
      li.append(num, text);
      if (!done) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'look';
        b.textContent = 'Binoculars';
        b.title = 'Look through the binoculars: narrows down where to search';
        b.addEventListener('click', () => useHint(c));
        li.append(b);
      }
      if (c.id === fresh) li.classList.add('fresh');
      list.append(li);
      callEls.set(c.id, li);
    });
    const doneCount = calls.filter(isDone).length;
    set('[data-count]', String(doneCount));
    root.dataset.state = progress.finished ? 'finished' : progress.started ? 'playing' : 'intro';
    // Keep the newest call, or the end of the shift, in sight on the board.
    const show = progress.finished ? root.querySelector('.finished') : fresh ? callEls.get(fresh) : null;
    if (show) window.requestAnimationFrame(() => show.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  };

  // ----- Camera -----
  let viewW = 0;
  let viewH = 0;
  /** The part of the screen not covered by the board: where things should land when we look at them. */
  const focus = () => {
    const r = board.getBoundingClientRect();
    const wide = viewW > 820;
    if (wide) return { x: (viewW - (viewW - r.left)) / 2, y: viewH / 2, w: r.left, h: viewH };
    return { x: viewW / 2, y: r.top / 2, w: viewW, h: r.top };
  };
  const minScale = () => {
    const f = focus();
    return Math.max(f.w / (WORLD_W + 8), f.h / (WORLD_H + 4));
  };
  const maxScale = 95;
  /** Keep the beach in view, letting either end come out from behind the board. */
  const clampCam = () => {
    const c = scene.cam;
    const f = focus();
    c.s = clamp(c.s, minScale(), maxScale);
    const loX = -4 + viewW / 2 / c.s;
    const hiX = WORLD_W + 4 - (f.w - viewW / 2) / c.s;
    const loY = -3 + viewH / 2 / c.s;
    const hiY = WORLD_H - (f.h - viewH / 2) / c.s;
    c.x = loX <= hiX ? clamp(c.x, loX, hiX) : (loX + hiX) / 2;
    c.y = loY <= hiY ? clamp(c.y, loY, hiY) : (loY + hiY) / 2;
  };
  let glide: { x0: number; y0: number; s0: number; x1: number; y1: number; s1: number; t0: number; d: number } | null =
    null;
  /** Put world point (x, y) at the centre of the uncovered part of the screen, at scale s. */
  const lookAt = (x: number, y: number, s: number, dur = 0.9) => {
    const f = focus();
    const cx = x + (viewW / 2 - f.x) / s;
    const cy = y + (viewH / 2 - f.y) / s;
    if (dur <= 0) {
      scene.cam.x = cx;
      scene.cam.y = cy;
      scene.cam.s = s;
      clampCam();
      return;
    }
    glide = { x0: scene.cam.x, y0: scene.cam.y, s0: scene.cam.s, x1: cx, y1: cy, s1: s, t0: t, d: dur };
  };
  const zoomAround = (px: number, py: number, factor: number) => {
    const before = scene.toWorld(px, py);
    scene.cam.s = clamp(scene.cam.s * factor, minScale(), maxScale);
    const after = scene.toWorld(px, py);
    scene.cam.x += before.x - after.x;
    scene.cam.y += before.y - after.y;
    clampCam();
    scene.noteZoom(performance.now());
  };

  const resize = () => {
    const r = canvas.getBoundingClientRect();
    viewW = r.width;
    viewH = r.height;
    scene.resize(viewW, viewH, Math.min(2, window.devicePixelRatio || 1));
    clampCam();
  };
  new ResizeObserver(resize).observe(canvas);
  resize();
  {
    const f = focus();
    const s = clamp(f.w / 48, 13, 30);
    lookAt(world.tower.x, world.tower.y + 8, s, 0);
  }

  // ----- Finding -----
  const markFor = (id: number, born: number) => {
    const it = world.byId.get(id);
    if (!it) return;
    const b = scene.bounds(it);
    if (!b) return;
    scene.marks.push({ x: b.x, y: b.y, r: b.r, born, seed: id % 17, follow: id });
  };

  const payoff = (c: Call, instant: boolean) => {
    const get = (id: number) => world.byId.get(id);
    switch (c.type) {
      case 'lost-child': {
        const child = get(c.actors[0]) as Person;
        const parent = get(c.actors[1]) as Person;
        const spot = { x: parent.x - 0.9, y: parent.y + 0.35 };
        child.dynamic = true;
        parent.dynamic = true;
        if (instant) {
          child.x = spot.x;
          child.y = spot.y;
          child.home = spot;
        } else {
          child.goal = spot;
          child.pose = 'running';
          child.goalPose = 'standing';
          parent.waving = 5;
        }
        break;
      }
      case 'described':
      case 'twins':
        for (const id of c.actors) {
          const p = get(id) as Person;
          if (p.pose === 'lying' || p.pose === 'prone') {
            p.pose = 'sitting';
            p.heading = Math.PI / 2;
          }
          if (!instant) {
            p.dynamic = true;
            p.waving = 4;
          }
        }
        break;
      case 'outside-flags': {
        const p = get(c.actors[0]) as Person;
        const tx = clamp(p.x, world.flags[0] + 4, world.flags[1] - 4);
        if (instant) {
          p.x = tx;
          p.home = { x: tx, y: p.y };
        } else {
          p.goal = { x: tx, y: p.y - 2 };
          p.goalPose = 'swimming';
        }
        break;
      }
      case 'sunburn': {
        const p = get(c.actors[0]) as Person;
        p.pose = 'sitting';
        p.heading = Math.PI / 2 + 0.2;
        p.hat = 'sunhat';
        p.hatColor = 'white';
        p.asleep = false;
        p.burn = 0.4;
        break;
      }
      case 'gull': {
        const g = get(c.actors[0]);
        if (g && g.kind === 'gull') {
          if (instant) {
            scene.hide(g.id);
          } else {
            g.flying = true;
            g.alt = 0.5;
            g.vx = 3.5;
            g.vy = 4.5;
            g.heading = Math.atan2(g.vy, g.vx);
            g.thief = false;
          }
        }
        break;
      }
      case 'loose-dog': {
        const d = get(c.actors[0]);
        const owner = get(c.actors[1]) as Person;
        if (d && d.kind === 'dog') {
          d.loose = false;
          d.path = null;
          if (instant) {
            d.x = owner.x + 0.9;
            d.y = owner.y + 0.6;
          } else {
            d.goal = { x: owner.x + 0.9, y: owner.y + 0.6 };
            owner.dynamic = true;
            owner.waving = 5;
          }
        }
        break;
      }
      default:
        break;
    }
    scene.sortItems();
  };

  const finishShift = () => {
    progress.finished = true;
    saveProgress(day, progress);
    const time = fmtTime(progress.elapsed);
    set('[data-time]', time);
    set(
      '[data-hints]',
      progress.hints === 0
        ? 'without the binoculars'
        : progress.hints === 1
          ? 'binoculars once'
          : `binoculars ${progress.hints} times`,
    );
    renderCalls();
  };

  const tryFind = (items: Item[]): boolean => {
    for (const c of openCalls()) {
      const si = progress.stage[c.id] ?? 0;
      const stage = c.stages[si];
      const hit = items.slice(0, 4).find((it) => stage.ids.includes(it.id) && !found.has(it.id));
      if (!hit) continue;
      found.add(hit.id);
      (progress.found[c.id] ??= []).push(hit.id);
      markFor(hit.id, t);
      S.tick();
      let advanced = true;
      if (stage.all) {
        const got = (progress.partial[c.id] ??= []);
        got.push(hit.id);
        advanced = stage.ids.every((id) => got.includes(id));
      }
      if (advanced) {
        progress.stage[c.id] = si + 1;
        if (progress.stage[c.id] >= c.stages.length) {
          if (c.type === 'outside-flags') S.whistle();
          payoff(c, false);
          // The next call comes over the radio.
          if (progress.revealed < calls.length) {
            window.setTimeout(() => {
              progress.revealed = Math.min(calls.length, progress.revealed + 1);
              saveProgress(day, progress);
              S.chime();
              renderCalls(calls[progress.revealed - 1]?.id);
            }, 1400);
          }
          if (calls.every(isDone)) window.setTimeout(finishShift, 900);
        } else {
          window.setTimeout(() => S.chime(), 500);
        }
      }
      saveProgress(day, progress);
      renderCalls(advanced && !isDone(c) ? c.id : undefined);
      return true;
    }
    return false;
  };

  const useHint = (c: Call) => {
    const si = Math.min(progress.stage[c.id] ?? 0, c.stages.length - 1);
    const h = c.stages[si].hint;
    progress.hints++;
    saveProgress(day, progress);
    const f = focus();
    const s = clamp((Math.min(f.w, f.h) * 0.8) / (h.r * 2), minScale(), 40);
    lookAt(h.x, h.y, s, 0.9);
    window.setTimeout(() => {
      scene.hint = { x: h.x, y: h.y, r: h.r, born: t };
    }, 650);
  };

  // Restore a day already under way.
  for (const c of calls) {
    for (const id of progress.found[c.id] ?? []) {
      found.add(id);
      markFor(id, -10);
    }
    if (isDone(c)) payoff(c, true);
  }
  if (progress.finished) finishShift();
  renderCalls();

  // ----- Looking around -----
  const pointers = new Map<number, { x: number; y: number }>();
  let dragMoved = 0;
  let pinch: { d: number; cx: number; cy: number } | null = null;
  let velocity = { x: 0, y: 0 };
  let lastMove = 0;
  canvas.addEventListener('pointerdown', (e) => {
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // Synthetic pointers can't be captured.
    }
    pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
    dragMoved = 0;
    glide = null;
    velocity = { x: 0, y: 0 };
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    const dx = e.offsetX - p.x;
    const dy = e.offsetY - p.y;
    p.x = e.offsetX;
    p.y = e.offsetY;
    if (pointers.size === 2 && pinch) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const cx = (a.x + b.x) / 2;
      const cy = (a.y + b.y) / 2;
      zoomAround(cx, cy, d / pinch.d);
      scene.cam.x -= (cx - pinch.cx) / scene.cam.s;
      scene.cam.y -= (cy - pinch.cy) / scene.cam.s;
      clampCam();
      pinch = { d, cx, cy };
      dragMoved += 10;
      return;
    }
    dragMoved += Math.abs(dx) + Math.abs(dy);
    scene.cam.x -= dx / scene.cam.s;
    scene.cam.y -= dy / scene.cam.s;
    clampCam();
    const now = performance.now();
    const dtm = Math.max(1, now - lastMove);
    velocity = { x: (dx / dtm) * 16, y: (dy / dtm) * 16 };
    lastMove = now;
    if (dragMoved > 6) root.dataset.dragging = '';
  });
  const endPointer = (e: PointerEvent) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    delete root.dataset.dragging;
    if (pointers.size === 0 && dragMoved <= 6) {
      tap(e.offsetX, e.offsetY);
    }
    if (performance.now() - lastMove > 60) velocity = { x: 0, y: 0 };
  };
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', (e) => {
    pointers.delete(e.pointerId);
    pinch = null;
  });
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      glide = null;
      const k = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0016));
      zoomAround(e.offsetX, e.offsetY, k);
    },
    { passive: false },
  );
  canvas.addEventListener('dblclick', (e) => {
    const p = scene.toWorld(e.offsetX, e.offsetY);
    lookAt(p.x, p.y, Math.min(maxScale, scene.cam.s * 2), 0.45);
  });

  const tap = (px: number, py: number) => {
    if (!progress.started) beginShift();
    const items = scene.pick(px, py);
    if (items.length && tryFind(items)) return;
    const wp = scene.toWorld(px, py);
    scene.ripples.push({ x: wp.x, y: wp.y, born: t });
    const first = items[0];
    if (first && first.kind === 'gull' && !first.flying && !first.thief) {
      // Gulls don't like being pointed at.
      first.flying = true;
      first.alt = 0.4;
      const a = Math.atan2(first.y - wp.y, first.x - wp.x) + (Math.random() - 0.5);
      first.vx = Math.cos(a) * 4;
      first.vy = Math.sin(a) * 4;
    }
    if (Math.abs(wp.x - world.van.x) < 2.3 && wp.y > world.van.y - 2.2 && wp.y < world.van.y + 1.2) S.vanTune();
  };

  // Keyboard.
  window.addEventListener('keydown', (e) => {
    const tag = (e.target as HTMLElement).tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || e.ctrlKey || e.metaKey || e.altKey) return;
    if ((tag === 'BUTTON' || tag === 'A') && (e.key === ' ' || e.key === 'Enter')) return;
    const stepPx = 80 / scene.cam.s;
    if (e.key === 'ArrowLeft') scene.cam.x -= stepPx;
    else if (e.key === 'ArrowRight') scene.cam.x += stepPx;
    else if (e.key === 'ArrowUp') scene.cam.y -= stepPx;
    else if (e.key === 'ArrowDown') scene.cam.y += stepPx;
    else if (e.key === '+' || e.key === '=') zoomAround(viewW / 2, viewH / 2, 1.25);
    else if (e.key === '-' || e.key === '_') zoomAround(viewW / 2, viewH / 2, 0.8);
    else return;
    e.preventDefault();
    glide = null;
    clampCam();
  });

  root.querySelectorAll<HTMLButtonElement>('[data-zoom]').forEach((b) =>
    b.addEventListener('click', () => {
      const f = focus();
      glide = null;
      zoomAround(f.x, f.y, b.dataset.zoom === 'in' ? 1.6 : 1 / 1.6);
    }),
  );

  // Sound toggle.
  const soundBtn = root.querySelector<HTMLButtonElement>('[data-sound]');
  const soundPref = (() => {
    try {
      return localStorage.getItem('between-the-flags:sound') !== 'off';
    } catch {
      return true;
    }
  })();
  S.setSound(false);
  let soundWanted = soundPref;
  const showSound = () => {
    if (soundBtn) {
      soundBtn.setAttribute('aria-pressed', String(soundWanted));
      soundBtn.textContent = soundWanted ? 'Sound on' : 'Sound off';
    }
  };
  showSound();
  soundBtn?.addEventListener('click', () => {
    soundWanted = !soundWanted;
    S.setSound(soundWanted);
    try {
      localStorage.setItem('between-the-flags:sound', soundWanted ? 'on' : 'off');
    } catch {
      // ignore
    }
    showSound();
  });

  // ----- Starting a shift -----
  const beginShift = () => {
    if (progress.started) return;
    progress.started = true;
    saveProgress(day, progress);
    S.setSound(soundWanted);
    S.chime();
    renderCalls(calls[0]?.id);
  };
  root.querySelector<HTMLButtonElement>('[data-start]')?.addEventListener('click', () => {
    S.setSound(soundWanted);
    beginShift();
  });
  if (progress.started) S.setSound(false);
  // Any first gesture lets the sound start, if it's wanted.
  const firstGesture = () => {
    if (soundWanted && progress.started) S.setSound(true);
    window.removeEventListener('pointerdown', firstGesture);
    window.removeEventListener('keydown', firstGesture);
  };
  window.addEventListener('pointerdown', firstGesture);
  window.addEventListener('keydown', firstGesture);

  // Share.
  root.querySelector<HTMLButtonElement>('[data-share]')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget as HTMLButtonElement;
    const text = `Between the flags, ${fmtDay(day)}: ${calls.length} calls in ${fmtTime(progress.elapsed)}, ${
      progress.hints === 0
        ? 'no binoculars'
        : progress.hints === 1
          ? 'binoculars once'
          : `binoculars ${progress.hints} times`
    }.\n${location.origin}${location.pathname}${day === today ? '' : `?day=${day}`}`;
    try {
      await navigator.clipboard.writeText(text);
      btn.textContent = 'Copied';
    } catch {
      btn.textContent = 'Copy failed';
    }
    window.setTimeout(() => (btn.textContent = 'Copy my shift'), 2000);
  });

  // Board fold on phones.
  root.querySelector<HTMLButtonElement>('[data-fold]')?.addEventListener('click', (e) => {
    const b = e.currentTarget as HTMLButtonElement;
    const folded = board.toggleAttribute('data-folded');
    b.setAttribute('aria-expanded', String(!folded));
    b.textContent = folded ? 'Show the board' : 'Fold the board';
    window.setTimeout(resize, 320);
  });

  // ----- Map -----
  const mapCtx = map.getContext('2d');
  const mapBase = document.createElement('canvas');
  const paintMapBase = () => {
    const r = map.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    map.width = Math.max(1, Math.round(r.width * dpr));
    map.height = Math.max(1, Math.round(r.height * dpr));
    mapBase.width = map.width;
    mapBase.height = map.height;
    scene.paintMap(mapBase);
  };
  new ResizeObserver(paintMapBase).observe(map);
  paintMapBase();
  const drawMap = () => {
    if (!mapCtx || !map.width) return;
    mapCtx.setTransform(1, 0, 0, 1, 0, 0);
    mapCtx.clearRect(0, 0, map.width, map.height);
    mapCtx.drawImage(mapBase, 0, 0);
    const k = map.width / WORLD_W;
    const f = focus();
    const tl = scene.toWorld(0, 0);
    const br = scene.toWorld(f.w, f.h);
    const x0 = clamp(tl.x, 0, WORLD_W) * k;
    const y0 = clamp(tl.y, 0, WORLD_H) * k;
    const x1 = clamp(br.x, 0, WORLD_W) * k;
    const y1 = clamp(br.y, 0, WORLD_H) * k;
    mapCtx.strokeStyle = '#d4242a';
    mapCtx.lineWidth = Math.max(1.5, map.width / 220);
    const lw = mapCtx.lineWidth / 2;
    mapCtx.strokeRect(
      Math.max(lw, x0),
      Math.max(lw, y0),
      Math.min(map.width - lw, x1) - Math.max(lw, x0),
      Math.min(map.height - lw, y1) - Math.max(lw, y0),
    );
    mapCtx.fillStyle = '#d4242a';
    for (const m of scene.marks) {
      mapCtx.beginPath();
      mapCtx.arc(m.x * k, m.y * k, Math.max(2, map.width / 120), 0, Math.PI * 2);
      mapCtx.fill();
    }
  };
  const mapTo = (e: PointerEvent) => {
    const r = map.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * WORLD_W;
    const y = ((e.clientY - r.top) / r.height) * (map.height / map.width) * WORLD_W;
    glide = null;
    lookAt(x, y, scene.cam.s, 0);
  };
  let mapDrag = false;
  map.addEventListener('pointerdown', (e) => {
    mapDrag = true;
    try {
      map.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    mapTo(e);
  });
  map.addEventListener('pointermove', (e) => {
    if (mapDrag) mapTo(e);
  });
  map.addEventListener('pointerup', () => (mapDrag = false));

  // ----- Loop -----
  let last = performance.now();
  let hidden = document.hidden;
  document.addEventListener('visibilitychange', () => {
    hidden = document.hidden;
    if (hidden) S.suspend();
    else if (soundWanted && progress.started) S.resume();
    last = performance.now();
  });
  let lastSave = 0;
  const loop = (now: number) => {
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    if (!hidden) {
      t += dt;
      if (progress.started && !progress.finished) {
        progress.elapsed += dt;
        set('[data-clock]', fmtTime(progress.elapsed));
        if (t - lastSave > 5) {
          lastSave = t;
          saveProgress(day, progress);
        }
      }
      if (glide) {
        const u = clamp((t - glide.t0) / glide.d, 0, 1);
        const e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
        // Zoom in log space so the glide feels even.
        scene.cam.s = Math.exp(Math.log(glide.s0) + (Math.log(glide.s1) - Math.log(glide.s0)) * e);
        scene.cam.x = glide.x0 + (glide.x1 - glide.x0) * e;
        scene.cam.y = glide.y0 + (glide.y1 - glide.y0) * e;
        clampCam();
        scene.noteZoom(now);
        if (u >= 1) glide = null;
      } else if (pointers.size === 0 && (Math.abs(velocity.x) > 0.05 || Math.abs(velocity.y) > 0.05)) {
        scene.cam.x -= velocity.x / scene.cam.s;
        scene.cam.y -= velocity.y / scene.cam.s;
        velocity.x *= 0.9;
        velocity.y *= 0.9;
        clampCam();
      }
      step(world, dt, t, scene);
      for (const m of scene.marks) {
        if (m.follow === undefined) continue;
        const it = world.byId.get(m.follow);
        const b = it ? scene.bounds(it) : null;
        if (b) {
          m.x = b.x;
          m.y = b.y;
        }
      }
      scene.frame(t, now);
      drawMap();
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);

  if (debug) {
    (window as unknown as { btf: unknown }).btf = { world, calls, scene, progress, lookAt, tryFind, t: () => t };
  }
  root.dataset.ready = '';
}

export type { World };
