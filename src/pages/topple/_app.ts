// /topple/: wires the gym together: the dominoes, the view, the tools, the
// scoreboard, and the sound.

import { Dominoes, H, RESTING, type Snapshot } from './_sim';
import { Renderer, type Camera, type Ghost, type Overlay } from './_render';
import { BUILDS, SPACINGS, fieldPlan, placeField, rainbow, sunburst, type FieldPlan, type Spacing } from './_builds';
import { BLACK, WHITE } from './_palette';
import { makePicture } from './_picture';
import { Sound } from './_sound';
import type { V3 } from './_math';

type Tool = 'push' | 'line' | 'field' | 'erase';

const DEG = Math.PI / 180;
const SAVE_KEY = 'topple-floor-v1';
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

export function start(root: HTMLElement) {
  const canvas = root.querySelector<HTMLCanvasElement>('[data-view]')!;
  const params = new URLSearchParams(location.search);
  const debug = params.has('debug');

  let view: Renderer;
  try {
    view = new Renderer(canvas);
  } catch (err) {
    root.querySelector<HTMLElement>('[data-fallback]')!.hidden = false;
    root.dataset.stage = 'failed';
    console.error(err);
    return;
  }
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    root.querySelector<HTMLElement>('[data-fallback]')!.hidden = false;
  });

  const d = new Dominoes();
  const sound = new Sound();
  const coarse = matchMedia('(pointer: coarse)').matches;

  // UI handles.
  const $ = <T extends Element>(sel: string) => root.querySelector<T>(sel)!;
  const $$ = <T extends Element>(sel: string) => Array.from(root.querySelectorAll<T>(sel));
  const out = {
    standing: $<HTMLOutputElement>('[data-standing]'),
    down: $<HTMLOutputElement>('[data-down]'),
    wave: $<HTMLOutputElement>('[data-wave]'),
    time: $<HTMLOutputElement>('[data-time]'),
  };
  const hintEl = $<HTMLElement>('[data-hint]');
  const goBtn = $<HTMLButtonElement>('[data-go]');
  const wordInput = $<HTMLInputElement>('[data-word]');

  // State.
  let tool: Tool = 'push';
  let colour: number | 'rainbow' = 'rainbow';
  let spacing: Spacing = 'normal';
  let fieldCols = 48;
  let slow = false;
  let follow = true;
  let starts: [number, number][] = [];
  let marker = -1;
  let pushed = false;
  const cam: Camera = { target: [0, 0.02, 0], az: 200 * DEG, el: 14 * DEG, dist: 0.8 };
  let tween: { from: Camera; to: Camera; t: number; dur: number } | null = null;
  let overheadFrom: Camera | null = null;
  const undo: { snap: Snapshot; starts: [number, number][] }[] = [];
  let hover = -1;
  let brush: [number, number, number, number] = [0, 0, 0, 0];
  let ghost: Ghost | null = null;
  let ghostPlan: FieldPlan | null = null;
  let rewind: { from: Float64Array; delay: Float32Array; t: number } | null = null;
  let waveShown = 0;
  let firstHit = -1;
  let cascadeEnd = -1;
  let dirtySave = 0;
  let hintTimer = 0;
  const seen = new Set<string>();
  /** Recent strikes, for finding the wave front: position and sim time. */
  const recent: { x: number; z: number; t: number }[] = [];
  /** Where the front was a moment ago, for its heading. */
  let frontPrev: { x: number; z: number; t: number } | null = null;
  let chaseAz: number | null = null;
  /** Set when the visitor moves the camera during a run, so Follow stops steering it round. */
  let userCam = false;

  // Hints.
  function hint(text: string, ms = 4200) {
    hintEl.textContent = text;
    hintEl.classList.add('on');
    clearTimeout(hintTimer);
    if (ms > 0) hintTimer = window.setTimeout(() => hintEl.classList.remove('on'), ms);
  }
  function hintOnce(key: string, text: string, ms?: number) {
    if (seen.has(key)) return;
    seen.add(key);
    hint(text, ms);
  }
  const unhint = () => {
    clearTimeout(hintTimer);
    hintEl.classList.remove('on');
  };

  // Camera.
  function goTo(to: Camera, dur = 1.1) {
    tween = { from: { ...cam, target: [...cam.target] as V3 }, to, t: 0, dur };
  }
  const clampCam = () => {
    cam.el = Math.max(5 * DEG, Math.min(89.5 * DEG, cam.el));
    cam.dist = Math.max(0.12, Math.min(9, cam.dist));
    cam.target[0] = Math.max(-15, Math.min(15, cam.target[0]));
    cam.target[2] = Math.max(-8, Math.min(9, cam.target[2]));
    // Keep the eye inside the gym's walls.
    for (let k = 0; k < 40; k++) {
      const e = Renderer.eye(cam);
      if (Math.abs(e[0]) < 17.4 && e[2] > -9.4 && e[2] < 10.4 && e[1] < 8.4) break;
      cam.dist *= 0.92;
    }
  };

  // Building.
  function remember() {
    undo.push({ snap: d.snapshot(), starts: starts.map(([i, s]) => [i, s] as [number, number]) });
    if (undo.length > 40) undo.shift();
  }
  function changed() {
    dirtySave = performance.now();
    firstHit = -1;
    cascadeEnd = -1;
  }
  function pickColour(k: number) {
    return colour === 'rainbow' ? rainbow(k) : colour;
  }
  function family() {
    const v = getComputedStyle(root).getPropertyValue('--font-topple-display').trim();
    return v || 'Impact, sans-serif';
  }
  function picture(cols: number, rows: number) {
    const c = colour === 'rainbow' ? 'rainbow' : colour === WHITE ? BLACK : colour;
    return makePicture(wordInput.value, cols, rows, family(), c);
  }

  function loadBuild(id: string, animate = true) {
    stopRewind();
    d.clear();
    waveShown = 0;
    recent.length = 0;
    starts = [];
    marker = -1;
    pushed = false;
    goBtn.hidden = true;
    const b = BUILDS.find((x) => x.id === id);
    $$<HTMLButtonElement>('[data-build]').forEach((el) =>
      el.setAttribute('aria-pressed', String(el.dataset.build === id)),
    );
    if (!b) {
      changed();
      hint(coarse ? 'Pick Line and drag a finger across the floor.' : 'Pick Line and drag across the floor.');
      return;
    }
    const made = b.make(d, picture(48, 22));
    starts = made.push;
    marker = starts.length ? starts[0][0] : -1;
    if (b.go) {
      goBtn.hidden = false;
      goBtn.textContent = b.go;
    }
    const v = made.view;
    const to: Camera = { target: [...v.target] as V3, az: v.az, el: v.el, dist: v.dist };
    if (animate) goTo(to, 1.3);
    else Object.assign(cam, to, { target: [...v.target] });
    overheadFrom = null;
    changed();
    if (b.go) hint(`Press "${b.go}", or push any domino yourself.`);
    else hint(coarse ? 'Tap the first domino to push it over.' : 'Click the first domino to push it over.', 6000);
    root.dataset.panel = 'closed';
  }

  function pushDomino(i: number, dir: number) {
    void sound.start();
    if (rewind) return;
    d.push(i, dir);
    if (!d.moving || !pushed) {
      userCam = false;
      frontPrev = null;
      chaseAz = null;
    }
    if (!pushed) unhint();
    pushed = true;
    marker = -1;
    if (firstHit < 0) firstHit = d.time;
    cascadeEnd = -1;
  }

  function pushStarts() {
    for (const [i, dir] of starts) pushDomino(i, dir);
  }

  function standUp() {
    if (rewind) return;
    let maxT = 0;
    let any = false;
    for (let i = 0; i < d.n; i++) {
      if (d.theta[i] !== 0) any = true;
      maxT = Math.max(maxT, d.hitTime[i]);
    }
    if (!any) {
      d.standUp();
      return;
    }
    const from = d.theta.slice(0, d.n);
    const delay = new Float32Array(d.n);
    for (let i = 0; i < d.n; i++) delay[i] = d.hitTime[i] >= 0 && maxT > 0 ? (1 - d.hitTime[i] / maxT) * 0.6 : 0;
    rewind = { from, delay, t: 0 };
    marker = starts.length ? starts[0][0] : -1;
    pushed = false;
    firstHit = -1;
    cascadeEnd = -1;
  }
  function stopRewind() {
    if (!rewind) return;
    rewind = null;
    d.standUp();
  }

  // Saving the floor.
  function save() {
    try {
      const s = d.snapshot();
      const r = (a: Float32Array, k: number) => Array.from(a, (v) => Math.round(v * k));
      localStorage.setItem(
        SAVE_KEY,
        JSON.stringify({
          x: r(s.x, 10000),
          z: r(s.z, 10000),
          yaw: r(s.yaw, 10000),
          f: Array.from(s.front),
          b: Array.from(s.back),
          starts,
        }),
      );
    } catch {
      // Storage full or blocked: the floor just won't be kept.
    }
  }
  function restore(): boolean {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return false;
      const j = JSON.parse(raw) as {
        x: number[];
        z: number[];
        yaw: number[];
        f: number[];
        b: number[];
        starts: [number, number][];
      };
      if (!j.x?.length) return false;
      d.restore({
        x: Float32Array.from(j.x, (v) => v / 10000),
        z: Float32Array.from(j.z, (v) => v / 10000),
        yaw: Float32Array.from(j.yaw, (v) => v / 10000),
        front: Uint8Array.from(j.f),
        back: Uint8Array.from(j.b),
      });
      starts = (j.starts ?? []).filter(([i]) => i < d.n);
      marker = starts.length ? starts[0][0] : -1;
      // Frame the floor.
      let x0 = Infinity;
      let x1 = -Infinity;
      let z0 = Infinity;
      let z1 = -Infinity;
      for (let i = 0; i < d.n; i++) {
        x0 = Math.min(x0, d.x[i]);
        x1 = Math.max(x1, d.x[i]);
        z0 = Math.min(z0, d.z[i]);
        z1 = Math.max(z1, d.z[i]);
      }
      cam.target = [(x0 + x1) / 2, 0.02, (z0 + z1) / 2];
      cam.dist = Math.max(0.6, Math.min(6, Math.hypot(x1 - x0, z1 - z0) * 1.1));
      cam.el = 38 * DEG;
      return true;
    } catch {
      return false;
    }
  }

  // Pointer input.
  interface Drag {
    id: number;
    kind: 'orbit' | 'pan' | 'line' | 'field' | 'erase' | 'press';
    x: number;
    y: number;
    sx: number;
    sy: number;
    moved: number;
  }
  const pointers = new Map<number, { x: number; y: number }>();
  let drag: Drag | null = null;
  let pinch: { dist: number; ang: number; cx: number; cy: number } | null = null;
  // Line being drawn.
  let stroke: {
    pts: [number, number][];
    seg: number;
    segAcc: number;
    want: number;
    total: number;
    placed: number[];
    k: number;
  } | null = null;
  let fieldDrag: { origin: [number, number]; heading: number } | null = null;

  const local = (e: PointerEvent | WheelEvent) => {
    const r = canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top] as [number, number];
  };

  function pickAt(px: number, py: number): number {
    const pts: [number, number, number][] = [];
    for (const hh of [H * 0.95, H * 0.7, H * 0.45, H * 0.2, 0.004]) {
      const p = view.floorPoint(px, py, hh);
      if (p) pts.push([p[0], hh, p[2]]);
    }
    return d.pick(pts);
  }

  function awayFromCamera(i: number) {
    const e = view.camPos;
    return (d.x[i] - e[0]) * d.cs[i] + (d.z[i] - e[2]) * d.sn[i] >= 0 ? 1 : -1;
  }

  function strokeAdd(p: [number, number]) {
    if (!stroke) return;
    const last = stroke.pts[stroke.pts.length - 1];
    const len = Math.hypot(p[0] - last[0], p[1] - last[1]);
    if (len < 0.003) return;
    stroke.pts.push(p);
    stroke.total += len;
    const sp = SPACINGS[spacing];
    while (stroke.want <= stroke.total) {
      // Walk the polyline to arc length `want`.
      let { seg, segAcc } = stroke;
      for (;;) {
        const a = stroke.pts[seg];
        const b = stroke.pts[seg + 1];
        if (!b) break;
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (segAcc + l >= stroke.want) break;
        segAcc += l;
        seg++;
      }
      stroke.seg = seg;
      stroke.segAcc = segAcc;
      const a = stroke.pts[seg];
      const b = stroke.pts[seg + 1] ?? a;
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const u = (stroke.want - segAcc) / l;
      const x = a[0] + (b[0] - a[0]) * u;
      const z = a[1] + (b[1] - a[1]) * u;
      stroke.want += sp;
      const prevI = stroke.placed[stroke.placed.length - 1];
      let yaw = Math.atan2(b[1] - a[1], b[0] - a[0]);
      if (prevI !== undefined) yaw = Math.atan2(z - d.z[prevI], x - d.x[prevI]);
      if (!d.clear_(x, z, yaw, prevI ?? -1)) continue;
      const i = d.add(x, z, yaw, pickColour(stroke.k++));
      if (prevI !== undefined) {
        // Point the previous domino along the bisector of its two neighbours.
        const pp = stroke.placed[stroke.placed.length - 2];
        const ax = pp !== undefined ? d.x[pp] : d.x[prevI] - Math.cos(yaw) * sp;
        const az = pp !== undefined ? d.z[pp] : d.z[prevI] - Math.sin(yaw) * sp;
        d.setYaw(prevI, Math.atan2(z - az, x - ax));
        if (stroke.placed.length === 1) d.setYaw(prevI, yaw);
      }
      stroke.placed.push(i);
      const sx = view.project([x, 0, z])[0] / canvas.clientWidth;
      sound.place(sx * 2 - 1);
    }
  }

  function updateGhost(origin: [number, number], heading: number) {
    const rows = Math.round(fieldCols * 0.46);
    const pic = picture(fieldCols, rows);
    ghostPlan = fieldPlan(origin, heading, fieldCols, rows, pic, sunburst([0, 1, 2, 1]));
    const n = ghostPlan.slots.length;
    const g: Ghost = {
      x: new Float32Array(n),
      z: new Float32Array(n),
      yaw: new Float32Array(n),
      back: new Uint8Array(n),
      n,
    };
    ghostPlan.slots.forEach((s, k) => {
      g.x[k] = s.x;
      g.z[k] = s.z;
      g.yaw[k] = s.yaw;
      g.back[k] = s.back;
    });
    ghost = g;
  }
  /** Fields fall towards the camera by default, so the picture comes up facing the viewer. */
  function headingToward(p: [number, number]) {
    const e = view.camPos;
    return Math.atan2(e[2] - p[1], e[0] - p[0]);
  }

  function eraseAt(px: number, py: number) {
    const p = view.floorPoint(px, py);
    if (!p) return;
    const r = brush[2];
    const before = d.n;
    // Indices shift when dominoes go: carry the starts across by position.
    const startAt = starts.map(([i, s]) => [d.x[i], d.z[i], s]);
    d.filter((i) => Math.hypot(d.x[i] - p[0], d.z[i] - p[2]) > r);
    if (d.n !== before) {
      starts = [];
      for (const [x, z, s] of startAt) {
        for (let i = 0; i < d.n; i++) {
          if (d.x[i] === x && d.z[i] === z) {
            starts.push([i, s]);
            break;
          }
        }
      }
      marker = starts.length ? starts[0][0] : -1;
      sound.place((px / canvas.clientWidth) * 2 - 1);
      changed();
    }
  }

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  canvas.addEventListener('pointerdown', (e) => {
    void sound.start();
    canvas.setPointerCapture(e.pointerId);
    const [x, y] = local(e);
    pointers.set(e.pointerId, { x, y });
    tween = null;
    if (pointers.size === 2) {
      // Second finger: abandon any one-finger action and start a pinch.
      if (drag?.kind === 'line' && stroke) {
        if (stroke.placed.length < 4) {
          const prev = undo.pop();
          if (prev) {
            d.restore(prev.snap);
            starts = prev.starts;
          }
        }
        stroke = null;
      }
      fieldDrag = null;
      ghost = null;
      drag = null;
      const [a, b] = [...pointers.values()];
      pinch = {
        dist: Math.hypot(b.x - a.x, b.y - a.y),
        ang: Math.atan2(b.y - a.y, b.x - a.x),
        cx: (a.x + b.x) / 2,
        cy: (a.y + b.y) / 2,
      };
      return;
    }
    if (pointers.size > 2) return;
    let kind: Drag['kind'] = 'orbit';
    if (e.button === 2 || (e.button === 0 && e.shiftKey && tool !== 'push')) kind = 'orbit';
    else if (e.button === 1 || (e.button === 0 && e.shiftKey)) kind = 'pan';
    else if (tool === 'line') kind = 'line';
    else if (tool === 'field') kind = 'field';
    else if (tool === 'erase') kind = 'erase';
    else kind = 'press';
    drag = { id: e.pointerId, kind, x, y, sx: x, sy: y, moved: 0 };
    if (kind === 'line') {
      const p = view.floorPoint(x, y);
      if (!p) {
        drag.kind = 'orbit';
        return;
      }
      stopRewind();
      remember();
      stroke = { pts: [[p[0], p[2]]], seg: 0, segAcc: 0, want: 0, total: 0, placed: [], k: 0 };
      // Place the first domino at once.
      stroke.pts.push([p[0] + 1e-4, p[2]]);
      stroke.total = 1e-4;
      strokeAdd([p[0] + 2e-4, p[2]]);
    } else if (kind === 'field') {
      const p = view.floorPoint(x, y);
      if (!p) {
        drag.kind = 'orbit';
        return;
      }
      const o: [number, number] = [p[0], p[2]];
      fieldDrag = { origin: o, heading: headingToward(o) };
      updateGhost(o, fieldDrag.heading);
    } else if (kind === 'erase') {
      stopRewind();
      remember();
      eraseAt(x, y);
    }
    canvas.classList.toggle('dragging', kind === 'orbit' || kind === 'pan');
  });

  canvas.addEventListener('pointermove', (e) => {
    const [x, y] = local(e);
    const pt = pointers.get(e.pointerId);
    if (pt) {
      pt.x = x;
      pt.y = y;
    }
    if (pinch && pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      const dist = Math.hypot(b.x - a.x, b.y - a.y);
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      const cx = (a.x + b.x) / 2;
      const cy = (a.y + b.y) / 2;
      if (d.moving) userCam = true;
      cam.dist *= pinch.dist / Math.max(1, dist);
      cam.az += ang - pinch.ang;
      cam.el += (cy - pinch.cy) * 0.004;
      panBy(cx - pinch.cx, 0);
      pinch = { dist, ang, cx, cy };
      clampCam();
      return;
    }
    if (!drag || drag.id !== e.pointerId) {
      // Hovering.
      if (e.pointerType === 'mouse') {
        if (tool === 'push') {
          hover = pickAt(x, y);
          root.dataset.hover = hover >= 0 ? 'domino' : '';
        } else hover = -1;
        if (tool === 'erase') {
          const p = view.floorPoint(x, y);
          if (p) brush = [p[0], p[2], brushRadius(), 1];
        }
        if (tool === 'field') {
          const p = view.floorPoint(x, y);
          if (p) updateGhost([p[0], p[2]], headingToward([p[0], p[2]]));
        }
      }
      return;
    }
    const dx = x - drag.x;
    const dy = y - drag.y;
    drag.moved += Math.abs(dx) + Math.abs(dy);
    drag.x = x;
    drag.y = y;
    if (drag.kind === 'press' && drag.moved > 6) {
      drag.kind = 'orbit';
      canvas.classList.add('dragging');
    }
    if ((drag.kind === 'orbit' || drag.kind === 'pan') && d.moving) userCam = true;
    if (drag.kind === 'orbit') {
      cam.az += dx * 0.006;
      cam.el += dy * 0.005;
      clampCam();
    } else if (drag.kind === 'pan') {
      panBy(dx, dy);
    } else if (drag.kind === 'line') {
      const p = view.floorPoint(x, y);
      if (p) strokeAdd([p[0], p[2]]);
    } else if (drag.kind === 'field' && fieldDrag) {
      const p = view.floorPoint(x, y);
      if (p) {
        const vx = p[0] - fieldDrag.origin[0];
        const vz = p[2] - fieldDrag.origin[1];
        if (Math.hypot(vx, vz) > 0.04) {
          fieldDrag.heading = Math.atan2(vz, vx);
          updateGhost(fieldDrag.origin, fieldDrag.heading);
        }
      }
    } else if (drag.kind === 'erase') {
      const p = view.floorPoint(x, y);
      if (p) brush = [p[0], p[2], brushRadius(), 1];
      eraseAt(x, y);
    }
  });

  const endPointer = (e: PointerEvent) => {
    pointers.delete(e.pointerId);
    if (pinch) {
      if (pointers.size < 2) pinch = null;
      return;
    }
    if (!drag || drag.id !== e.pointerId) return;
    const [x, y] = local(e);
    canvas.classList.remove('dragging');
    if (drag.kind === 'press' && e.type === 'pointerup') {
      const i = pickAt(x, y);
      if (i >= 0) {
        if (d.state[i] !== RESTING && d.theta[i] === 0) pushDomino(i, awayFromCamera(i));
      }
    } else if (drag.kind === 'line' && stroke) {
      if (stroke.placed.length === 0) undo.pop();
      else {
        if (!starts.length || pushed) {
          starts = [[stroke.placed[0], 1]];
          marker = stroke.placed[0];
          pushed = false;
        }
        changed();
        if (stroke.placed.length > 8) hintOnce('line-done', 'Pick Push, then push the first domino of your line.');
      }
      stroke = null;
    } else if (drag.kind === 'field' && fieldDrag && ghostPlan && e.type === 'pointerup') {
      stopRewind();
      remember();
      const placed = placeField(d, ghostPlan);
      if (placed.length) {
        starts = [[placed[0], 1]];
        marker = placed[0];
        pushed = false;
        changed();
        hintOnce('field-done', 'Push the gold-ringed domino at the point of the field.');
      } else undo.pop();
      fieldDrag = null;
      ghost = coarse ? null : ghost;
    } else if (drag.kind === 'erase') {
      changed();
    }
    drag = null;
  };
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
  canvas.addEventListener('pointerleave', () => {
    if (!drag) {
      hover = -1;
      brush = [0, 0, 0, 0];
      if (tool === 'field' && !fieldDrag) ghost = null;
    }
  });

  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      tween = null;
      cam.dist *= Math.exp(e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0012));
      clampCam();
    },
    { passive: false },
  );

  function panBy(dx: number, dy: number) {
    const k = cam.dist * 0.0016;
    const rx = Math.sin(cam.az);
    const rz = -Math.cos(cam.az);
    const fx = -Math.cos(cam.az);
    const fz = -Math.sin(cam.az);
    cam.target[0] += (-dx * rx + dy * fx) * k;
    cam.target[2] += (-dx * rz + dy * fz) * k;
    clampCam();
  }
  const brushRadius = () => Math.max(0.025, Math.min(0.3, cam.dist * 0.035));

  // Tool bar.
  function setTool(t: Tool) {
    tool = t;
    root.dataset.tool = t;
    $$<HTMLButtonElement>('[data-tool-btn]').forEach((b) =>
      b.setAttribute('aria-pressed', String(b.dataset.toolBtn === t)),
    );
    hover = -1;
    root.dataset.hover = '';
    brush = [0, 0, 0, 0];
    ghost = null;
    if (t === 'line')
      hintOnce(
        'line',
        coarse ? 'Drag a finger across the floor to set out a line.' : 'Drag across the floor to set out a line.',
      );
    if (t === 'field')
      hintOnce(
        'field',
        'Press where the field should start and drag the way it should fall. Its word reads from the far end.',
        6500,
      );
    if (t === 'erase') hintOnce('erase', 'Drag over dominoes to pick them up.');
  }
  $$<HTMLButtonElement>('[data-tool-btn]').forEach((b) =>
    b.addEventListener('click', () => setTool(b.dataset.toolBtn as Tool)),
  );
  $$<HTMLButtonElement>('[data-colour]').forEach((b) =>
    b.addEventListener('click', () => {
      colour = b.dataset.colour === 'rainbow' ? 'rainbow' : Number(b.dataset.colour);
      $$<HTMLButtonElement>('[data-colour]').forEach((o) => o.setAttribute('aria-pressed', String(o === b)));
    }),
  );
  $$<HTMLButtonElement>('[data-spacing]').forEach((b) =>
    b.addEventListener('click', () => {
      spacing = b.dataset.spacing as Spacing;
      $$<HTMLButtonElement>('[data-spacing]').forEach((o) => o.setAttribute('aria-pressed', String(o === b)));
    }),
  );
  $$<HTMLButtonElement>('[data-size]').forEach((b) =>
    b.addEventListener('click', () => {
      fieldCols = Number(b.dataset.size);
      $$<HTMLButtonElement>('[data-size]').forEach((o) => o.setAttribute('aria-pressed', String(o === b)));
    }),
  );
  wordInput.addEventListener('keydown', (e) => e.stopPropagation());
  $$<HTMLButtonElement>('[data-build]').forEach((b) => b.addEventListener('click', () => loadBuild(b.dataset.build!)));
  goBtn.addEventListener('click', () => {
    void sound.start();
    if (d.moving || rewind) return;
    let down = false;
    for (let i = 0; i < d.n; i++) if (d.theta[i] !== 0) down = true;
    if (down) d.standUp();
    pushStarts();
  });
  $<HTMLButtonElement>('[data-panel-toggle]').addEventListener('click', () => {
    root.dataset.panel = root.dataset.panel === 'open' ? 'closed' : 'open';
    $<HTMLButtonElement>('[data-panel-toggle]').setAttribute('aria-expanded', String(root.dataset.panel === 'open'));
  });

  const act = (name: string, fn: (b: HTMLButtonElement) => void) =>
    $<HTMLButtonElement>(`[data-act="${name}"]`).addEventListener('click', (e) =>
      fn(e.currentTarget as HTMLButtonElement),
    );
  act('stand', () => standUp());
  act('undo', () => {
    const u = undo.pop();
    if (!u) return;
    stopRewind();
    d.restore(u.snap);
    starts = u.starts.filter(([i]) => i < d.n);
    marker = starts.length ? starts[0][0] : -1;
    pushed = false;
    changed();
  });
  act('slow', (b) => {
    slow = !slow;
    sound.slow = slow;
    b.setAttribute('aria-pressed', String(slow));
  });
  act('follow', (b) => {
    follow = !follow;
    b.setAttribute('aria-pressed', String(follow));
  });
  act('top', () => {
    if (overheadFrom) {
      goTo(overheadFrom, 1);
      overheadFrom = null;
      return;
    }
    overheadFrom = { ...cam, target: [...cam.target] as V3 };
    let x0 = Infinity;
    let x1 = -Infinity;
    let z0 = Infinity;
    let z1 = -Infinity;
    for (let i = 0; i < d.n; i++) {
      x0 = Math.min(x0, d.x[i]);
      x1 = Math.max(x1, d.x[i]);
      z0 = Math.min(z0, d.z[i]);
      z1 = Math.max(z1, d.z[i]);
    }
    const target: V3 = d.n ? [(x0 + x1) / 2, 0, (z0 + z1) / 2] : [...cam.target];
    // Fit the build's extent, seen along the camera's heading, to the screen with room for the panels.
    const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
    const fa = Math.abs(Math.cos(cam.az));
    const fb = Math.abs(Math.sin(cam.az));
    const across = d.n ? (x1 - x0) * fb + (z1 - z0) * fa : 2;
    const along = d.n ? (x1 - x0) * fa + (z1 - z0) * fb : 2;
    const tanH = Math.tan(19 * DEG);
    const need = Math.max(along / (2 * tanH * 0.78), across / (2 * tanH * aspect * 0.7));
    goTo({ target, az: cam.az, el: 89 * DEG, dist: Math.max(0.8, Math.min(8.2, need)) }, 1.1);
  });
  act('sound', (b) => {
    const on = b.getAttribute('aria-pressed') !== 'true';
    b.setAttribute('aria-pressed', String(on));
    sound.setMuted(!on);
    if (on) void sound.start();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) sound.suspend();
    else sound.resume();
  });

  // Start: the floor as it was left, or the S-bend.
  if (!restore()) loadBuild('snake', false);
  else hint('Your floor, as you left it.');

  // Frame loop.
  let last = performance.now();
  let running = true;
  function frame(now: number) {
    if (!running) return;
    const dt = Math.min(1 / 30, (now - last) / 1000);
    last = now;
    if (document.hidden) {
      requestAnimationFrame(frame);
      return;
    }
    if (tween) {
      tween.t += dt / tween.dur;
      const k = ease(Math.min(1, tween.t));
      const f = tween.from;
      const t = tween.to;
      let daz = t.az - f.az;
      daz = ((((daz + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) - Math.PI;
      cam.az = f.az + daz * k;
      cam.el = f.el + (t.el - f.el) * k;
      cam.dist = f.dist * (t.dist / f.dist) ** k;
      for (let a = 0; a < 3; a++) cam.target[a] = f.target[a] + (t.target[a] - f.target[a]) * k;
      clampCam();
      if (tween.t >= 1) tween = null;
    }

    if (rewind) {
      rewind.t += dt / 1.1;
      for (let i = 0; i < d.n; i++) {
        const u = Math.max(0, Math.min(1, (rewind.t * 1.6 - rewind.delay[i]) / 1));
        d.theta[i] = (rewind.from[i] ?? 0) * (1 - ease(u));
      }
      if (rewind.t >= 1) stopRewind();
    } else if (d.moving) {
      d.step(dt * (slow ? 0.25 : 1));
    }

    // Sound and the follow camera from this frame's impacts.
    sound.frame();
    const impacts = d.impacts;
    if (impacts.length) {
      const e = view.camPos;
      const hits = impacts.filter((m) => m.kind === 'hit');
      const floors = impacts.filter((m) => m.kind === 'floor');
      const voice = (list: typeof impacts, fn: (s: number, pan: number, dist: number, crowd: number) => void) => {
        if (!list.length) return;
        const step = Math.max(1, Math.floor(list.length / 12));
        const crowd = list.length / Math.ceil(list.length / step);
        for (let k = 0; k < list.length; k += step) {
          const m = list[k];
          const sx = view.project([d.x[m.i], 0, d.z[m.i]])[0] / Math.max(1, canvas.clientWidth);
          const dist = Math.hypot(d.x[m.i] - e[0], e[1], d.z[m.i] - e[2]);
          fn(m.speed, sx * 2 - 1, dist, crowd);
        }
      };
      voice(hits, (s, p, dd, c) => sound.hit(s, p, dd, c));
      voice(floors, (s, p, dd, c) => sound.floor(s, p, dd, c));
      for (const m of hits) recent.push({ x: d.x[m.i], z: d.z[m.i], t: d.time });
      while (recent.length > 400 || (recent.length && recent[0].t < d.time - 0.6)) recent.shift();
      d.impacts = [];
    }
    if (follow && d.moving && !drag && !pinch && !tween && recent.length) {
      // The front: everything struck in the last eighth of a second.
      let ax = 0;
      let az = 0;
      let c = 0;
      for (let k = recent.length - 1; k >= 0 && recent[k].t > d.time - 0.12; k--) {
        ax += recent[k].x;
        az += recent[k].z;
        c++;
      }
      if (c) {
        ax /= c;
        az /= c;
        const k = 1 - Math.exp(-dt * (slow ? 2 : 3.5));
        cam.target[0] += (ax - cam.target[0]) * k;
        cam.target[2] += (az - cam.target[2]) * k;
        // Swing round behind the front as it travels, unless the visitor has taken the camera.
        if (!frontPrev) frontPrev = { x: ax, z: az, t: d.time };
        else if (d.time - frontPrev.t > 0.25) {
          const vx = ax - frontPrev.x;
          const vz = az - frontPrev.z;
          if (Math.hypot(vx, vz) > 0.08) {
            const want = Math.atan2(-vz, -vx) + 0.55;
            if (chaseAz === null) chaseAz = want;
            let dA = want - chaseAz;
            dA = ((((dA + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) - Math.PI;
            chaseAz += dA * 0.5;
          }
          frontPrev = { x: ax, z: az, t: d.time };
        }
        // Lines only: a field or a spread of splits has many fronts and is best watched from where it is.
        if (chaseAz !== null && !userCam && c < 6) {
          let dA = chaseAz - cam.az;
          dA = ((((dA + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) - Math.PI;
          cam.az += dA * (1 - Math.exp(-dt * (slow ? 0.35 : 0.7)));
        }
      }
    }
    if (!d.moving && recent.length) recent.length = 0;

    // Scoreboard.
    d.tally();
    out.standing.value = String(d.standing);
    out.down.value = String(d.down);
    const v = d.moving ? d.waveSpeed() : 0;
    waveShown += (v - waveShown) * Math.min(1, dt * 6);
    if (!d.moving && waveShown < 0.01) waveShown = 0;
    out.wave.value = waveShown.toFixed(2);
    if (firstHit >= 0) {
      if (d.moving) out.time.value = (d.time - firstHit).toFixed(1);
      else if (cascadeEnd < 0) {
        cascadeEnd = d.time;
        if (d.down > 20) hintOnce('after', 'Stand them back up, or try Slow and the Overhead view.', 5000);
      }
    } else out.time.value = '0.0';

    // Marker ring on the domino to push.
    const ov: Overlay = { marker: [0, 0, 0, 0], brush, hover };
    if (marker >= 0 && marker < d.n && !pushed && d.theta[marker] === 0) {
      const pulse = 0.65 + 0.35 * Math.sin(now / 260);
      ov.marker = [d.x[marker], d.z[marker], 0.03 + 0.004 * Math.sin(now / 260), pulse];
    }
    if (tool !== 'erase' || (!drag && brush[3] === 0)) ov.brush = tool === 'erase' ? brush : [0, 0, 0, 0];
    view.render(d, cam, ov, tool === 'field' ? ghost : null, now / 1000);

    if (dirtySave && now - dirtySave > 1200 && !drag) {
      dirtySave = 0;
      save();
    }
    requestAnimationFrame(frame);
  }
  root.dataset.stage = 'ready';
  requestAnimationFrame(frame);

  if (debug) {
    (window as unknown as Record<string, unknown>).__topple = {
      d,
      cam,
      sound,
      view,
      push: (i: number, dir = 1) => pushDomino(i, dir),
      pushStarts,
      build: (id: string) => loadBuild(id, false),
      setTool,
      standUp,
      starts: () => starts,
      stop: () => {
        running = false;
      },
      step: (n: number, dt = 1 / 60) => {
        for (let k = 0; k < n; k++) d.step(dt);
      },
    };
  }
}
