// /stretched-thin/: soap films on wire frames. This wires the films, the renderer, the sound, and the page's
// controls together.

import { Breath } from './_breath';
import { Bubbles, axisAngle, norm } from './_bubbles';
import {
  CAT_LIMIT,
  CAT_NS,
  CAT_NX,
  RING_R,
  WAND_R,
  borderSegments,
  catenoidA,
  makeFrame,
  ringWires,
  shapeCap,
  shapeCatenoid,
  shapeDiscs,
  type Frame,
  type FrameId,
  type Vec3,
} from './_film';
import { colourName, encode, filmColour } from './_optics';
import {
  LIQUID_Y,
  Renderer,
  liquidGeometry,
  tableGeometry,
  trayGeometry,
  tube,
  type FilmBuffers,
  type FilmUniforms,
  type SolidMesh,
} from './_render';
import { Sound } from './_sound';

/** Where each frame hangs, world space. */
const FRAME_Y = 0.004;
/** Surface tension of soapy water, N/m. Each film has two surfaces. */
const GAMMA = 0.025;
/** Thickness scale of a fresh film: h = C √((depth + 3 mm) / (age + 1.6 s)), nm. */
const C_FRESH = 10500;

const VIEWS: Record<FrameId, { yaw: number; pitch: number }> = {
  wand: { yaw: 0.05, pitch: 0.13 },
  rings: { yaw: -0.42, pitch: 0.2 },
  tetra: { yaw: 0.3, pitch: 0.24 },
  cube: { yaw: 0.6, pitch: 0.34 },
  mobius: { yaw: 0.24, pitch: 0.3 },
};

interface Pop {
  t: number;
  at: Vec3;
}

interface FilmState {
  present: boolean;
  age: number;
  life: number;
  seed: number;
  pop: Pop | null;
  /** Which films of the frame are shown (the rings swap the catenoid for two discs). */
  shown: boolean[];
}

export function start(root: HTMLElement): void {
  const canvas = root.querySelector<HTMLCanvasElement>('[data-view]')!;
  let r: Renderer;
  try {
    r = new Renderer(canvas);
  } catch {
    root.querySelector<HTMLElement>('[data-nogl]')?.removeAttribute('hidden');
    root.dataset.nogl = '';
    return;
  }
  const $ = <T extends Element = HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
  const toastEl = $('[data-toast]');
  const sound = new Sound();
  const breath = new Breath();
  const bubbles = new Bubbles();
  bubbles.onPop = (s) => sound.pop(s);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Static scene.
  const table = r.solidMesh(tableGeometry());
  const tray = r.solidMesh(trayGeometry(false));
  const rim = r.solidMesh(trayGeometry(true));
  const liquid = r.solidMesh(liquidGeometry());
  let wires: SolidMesh | null = null;
  let rods: SolidMesh | null = null;
  let borders: SolidMesh | null = null;
  const ripples = new Float32Array(16);
  let rippleNext = 0;

  // Film colours for the page's own accents and the thickness scale.
  const filmCss = (h: number) => {
    const [cr, cg, cb] = filmColour(h, 1);
    const k = 11;
    return `rgb(${Math.round(encode(cr * k) * 255)} ${Math.round(encode(cg * k) * 255)} ${Math.round(encode(cb * k) * 255)})`;
  };
  root.style.setProperty(
    '--film',
    `linear-gradient(90deg, ${[150, 205, 245, 280, 315, 360, 410, 455, 500, 560, 620, 700]
      .map((h, i, a) => `${filmCss(h)} ${Math.round((i / (a.length - 1)) * 100)}%`)
      .join(', ')})`,
  );
  const scaleCanvas = $<HTMLCanvasElement>('[data-scale]');
  const probeEl = $('[data-probe]');
  const SCALE_MAX = 1250;
  let scaleImage: ImageData | null = null;
  const drawScale = (mark: number | null) => {
    const w = Math.max(1, Math.round(scaleCanvas.clientWidth * Math.min(2, devicePixelRatio || 1)));
    const h = Math.max(1, Math.round(scaleCanvas.clientHeight * Math.min(2, devicePixelRatio || 1)));
    const ctx = scaleCanvas.getContext('2d');
    if (!ctx) return;
    if (scaleCanvas.width !== w || scaleCanvas.height !== h || !scaleImage) {
      scaleCanvas.width = w;
      scaleCanvas.height = h;
      const img = ctx.createImageData(w, h);
      for (let x = 0; x < w; x++) {
        const [cr, cg, cb] = filmColour((x / (w - 1)) * SCALE_MAX, 1);
        const k = 11;
        const px = [encode(cr * k) * 255, encode(cg * k) * 255, encode(cb * k) * 255];
        for (let y = 0; y < h; y++) {
          const o = (y * w + x) * 4;
          img.data[o] = px[0];
          img.data[o + 1] = px[1];
          img.data[o + 2] = px[2];
          img.data[o + 3] = 255;
        }
      }
      scaleImage = img;
    }
    ctx.putImageData(scaleImage, 0, 0);
    if (mark !== null && mark <= SCALE_MAX) {
      const x = (mark / SCALE_MAX) * w;
      ctx.fillStyle = '#0d0e10';
      ctx.fillRect(x - 2.5, 0, 5, h);
      ctx.fillStyle = '#f4f1ea';
      ctx.fillRect(x - 1, 0, 2, h);
    }
  };

  // ---------------------------------------------------------------------------
  // The current frame and its film.

  let frameId: FrameId = 'wand';
  let frame: Frame = makeFrame('wand');
  let filmBuf: FilmBuffers;
  let partRanges: { film: number; start: number; count: number }[] = [];
  let drawPos = new Float32Array(0);
  let drawNrm = new Float32Array(0);
  let segs: Uint32Array = new Uint32Array(0);
  const film: FilmState = { present: false, age: 0, life: 30, seed: 1, pop: null, shown: [true] };
  const top = new Float32Array(16);
  let gap = 0.7 * RING_R;
  let catA: number | null = catenoidA(RING_R, gap);
  let pinch = -1;
  let discBow = 0;
  let capH = 0;
  let capVel = 0;
  let glycerin = 0.08;
  let area0 = 1;

  const ageRate = () => 1 / (1 + 5 * glycerin);

  function buildFilm(): void {
    if (frame.id === 'rings') {
      // Noise coordinates follow the catenoid at its starting gap, not the placeholder grid.
      shapeCatenoid(frame, gap, catA ?? RING_R, 0);
      const n = (CAT_NX + 1) * CAT_NS * 3;
      frame.mesh.rest.set(frame.mesh.pos.subarray(0, n));
    }
    const total = frame.parts.reduce((s, p) => s + p.map.length, 0);
    const rest = new Float32Array(total * 3);
    const edge = new Float32Array(total);
    const ids = new Float32Array(total);
    const idx: number[] = [];
    partRanges = [];
    let base = 0;
    for (const p of frame.parts) {
      p.map.forEach((g, i) => {
        rest[(base + i) * 3] = frame.mesh.rest[g * 3];
        rest[(base + i) * 3 + 1] = frame.mesh.rest[g * 3 + 1];
        rest[(base + i) * 3 + 2] = frame.mesh.rest[g * 3 + 2];
        edge[base + i] = p.edge[i];
        ids[base + i] = p.film;
      });
      const start = idx.length;
      for (const t of p.tris) idx.push(base + t);
      partRanges.push({ film: p.film, start, count: idx.length - start });
      base += p.map.length;
    }
    filmBuf = r.filmBuffers(rest, edge, ids, Uint32Array.from(idx));
    drawPos = new Float32Array(total * 3);
    drawNrm = new Float32Array(total * 3);
    segs = frame.relax ? borderSegments(frame.mesh) : new Uint32Array(0);
  }

  function buildWires(): void {
    const out: number[] = [];
    const ws = frame.id === 'rings' ? ringWires(gap) : frame.wires;
    for (const w of ws) tube(w.pts, w.closed, 0.0009, 10, out);
    // Rounded joints where straight wires meet.
    if (frame.id === 'tetra' || frame.id === 'cube') {
      const seen = new Set<string>();
      for (const w of frame.wires)
        for (const p of w.pts) {
          const k = p.map((v) => v.toFixed(5)).join();
          if (seen.has(k)) continue;
          seen.add(k);
          tube(
            [
              [p[0], p[1] - 0.0013, p[2]],
              [p[0], p[1] + 0.0013, p[2]],
            ],
            false,
            0.0012,
            10,
            out,
          );
        }
    }
    wires = r.solidMesh(new Float32Array(out), wires ?? undefined);
    const ro: number[] = [];
    const hangs: Vec3[] =
      frame.id === 'rings'
        ? [
            [-gap / 2, RING_R, 0],
            [gap / 2, RING_R, 0],
          ]
        : [frame.hang];
    for (const h of hangs)
      tube(
        [
          [h[0], h[1], h[2]],
          [h[0], 0.6, h[2]],
        ],
        false,
        0.0014,
        10,
        ro,
      );
    rods = r.solidMesh(new Float32Array(ro), rods ?? undefined);
  }

  function shownArea(): number {
    const P = frame.mesh.pos;
    const T = frame.mesh.tris;
    let A = 0;
    for (let t = 0; t < T.length; t += 3) {
      if (!film.shown[frame.mesh.triFilm[t / 3]]) continue;
      const a = T[t] * 3;
      const b = T[t + 1] * 3;
      const c = T[t + 2] * 3;
      const ux = P[b] - P[a];
      const uy = P[b + 1] - P[a + 1];
      const uz = P[b + 2] - P[a + 2];
      const vx = P[c] - P[a];
      const vy = P[c + 1] - P[a + 1];
      const vz = P[c + 2] - P[a + 2];
      A += 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
    }
    return A;
  }

  /** A fresh film from the dip. */
  function freshFilm(): void {
    film.present = true;
    film.age = 0;
    film.seed = Math.random() * 50;
    film.life = 30 + Math.random() * 16;
    film.pop = null;
    if (frame.id === 'rings') {
      catA = catenoidA(RING_R, gap);
      film.shown = catA ? [true, false, false] : [false, true, true];
      pinch = -1;
      discBow = 0;
      view.yawGoal = catA ? VIEWS.rings.yaw : -0.98;
      view.pitchGoal = VIEWS.rings.pitch;
    } else {
      film.shown = frame.parts.map(() => true);
    }
    if (frame.relax) {
      frame.mesh.pos.set(frame.mesh.rest);
      frame.relax.shake(0.004, Math.floor(Math.random() * 1e6));
    }
    capH = 0;
    capVel = 0;
    shapeFrame();
    area0 = frame.id === 'wand' ? Math.PI * WAND_R * WAND_R : shownArea();
  }

  function shapeFrame(): void {
    if (frame.id === 'wand') {
      shapeCap(frame, capH, blowDir());
    } else if (frame.id === 'rings') {
      if (film.shown[0]) shapeCatenoid(frame, gap, catA ?? RING_R * 0.2, Math.max(0, pinch));
      shapeDiscs(frame, gap, discBow);
    }
  }

  function switchFrame(id: FrameId): void {
    frameId = id;
    frame = makeFrame(id);
    root.dataset.frame = id;
    root.querySelectorAll<HTMLElement>('[data-pick]').forEach((b) => {
      b.setAttribute('aria-pressed', b.dataset.pick === id ? 'true' : 'false');
    });
    film.present = false;
    film.pop = null;
    film.shown = frame.parts.map(() => frame.id !== 'rings');
    buildFilm();
    buildWires();
    view.yawGoal = VIEWS[id].yaw;
    view.pitchGoal = VIEWS[id].pitch;
    startDip(true);
    updateGapNote();
  }

  // ---------------------------------------------------------------------------
  // Dipping.

  type DipPhase = 'idle' | 'down' | 'hold' | 'up';
  const dip = { phase: 'idle' as DipPhase, t: 0, offset: 0, depth: 0 };
  const DOWN = 0.55;
  const HOLD = 0.3;
  const UP = 0.95;

  function dipDepth(): number {
    return LIQUID_Y - 0.008 - (FRAME_Y + frame.low);
  }

  function startDip(fromBelow: boolean): void {
    dip.depth = dipDepth();
    if (fromBelow) {
      dip.phase = 'hold';
      dip.t = HOLD * 0.5;
      dip.offset = dip.depth;
    } else {
      dip.phase = 'down';
      dip.t = 0;
    }
  }

  function addRipple(x: number, z: number, strength: number): void {
    ripples.set([x, z, clock, strength], (rippleNext % 4) * 4);
    rippleNext++;
  }

  const ease = (x: number) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2);

  function updateDip(dt: number): void {
    if (dip.phase === 'idle') return;
    dip.t += dt;
    if (dip.phase === 'down') {
      const before = dip.offset;
      dip.offset = dip.depth * ease(Math.min(1, dip.t / DOWN));
      const lowY = (o: number) => FRAME_Y + frame.low + o;
      if (lowY(before) > LIQUID_Y && lowY(dip.offset) <= LIQUID_Y) {
        addRipple(0, 0, 1);
        sound.plunge();
      }
      if (dip.t >= DOWN) {
        dip.phase = 'hold';
        dip.t = 0;
      }
    } else if (dip.phase === 'hold') {
      dip.offset = dip.depth;
      if (dip.t >= HOLD) {
        dip.phase = 'up';
        dip.t = 0;
        freshFilm();
      }
    } else if (dip.phase === 'up') {
      const k = Math.min(1, dip.t / UP);
      dip.offset = dip.depth * (1 - (1 - Math.pow(1 - k, 3)));
      if (k >= 0.35 && dip.t - dt < UP * 0.35) {
        addRipple(0, 0, 0.6);
        sound.drips();
      }
      if (k >= 1) {
        dip.phase = 'idle';
        dip.offset = 0;
      }
    }
  }

  // ---------------------------------------------------------------------------
  // The camera.

  const view = {
    yaw: VIEWS.wand.yaw,
    pitch: VIEWS.wand.pitch,
    yawGoal: VIEWS.wand.yaw,
    pitchGoal: VIEWS.wand.pitch,
    dist: 0.35,
  };
  let clock = 0;

  function camera(): { eye: Vec3; target: Vec3; fov: number } {
    const aspect = r.canvas.clientWidth / Math.max(1, r.canvas.clientHeight);
    const fit = Math.max(1, 1.15 / aspect);
    const d = view.dist * fit;
    const sway = reduced ? 0 : 0.05 * Math.sin(clock * 0.11);
    const yaw = view.yaw + sway;
    const target: Vec3 = [0, -0.03, 0];
    const eye: Vec3 = [
      target[0] + d * Math.sin(yaw) * Math.cos(view.pitch),
      target[1] + d * Math.sin(view.pitch),
      target[2] + d * Math.cos(yaw) * Math.cos(view.pitch),
    ];
    return { eye, target, fov: (34 * Math.PI) / 180 };
  }

  /** The direction you blow: from your eye toward the frame, along the wand's axis. */
  function blowDir(): number {
    return r.eye[2] >= 0 ? -1 : 1;
  }

  // ---------------------------------------------------------------------------
  // Blowing.

  let holdBlow = false;
  let blowLevel = 0;
  let blowShown = false;

  function updateBlow(dt: number): void {
    // Holding the button is a steady, moderate breath; the microphone follows how hard you blow.
    const target = holdBlow ? 0.55 : 0;
    const micLevel = breath.active ? breath.update(dt) : 0;
    blowLevel += (Math.max(target, micLevel) - blowLevel) * Math.min(1, dt * (target > blowLevel ? 5 : 8));
    if (!breath.active) sound.breathe(holdBlow ? blowLevel : 0);
    const on = blowLevel > 0.1;
    if (on !== blowShown) {
      blowShown = on;
      root.querySelectorAll('[data-blow], [data-blow-touch]').forEach((b) => b.toggleAttribute('data-on', on));
    }

    if (frame.id !== 'wand') return;
    const b = blowLevel;
    if (!film.present || film.pop || dip.phase !== 'idle') {
      capH = 0;
      capVel = 0;
      return;
    }
    const R = WAND_R;
    if (b > 0.06) {
      capVel += (0.05 * b * (1 + capH / R) - capVel) * Math.min(1, dt * 6);
    } else {
      // Surface tension pulls the film back flat, with a little overshoot.
      capVel += (-capH * 60 - capVel * 7) * dt;
    }
    capH = Math.max(0, capH + capVel * dt);
    const cap = shapeCap(frame, capH, blowDir());
    const vRing = (4 / 3) * Math.PI * R * R * R;
    const vCrit = vRing * (2.8 - 1.9 * Math.min(1, b));
    if (cap.volume > vCrit && b > 0.06) {
      // The neck pinches: a bubble of the same volume leaves, and usually the ring keeps a film.
      const rb = Math.cbrt((3 * cap.volume) / (4 * Math.PI));
      const dir = blowDir();
      const c: Vec3 = [0, FRAME_Y, cap.center + dir * (rb - cap.radius) * 0.5];
      const areaRatio = (Math.PI * R * R) / (4 * Math.PI * rb * rb);
      const ex = (Math.random() - 0.5) * 0.05;
      bubbles.add(
        c,
        [ex, 0.02 + Math.random() * 0.03, dir * (0.06 + 0.12 * b)],
        rb,
        Math.min(1, areaRatio * 2.6),
        film.age,
        1 / ageRate(),
      );
      sound.pop(0.004);
      capH = 0;
      capVel = 0;
      shapeCap(frame, 0, dir);
      if (Math.random() < 0.08 + 0.3 * b * b) {
        film.present = false;
        toast('That one took the whole film with it. Dip again.');
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Bursting.

  function burstFilm(at: Vec3): void {
    if (!film.present || film.pop) return;
    film.pop = { t: clock, at };
    const span = frame.id === 'wand' ? WAND_R * 2 : 0.08;
    sound.pop(span);
    // Spray from a handful of points across the shown film.
    const P = frame.mesh.pos;
    const n = P.length / 3;
    for (let i = 0; i < 6; i++) {
      const g = Math.floor(Math.random() * n);
      if (frame.id === 'rings' && (g < (CAT_NX + 1) * CAT_NS) !== film.shown[0]) continue;
      bubbles.spray(at, [P[g * 3], P[g * 3 + 1] + FRAME_Y + dip.offset, P[g * 3 + 2]], 0.004, 10);
    }
  }

  function updateFilm(dt: number): void {
    if (film.present && !film.pop && dip.phase === 'idle') {
      film.age += dt * ageRate();
      if (film.age > film.life) {
        // The black film gives way near the top.
        let best = -1;
        let by = -Infinity;
        const P = frame.mesh.pos;
        for (let k = 0; k < 40; k++) {
          const g = Math.floor(Math.random() * (P.length / 3));
          if (frame.id === 'rings' && (g < (CAT_NX + 1) * CAT_NS) !== film.shown[0]) continue;
          if (P[g * 3 + 1] > by) {
            by = P[g * 3 + 1];
            best = g;
          }
        }
        if (best >= 0) burstFilm([P[best * 3], P[best * 3 + 1] + FRAME_Y + dip.offset, P[best * 3 + 2]]);
      }
    }
    if (film.pop && clock - film.pop.t > 0.15) {
      film.present = false;
      film.pop = null;
      toast('It burst. Dip again for a new film.');
    }
    // Rings: the catenoid can't span past the limit; it pinches off into two discs.
    if (frame.id === 'rings' && film.present && film.shown[0] && !film.pop) {
      const a = catenoidA(RING_R, gap);
      if (a === null && pinch < 0) pinch = 0;
      if (a !== null) catA = a;
      if (pinch >= 0) {
        pinch += dt / 0.12;
        if (pinch >= 1) {
          film.shown = [false, true, true];
          pinch = -1;
          discBow = 0.006;
          sound.pop(0.02);
          bubbles.spray([0, FRAME_Y + dip.offset, 0], [0, FRAME_Y + dip.offset, 0], 0.01, 30);
          toast('Too far apart for a tube: it snapped into two discs.');
          // Turn to look at the discs, which face along the rings' axis.
          view.yawGoal = -0.98;
          view.pitchGoal = 0.2;
          updateGapNote();
        }
      }
    }
    if (frame.id === 'rings') discBow *= Math.exp(-dt * 9);
    if (frame.relax && film.present) frame.relax.step(22);
  }

  // ---------------------------------------------------------------------------
  // Per-frame geometry for drawing.

  function refreshFilm(): void {
    shapeFrame();
    const eye = camera().eye;
    const P = frame.mesh.pos;
    top.fill(-10);
    let base = 0;
    drawNrm.fill(0);
    for (const p of frame.parts) {
      const n = p.map.length;
      let ty = -10;
      for (let i = 0; i < n; i++) {
        const g = p.map[i];
        const o = (base + i) * 3;
        drawPos[o] = P[g * 3];
        drawPos[o + 1] = P[g * 3 + 1];
        drawPos[o + 2] = P[g * 3 + 2];
        if (P[g * 3 + 1] > ty) ty = P[g * 3 + 1];
      }
      top[p.film] = ty + FRAME_Y + dip.offset;
      const oy = FRAME_Y + dip.offset;
      for (let t = 0; t < p.tris.length; t += 3) {
        const a = (base + p.tris[t]) * 3;
        const b = (base + p.tris[t + 1]) * 3;
        const c = (base + p.tris[t + 2]) * 3;
        const ux = drawPos[b] - drawPos[a];
        const uy = drawPos[b + 1] - drawPos[a + 1];
        const uz = drawPos[b + 2] - drawPos[a + 2];
        const vx = drawPos[c] - drawPos[a];
        const vy = drawPos[c + 1] - drawPos[a + 1];
        const vz = drawPos[c + 2] - drawPos[a + 2];
        const nx = uy * vz - uz * vy;
        const ny = uz * vx - ux * vz;
        const nz = ux * vy - uy * vx;
        // Turn every face normal toward the eye before adding it in: the Möbius film has no consistent sides,
        // so neighbouring vertices would otherwise disagree across the seam where the strip closes.
        for (const o of [a, b, c]) {
          const ex = eye[0] - drawPos[o];
          const ey = eye[1] - drawPos[o + 1] - oy;
          const ez = eye[2] - drawPos[o + 2];
          const s = ex * nx + ey * ny + ez * nz < 0 ? -1 : 1;
          drawNrm[o] += s * nx;
          drawNrm[o + 1] += s * ny;
          drawNrm[o + 2] += s * nz;
        }
      }
      base += n;
    }
    r.updateFilm(filmBuf, drawPos, drawNrm);
    if (segs.length && film.present) {
      const out: number[] = [];
      for (let s = 0; s < segs.length; s += 2) {
        const a = segs[s] * 3;
        const b = segs[s + 1] * 3;
        tube(
          [
            [P[a], P[a + 1], P[a + 2]],
            [P[b], P[b + 1], P[b + 2]],
          ],
          false,
          0.00042,
          6,
          out,
        );
      }
      borders = r.solidMesh(new Float32Array(out), borders ?? undefined);
    }
  }

  function filmUniforms(): FilmUniforms {
    const thin = frame.id === 'wand' ? area0 / Math.max(area0, shownArea()) : 1;
    const popR = film.pop ? (clock - film.pop.t) * 1.6 : -1;
    return {
      offset: [0, FRAME_Y + dip.offset, 0],
      top,
      age: film.age,
      c: C_FRESH * thin,
      blackT: 13,
      blackRate: 0.0011,
      turb: blowLevel * (frame.id === 'wand' ? 1 : 0.6),
      seed: film.seed,
      clipY: dip.phase === 'idle' ? -10 : LIQUID_Y,
      pop: film.pop ? [film.pop.at[0], film.pop.at[1], film.pop.at[2], popR] : [0, 0, 0, -1],
      fade: 1,
      id: 1,
    };
  }

  // ---------------------------------------------------------------------------
  // Readouts.

  const areaEl = $('[data-area]');
  const energyEl = $('[data-energy]');
  const ageEl = $('[data-age]');
  let readT = 0;

  function readouts(dt: number): void {
    readT -= dt;
    if (readT > 0) return;
    readT = 0.2;
    if (film.present) {
      const A = shownArea();
      areaEl.textContent = `${(A * 1e4).toFixed(1)} cm²`;
      energyEl.textContent = `${Math.round(2 * GAMMA * A * 1e6)} µJ`;
      ageEl.textContent = `${(film.age / ageRate()).toFixed(0)} s`;
    } else {
      areaEl.textContent = '–';
      energyEl.textContent = '–';
      ageEl.textContent = '–';
    }
  }

  const gapOut = $('[data-gap-out]');
  const gapNote = $('[data-gap-note]');
  function updateGapNote(): void {
    gapOut.textContent = `${(gap / RING_R).toFixed(2)} R`;
    if (frame.id !== 'rings') return;
    const discs = 2 * Math.PI * RING_R * RING_R;
    const a = catenoidA(RING_R, gap);
    if (film.present && film.shown[0] && a) {
      const tubeA = Math.PI * a * (gap + a * Math.sinh(gap / a));
      gapNote.textContent =
        tubeA > discs
          ? `The tube (${(tubeA * 1e4).toFixed(1)} cm²) is now bigger than two discs (${(discs * 1e4).toFixed(1)} cm²), but it holds until it can’t.`
          : `The tube is ${(tubeA * 1e4).toFixed(1)} cm²; two discs would be ${(discs * 1e4).toFixed(1)} cm².`;
    } else if (film.present) {
      gapNote.textContent = 'Two discs. Push the rings together and they stay discs; dip again for a tube.';
    } else {
      gapNote.textContent = `A tube gives out at a gap of ${CAT_LIMIT.toFixed(2)} R.`;
    }
  }

  let toastTimer = 0;
  function toast(msg: string): void {
    toastEl.textContent = msg;
    toastEl.setAttribute('data-on', '');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toastEl.removeAttribute('data-on'), 4200);
  }

  // ---------------------------------------------------------------------------
  // Pointer: orbit, burst, probe.

  const pointers = new Map<number, { x: number; y: number }>();
  let downAt: { x: number; y: number; t: number } | null = null;
  let pinchDist = 0;
  let hover: { x: number; y: number } | null = null;

  canvas.addEventListener('pointerdown', (e) => {
    sound.wake();
    canvas.setPointerCapture?.(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) downAt = { x: e.clientX, y: e.clientY, t: performance.now() };
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
      downAt = null;
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    const rect = canvas.getBoundingClientRect();
    hover = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    const p = pointers.get(e.pointerId);
    if (!p) return;
    if (pointers.size === 2) {
      p.x = e.clientX;
      p.y = e.clientY;
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinchDist > 0) view.dist = Math.max(0.2, Math.min(0.62, view.dist * (pinchDist / d)));
      pinchDist = d;
      return;
    }
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    if (downAt && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 6) downAt = null;
    if (!downAt) {
      root.dataset.dragging = '';
      view.yawGoal -= dx * 0.006;
      view.pitchGoal = Math.max(0.02, Math.min(0.8, view.pitchGoal + dy * 0.004));
    }
  });
  const up = (e: PointerEvent) => {
    if (downAt && pointers.size === 1 && performance.now() - downAt.t < 450) {
      const rect = canvas.getBoundingClientRect();
      poke(e.clientX - rect.left, e.clientY - rect.top);
    }
    pointers.delete(e.pointerId);
    downAt = null;
    delete root.dataset.dragging;
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('pointerleave', () => {
    hover = null;
  });
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      view.dist = Math.max(0.2, Math.min(0.62, view.dist * Math.exp(e.deltaY * 0.001)));
    },
    { passive: false },
  );

  /** A ray from the camera through a point on the canvas (CSS pixels). */
  function ray(x: number, y: number): { o: Vec3; d: Vec3 } {
    const cam = camera();
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const f: Vec3 = norm([cam.target[0] - cam.eye[0], cam.target[1] - cam.eye[1], cam.target[2] - cam.eye[2]]);
    const right = norm([f[1] * 0 - f[2] * 1, f[2] * 0 - f[0] * 0, f[0] * 1 - f[1] * 0]);
    const upv: Vec3 = [
      right[1] * f[2] - right[2] * f[1],
      right[2] * f[0] - right[0] * f[2],
      right[0] * f[1] - right[1] * f[0],
    ];
    const t = Math.tan(cam.fov / 2);
    const sx = ((2 * x) / w - 1) * t * (w / h);
    const sy = (1 - (2 * y) / h) * t;
    return {
      o: cam.eye,
      d: norm([f[0] + right[0] * sx + upv[0] * sy, f[1] + right[1] * sx + upv[1] * sy, f[2] + right[2] * sx + upv[2] * sy]),
    };
  }

  /** Burst whatever film or bubble is under the pointer. */
  function poke(x: number, y: number): void {
    const { o, d } = ray(x, y);
    let best = Infinity;
    let hitFilm = false;
    let hitBubble: (typeof bubbles.list)[number] | null = null;
    if (film.present && !film.pop) {
      const P = frame.mesh.pos;
      const T = frame.mesh.tris;
      const oy = FRAME_Y + dip.offset;
      for (let t = 0; t < T.length; t += 3) {
        if (!film.shown[frame.mesh.triFilm[t / 3]]) continue;
        const hit = rayTri(o, d, P, T[t], T[t + 1], T[t + 2], oy);
        if (hit > 0 && hit < best) {
          best = hit;
          hitFilm = true;
        }
      }
    }
    for (const b of bubbles.list) {
      if (b.pop) continue;
      const oc: Vec3 = [o[0] - b.p[0], o[1] - b.p[1], o[2] - b.p[2]];
      const bb = oc[0] * d[0] + oc[1] * d[1] + oc[2] * d[2];
      const c = oc[0] * oc[0] + oc[1] * oc[1] + oc[2] * oc[2] - b.r * b.r;
      const disc = bb * bb - c;
      if (disc < 0) continue;
      const t = -bb - Math.sqrt(disc);
      if (t > 0 && t < best) {
        const py = o[1] + d[1] * t;
        if (b.dome && py < LIQUID_Y) continue;
        best = t;
        hitBubble = b;
        hitFilm = false;
      }
    }
    if (best === Infinity) return;
    const at: Vec3 = [o[0] + d[0] * best, o[1] + d[1] * best, o[2] + d[2] * best];
    if (hitBubble) bubbles.burst(hitBubble, at);
    else if (hitFilm) burstFilm(at);
  }

  function probe(): void {
    if (!hover) return;
    const dpr = r.canvas.width / Math.max(1, canvas.clientWidth);
    const px = Math.floor(hover.x * dpr);
    const py = Math.floor(hover.y * dpr);
    if (!r.beginPick(px, py)) return;
    r.beginFilms(true);
    if (film.present) drawFilmParts(true);
    drawBubbles(true);
    const got = r.endPick(px, py);
    r.end();
    if (got) {
      probeEl.innerHTML = `<b>${got.h} nm</b> thick here: ${colourName(got.h)}.`;
      drawScale(got.h);
    }
  }

  // ---------------------------------------------------------------------------
  // Drawing.

  function drawFilmParts(pick: boolean): void {
    const u = filmUniforms();
    for (const pr of partRanges) {
      if (!film.shown[pr.film]) continue;
      r.drawFilm(filmBuf, { ...u, id: pr.film + 1 }, pick, pr.start, pr.count);
    }
  }

  function drawBubbles(pick: boolean): void {
    bubbles.list.forEach((b, i) => {
      const bt = new Float32Array(16);
      bt[0] = b.p[1] + b.r;
      r.drawBubble(
        {
          center: b.p,
          radius: b.r,
          axis: b.axis,
          wobble: bubbles.wobbleOf(b),
          spin: axisAngle(b.spinAxis, b.spin),
          film: {
            offset: [0, 0, 0],
            top: bt,
            age: b.age,
            c: C_FRESH * b.scale,
            blackT: 9,
            blackRate: 0.0014,
            turb: 0.25,
            seed: b.seed,
            clipY: b.dome ? LIQUID_Y : -10,
            pop: b.pop ? [b.pop.at[0], b.pop.at[1], b.pop.at[2], bubbles.holeRadius(b)] : [0, 0, 0, -1],
            fade: 1,
            id: 100 + i,
          },
        },
        pick,
      );
    });
  }

  function draw(): void {
    r.resize();
    r.setCamera(camera());
    r.begin();
    const zero: Vec3 = [0, 0, 0];
    r.drawSolid(table, 0, zero, clock, ripples);
    r.drawSolid(tray, 6, zero, clock, ripples);
    r.drawSolid(rim, 1, zero, clock, ripples);
    r.drawSolid(liquid, 2, zero, clock, ripples);
    const off: Vec3 = [0, FRAME_Y + dip.offset, 0];
    if (wires) r.drawSolid(wires, 3, off, clock, ripples);
    if (rods) r.drawSolid(rods, 5, off, clock, ripples);
    if (borders && segs.length && film.present && !film.pop) r.drawSolid(borders, 4, off, clock, ripples);
    r.beginFilms(false);
    if (film.present) drawFilmParts(false);
    drawBubbles(false);
    r.drawDrops(bubbles.drops, bubbles.dropCount);
    r.end();
  }

  // ---------------------------------------------------------------------------
  // The loop.

  let last = performance.now();
  function frameLoop(now: number): void {
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    clock += dt;
    view.yaw += (view.yawGoal - view.yaw) * Math.min(1, dt * 6);
    view.pitch += (view.pitchGoal - view.pitch) * Math.min(1, dt * 6);
    updateDip(dt);
    updateBlow(dt);
    updateFilm(dt);
    bubbles.update(dt, blowLevel * 0.5, [0, 0.1, blowDir()], ageRate());
    refreshFilm();
    draw();
    probe();
    readouts(dt);
    requestAnimationFrame(frameLoop);
  }

  // ---------------------------------------------------------------------------
  // Controls.

  root.querySelectorAll<HTMLButtonElement>('[data-pick]').forEach((b) => {
    b.addEventListener('click', () => {
      sound.wake();
      const id = b.dataset.pick as FrameId;
      if (id !== frameId) switchFrame(id);
      else startDip(false);
    });
  });
  $('[data-dip]').addEventListener('click', () => {
    sound.wake();
    if (dip.phase === 'idle') startDip(false);
  });
  // The panel's Blow button, and on phones a second one on the stage itself.
  root.querySelectorAll<HTMLElement>('[data-blow], [data-blow-touch]').forEach((btn) => {
    btn.addEventListener('pointerdown', (e) => {
      sound.wake();
      holdBlow = true;
      try {
        btn.setPointerCapture(e.pointerId);
      } catch {
        // A synthetic pointer can't be captured; the release still arrives.
      }
      if (frame.id === 'wand' && !film.present && dip.phase === 'idle') toast('The wand needs a film first. Dip it.');
    });
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture'])
      btn.addEventListener(ev, () => {
        holdBlow = false;
      });
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
  });
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'Space' || e.repeat) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
    e.preventDefault();
    sound.wake();
    holdBlow = true;
  });
  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space') holdBlow = false;
  });
  window.addEventListener('blur', () => {
    holdBlow = false;
    sound.hush();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      holdBlow = false;
      sound.hush();
    }
  });

  const micBtn = $<HTMLButtonElement>('[data-mic]');
  if (!navigator.mediaDevices?.getUserMedia) micBtn.disabled = true;
  micBtn.addEventListener('click', async () => {
    sound.wake();
    if (breath.active) {
      breath.stop();
      micBtn.setAttribute('aria-pressed', 'false');
      micBtn.querySelector('span')!.textContent = 'Blow into the microphone';
      return;
    }
    const ctx = sound.context;
    if (!ctx) return;
    micBtn.disabled = true;
    const ok = await breath.start(ctx);
    micBtn.disabled = false;
    if (ok) {
      micBtn.setAttribute('aria-pressed', 'true');
      micBtn.querySelector('span')!.textContent = 'Listening for your breath';
      toast('Blow across the microphone, gently for big bubbles.');
    } else {
      toast('No microphone. Hold the button instead.');
    }
  });

  const glyIn = $<HTMLInputElement>('[data-glycerin]');
  const glyOut = $('[data-glycerin-out]');
  glyIn.addEventListener('input', () => {
    glycerin = Number(glyIn.value) / 100;
    glyOut.textContent = `${glyIn.value}%`;
  });
  glycerin = Number(glyIn.value) / 100;

  const gapIn = $<HTMLInputElement>('[data-gap]');
  gapIn.addEventListener('input', () => {
    gap = Number(gapIn.value) * RING_R;
    if (frame.id === 'rings') buildWires();
    updateGapNote();
  });
  gap = Number(gapIn.value) * RING_R;

  const soundBtn = $('[data-sound]');
  soundBtn.addEventListener('click', () => {
    sound.wake();
    sound.setOn(!sound.on);
    soundBtn.setAttribute('aria-pressed', sound.on ? 'true' : 'false');
    soundBtn.textContent = sound.on ? 'Sound on' : 'Sound off';
  });

  new ResizeObserver(() => {
    scaleImage = null;
    drawScale(null);
  }).observe(scaleCanvas);

  // A test handle for render checks: ?debug exposes the state.
  if (new URLSearchParams(location.search).has('debug')) {
    (window as unknown as { thin: unknown }).thin = {
      get film() {
        return film;
      },
      get frame() {
        return frame;
      },
      bubbles,
      breath,
      sound,
      view,
      get blowLevel() {
        return blowLevel;
      },
      setAge: (a: number) => {
        film.age = a;
      },
      setGap: (g: number) => {
        gap = g * RING_R;
        buildWires();
        updateGapNote();
      },
      blow: (on: boolean) => {
        holdBlow = on;
      },
      switchFrame,
      poke,
      skipDip: () => {
        if (dip.phase !== 'idle') {
          if (dip.phase !== 'up') freshFilm();
          dip.phase = 'idle';
          dip.offset = 0;
        }
      },
      relax: (n: number) => {
        for (let i = 0; i < n; i++) frame.relax?.step(22);
      },
      area: () => shownArea(),
    };
  }

  switchFrame('wand');
  drawScale(null);
  requestAnimationFrame(frameLoop);
}

function rayTri(o: Vec3, d: Vec3, P: Float64Array, ia: number, ib: number, ic: number, oy: number): number {
  const ax = P[ia * 3];
  const ay = P[ia * 3 + 1] + oy;
  const az = P[ia * 3 + 2];
  const e1x = P[ib * 3] - ax;
  const e1y = P[ib * 3 + 1] + oy - ay;
  const e1z = P[ib * 3 + 2] - az;
  const e2x = P[ic * 3] - ax;
  const e2y = P[ic * 3 + 1] + oy - ay;
  const e2z = P[ic * 3 + 2] - az;
  const px = d[1] * e2z - d[2] * e2y;
  const py = d[2] * e2x - d[0] * e2z;
  const pz = d[0] * e2y - d[1] * e2x;
  const det = e1x * px + e1y * py + e1z * pz;
  if (Math.abs(det) < 1e-12) return -1;
  const inv = 1 / det;
  const tx = o[0] - ax;
  const ty = o[1] - ay;
  const tz = o[2] - az;
  const u = (tx * px + ty * py + tz * pz) * inv;
  if (u < 0 || u > 1) return -1;
  const qx = ty * e1z - tz * e1y;
  const qy = tz * e1x - tx * e1z;
  const qz = tx * e1y - ty * e1x;
  const v = (d[0] * qx + d[1] * qy + d[2] * qz) * inv;
  if (v < 0 || u + v > 1) return -1;
  return (e2x * qx + e2y * qy + e2z * qz) * inv;
}
