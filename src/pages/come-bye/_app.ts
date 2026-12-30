// /come-bye/: a sheepdog trial worked by whistle. This wires the trial, the renderer, the sound, the
// microphone, and the page's controls together.

import type { Command } from './_dog';
import { Ear } from './_ear';
import { approach, clamp, lerp, rng, wrap } from './_math';
import { Renderer, type Scene, type SheepPose, type View } from './_render';
import { Sound } from './_sound';
import { ELEMENTS, MAX, PEN_HANDLER, Trial, type Element as Part, type Phase } from './_trial';
import { LIFT, SETOUT, ground } from './_world';

const STEP = 1 / 60;
const EYE = { x: 10, y: -25, h: 5.6 };
const FLANKS: Command[] = ['comebye', 'away'];

const PHASE_ROW: Partial<Record<Phase, Part>> = {
  outrun: 'outrun',
  lift: 'lift',
  fetch: 'fetch',
  drive: 'drive',
  shed: 'shed',
  pen: 'pen',
};

const ENDINGS = {
  complete: 'Run complete',
  time: 'Time’s up',
  retired: 'Retired',
};

function setoutFlock(): SheepPose[] {
  const r = rng(9);
  const out: SheepPose[] = [];
  for (let i = 0; i < 11; i++) {
    out.push({
      x: SETOUT.x + (r() - 0.5) * (SETOUT.w - 1.6),
      y: SETOUT.y + (r() - 0.5) * (SETOUT.d - 1.4),
      heading: r() * Math.PI * 2,
      speed: 0,
      phase: r() * 6,
      graze: 0.6 + r() * 0.4,
    });
  }
  return out;
}

export function start(root: HTMLElement): void {
  const $ = <T extends Element = HTMLElement>(sel: string) => root.querySelector<T>(sel);
  const canvas = $<HTMLCanvasElement>('[data-view]');
  if (!canvas) return;
  let renderer: Renderer;
  try {
    renderer = new Renderer(canvas);
  } catch (err) {
    console.error(err);
    $('[data-nogl]')?.removeAttribute('hidden');
    $('[data-intro]')?.setAttribute('hidden', '');
    return;
  }

  const sound = new Sound();
  const caption = $('[data-caption]')!;
  const binoLabel = $('[data-bino]')!;
  const dogTag = $('[data-dogtag]')!;
  const clockEl = $('[data-clock]')!;
  const intro = $('[data-intro]')!;
  const result = $('[data-result]')!;
  const micBtn = $<HTMLButtonElement>('[data-mic]')!;
  const micLabel = $('[data-mic-label]')!;
  const earCanvas = $<HTMLCanvasElement>('[data-ear]')!;
  const paceBtn = $<HTMLButtonElement>('[data-pace]')!;
  const soundBtn = $<HTMLButtonElement>('[data-sound]')!;
  const buttons = new Map<Command, HTMLButtonElement>();
  root.querySelectorAll<HTMLButtonElement>('[data-cmd]').forEach((b) => buttons.set(b.dataset.cmd as Command, b));

  const params = new URLSearchParams(location.search);
  let seed = Number(params.get('seed')) || Math.floor(Math.random() * 1e6);
  let trial = new Trial('fly', seed);
  let running = false;
  let pace = 1;
  let acc = 0;
  let last = performance.now();
  let simTime = 0;
  let run = 1;
  const extra = setoutFlock();

  // Camera: a bank behind the post, looking up the hill and turning to follow the work.
  const cam = { fx: LIFT.x * 0.2, fy: 92, fz: ground(0, 92), dragYaw: 0, dragPitch: 0, dragT: 0 };
  const eye: [number, number, number] = [EYE.x, EYE.y, ground(EYE.x, EYE.y) + EYE.h];
  let binoShow = 0;
  const bino = { fx: LIFT.x, fy: LIFT.y, fov: 0.12 };

  // ---------------------------------------------------------------- captions
  const queue: string[] = [];
  let captionUntil = 0;
  const showNext = (now: number) => {
    const text = queue.shift();
    if (!text) {
      caption.classList.remove('show');
      return;
    }
    caption.textContent = text;
    caption.classList.add('show');
    captionUntil = now + Math.max(2600, text.length * 60);
  };
  const say = (text: string) => {
    if (
      queue[queue.length - 1] === text ||
      (caption.classList.contains('show') && caption.textContent === text && !queue.length)
    )
      return;
    queue.push(text);
    if (queue.length > 3) queue.shift();
  };

  // ---------------------------------------------------------------- card
  const scoreCells = new Map<string, HTMLElement>();
  root.querySelectorAll<HTMLElement>('[data-score]').forEach((el) => scoreCells.set(el.dataset.score!, el));
  const rows = new Map<string, HTMLElement>();
  root.querySelectorAll<HTMLElement>('[data-row]').forEach((el) => rows.set(el.dataset.row!, el));
  const resetCard = () => {
    for (const el of scoreCells.values()) el.textContent = '';
    for (const el of rows.values()) el.classList.remove('active');
    root.removeAttribute('data-late');
  };
  const markRow = (p: Phase) => {
    for (const el of rows.values()) el.classList.remove('active');
    const r = PHASE_ROW[p];
    if (r) rows.get(r)?.classList.add('active');
  };
  const fmt = (s: number) => {
    const t = Math.max(0, Math.ceil(s));
    return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
  };

  // ---------------------------------------------------------------- commands
  const fired = (b: HTMLButtonElement | undefined, cls = 'fired') => {
    if (!b) return;
    b.classList.add(cls);
    window.setTimeout(() => b.classList.remove(cls), cls === 'heard' ? 700 : 160);
  };
  const give = (cmd: Command, how: 'key' | 'button' | 'ear') => {
    if (!running) return;
    sound.unlock();
    if (how !== 'ear') sound.whistle(cmd);
    fired(buttons.get(cmd), how === 'ear' ? 'heard' : 'fired');
    trial.command(cmd);
  };

  // Holding a flank button keeps her going round.
  let hold: { cmd: Command; timer: number } | null = null;
  const stopHold = () => {
    if (hold) window.clearInterval(hold.timer);
    hold = null;
  };
  for (const [cmd, b] of buttons) {
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      give(cmd, 'button');
      if (FLANKS.includes(cmd)) {
        stopHold();
        hold = { cmd, timer: window.setInterval(() => trial.command(cmd), 260) };
      }
    });
    b.addEventListener('pointerup', stopHold);
    b.addEventListener('pointerleave', stopHold);
    b.addEventListener('pointercancel', stopHold);
    // Keyboard activation of a focused button (Enter or Space) comes through as a click with no pointer.
    b.addEventListener('click', (e) => {
      if ((e as PointerEvent).pointerType === '' || e.detail === 0) give(cmd, 'button');
    });
  }

  const KEYS: Record<string, Command> = {
    ArrowRight: 'comebye',
    c: 'comebye',
    ArrowLeft: 'away',
    a: 'away',
    ArrowUp: 'walkup',
    w: 'walkup',
    ArrowDown: 'liedown',
    ' ': 'liedown',
    s: 'steady',
    i: 'shed',
    t: 'thatlldo',
  };
  const held = new Set<string>();
  window.addEventListener('keydown', (e) => {
    if (!running) return;
    const t = e.target as HTMLElement | null;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    // Enter on a focused button presses it; Space is always lie down, even with a whistle button focused.
    if (t?.tagName === 'BUTTON' && e.key === 'Enter') return;
    const cmd = KEYS[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    if (!cmd) return;
    e.preventDefault();
    if (e.repeat) {
      // Holding a flank key carries her further round, quietly.
      if (FLANKS.includes(cmd)) trial.command(cmd);
      return;
    }
    held.add(e.key);
    give(cmd, 'key');
  });
  window.addEventListener('keyup', (e) => held.delete(e.key));

  // ---------------------------------------------------------------- the microphone
  const ear = new Ear(earCanvas, (cmd) => give(cmd, 'ear'));
  ear.busyUntil = () => sound.busyUntil;
  micBtn.addEventListener('click', async () => {
    sound.unlock();
    if (ear.on) {
      ear.stop();
      micBtn.setAttribute('aria-pressed', 'false');
      micLabel.textContent = 'Whistle';
      sound.duck(false);
      return;
    }
    micLabel.textContent = 'Listening…';
    const ok = await ear.start(sound.context());
    micBtn.setAttribute('aria-pressed', String(ok));
    micLabel.textContent = ok ? 'Listening' : 'No microphone';
    sound.duck(ok);
    if (!ok) window.setTimeout(() => (micLabel.textContent = 'Whistle'), 2500);
  });

  paceBtn.addEventListener('click', () => {
    pace = pace === 1 ? 2 : 1;
    paceBtn.textContent = `×${pace}`;
    paceBtn.setAttribute('aria-pressed', String(pace > 1));
  });
  soundBtn.addEventListener('click', () => {
    const on = soundBtn.getAttribute('aria-pressed') !== 'true';
    soundBtn.setAttribute('aria-pressed', String(on));
    sound.setMuted(!on);
    if (on) sound.unlock();
  });

  // Drag to look round; the view drifts back to the work after a few seconds.
  let drag: { x: number; y: number; yaw: number; pitch: number } | null = null;
  canvas.addEventListener('pointerdown', (e) => {
    drag = { x: e.clientX, y: e.clientY, yaw: cam.dragYaw, pitch: cam.dragPitch };
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic pointers can't be captured */
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const k = 1.1 / Math.max(300, canvas.clientWidth);
    cam.dragYaw = clamp(drag.yaw + (e.clientX - drag.x) * k * 1.6, -1.2, 1.2);
    cam.dragPitch = clamp(drag.pitch - (e.clientY - drag.y) * k, -0.35, 0.35);
    cam.dragT = 3.5;
  });
  const endDrag = () => (drag = null);
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);

  // ---------------------------------------------------------------- run lifecycle
  const begin = () => {
    const picked = root.querySelector<HTMLInputElement>('input[name="cb-dog"]:checked')?.value ?? 'fly';
    if (trial.phase !== 'post' || trial.kind.id !== picked) trial = new Trial(picked, seed);
    $('[data-dogname]')!.textContent = trial.kind.name;
    dogTag.textContent = trial.kind.name;
    $('[data-run]')!.textContent = String(run);
    resetCard();
    root.dataset.phase = 'post';
    intro.setAttribute('hidden', '');
    result.setAttribute('hidden', '');
    running = true;
    sound.unlock();
    sound.start();
    queue.length = 0;
    say(`${trial.kind.name} is at your feet. Send ${trial.her === 'her' ? 'her' : 'him'} with Come bye or Away to me.`);
    (document.activeElement as HTMLElement | null)?.blur();
  };
  $('[data-go]')?.addEventListener('click', begin);
  $('[data-again]')?.addEventListener('click', () => {
    seed = Math.floor(Math.random() * 1e6);
    run++;
    trial = new Trial(trial.kind.id, seed);
    result.setAttribute('hidden', '');
    intro.removeAttribute('hidden');
    root.dataset.phase = 'intro';
    running = false;
    (root.querySelector<HTMLInputElement>(`input[value="${trial.kind.id}"]`) ?? null)?.focus({ preventScroll: true });
  });

  const best = () => Number(localStorage.getItem('come-bye-best') ?? 0) || 0;
  const showResult = () => {
    const total = trial.total();
    $('[data-result-title]')!.textContent = ENDINGS[trial.reason ?? 'complete'];
    $('[data-result-total]')!.textContent = String(total);
    const notes = $('[data-result-notes]')!;
    notes.textContent = '';
    for (const e of ELEMENTS) {
      const li = document.createElement('li');
      const b = document.createElement('b');
      b.textContent = e[0].toUpperCase() + e.slice(1);
      const span = document.createElement('span');
      const n = trial.notes[e];
      span.textContent = n.length
        ? n.join('; ')
        : trial.scores[e] === MAX[e]
          ? 'clean'
          : trial.scores[e] === 0
            ? 'not done'
            : '';
      const i = document.createElement('i');
      i.textContent = `${trial.scores[e] ?? 0}`;
      li.append(b, span, i);
      notes.append(li);
    }
    const prev = best();
    let line: string;
    if (total > prev) {
      try {
        localStorage.setItem('come-bye-best', String(total));
      } catch {
        /* storage may be off */
      }
      line = prev ? `Your best run yet; it was ${prev}.` : 'Your first score on the card.';
    } else line = `Your best is ${prev}.`;
    $('[data-result-best]')!.textContent = line;
    result.removeAttribute('hidden');
    root.dataset.phase = 'done';
    $<HTMLButtonElement>('[data-again]')?.focus({ preventScroll: true });
  };

  // ---------------------------------------------------------------- frame
  const binoRect = (): [number, number, number, number] => {
    const W = root.clientWidth;
    if (W < 760) {
      const w = Math.min(220, W * 0.5);
      return [10, 94, w, w / 1.62];
    }
    const w = Math.min(440, W * 0.32);
    return [(W - w) / 2, 14, w, w / 1.62];
  };

  let hidden = false;
  document.addEventListener('visibilitychange', () => {
    hidden = document.hidden;
    if (hidden) sound.suspend();
    else {
      last = performance.now();
      if (running) sound.resume();
    }
  });

  const frame = (now: number) => {
    requestAnimationFrame(frame);
    if (hidden) return;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (running) {
      acc += dt * pace;
      let n = 0;
      while (acc >= STEP && n < 12) {
        trial.step(STEP);
        acc -= STEP;
        n++;
      }
      if (n >= 12) acc = 0;
      simTime += dt * pace;
      for (const e of trial.events.splice(0)) {
        if (e.kind === 'say') say(e.text);
        else if (e.kind === 'score') {
          const cell = scoreCells.get(e.element);
          if (cell) cell.textContent = String(e.points);
          scoreCells.get('total')!.textContent = String(trial.total());
          sound.pencil();
        } else if (e.kind === 'phase') {
          root.dataset.phase = e.phase;
          markRow(e.phase);
        } else if (e.kind === 'end') {
          running = false;
          sound.endRun();
          sound.finish(e.reason === 'complete');
          window.setTimeout(showResult, 2600);
        }
      }
      clockEl.textContent = fmt(trial.limit - trial.clock);
      if (trial.limit - trial.clock < 60) root.dataset.late = '';
      sound.update(trial, dt);
    } else {
      // Behind the intro the field goes on: the ewes graze at the top and the dog waits at heel.
      trial.step(STEP * Math.min(6, dt / STEP));
      trial.events.length = 0;
      simTime += dt;
    }
    if (caption.classList.contains('show') ? now > captionUntil : queue.length) showNext(now);

    // Camera follow.
    const list = trial.active;
    const c = trial.flock.centre(list.length ? list : trial.flock.sheep);
    const v = trial.flock.velocity(list.length ? list : trial.flock.sheep);
    let fx = c.x + v.x * 2;
    let fy = c.y + v.y * 2;
    const ph = trial.phase;
    if (!running && ph === 'post') {
      fx = 0;
      fy = 92;
    } else if (ph === 'post') {
      fx = lerp(0, c.x, 0.55);
      fy = lerp(0, c.y, 0.55);
    } else if (ph === 'outrun') {
      fx = lerp(trial.dog.x, c.x, 0.55);
      fy = lerp(trial.dog.y, c.y, 0.55);
    }
    const rate = 1.4;
    cam.fx = approach(cam.fx, fx, rate, dt);
    cam.fy = approach(cam.fy, fy, rate, dt);
    cam.fz = approach(cam.fz, ground(cam.fx, cam.fy), rate, dt);
    if (cam.dragT > 0 && !drag) {
      cam.dragT -= dt;
      if (cam.dragT <= 0) cam.dragT = 0;
    }
    if (!drag && cam.dragT <= 0) {
      cam.dragYaw = approach(cam.dragYaw, 0, 1.5, dt);
      cam.dragPitch = approach(cam.dragPitch, 0, 1.5, dt);
    }
    const W = root.clientWidth || 1;
    const H = root.clientHeight || 1;
    const portrait = H > W;
    const fov = portrait ? 0.95 : 0.82;
    // Aim a little below the work so the near course stays in frame.
    let dx = cam.fx - eye[0];
    let dy = cam.fy - eye[1];
    const yaw = Math.atan2(dy, dx) + cam.dragYaw;
    // The whole course sits within a few degrees of level from the bank, so the pitch stays put and
    // only the heading follows the work: the ridge and sky above, the post and handler below.
    const pitch = (portrait ? 0.03 : 0.06) + cam.dragPitch;
    dx = Math.cos(yaw) * Math.cos(pitch);
    dy = Math.sin(yaw) * Math.cos(pitch);
    const dz = Math.sin(pitch);
    const view: View = { eye, target: [eye[0] + dx * 50, eye[1] + dy * 50, eye[2] + dz * 50], fov };

    // Binoculars on the sheep while they are far off.
    const flockDist = Math.hypot(c.x - eye[0], c.y - eye[1]);
    const binoWant = flockDist > 55 && (running || ph === 'post') ? 1 : 0;
    binoShow = approach(binoShow, binoWant, 3, dt);
    // On the outrun the glasses follow the dog out and round; then they stay on the sheep.
    let binoTarget = { x: c.x, y: c.y };
    const dogOff = Math.hypot(trial.dog.x - c.x, trial.dog.y - c.y);
    const watchDog = ph === 'outrun' && trial.dog.mode === 'outrun';
    if (watchDog) {
      const k = dogOff < 60 ? 0.45 : 1;
      binoTarget = { x: lerp(c.x, trial.dog.x, k), y: lerp(c.y, trial.dog.y, k) };
    }
    const follow = watchDog ? 5 : 2.5;
    bino.fx = approach(bino.fx, binoTarget.x, follow, dt);
    bino.fy = approach(bino.fy, binoTarget.y, follow, dt);
    const bd = Math.hypot(bino.fx - eye[0], bino.fy - eye[1]);
    const span = watchDog
      ? dogOff < 60
        ? 26 + dogOff * 0.5
        : 8
      : Math.max(9, trial.flock.spread(list.length ? list : trial.flock.sheep) * 2.4 + 5);
    bino.fov = approach(bino.fov, clamp(2 * Math.atan(span / 2 / bd), 0.04, 0.5), 2, dt);
    let binoView: View | null = null;
    let rect: [number, number, number, number] | null = null;
    if (binoShow > 0.02) {
      const bz = ground(bino.fx, bino.fy) + 0.6;
      binoView = { eye, target: [bino.fx, bino.fy, bz], fov: bino.fov };
      rect = binoRect();
      const s = binoShow;
      rect = [rect[0], rect[1] - (1 - s) * (rect[3] + 20), rect[2], rect[3]];
      const mag = Math.max(1, Math.round(view.fov / bino.fov));
      binoLabel.textContent = `×${mag} · ${Math.round(bd)} m`;
      binoLabel.style.left = `${rect[0] + rect[2] / 2}px`;
      binoLabel.style.top = `${rect[1] + rect[3] + 4}px`;
      binoLabel.style.opacity = String(s);
    } else binoLabel.style.opacity = '0';

    const d = trial.dog;
    const h = trial.handler;
    const scene: Scene = {
      view,
      bino: binoView,
      binoRect: rect,
      sheep: trial.flock.sheep,
      extraSheep: extra.map((e, i) => ({ ...e, graze: 0.7 + 0.3 * Math.sin(simTime * 0.3 + i * 1.7) })),
      dog: d,
      setoutDog: { x: SETOUT.x + 7, y: SETOUT.y - 2.5, heading: -Math.PI / 2, speed: 0, gait: 0, crouch: 0, lie: 1 },
      handler: {
        x: h.x,
        y: h.y,
        heading: running || ph !== 'post' ? (wrap(h.heading) as number) : Math.PI / 2,
        walking: h.walking,
        moving: Math.hypot(h.tx - h.x, h.ty - h.y) > 0.1,
      },
      setoutMan: { x: SETOUT.x + 6, y: SETOUT.y - 1.2, heading: -Math.PI / 2, walking: 0, moving: false },
      penGate: trial.penGate,
      time: simTime,
    };
    // The handler faces the work when standing.
    if (!scene.handler.moving) scene.handler.heading = Math.atan2(c.y - h.y, c.x - h.x);
    renderer.render(scene);

    // A small tag over the dog when she is too far off to pick out.
    const dd = Math.hypot(d.x - eye[0], d.y - eye[1]);
    const tagAt = dd > 45 && running ? renderer.project(view, d.x, d.y, ground(d.x, d.y) + 1.2, W, H) : null;
    if (tagAt && tagAt[0] > 0 && tagAt[0] < W && tagAt[1] > 0 && tagAt[1] < H) {
      dogTag.style.transform = `translate(${tagAt[0]}px, ${tagAt[1]}px)`;
      dogTag.style.opacity = String(clamp((dd - 45) / 20, 0, 1));
    } else dogTag.style.opacity = '0';
  };
  requestAnimationFrame(frame);

  // Debug handle for render checks.
  if (params.has('debug')) {
    (window as unknown as { cb: unknown }).cb = {
      get trial() {
        return trial;
      },
      begin,
      give,
      setPace: (p: number) => (pace = p),
      // Loopback: play the page's own whistle straight into the listener, never to the speakers.
      earTest: (cmd: Command) => {
        sound.unlock();
        const ctx = sound.context();
        if (!ctx) return;
        const tap = ctx.createGain();
        ear.busyUntil = () => 0;
        ear.listenTo(ctx, tap);
        sound.whistle(cmd, tap);
      },
      heard: [] as string[],
      // Set pieces for render checks: arrange the field as it would be partway through a run.
      stage: (name: string) => {
        if (!running) begin();
        const t = trial as unknown as {
          command: (c: Command) => void;
          enter: (p: Phase) => void;
          end: (r: string) => void;
          scores: Record<string, number>;
          events: { kind: string; element?: string; points?: number }[];
          handler: { x: number; y: number; tx: number; ty: number };
          flock: { sheep: { x: number; y: number; heading: number; fear: number; graze: number }[] };
          dog: { x: number; y: number; force: (m: string) => void };
          penGate: number;
        };
        if (trial.phase === 'post') t.command('comebye');
        const place = (cx: number, cy: number, r: number, heading: number) =>
          t.flock.sheep.forEach((sh, i) => {
            sh.x = cx + Math.cos(i * 2.4) * r * (0.4 + (i % 3) * 0.3);
            sh.y = cy + Math.sin(i * 2.4) * r * (0.4 + (i % 3) * 0.3);
            sh.heading = heading;
            sh.graze = 0;
          });
        const score = (els: Part[], pts: number[]) =>
          els.forEach((e, i) => {
            t.scores[e] = pts[i];
            t.events.push({ kind: 'score', element: e, points: pts[i] });
          });
        if (name === 'drive') {
          score(['outrun', 'lift', 'fetch'], [18, 9, 16]);
          t.enter('drive');
          place(-24, 34, 3, 2.2);
          t.dog.x = -14;
          t.dog.y = 24;
          t.dog.force('walkup');
        } else if (name === 'shed') {
          score(['outrun', 'lift', 'fetch', 'drive'], [18, 9, 16, 24]);
          t.enter('shed');
          t.handler.x = t.handler.tx = 3;
          t.handler.y = t.handler.ty = 12;
          place(0, 27, 3.2, -1.6);
          t.dog.x = -2;
          t.dog.y = 40;
          t.dog.force('stand');
        } else if (name === 'pen') {
          score(['outrun', 'lift', 'fetch', 'drive', 'shed'], [18, 9, 16, 24, 8]);
          t.enter('pen');
          t.penGate = 1;
          t.handler.x = t.handler.tx = PEN_HANDLER.x;
          t.handler.y = t.handler.ty = PEN_HANDLER.y;
          place(17.5, 7, 1.6, 0);
          t.dog.x = 9;
          t.dog.y = 6;
          t.dog.force('stand');
        } else if (name === 'done') {
          score(['outrun', 'lift', 'fetch', 'drive', 'shed'], [18, 9, 16, 24, 8]);
          t.enter('pen');
          t.end('complete');
        }
      },
    };
  }
  root.dataset.ready = '';
}
