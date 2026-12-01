// The kaleidoscope's wiring: the settings, turning the tube by hand, wheel, keys, or tilt, and
// the frame loop that steps the glass, paints the cell, and traces the eyepiece.

import { build, seamInfo, DETENTS, type Settings, type System, type Triangle } from './_mirrors';
import { createScope } from './_scope';
import { createCell, makeGlass, type Cell, type Fill } from './_cell';
import { createPainter } from './_glass';
import { createSound } from './_sound';
import { createEndview } from './_endview';

const SPIN = 0.11; // rad/s when turning slowly by itself

function words(n: number): string {
  const w = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
  return n < w.length ? w[n] : String(n);
}

function start(root: HTMLElement) {
  const view = root.querySelector<HTMLCanvasElement>('[data-view]')!;
  const scopeEl = root.querySelector<HTMLElement>('[data-scope]')!;
  const knurl = root.querySelector<HTMLElement>('[data-knurl]')!;
  const hint = root.querySelector<HTMLElement>('[data-hint]');
  const fallback = root.querySelector<HTMLElement>('[data-fallback]');
  const angleIn = root.querySelector<HTMLInputElement>('[data-angle]')!;
  const angleOut = root.querySelector<HTMLOutputElement>('[data-angle-out]')!;
  const angleNote = root.querySelector<HTMLElement>('[data-angle-note]')!;
  const taperIn = root.querySelector<HTMLInputElement>('[data-taper]')!;
  const taperOut = root.querySelector<HTMLOutputElement>('[data-taper-out]')!;
  const spinBtn = root.querySelector<HTMLButtonElement>('[data-spin]')!;
  const tiltBtn = root.querySelector<HTMLButtonElement>('[data-tilt]')!;
  const soundBtn = root.querySelector<HTMLButtonElement>('[data-sound]')!;

  const scope = createScope(view);
  if (!scope) {
    if (fallback) fallback.hidden = false;
    return;
  }

  const params = new URLSearchParams(location.search);
  const seedParam = Number(params.get('seed'));
  let seed = Number.isFinite(seedParam) && seedParam > 0 ? seedParam : Math.floor(Math.random() * 1e9);

  const settings: Settings = { system: 'two', angle: 30, triangle: '60-60-60', taper: 3 };
  let fill: Fill = 'glass';
  let tube = build(settings);
  scope.setTube(tube);

  let painter = createPainter(1024);
  let cell: Cell = createCell(makeGlass(seed, fill), fill, seed);
  painter.setCell(cell);
  const sound = createSound();

  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let rot = 0;
  let rotVel = 0;
  let spinning = !reduced;
  let dragging = false;
  let tilt: { x: number; y: number } | null = null;
  let cellDirty = true;
  let viewDirty = true;
  let lastRot = NaN;
  let touched = false;

  const endview = createEndview(root.querySelector<SVGSVGElement>('[data-endview]')!, (deg) => setAngle(deg));

  const press = (sel: string, attr: string, val: string) => {
    root
      .querySelectorAll<HTMLButtonElement>(sel)
      .forEach((b) => b.setAttribute('aria-pressed', String(b.getAttribute(attr) === val)));
  };

  const retube = () => {
    tube = build(settings);
    scope.setTube(tube);
    endview.draw(tube, settings);
    viewDirty = true;
  };

  const setAngle = (deg: number) => {
    // Snap to the nearest angle that closes the seams when close to one.
    for (const d of DETENTS) if (Math.abs(deg - d) < 0.7) deg = d;
    settings.angle = deg;
    angleIn.value = String(deg);
    const shown = Math.abs(deg - Math.round(deg)) < 0.01 ? String(Math.round(deg)) : deg.toFixed(1);
    angleOut.value = `${shown}°`;
    const { n, whole } = seamInfo(deg);
    angleNote.textContent = whole
      ? `180° ÷ ${n}: ${words(2 * n)} images, and every seam meets.`
      : `180° ÷ ${(180 / deg).toFixed(2)}: the last two images disagree along a seam.`;
    retube();
  };

  const setSystem = (sys: System) => {
    settings.system = sys;
    press('[data-mirrors]', 'data-mirrors', sys);
    root.querySelectorAll<HTMLElement>('[data-sub]').forEach((el) => (el.hidden = el.dataset.sub !== sys));
    retube();
  };

  const newCell = () => {
    cell.destroy();
    cell = createCell(makeGlass(seed, fill), fill, seed);
    painter.setCell(cell);
    cellDirty = true;
  };

  const firstTouch = () => {
    sound.wake();
    if (!touched) {
      touched = true;
      hint?.classList.add('gone');
    }
  };

  // Settings
  root.querySelectorAll<HTMLButtonElement>('[data-mirrors]').forEach((b) =>
    b.addEventListener('click', () => {
      firstTouch();
      setSystem(b.dataset.mirrors as System);
    }),
  );
  angleIn.addEventListener('input', () => setAngle(Number(angleIn.value)));
  root.querySelectorAll<HTMLButtonElement>('[data-tri]').forEach((b) =>
    b.addEventListener('click', () => {
      settings.triangle = b.dataset.tri as Triangle;
      press('[data-tri]', 'data-tri', settings.triangle);
      retube();
    }),
  );
  taperIn.addEventListener('input', () => {
    settings.taper = Number(taperIn.value);
    taperOut.value = `${settings.taper.toFixed(1)}°`;
    retube();
  });
  root.querySelectorAll<HTMLButtonElement>('[data-cell]').forEach((b) =>
    b.addEventListener('click', () => {
      firstTouch();
      const f = b.dataset.cell as Fill;
      if (f === fill) return;
      fill = f;
      press('[data-cell]', 'data-cell', f);
      newCell();
    }),
  );
  root.querySelector('[data-shake]')?.addEventListener('click', () => {
    firstTouch();
    cell.shake();
  });
  root.querySelector('[data-refill]')?.addEventListener('click', () => {
    firstTouch();
    seed = Math.floor(Math.random() * 1e9);
    newCell();
  });
  const setSpin = (v: boolean) => {
    spinning = v;
    spinBtn.setAttribute('aria-pressed', String(v));
  };
  setSpin(spinning);
  spinBtn.addEventListener('click', () => {
    firstTouch();
    setSpin(!spinning);
  });
  soundBtn.addEventListener('click', () => {
    const on = soundBtn.getAttribute('aria-pressed') !== 'true';
    soundBtn.setAttribute('aria-pressed', String(on));
    sound.setOn(on);
    if (on) sound.wake();
  });
  root.querySelector('[data-save]')?.addEventListener('click', () => {
    scope.render(rot);
    view.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'kaleidoscope.png';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    }, 'image/png');
  });

  // Tilt: on a phone, the phone is the tube.
  const DM = (window as unknown as { DeviceMotionEvent?: { requestPermission?: () => Promise<string> } })
    .DeviceMotionEvent;
  const onMotion = (e: DeviceMotionEvent) => {
    const a = e.accelerationIncludingGravity;
    if (!a || a.x == null || a.y == null) return;
    // The reading points up; the screen may be turned from the device's natural orientation.
    const th = ((screen.orientation?.angle ?? 0) * Math.PI) / 180;
    const sx = a.x * Math.cos(th) - a.y * Math.sin(th);
    const sy = a.x * Math.sin(th) + a.y * Math.cos(th);
    tilt = { x: -sx / 9.81, y: -sy / 9.81 };
  };
  if (typeof DeviceMotionEvent === 'function' && matchMedia('(pointer: coarse)').matches) tiltBtn.hidden = false;
  tiltBtn.addEventListener('click', async () => {
    firstTouch();
    if (tilt) {
      window.removeEventListener('devicemotion', onMotion);
      tilt = null;
      tiltBtn.setAttribute('aria-pressed', 'false');
      return;
    }
    try {
      if (DM?.requestPermission && (await DM.requestPermission()) !== 'granted') return;
    } catch {
      return;
    }
    tilt = { x: 0, y: -1 };
    setSpin(false);
    window.addEventListener('devicemotion', onMotion);
    tiltBtn.setAttribute('aria-pressed', 'true');
  });

  // Turning by hand: drag around the eyepiece.
  let lastAngle = 0;
  let lastT = 0;
  const angleOf = (e: PointerEvent) => {
    const r = scopeEl.getBoundingClientRect();
    const x = e.clientX - (r.left + r.width / 2);
    const y = -(e.clientY - (r.top + r.height / 2));
    return { a: Math.atan2(y, x), d: Math.hypot(x, y) / (r.width / 2) };
  };
  scopeEl.addEventListener('pointerdown', (e) => {
    firstTouch();
    dragging = true;
    setSpin(false);
    scopeEl.classList.add('turning');
    try {
      scopeEl.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic pointers can't be captured */
    }
    lastAngle = angleOf(e).a;
    lastT = performance.now();
    rotVel = 0;
  });
  scopeEl.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const { a, d } = angleOf(e);
    let da = a - lastAngle;
    if (da > Math.PI) da -= Math.PI * 2;
    if (da < -Math.PI) da += Math.PI * 2;
    lastAngle = a;
    // Near the centre the angle swings wildly for small moves; ignore it there.
    if (d < 0.1) return;
    rot += da;
    const now = performance.now();
    const dt = Math.max(1, now - lastT) / 1000;
    lastT = now;
    rotVel = rotVel * 0.6 + (da / dt) * 0.4;
  });
  const release = () => {
    dragging = false;
    scopeEl.classList.remove('turning');
    if (performance.now() - lastT > 80) rotVel = 0;
    rotVel = Math.max(-7, Math.min(7, rotVel));
  };
  scopeEl.addEventListener('pointerup', release);
  scopeEl.addEventListener('pointercancel', release);
  scopeEl.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      firstTouch();
      setSpin(false);
      rot += Math.max(-0.3, Math.min(0.3, e.deltaY * 0.0022));
    },
    { passive: false },
  );
  view.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      firstTouch();
      setSpin(false);
      rotVel = 0;
      rot += e.key === 'ArrowLeft' ? 0.12 : -0.12;
    }
  });

  // Size the eyepiece's canvas to its pixels.
  const fit = () => {
    const css = view.getBoundingClientRect().width;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const px = Math.min(2200, css * dpr);
    scope.resize(px);
    // Paint the cell at about the eyepiece's own resolution, so the glass stays sharp up close.
    const want = Math.max(768, Math.min(1536, Math.ceil(px / 256) * 256));
    if (want !== painter.canvas.width) {
      painter = createPainter(want);
      painter.setCell(cell);
      cellDirty = true;
    }
    viewDirty = true;
  };
  new ResizeObserver(fit).observe(view);
  fit();

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) sound.suspend();
    else if (touched) sound.wake();
  });

  setAngle(settings.angle);
  setSystem(settings.system);

  let last = performance.now();
  const frame = (t: number) => {
    const dt = Math.min(0.05, Math.max(0, (t - last) / 1000));
    last = t;
    if (!dragging && !tilt) {
      if (spinning) rot += SPIN * dt;
      rot += rotVel * dt;
      rotVel *= Math.exp(-dt * 1.4);
      if (Math.abs(rotVel) < 0.002) rotVel = 0;
    }
    // Gravity in the tube's frame: straight down on the screen, turned back by the tube's angle.
    let gx: number;
    let gy: number;
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    if (tilt) {
      const m = Math.min(1.2, Math.hypot(tilt.x, tilt.y));
      const ux = m > 0 ? tilt.x / Math.hypot(tilt.x, tilt.y) : 0;
      const uy = m > 0 ? tilt.y / Math.hypot(tilt.x, tilt.y) : -1;
      gx = (c * ux + s * uy) * m;
      gy = (-s * ux + c * uy) * m;
    } else {
      gx = -s;
      gy = -c;
    }
    cell.step(dt, gx, gy);
    if (cell.hits.length) {
      sound.play(cell.hits, cell.fill === 'oil');
      cell.hits.length = 0;
    }
    if (cell.moving()) cellDirty = true;
    if (rot !== lastRot) {
      lastRot = rot;
      viewDirty = true;
      knurl.style.transform = `rotate(${-rot}rad)`;
    }
    if (cellDirty) {
      painter.paint(cell, t);
      scope.upload(painter.canvas);
      cellDirty = false;
      viewDirty = true;
    }
    if (viewDirty) {
      scope.render(rot);
      viewDirty = false;
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  // A handle for checks.
  if (params.has('debug')) {
    (window as unknown as { ks: unknown }).ks = {
      settings,
      get rot() {
        return rot;
      },
      set rot(v: number) {
        rot = v;
      },
      get cell() {
        return cell;
      },
      setSystem,
      setAngle,
      setSpin,
      shake: () => cell.shake(),
      get painter() {
        return painter;
      },
      get tube() {
        return tube;
      },
      apply(patch: Partial<typeof tube>) {
        Object.assign(tube, patch);
        scope.setTube(tube);
        viewDirty = true;
      },
    };
  }
}

const root = document.querySelector<HTMLElement>('[data-kscope]');
if (root) start(root);
