// /balloon-animals/: wires the studio together: the balloon, the view, the
// card, the pump, and the pointer.

import { Balloon, INCH, LATEX, NECK, R, SLACK } from './_balloon';
import { View, type Palette } from './_view';
import { RECIPES, type Recipe, type Step } from './_recipes';
import { Sound } from './_sound';

type V3 = [number, number, number];

export const COLOURS: Record<string, { name: string; hex: string; cyc: string }> = {
  red: { name: 'Red', hex: '#d42a30', cyc: '#bfe0da' },
  orange: { name: 'Orange', hex: '#f06e24', cyc: '#c6d3ee' },
  yellow: { name: 'Yellow', hex: '#f5c116', cyc: '#b8c1ec' },
  green: { name: 'Lime', hex: '#56b33c', cyc: '#f2d2c2' },
  sky: { name: 'Sky', hex: '#3fa9e6', cyc: '#f5d9a2' },
  blue: { name: 'Royal', hex: '#2443b0', cyc: '#f3df9c' },
  purple: { name: 'Violet', hex: '#7b3cb0', cyc: '#d5ecc4' },
  pink: { name: 'Pink', hex: '#f27aad', cyc: '#c9e3ee' },
  white: { name: 'White', hex: '#f1ede4', cyc: '#e2ad9e' },
  black: { name: 'Black', hex: '#1a191e', cyc: '#efd2cb' },
};

const hexRgb = (h: string): V3 => [
  parseInt(h.slice(1, 3), 16) / 255,
  parseInt(h.slice(3, 5), 16) / 255,
  parseInt(h.slice(5, 7), 16) / 255,
];

/** Inches to the nearest half, as a twister would say it. */
export function inches(cm: number): string {
  const half = Math.max(0, Math.round((cm / INCH) * 2) / 2);
  const whole = Math.floor(half);
  const frac = half - whole > 0 ? '½' : '';
  if (whole === 0 && frac) return '½ in';
  return `${whole}${frac} in`;
}

interface Op {
  t: 'p' | 't' | 'j' | 's';
  v: number[];
}

export function start(root: HTMLElement): void {
  const canvas = root.querySelector<HTMLCanvasElement>('[data-view]')!;
  const overlay = root.querySelector<HTMLCanvasElement>('[data-overlay]')!;
  const say = root.querySelector<HTMLElement>('[data-say]')!;
  let view: View;
  try {
    view = new View(canvas);
  } catch {
    root.dataset.stage = 'nogl';
    return;
  }
  const octx = overlay.getContext('2d')!;
  const sound = new Sound();
  const params = new URLSearchParams(location.search);
  const debug = params.has('debug');

  let colour = 'red';
  const pal: Palette = { balloon: hexRgb(COLOURS.red.hex), cyc: hexRgb(COLOURS.red.cyc) };
  let palTarget: Palette = { ...pal };
  let balloon = new Balloon();
  let recipe: Recipe | null = RECIPES[0];
  let stepIndex = 0;
  let offCard = false;
  /** Point ids in the order the twists were made: [knot, first twist, ...]. */
  let order: number[] = [0];
  let ops: Op[] = [];
  let mode: 'twist' | 'pin' = 'twist';
  /** The card's light hand on the bubbles, until the visitor poses one themselves. */
  let held = true;
  let pumping = false;
  let pumpClock = 0;
  let pumpTarget = 0;
  let lastFrame = performance.now();
  let idleSpin = 0;
  const frame = { target: [0, 40, 0] as V3, dist: 260 };

  // ---- DOM -------------------------------------------------------------
  const $ = <T extends HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
  const pumpBtn = $<HTMLButtonElement>('[data-pump]');
  const standBtn = $<HTMLButtonElement>('[data-stand]');
  const pinBtn = $<HTMLButtonElement>('[data-pin]');
  const newBtn = $<HTMLButtonElement>('[data-new]');
  const shareBtn = $<HTMLButtonElement>('[data-share]');
  const muteBtn = $<HTMLButtonElement>('[data-mute]');
  const meterFill = $<HTMLElement>('[data-meter-fill]');
  const meterAim = $<HTMLElement>('[data-meter-aim]');
  const meterText = $<HTMLElement>('[data-meter-text]');
  const steps = $<HTMLOListElement>('[data-steps]');
  const cardTitle = $<HTMLElement>('[data-card-title]');
  const cardBlurb = $<HTMLElement>('[data-card-blurb]');
  const restart = $<HTMLButtonElement>('[data-restart]');
  const swatches = root.querySelectorAll<HTMLButtonElement>('[data-colour]');
  const tabs = root.querySelectorAll<HTMLButtonElement>('[data-recipe]');

  const tell = (msg: string) => {
    say.textContent = msg;
  };

  // ---- recipe card ----------------------------------------------------
  const currentStep = (): Step | null => (recipe && !offCard ? (recipe.steps[stepIndex] ?? null) : null);

  function renderCard(): void {
    tabs.forEach((t) => t.setAttribute('aria-pressed', String((recipe?.id ?? 'free') === t.dataset.recipe)));
    root.dataset.card = recipe ? 'recipe' : 'free';
    root.dataset.off = String(offCard);
    if (!recipe) {
      cardTitle.textContent = 'Free twisting';
      cardBlurb.textContent =
        'No card. Pump, twist anywhere, and lock any two twists together. Bubbles show their length as you go.';
      steps.replaceChildren();
      return;
    }
    cardTitle.textContent = recipe.name;
    cardBlurb.textContent = recipe.blurb;
    steps.replaceChildren(
      ...recipe.steps.map((st, k) => {
        const li = document.createElement('li');
        li.textContent = st.say;
        li.dataset.n = String(k + 1);
        li.dataset.state = offCard ? 'off' : k < stepIndex ? 'done' : k === stepIndex ? 'now' : 'next';
        return li;
      }),
    );
    const now = steps.querySelector<HTMLElement>('[data-state="now"]');
    if (now) now.scrollIntoView({ block: 'nearest' });
  }

  function advance(): void {
    if (!recipe || offCard) return;
    stepIndex++;
    const st = currentStep();
    renderCard();
    // A shared balloon replaying itself needs no instructions.
    if (replay.length) return;
    if (st) tell(hintFor(st));
    else tell(`That's a ${recipe.name.toLowerCase()}. Drag a bubble to pose it, or start another balloon.`);
    standBtn.dataset.cue = String(st?.kind === 'stand');
  }

  /** What to do with your hands for a step; the card itself says what to make. */
  function hintFor(st: Step): string {
    if (st.kind === 'pump') return 'Hold the pump. Let go when the gauge reaches its white mark.';
    if (st.kind === 'twist') return 'Click the balloon on the dashed ring to twist it there.';
    if (st.kind === 'join') return 'Drag one ringed twist onto the other.';
    return st.kind === 'stand' ? 'All twisted. Stand it up to set it on the floor.' : st.say;
  }

  function goOffCard(why: string): void {
    if (!recipe || offCard) return;
    offCard = true;
    renderCard();
    tell(why);
  }

  // ---- balloon lifecycle ----------------------------------------------
  function newBalloon(keepRecipe = true): void {
    balloon = new Balloon();
    held = true;
    order = [0];
    ops = [];
    stepIndex = 0;
    offCard = false;
    if (!keepRecipe) recipe = null;
    mode = 'twist';
    pinBtn.setAttribute('aria-pressed', 'false');
    standBtn.setAttribute('aria-pressed', 'false');
    standBtn.textContent = 'Stand it up';
    standBtn.dataset.cue = 'false';
    newBtn.dataset.cue = 'false';
    root.dataset.stage = 'pump';
    renderCard();
    const st = currentStep();
    tell(st ? hintFor(st) : 'Hold the pump to blow the balloon up.');
    pumpTarget = st?.kind === 'pump' && st.tail ? LATEX - (st.tail * INCH) / SLACK : 0;
  }

  function setColour(key: string): void {
    colour = key;
    palTarget = { balloon: hexRgb(COLOURS[key].hex), cyc: hexRgb(COLOURS[key].cyc) };
    swatches.forEach((s) => s.setAttribute('aria-pressed', String(s.dataset.colour === key)));
  }

  function pumpStroke(): void {
    if (balloon.tied || balloon.gone) return;
    const amount = balloon.air < 30 ? 9 : 11;
    const ok = balloon.pump(amount);
    sound.pump(balloon.front / LATEX);
    ops.push({ t: 'p', v: [Math.round(balloon.air * 10) / 10] });
    if (!ok) burst('Too much air: there was nothing left for it to stretch into.');
  }

  function burst(msg: string): void {
    pumping = false;
    pumpBtn.setAttribute('aria-pressed', 'false');
    root.dataset.stage = 'gone';
    newBtn.dataset.cue = 'true';
    tell(`${msg} Hold the pump to start another.`);
  }

  function twistAt(sv: number): void {
    if (balloon.gone) return;
    const st = currentStep();
    // On the card, a click near the marked spot lands on it exactly.
    const aimed = guideS();
    if (aimed !== null && Math.abs(sv - aimed) < INCH * 1.1) sv = aimed;
    const problem = balloon.twistProblem(sv);
    if (problem === 'close') {
      tell('Too close to another twist to grip.');
      return;
    }
    if (problem === 'tail') {
      tell('That part is barely inflated. Twist further in, or pump more first.');
      return;
    }
    if (problem === 'empty') {
      tell('Pump some air in first.');
      return;
    }
    if (problem) return;
    const wasTied = balloon.tied;
    const before = balloon.points.length;
    const res = balloon.twist(sv);
    if (res === 'pop') {
      sound.pop(true);
      burst('Pop. Every twist pushes air towards the end, and that one had nowhere left to go.');
      return;
    }
    if (res !== 'ok') return;
    if (!wasTied) {
      root.dataset.stage = 'twist';
      sound.knot();
      if (st?.kind === 'pump') {
        const tail = balloon.tailLeft() / INCH;
        const want = st.tail ?? 0;
        if (Math.abs(tail - want) > 1.6) {
          tell(`Tied off with ${inches(balloon.tailLeft())} left; the card wanted ${want}. Carry on and see.`);
        }
        advance();
      }
    }
    const pt = balloon.points[balloon.points.length - 1];
    if (balloon.points.length > before) {
      ops.push({ t: 't', v: [Math.round(sv * 100) / 100] });
      // Keep the twists in the order they were made along the card.
      order.push(pt.id);
    }
    sound.twist();
    const now = currentStep();
    if (now?.kind === 'twist') {
      if (aimed !== null && Math.abs(pt.s - aimed) < 0.01) {
        holdBubble(now);
        advance();
      } else
        goOffCard('Off the card now: that twist is not where it marked. Carry on freehand, or start the card again.');
    } else if (now && now.kind !== 'pump') {
      goOffCard('Off the card now. Carry on freehand, or start the card again.');
    }
    updateMeter();
  }

  function joinPoints(a: number, b: number): void {
    if (!balloon.join(a, b)) return;
    ops.push({ t: 'j', v: [order.indexOf(a), order.indexOf(b)] });
    sound.lock();
    const st = currentStep();
    if (st?.kind === 'join' && st.join) {
      const want = [order[st.join[0]], order[st.join[1]]];
      const match = (want[0] === a && want[1] === b) || (want[0] === b && want[1] === a);
      if (match) advance();
      else goOffCard('Off the card: those were not the twists it named. Carry on freehand.');
    } else if (st) goOffCard('Off the card now. Carry on freehand.');
  }

  /** The card says how the bubble just made is held; once every twist is made, the leftover too. */
  function holdBubble(st: Step): void {
    if (!recipe || !held) return;
    const a = order[order.length - 2];
    const b = order[order.length - 1];
    if (st.dir || st.side) balloon.holds.push({ a, b, dir: st.dir, side: st.side });
    const next = recipe.steps.slice(stepIndex + 1).find((s) => s.kind === 'twist');
    // The rest of the balloon is held pointing where the next bubble will go
    // (the camera frames the work, so a long rest can run out of shot).
    balloon.lead = next?.dir ? { a: b, b: -1, dir: next.dir } : null;
    if (!next) balloon.holds.push({ a: b, b: -1, dir: recipe.rest.dir, side: recipe.rest.side });
  }

  /** Where the card wants the next twist, as a latex coordinate. */
  function guideS(): number | null {
    let st = currentStep();
    // While pumping, the mark shows where the first twist will go.
    if (st?.kind === 'pump' && recipe) st = recipe.steps[stepIndex + 1] ?? null;
    if (st?.kind !== 'twist' || !st.len) return null;
    const last = balloon.pointById(order[order.length - 1]);
    if (!last) return null;
    return last.s + st.len * INCH;
  }

  function setStanding(on: boolean): void {
    if (balloon.gone || !balloon.tied) {
      tell('Tie it off first: make a twist.');
      return;
    }
    // A carded sword is laid down; everything else stands on its feet.
    const lie = on && recipe && !offCard && held ? recipe.lie : undefined;
    balloon.setStanding(on, lie ?? [0, -1, 0]);
    balloon.drag = null;
    standBtn.setAttribute('aria-pressed', String(on));
    standBtn.textContent = on ? 'Pick it up' : 'Stand it up';
    ops.push({ t: 's', v: [on ? 1 : 0] });
    if (on) {
      const st = currentStep();
      if (st?.kind === 'stand') advance();
      standBtn.dataset.cue = 'false';
    }
  }

  function updateMeter(): void {
    const inflated = Math.min(1, Math.max(0, (balloon.front - NECK) / (LATEX - NECK)));
    meterFill.style.setProperty('--fill', String(balloon.gone ? 0 : inflated));
    if (pumpTarget > 0 && !balloon.tied) {
      meterAim.hidden = false;
      meterAim.style.setProperty('--aim', String((pumpTarget - NECK) / (LATEX - NECK)));
    } else meterAim.hidden = true;
    const left = balloon.tailLeft();
    meterText.textContent = balloon.gone ? 'Popped' : balloon.air <= 0 ? 'Empty' : `${inches(left)} left limp`;
    root.dataset.tight = String(!balloon.gone && balloon.air > 0 && left < INCH * 1.2);
    const made = balloon.tied && !balloon.gone;
    standBtn.disabled = !made;
    shareBtn.disabled = !made;
    pinBtn.disabled = balloon.gone || balloon.air <= 0;
  }

  // ---- pointer ---------------------------------------------------------
  type Press =
    | { kind: 'press'; x: number; y: number; s: number; i: number; pid: number }
    | { kind: 'pose'; i: number; depth: V3; pid: number }
    | { kind: 'join'; from: number; x: number; y: number; pid: number; over: number }
    | { kind: 'orbit'; x: number; y: number; pid: number };
  let press: Press | null = null;
  let hover: { x: number; y: number } | null = null;
  const pointers = new Map<number, { x: number; y: number }>();
  let pinch = 0;

  const local = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  /** The twist (or knot) drawn under the pointer, if any. */
  function knotAt(x: number, y: number, except = -1, reach = 26): number {
    if (!balloon.tied || balloon.gone) return -1;
    let best = -1;
    let bestD = reach;
    for (const pt of balloon.sortedPoints()) {
      if (pt.id === except) continue;
      const i = balloon.particleOf(pt.id);
      if (i < 0) continue;
      const [sx, sy] = view.cam.project(
        [balloon.x[i * 3], balloon.x[i * 3 + 1], balloon.x[i * 3 + 2]],
        view.width,
        view.height,
      );
      const d = Math.hypot(sx - x, sy - y);
      if (d < bestD) {
        bestD = d;
        best = pt.id;
      }
    }
    return best;
  }

  /** The twist a drag from `from` would lock onto if let go at (x, y). */
  function dropTarget(from: number, x: number, y: number): number {
    // On the card, the other ringed twist takes a drop anywhere near it.
    const st = currentStep();
    if (st?.kind === 'join' && st.join) {
      const ids = [order[st.join[0]], order[st.join[1]]];
      const other = ids[0] === from ? ids[1] : ids[1] === from ? ids[0] : -1;
      const i = other >= 0 ? balloon.particleOf(other) : -1;
      if (i >= 0) {
        const [sx, sy] = view.cam.project(
          [balloon.x[i * 3], balloon.x[i * 3 + 1], balloon.x[i * 3 + 2]],
          view.width,
          view.height,
        );
        if (Math.hypot(sx - x, sy - y) < 64 && balloon.canJoin(from, other)) return other;
      }
    }
    const k = knotAt(x, y, from, 40);
    return k >= 0 && balloon.canJoin(from, k) ? k : -1;
  }

  canvas.addEventListener('pointerdown', (e) => {
    sound.wake();
    const p = local(e);
    pointers.set(e.pointerId, p);
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic pointer */
    }
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = Math.hypot(a.x - b.x, a.y - b.y);
      press = null;
      balloon.drag = null;
      return;
    }
    const k = mode === 'twist' ? knotAt(p.x, p.y) : -1;
    if (k >= 0) {
      press = { kind: 'join', from: k, x: p.x, y: p.y, pid: e.pointerId, over: -1 };
      return;
    }
    const hit = view.pick(balloon, p.x, p.y);
    if (hit) press = { kind: 'press', x: p.x, y: p.y, s: hit.s, i: hit.i, pid: e.pointerId };
    else press = { kind: 'orbit', x: p.x, y: p.y, pid: e.pointerId };
  });

  canvas.addEventListener('pointermove', (e) => {
    const p = local(e);
    hover = p;
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, p);
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch > 0) view.cam.zoom = Math.min(2.5, Math.max(0.35, view.cam.zoom * (pinch / d)));
      pinch = d;
      return;
    }
    if (!press || press.pid !== e.pointerId) return;
    if (press.kind === 'press') {
      if (Math.hypot(p.x - press.x, p.y - press.y) > 6) {
        const i = press.i;
        press = {
          kind: 'pose',
          i,
          depth: [balloon.x[i * 3], balloon.x[i * 3 + 1], balloon.x[i * 3 + 2]],
          pid: e.pointerId,
        };
      }
    }
    if (press.kind === 'pose') {
      if (held && balloon.holds.length) {
        held = false;
        balloon.holds = [];
        balloon.lead = null;
      }
      const target = onPlane(p.x, p.y, press.depth);
      if (target) {
        balloon.drag = { i: press.i, x: target[0], y: Math.max(target[1], 0.5), z: target[2] };
        press.depth = target;
      }
    } else if (press.kind === 'orbit') {
      view.cam.yaw -= (p.x - press.x) * 0.006;
      view.cam.pitch = Math.min(1.3, Math.max(-0.05, view.cam.pitch + (p.y - press.y) * 0.005));
      press.x = p.x;
      press.y = p.y;
    } else if (press.kind === 'join') {
      press.x = p.x;
      press.y = p.y;
      press.over = dropTarget(press.from, p.x, p.y);
    }
  });

  const finish = (e: PointerEvent) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = 0;
    if (!press || press.pid !== e.pointerId) return;
    const pr = press;
    press = null;
    if (pr.kind === 'press' && e.type === 'pointerup') {
      if (mode === 'pin') {
        balloon.popAt(pr.s);
        const popped = balloon.events.some((ev) => ev.type === 'pop');
        if (popped) {
          if (balloon.gone) burst('Pop.');
          else tell('One bubble gone. The twists either side held.');
        } else tell('Nothing to pop there: that part is limp.');
        mode = 'twist';
        pinBtn.setAttribute('aria-pressed', 'false');
        root.dataset.mode = 'twist';
        goOffCard('Off the card now.');
      } else twistAt(pr.s);
    } else if (pr.kind === 'pose') {
      balloon.drag = null;
    } else if (pr.kind === 'join') {
      // Bubbles settle as you drag: look again where the pointer let go.
      const over = dropTarget(pr.from, pr.x, pr.y);
      if (over >= 0) joinPoints(pr.from, over);
      else tell('Drag a twist onto another twist to lock them together.');
    }
  };
  canvas.addEventListener('pointerup', finish);
  canvas.addEventListener('pointercancel', finish);
  canvas.addEventListener('pointerleave', () => {
    hover = null;
  });
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      view.cam.zoom = Math.min(2.5, Math.max(0.35, view.cam.zoom * Math.exp(e.deltaY * 0.001)));
    },
    { passive: false },
  );

  /** Where the pointer meets a plane facing the camera through a point. */
  function onPlane(x: number, y: number, through: V3): V3 | null {
    const { o, d } = view.cam.ray(x, y, view.width, view.height);
    const f: V3 = [
      view.cam.target[0] - view.cam.eye[0],
      view.cam.target[1] - view.cam.eye[1],
      view.cam.target[2] - view.cam.eye[2],
    ];
    const fl = Math.hypot(...f);
    const n: V3 = [f[0] / fl, f[1] / fl, f[2] / fl];
    const den = d[0] * n[0] + d[1] * n[1] + d[2] * n[2];
    if (Math.abs(den) < 1e-6) return null;
    const t = ((through[0] - o[0]) * n[0] + (through[1] - o[1]) * n[1] + (through[2] - o[2]) * n[2]) / den;
    return [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t];
  }

  // ---- controls --------------------------------------------------------
  const startPump = (e: Event) => {
    e.preventDefault();
    sound.wake();
    if (balloon.gone) newBalloon();
    if (balloon.tied) {
      tell('It is tied off. Start a new balloon to pump another.');
      return;
    }
    pumping = true;
    pumpClock = 0;
    pumpBtn.setAttribute('aria-pressed', 'true');
    pumpStroke();
  };
  const stopPump = () => {
    pumping = false;
    pumpBtn.setAttribute('aria-pressed', 'false');
  };
  pumpBtn.addEventListener('pointerdown', startPump);
  pumpBtn.addEventListener('pointerup', stopPump);
  pumpBtn.addEventListener('pointerleave', stopPump);
  pumpBtn.addEventListener('pointercancel', stopPump);
  pumpBtn.addEventListener('keydown', (e) => {
    if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) startPump(e);
  });
  pumpBtn.addEventListener('keyup', (e) => {
    if (e.key === ' ' || e.key === 'Enter') stopPump();
  });
  pumpBtn.addEventListener('click', (e) => e.preventDefault());

  standBtn.addEventListener('click', () => {
    sound.wake();
    setStanding(!balloon.standing);
  });
  pinBtn.addEventListener('click', () => {
    sound.wake();
    mode = mode === 'pin' ? 'twist' : 'pin';
    pinBtn.setAttribute('aria-pressed', String(mode === 'pin'));
    root.dataset.mode = mode;
    tell(mode === 'pin' ? 'Pick a bubble to pop.' : 'Put the pin away.');
  });
  newBtn.addEventListener('click', () => {
    sound.wake();
    newBalloon();
  });
  restart.addEventListener('click', () => newBalloon());
  swatches.forEach((s) =>
    s.addEventListener('click', () => {
      sound.wake();
      setColour(s.dataset.colour!);
      if (balloon.air > 0 || balloon.gone) newBalloon();
    }),
  );
  tabs.forEach((t) =>
    t.addEventListener('click', () => {
      const id = t.dataset.recipe;
      recipe = RECIPES.find((r) => r.id === id) ?? null;
      if (recipe) setColour(recipe.colour);
      newBalloon(true);
    }),
  );
  muteBtn.addEventListener('click', () => {
    const on = !sound.enabled;
    sound.setEnabled(on);
    muteBtn.setAttribute('aria-pressed', String(on));
    muteBtn.textContent = on ? 'Sound on' : 'Sound off';
  });
  shareBtn.addEventListener('click', async () => {
    const url = new URL(location.href);
    url.search = '';
    url.hash = encode();
    try {
      await navigator.clipboard.writeText(url.toString());
      tell('Link copied. Whoever opens it watches this balloon get made again.');
    } catch {
      history.replaceState(null, '', url);
      tell('The address bar now holds a link to this balloon.');
    }
  });

  // ---- share links -----------------------------------------------------
  function encode(): string {
    const parts = [`c=${colour}`, `a=${Math.round(balloon.air * 10) / 10}`];
    // Made from the card, untouched: the replay follows the card too.
    if (recipe && !offCard && held) parts.push(`r=${recipe.id}`);
    const tw = ops.filter((o) => o.t === 't').map((o) => o.v[0]);
    if (tw.length) parts.push(`t=${tw.join(',')}`);
    const jn = ops.filter((o) => o.t === 'j').map((o) => `${o.v[0]}-${o.v[1]}`);
    if (jn.length) parts.push(`j=${jn.join(',')}`);
    if (balloon.standing) parts.push('s=1');
    return parts.join('&');
  }

  let replay: (() => void)[] = [];
  let replayClock = 0;
  function decode(hash: string): boolean {
    const q = new URLSearchParams(hash.replace(/^#/, ''));
    const c = q.get('c');
    const a = Number(q.get('a'));
    if (!c || !(c in COLOURS) || !(a > 0)) return false;
    recipe = RECIPES.find((r) => r.id === q.get('r')) ?? null;
    setColour(c);
    newBalloon(true);
    tell('Someone made this and sent it to you. Watch it come together.');
    const tw = (q.get('t') ?? '')
      .split(',')
      .filter(Boolean)
      .map(Number)
      .filter((v) => v > 0 && v < LATEX);
    const jn = (q.get('j') ?? '')
      .split(',')
      .filter(Boolean)
      .map((p) => p.split('-').map(Number));
    const queue: (() => void)[] = [];
    queue.push(() => {
      while (balloon.air < a - 0.01) {
        const ok = balloon.pump(Math.min(11, a - balloon.air));
        if (!ok) break;
      }
      sound.pump(balloon.front / LATEX);
    });
    // Lock twists go in once both their twists exist.
    const pending = jn.filter((p) => p.length === 2 && p.every((v) => Number.isInteger(v) && v >= 0));
    tw.forEach((sv, k) => {
      queue.push(() => twistAt(sv));
      for (const [x, y] of pending) {
        if (Math.max(x, y) === k + 1) queue.push(() => joinPoints(order[x], order[y]));
      }
    });
    if (q.get('s') === '1') queue.push(() => setStanding(true));
    queue.push(() => tell('Made and sent. Pose this one, or pump your own.'));
    replay = queue;
    replayClock = 0.8;
    return true;
  }

  // ---- overlay ---------------------------------------------------------
  function drawOverlay(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = view.width;
    const h = view.height;
    if (overlay.width !== Math.round(w * dpr)) overlay.width = Math.round(w * dpr);
    if (overlay.height !== Math.round(h * dpr)) overlay.height = Math.round(h * dpr);
    octx.setTransform(dpr, 0, 0, dpr, 0, 0);
    octx.clearRect(0, 0, w, h);
    if (balloon.gone) return;
    const proj = (p: V3) => view.cam.project(p, w, h);
    const ink = 'rgba(29, 26, 36, 0.9)';
    octx.font = '600 13px ' + getComputedStyle(root).getPropertyValue('--font-balloons');
    octx.textAlign = 'center';
    octx.textBaseline = 'middle';

    // The card's mark for the next twist.
    const aim = guideS();
    if (aim !== null && aim < balloon.front - R) {
      const c = balloon.positionAt(aim);
      const [sx, sy, sw] = proj(c);
      const px = (R * 1.25 * view.height) / (sw * Math.tan(view.cam.fov / 2) * 2);
      const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 260);
      octx.strokeStyle = `rgba(255, 255, 255, ${0.65 + pulse * 0.35})`;
      octx.lineWidth = 2.5;
      octx.setLineDash([5, 4]);
      octx.beginPath();
      octx.arc(sx, sy, Math.max(10, px), 0, Math.PI * 2);
      octx.stroke();
      octx.setLineDash([]);
      let st = currentStep();
      if (st?.kind === 'pump' && recipe) st = recipe.steps[stepIndex + 1] ?? null;
      label(`${st?.name ?? ''} · ${inches((st?.len ?? 0) * INCH)}`, sx, sy - Math.max(10, px) - 16);
    }

    // The card's two twists to lock.
    const st = currentStep();
    if (st?.kind === 'join' && st.join) {
      const ids = [order[st.join[0]], order[st.join[1]]];
      const pts = ids.map((id) => balloon.particleOf(id)).filter((i) => i >= 0);
      if (pts.length === 2) {
        const [a, b] = pts.map((i) => proj([balloon.x[i * 3], balloon.x[i * 3 + 1], balloon.x[i * 3 + 2]]));
        const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 220);
        // White rings with a dark keyline, so they read on any balloon and backdrop.
        for (const [style, width] of [
          ['rgba(29, 26, 36, 0.55)', 5],
          ['rgba(255, 255, 255, 0.95)', 2.5],
        ] as const) {
          octx.strokeStyle = style;
          octx.lineWidth = width;
          octx.setLineDash([4, 5]);
          octx.beginPath();
          octx.moveTo(a[0], a[1]);
          octx.lineTo(b[0], b[1]);
          octx.stroke();
          octx.setLineDash([]);
          for (const q of [a, b]) {
            octx.beginPath();
            octx.arc(q[0], q[1], 12 + pulse * 5, 0, Math.PI * 2);
            octx.stroke();
          }
        }
      }
    }

    // A join in progress.
    if (press?.kind === 'join') {
      const i = balloon.particleOf(press.from);
      if (i >= 0) {
        const a = proj([balloon.x[i * 3], balloon.x[i * 3 + 1], balloon.x[i * 3 + 2]]);
        octx.strokeStyle = ink;
        octx.lineWidth = 2;
        octx.beginPath();
        octx.moveTo(a[0], a[1]);
        octx.lineTo(press.x, press.y);
        octx.stroke();
        octx.beginPath();
        octx.arc(a[0], a[1], 8, 0, Math.PI * 2);
        octx.stroke();
        if (press.over >= 0) {
          const j = balloon.particleOf(press.over);
          const b = proj([balloon.x[j * 3], balloon.x[j * 3 + 1], balloon.x[j * 3 + 2]]);
          octx.fillStyle = 'rgba(255,255,255,0.85)';
          octx.beginPath();
          octx.arc(b[0], b[1], 11, 0, Math.PI * 2);
          octx.fill();
          octx.stroke();
        }
      }
      return;
    }

    // Hover: the bubble a click would make, or the twist a drag would lock.
    if (hover && !press && !balloon.standing) {
      const k = mode === 'twist' ? knotAt(hover.x, hover.y) : -1;
      if (k >= 0) {
        const i = balloon.particleOf(k);
        const q = proj([balloon.x[i * 3], balloon.x[i * 3 + 1], balloon.x[i * 3 + 2]]);
        octx.strokeStyle = ink;
        octx.lineWidth = 2;
        octx.beginPath();
        octx.arc(q[0], q[1], 9, 0, Math.PI * 2);
        octx.stroke();
        canvas.style.cursor = 'grab';
        return;
      }
      const hit = view.pick(balloon, hover.x, hover.y);
      canvas.style.cursor = hit ? (mode === 'pin' ? 'crosshair' : 'pointer') : 'default';
      if (hit && mode === 'twist') {
        let sv = hit.s;
        const aim2 = guideS();
        if (aim2 !== null && Math.abs(sv - aim2) < INCH * 1.1) sv = aim2;
        const problem = balloon.twistProblem(sv);
        if (!problem) {
          const pts = balloon.sortedPoints();
          let prev = NECK;
          for (const pt of pts) if (pt.s < sv) prev = pt.s;
          const c = balloon.positionAt(sv);
          const [sx, sy] = proj(c);
          octx.strokeStyle = ink;
          octx.lineWidth = 2;
          octx.beginPath();
          octx.moveTo(sx - 7, sy - 7);
          octx.lineTo(sx + 7, sy + 7);
          octx.moveTo(sx + 7, sy - 7);
          octx.lineTo(sx - 7, sy + 7);
          octx.stroke();
          label(inches(sv - prev), sx, sy - 26);
        }
      }
    }
  }

  function label(text: string, x: number, y: number): void {
    const w = octx.measureText(text).width + 16;
    octx.fillStyle = 'rgba(255, 250, 242, 0.94)';
    octx.beginPath();
    octx.roundRect(x - w / 2, y - 12, w, 24, 12);
    octx.fill();
    octx.fillStyle = '#1d1a24';
    octx.fillText(text, x, y + 0.5);
  }

  // ---- loop ------------------------------------------------------------
  function frameCamera(dt: number): void {
    // On the card, frame the work and the next stretch of balloon, not the whole untwisted rest.
    const working = recipe && !offCard && balloon.tied && recipe.steps.slice(stepIndex).some((s) => s.kind === 'twist');
    const upTo = working ? balloon.lastPointS() + 12 * INCH : Infinity;
    const bb = balloon.gone ? { c: [frame.target[0], 20, frame.target[2]], r: 40 } : balloon.bounds(upTo);
    const cam = view.cam;
    const fovH = 2 * Math.atan(Math.tan(cam.fov / 2) * cam.aspect * (1 - cam.reserve));
    const fit = Math.min(cam.fov, fovH);
    const want = (bb.r / Math.sin(fit / 2)) * 1.08;
    const k = 1 - Math.exp(-dt * 2.2);
    for (let c = 0; c < 3; c++) frame.target[c] += (bb.c[c] - frame.target[c]) * k;
    frame.dist += (Math.max(70, want) - frame.dist) * (1 - Math.exp(-dt * 1.6));
    cam.target = [frame.target[0], Math.max(frame.target[1], 14), frame.target[2]];
    cam.dist = frame.dist;
  }

  function tick(now: number): void {
    const dt = Math.min(1 / 30, (now - lastFrame) / 1000);
    lastFrame = now;
    view.resize();
    // Leave room for the card on wide screens.
    const wide = view.width > 900;
    view.cam.reserve = wide ? Math.min(0.42, 400 / view.width) : 0;
    view.cam.shiftX = wide ? -view.cam.reserve : 0;
    view.cam.shiftY = wide ? 0 : 0.18;

    if (pumping) {
      pumpClock += dt;
      if (pumpClock > 0.42) {
        pumpClock -= 0.42;
        pumpStroke();
      }
    }
    if (replay.length) {
      replayClock -= dt;
      if (replayClock <= 0) {
        replay.shift()!();
        replayClock = 0.7;
      }
    }
    for (let c = 0; c < 3; c++) {
      pal.balloon[c] += (palTarget.balloon[c] - pal.balloon[c]) * (1 - Math.exp(-dt * 6));
      pal.cyc[c] += (palTarget.cyc[c] - pal.cyc[c]) * (1 - Math.exp(-dt * 3));
    }
    balloon.step(dt);
    for (const ev of balloon.events) {
      if (ev.type === 'bump') sound.bump(ev.speed, ev.size);
      else if (ev.type === 'floor') sound.bump(ev.speed, R);
      else if (ev.type === 'rub') sound.rub(ev.speed);
      else if (ev.type === 'pop') sound.pop(ev.whole);
    }
    balloon.events.length = 0;
    if (balloon.standing && !press) {
      idleSpin += dt;
      if (idleSpin > 2.5) view.cam.yaw += dt * 0.12;
    } else idleSpin = 0;
    frameCamera(dt);
    view.render(balloon, pal, { pumpTip: !balloon.tied && !balloon.gone });
    drawOverlay();
    updateMeter();
    requestAnimationFrame(tick);
  }

  // ---- go --------------------------------------------------------------
  root.dataset.mode = 'twist';
  if (!(location.hash && decode(location.hash))) {
    setColour(recipe?.colour ?? 'red');
    newBalloon();
  }
  addEventListener('hashchange', () => {
    if (location.hash) decode(location.hash);
  });
  document.addEventListener('visibilitychange', () => sound.setHidden(document.hidden));
  requestAnimationFrame((t) => {
    lastFrame = t;
    tick(t);
  });

  if (debug) {
    (window as unknown as { __balloons: unknown }).__balloons = {
      get balloon() {
        return balloon;
      },
      view,
      twistAt,
      joinPoints,
      order: () => order,
      pump: (n: number) => {
        for (let k = 0; k < n; k++) pumpStroke();
      },
      pumpTo: (tailIn: number) => {
        const target = LATEX - (tailIn * INCH) / SLACK;
        while (balloon.front < target - 0.5 && !balloon.gone) balloon.pump(Math.min(4, target - balloon.front));
      },
      stand: setStanding,
      recipe: (id: string) => {
        recipe = RECIPES.find((r) => r.id === id) ?? null;
        if (recipe) setColour(recipe.colour);
        newBalloon(true);
      },
      colour: setColour,
      step: () => stepIndex,
      steps: () => recipe?.steps ?? [],
      press: () => press,
      knotAt,
      guide: guideS,
      encode,
    };
  }
}
