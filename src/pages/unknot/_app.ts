// /unknot/: loops of rope on a bench. Eight loops are thrown down one after another, some plain and
// some knotted; the visitor untangles the plain ones until they lie flat with no crossings, and
// calls the knotted ones, when the rope is dyed with a Fox colouring to prove it. The free bench
// lays out any loop and keeps the diagram's invariants on the card as the rope is moved.

import { analyse, type Diagram } from './_diagram';
import { drawDiagram, paintBench, refit, RopePainter, type Fit } from './_paint';
import { R, type Bounds, type Rope } from './_rope';
import { KINDS, lay, rng, type Kind } from './_tangles';

type Mode = 'game' | 'bench';
type Phase = 'laying' | 'play' | 'undone' | 'called' | 'passed';

interface Round {
  kind: Kind;
  drags: number;
  /** Fewest crossings the dealer leaves. */
  least: number;
}

interface Entry {
  name: string;
  verdict: string;
  right: boolean;
}

const ROUNDS = 8;
const BENCH_KINDS: Kind[] = ['tangle', 'trefoil', 'figure-eight', 'cinquefoil', 'three-twist', 'stevedore'];
const BENCH_LABEL: Partial<Record<Kind, string>> = { tangle: 'Plain loop' };

const NUMBER_WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];

/** The eight loops of a visit: the first three teach, the rest are a fair mix. */
function planRounds(rand: () => number): Round[] {
  const pick = <T>(xs: T[]) => xs[Math.floor(rand() * xs.length)];
  return [
    { kind: 'twist', drags: 0, least: 1 },
    { kind: 'plain', drags: 2, least: 3 },
    { kind: 'trefoil', drags: 0, least: 3 },
    { kind: 'tangle', drags: 1, least: 5 },
    { kind: 'figure-eight', drags: 1, least: 6 },
    { kind: pick<Kind>(['tangle', 'tangle', 'cinquefoil']), drags: 2, least: 7 },
    { kind: pick<Kind>(['tangle', 'three-twist']), drags: 2, least: 8 },
    { kind: pick<Kind>(['tangle', 'stevedore', 'trefoil']), drags: 3, least: 9 },
  ];
}

function extraRound(rand: () => number): Round {
  const kinds: Kind[] = [
    'tangle',
    'tangle',
    'tangle',
    'trefoil',
    'figure-eight',
    'cinquefoil',
    'three-twist',
    'stevedore',
  ];
  return { kind: kinds[Math.floor(rand() * kinds.length)], drags: 2 + Math.floor(rand() * 2), least: 8 };
}

const INTRO: string[] = [
  'A plain loop with a twist in it. Drag the rope: whatever you pick up lifts over the rope beneath. Lay it out flat with no crossings.',
  'Another plain loop, tangled by someone else. Work it free.',
  'Not every loop comes apart. When you are sure this one never will, call it knotted.',
];

function proof(prime: number, name: string, lead = 'Knotted'): string {
  const head = `<b>${lead}: a ${name.toLowerCase()}.</b> `;
  if (prime === 3) {
    return `${head}The dyes prove it. At every crossing the three ends meet in one colour or in three, and this loop takes three colours however you lay it out. A plain loop only ever takes one.`;
  }
  const p = NUMBER_WORDS[prime] ?? String(prime);
  return `${head}The dyes prove it. Number ${p} dyes from 0: at every crossing, twice the strand on top equals the two passing under, counted in ${p}s. This loop takes more than one dye that way; a plain loop never does.`;
}

function benchNote(kind: Kind, d: Diagram, dyed: boolean): string {
  const name = BENCH_LABEL[kind] ?? KINDS[kind].name;
  const c = d.crossings.length;
  if (d.det < 0) return `${c} crossings: too many to work out. Spread it out a little.`;
  if (!KINDS[kind].knotted) {
    return c === 0
      ? `<b>${name}</b>, flat, with no crossings. Its determinant is 1, as every plain loop’s is.`
      : `<b>${name}.</b> Determinant 1, with ${c} crossing${c === 1 ? '' : 's'} to undo. A plain loop always comes apart, but a determinant of 1 alone doesn’t prove that.`;
  }
  const dye =
    dyed && d.prime
      ? ` Dyed in ${NUMBER_WORDS[d.prime] ?? d.prime}s, ${d.dyes} colours; move it and watch them hold.`
      : '';
  return `<b>${name}.</b> Determinant ${d.det}, the same however you lay it out.${dye}`;
}

export function start(root: HTMLElement): void {
  const canvas = root.querySelector<HTMLCanvasElement>('[data-bench]');
  const play = root.querySelector<HTMLElement>('[data-play]');
  const diagramCanvas = root.querySelector<HTMLCanvasElement>('[data-diagram]');
  const el = {
    no: root.querySelector<HTMLElement>('[data-no]'),
    name: root.querySelector<HTMLElement>('[data-name]'),
    crossings: root.querySelector<HTMLElement>('[data-crossings]'),
    det: root.querySelector<HTMLElement>('[data-det]'),
    dyes: root.querySelector<HTMLElement>('[data-dyes]'),
    status: root.querySelector<HTMLElement>('[data-status]'),
    stamp: root.querySelector<HTMLElement>('[data-stamp]'),
    call: root.querySelector<HTMLButtonElement>('[data-call]'),
    pass: root.querySelector<HTMLButtonElement>('[data-pass]'),
    next: root.querySelector<HTMLButtonElement>('[data-next]'),
    ledger: root.querySelector<HTMLOListElement>('[data-ledger]'),
    kinds: root.querySelector<HTMLElement>('[data-kinds]'),
    dye: root.querySelector<HTMLInputElement>('[data-dye]'),
    note: root.querySelector<HTMLElement>('[data-note]'),
  };
  if (!canvas || !play || !diagramCanvas) return;
  const ctx = canvas.getContext('2d');
  const dctx = diagramCanvas.getContext('2d');
  if (!ctx || !dctx) return;
  const blocks = {
    game: root.querySelector<HTMLElement>('[data-block="game"]'),
    bench: root.querySelector<HTMLElement>('[data-block="bench"]'),
  };
  const tabs = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-tab]'));

  const seed0 = (Date.now() ^ (Math.random() * 0x7fffffff)) >>> 0;
  const rand = rng(seed0);
  const rounds = planRounds(rand);
  let mode: Mode = 'game';

  // Game state.
  let roundIndex = 0;
  let phase: Phase = 'laying';
  let gameRope: Rope | null = null;
  let gameKind: Kind = 'twist';
  let wrongCall = false;
  let stillFrames = 0;
  const ledger: Entry[] = [];

  // Free bench state.
  let benchRope: Rope | null = null;
  let benchKind: Kind = 'trefoil';

  // Layout.
  let cssW = 0;
  let cssH = 0;
  let dpr = 1;
  let unit = 1;
  let bounds: Bounds = { x0: 0, y0: 0, x1: 600, y1: 400 };
  let benchImage: HTMLCanvasElement | null = null;
  let dW = 0;
  let dH = 0;
  let fit: Fit | null = null;
  let diagram: Diagram | null = null;
  const painter = new RopePainter();

  const rope = () => (mode === 'game' ? gameRope : benchRope);

  const setText = (node: HTMLElement | null, text: string) => {
    if (node && node.textContent !== text) node.textContent = text;
  };
  const setHTML = (node: HTMLElement | null, html: string) => {
    if (node && node.innerHTML !== html) node.innerHTML = html;
  };

  /** Read the play area: the bench's scale, and the walls the rope stays inside. */
  function measure(): void {
    const rect = root.getBoundingClientRect();
    const pr = play!.getBoundingClientRect();
    const minSide = Math.min(pr.width, pr.height);
    // The play area's short side is about 380 mm of bench: room to spread a loop out, close enough
    // to see the lay of the rope.
    unit = Math.max(0.6, Math.min(2.2, minSide / 380));
    bounds = {
      x0: (pr.left - rect.left) / unit,
      y0: (pr.top - rect.top) / unit,
      x1: (pr.right - rect.left) / unit,
      y1: (pr.bottom - rect.top) / unit,
    };
    for (const r of [gameRope, benchRope]) {
      if (!r) continue;
      r.setBounds(bounds);
      keepInside(r);
    }
    rouse();
    const dr = diagramCanvas!.getBoundingClientRect();
    dW = dr.width;
    dH = dr.height;
    diagramCanvas!.width = Math.max(1, Math.round(dW * dpr));
    diagramCanvas!.height = Math.max(1, Math.round(dH * dpr));
  }

  /** Slide a rope back inside the walls, as little as it takes, when the play area changes. */
  function keepInside(r: Rope): void {
    let x0 = Infinity;
    let x1 = -Infinity;
    let y0 = Infinity;
    let y1 = -Infinity;
    for (let i = 0; i < r.n; i++) {
      x0 = Math.min(x0, r.x[i]);
      x1 = Math.max(x1, r.x[i]);
      y0 = Math.min(y0, r.y[i]);
      y1 = Math.max(y1, r.y[i]);
    }
    const pad = 1.5 * R;
    const shift = (lo: number, hi: number, b0: number, b1: number) => {
      if (hi - lo > b1 - b0 - 2 * pad) return (b0 + b1) / 2 - (lo + hi) / 2;
      if (lo < b0 + pad) return b0 + pad - lo;
      if (hi > b1 - pad) return b1 - pad - hi;
      return 0;
    };
    const dx = shift(x0, x1, bounds.x0, bounds.x1);
    const dy = shift(y0, y1, bounds.y0, bounds.y1);
    if (dx === 0 && dy === 0) return;
    for (let i = 0; i < r.n; i++) {
      r.x[i] += dx;
      r.px[i] += dx;
      r.y[i] += dy;
      r.py[i] += dy;
    }
    if (r.grab >= 0) {
      r.hand.x += dx;
      r.hand.y += dy;
    }
  }

  const lampX = () => ((bounds.x0 + bounds.x1) / 2) * unit;
  const lampY = () => ((bounds.y0 + bounds.y1) / 2) * unit;

  /** Size the canvas to the window and paint the bench for it. */
  function layout(): void {
    rouse();
    const rect = root.getBoundingClientRect();
    cssW = rect.width;
    cssH = rect.height;
    dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas!.width = Math.round(cssW * dpr);
    canvas!.height = Math.round(cssH * dpr);
    measure();
    benchImage = paintBench(cssW, cssH, dpr, unit, 1729, lampX(), lampY());
  }

  // ---- The game -----------------------------------------------------------------------------

  function roundAt(k: number): Round {
    while (rounds.length <= k) rounds.push(extraRound(rand));
    return rounds[k];
  }

  function layRound(k: number): void {
    roundIndex = k;
    phase = 'laying';
    wrongCall = false;
    stillFrames = 0;
    const round = roundAt(k);
    gameKind = round.kind;
    root.dataset.phase = 'laying';
    if (el.stamp) el.stamp.hidden = true;
    setText(el.no, k < ROUNDS ? `Loop ${k + 1} of ${ROUNDS}` : `Loop ${k + 1}`);
    setText(el.name, 'Unknown');
    setText(el.status, k === 0 ? 'Laying out the first loop.' : 'Laying out the next loop.');
    if (el.call) {
      el.call.disabled = true;
      el.call.hidden = false;
    }
    if (el.pass) {
      el.pass.disabled = true;
      el.pass.hidden = false;
    }
    if (el.next) el.next.hidden = true;
    // Let the card repaint before the dealer's work, which takes a moment.
    window.setTimeout(() => {
      const laid = lay(round.kind, (seed0 + k * 7919) >>> 0, bounds, round.drags, round.least);
      gameRope = laid.rope;
      gameRope.raise(16 * R);
      rouse();
      fit = null;
      phase = 'play';
      root.dataset.phase = 'play';
      setHTML(el.status, INTRO[k] ?? 'Undo it, or call it knotted.');
      if (el.call) el.call.disabled = false;
      if (el.pass) el.pass.disabled = false;
    }, 40);
  }

  function resolve(next: Phase, verdict: string, right: boolean, html: string): void {
    phase = next;
    root.dataset.phase = next;
    const info = KINDS[gameKind];
    setText(el.name, info.name);
    ledger.push({ name: info.name, verdict, right });
    renderLedger();
    let tail = '';
    if (roundIndex === ROUNDS - 1) {
      const good = ledger.slice(0, ROUNDS).filter((e) => e.right).length;
      tail = ` <br />That’s eight loops, ${good} judged right first time.`;
    }
    setHTML(el.status, html + tail);
    rouse();
    if (el.stamp) {
      el.stamp.textContent = info.knotted ? 'Knotted' : 'Unknot';
      el.stamp.dataset.kind = info.knotted ? 'knotted' : 'unknot';
      el.stamp.hidden = false;
    }
    if (el.call) el.call.hidden = true;
    if (el.pass) el.pass.hidden = true;
    if (el.next) {
      el.next.hidden = false;
      el.next.textContent = roundIndex >= ROUNDS - 1 ? 'Another loop' : 'Next loop';
    }
  }

  function renderLedger(): void {
    if (!el.ledger) return;
    el.ledger.replaceChildren(
      ...ledger.map((e, i) => {
        const li = document.createElement('li');
        const num = document.createElement('span');
        num.textContent = `${i + 1}.`;
        const name = document.createElement('span');
        name.textContent = e.name;
        const verdict = document.createElement('span');
        verdict.className = 'verdict';
        verdict.textContent = e.verdict;
        li.append(num, name, verdict);
        return li;
      }),
    );
  }

  function call(): void {
    if (phase !== 'play' || !gameRope) return;
    const info = KINDS[gameKind];
    if (info.knotted) {
      const d = analyse(gameRope.x, gameRope.y, gameRope.z, gameRope.n, true);
      resolve('called', wrongCall ? 'called, late' : 'called', !wrongCall, proof(d.prime, info.name));
    } else {
      wrongCall = true;
      setHTML(el.status, 'It isn’t knotted. This one comes apart: keep at it, or pass.');
    }
  }

  function pass(): void {
    if (phase !== 'play' || !gameRope) return;
    const info = KINDS[gameKind];
    if (info.knotted) {
      const d = analyse(gameRope.x, gameRope.y, gameRope.z, gameRope.n, true);
      resolve('passed', 'passed', false, proof(d.prime, info.name, 'It was knotted'));
    } else {
      resolve('passed', 'passed', false, '<b>A plain loop.</b> It comes apart, given time.');
    }
  }

  function undone(): void {
    resolve(
      'undone',
      wrongCall ? 'undone, late' : 'undone',
      !wrongCall,
      '<b>Undone.</b> A plain loop, flat on the bench with no crossings.',
    );
  }

  // ---- The free bench -----------------------------------------------------------------------

  function layBench(kind: Kind): void {
    benchKind = kind;
    const laid = lay(kind, (Math.random() * 0xffffffff) >>> 0, bounds, 1, 0);
    benchRope = laid.rope;
    benchRope.raise(16 * R);
    rouse();
    fit = null;
    for (const b of el.kinds?.querySelectorAll<HTMLButtonElement>('button') ?? []) {
      b.setAttribute('aria-pressed', String(b.dataset.kind === kind));
    }
    setText(el.name, BENCH_LABEL[kind] ?? KINDS[kind].name);
  }

  if (el.kinds) {
    for (const k of BENCH_KINDS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.kind = k;
      b.textContent = BENCH_LABEL[k] ?? KINDS[k].name;
      b.setAttribute('aria-pressed', 'false');
      b.addEventListener('click', () => layBench(k));
      el.kinds.append(b);
    }
  }

  function setMode(m: Mode): void {
    if (m === mode) return;
    if (held >= 0) rope()?.release();
    held = -1;
    mode = m;
    root.dataset.mode = m;
    rouse();
    fit = null;
    for (const t of tabs) t.setAttribute('aria-pressed', String(t.dataset.tab === m));
    if (blocks.game) blocks.game.hidden = m !== 'game';
    if (el.stamp) el.stamp.hidden = m !== 'game' || phase === 'play' || phase === 'laying';
    if (blocks.bench) blocks.bench.hidden = m !== 'bench';
    if (m === 'bench') {
      setText(el.no, 'Free bench');
      if (!benchRope) layBench(benchKind);
      else setText(el.name, BENCH_LABEL[benchKind] ?? KINDS[benchKind].name);
    } else {
      setText(el.no, roundIndex < ROUNDS ? `Loop ${roundIndex + 1} of ${ROUNDS}` : `Loop ${roundIndex + 1}`);
      setText(el.name, phase === 'play' || phase === 'laying' ? 'Unknown' : KINDS[gameKind].name);
    }
  }

  for (const t of tabs) t.addEventListener('click', () => setMode(t.dataset.tab === 'bench' ? 'bench' : 'game'));
  el.call?.addEventListener('click', call);
  el.dye?.addEventListener('change', rouse);
  el.pass?.addEventListener('click', pass);
  el.next?.addEventListener('click', () => layRound(roundIndex + 1));

  // ---- Hands --------------------------------------------------------------------------------

  let held = -1;
  let pointerId = -1;

  const toWorld = (e: PointerEvent): [number, number] => {
    const rect = canvas.getBoundingClientRect();
    return [(e.clientX - rect.left) / unit, (e.clientY - rect.top) / unit];
  };

  canvas.addEventListener('pointerdown', (e) => {
    const r = rope();
    if (!r || (mode === 'game' && phase === 'laying') || held >= 0) return;
    const [wx, wy] = toWorld(e);
    const radius = Math.max(2.6 * R, (e.pointerType === 'touch' ? 26 : 14) / unit);
    const i = r.pick(wx, wy, radius);
    if (i < 0) return;
    e.preventDefault();
    held = i;
    pointerId = e.pointerId;
    canvas.setPointerCapture(e.pointerId);
    r.hold(i, wx, wy);
    root.dataset.grab = 'on';
    rouse();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (held < 0 || e.pointerId !== pointerId) return;
    const [wx, wy] = toWorld(e);
    rope()?.aim(wx, wy);
  });
  const letGo = (e: PointerEvent) => {
    if (held < 0 || e.pointerId !== pointerId) return;
    rope()?.release();
    held = -1;
    pointerId = -1;
    delete root.dataset.grab;
  };
  canvas.addEventListener('pointerup', letGo);
  canvas.addEventListener('pointercancel', letGo);
  canvas.addEventListener('lostpointercapture', letGo);

  // ---- The frame ----------------------------------------------------------------------------

  let last = 0;
  let acc = 0;

  // A rope that has lain still for a second and a half sleeps: no stepping and no repainting until a
  // hand, a new loop, or a change on the card wakes it.
  let quiet = 0;
  let wake = true;

  function frame(now: number): void {
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 1 / 60;
    last = now;
    const r = rope();
    const asleep = !wake && !!r && r.grab < 0 && quiet > 90;
    if (asleep) {
      acc = 0;
    } else {
      acc += dt;
      let steps = 0;
      while (acc >= 1 / 60 && steps < 3) {
        r?.step(1 / 60);
        acc -= 1 / 60;
        steps++;
      }
      if (steps === 3) acc = 0;
      quiet = r && r.grab < 0 && r.motion < 0.01 ? quiet + steps : 0;
      if (r) tick(r);
      paint();
    }
    wake = false;
    requestAnimationFrame(frame);
  }

  function rouse(): void {
    wake = true;
    quiet = 0;
  }

  function dyeWanted(): boolean {
    if (mode === 'bench') return !!el.dye?.checked && KINDS[benchKind].knotted;
    return (phase === 'called' || phase === 'passed') && KINDS[gameKind].knotted;
  }

  function tick(r: Rope): void {
    diagram = analyse(r.x, r.y, r.z, r.n, dyeWanted());
    const c = diagram.crossings.length;
    setText(el.crossings, String(c));
    const revealed = mode === 'bench' || phase === 'called' || phase === 'passed' || phase === 'undone';
    if (revealed) {
      setText(el.det, diagram.det < 0 ? '…' : String(diagram.det));
      setText(el.dyes, diagram.colours ? String(diagram.dyes) : diagram.det === 1 ? '1' : '…');
    } else {
      setText(el.det, '?');
      setText(el.dyes, '?');
    }
    if (mode === 'bench') {
      setHTML(el.note, benchNote(benchKind, diagram, dyeWanted()));
    }
    if (mode === 'game' && phase === 'play') {
      if (c === 0 && r.grab < 0 && r.motion < 0.05) stillFrames++;
      else stillFrames = 0;
      if (stillFrames > 30) undone();
    }
  }

  function paint(): void {
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (benchImage) ctx.drawImage(benchImage, 0, 0);
    const r = rope();
    if (!r) return;
    ctx.setTransform(dpr * unit, 0, 0, dpr * unit, 0, 0);
    const colours = diagram?.colours ?? null;
    const arcs = diagram?.arcOfSegment;
    painter.draw(ctx, r, { dyeOf: colours && arcs ? (seg) => colours[arcs[seg]] : null }, dpr, unit);

    if (!dctx || !diagram) return;
    fit = refit(r, fit, dW / Math.max(1, dH));
    dctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawDiagram(dctx, dW, dH, r, diagram, fit, colours);
  }

  layout();
  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(layout, 120);
  });
  // The card grows and shrinks with what it says; on a phone that moves the bench's bottom wall.
  if ('ResizeObserver' in window) {
    let lastUnit = unit;
    new ResizeObserver(() => {
      measure();
      if (Math.abs(unit - lastUnit) > 0.02) {
        lastUnit = unit;
        benchImage = paintBench(cssW, cssH, dpr, unit, 1729, lampX(), lampY());
      }
    }).observe(play);
  }
  layRound(0);
  requestAnimationFrame(frame);

  if (new URLSearchParams(location.search).has('debug')) {
    (window as unknown as Record<string, unknown>).__unknot = {
      rope,
      bounds: () => bounds,
      unit: () => unit,
      state: () => ({
        mode,
        phase,
        roundIndex,
        kind: gameKind,
        ledger: ledger.slice(),
        crossings: diagram?.crossings.length,
        det: diagram?.det,
        dyes: diagram?.dyes,
      }),
      /** Step the rope n frames at once, for checks in a page that isn't animating. */
      run: (frames: number) => {
        rouse();
        const r = rope();
        for (let f = 0; f < frames && r; f++) r.step(1 / 60);
      },
      carry: (i: number, x: number, y: number, frames = 120) => {
        rouse();
        const r = rope();
        if (!r) return;
        r.hold(i, r.x[i], r.y[i]);
        r.aim(x, y);
        for (let f = 0; f < frames; f++) r.step(1 / 60);
        r.release();
      },
      hold: (i: number, x: number, y: number) => {
        rouse();
        const r = rope();
        if (!r) return;
        r.hold(i, r.x[i], r.y[i]);
        r.aim(x, y);
      },
      release: () => {
        rouse();
        rope()?.release();
      },
      call,
      pass,
      next: () => layRound(roundIndex + 1),
      mode: setMode,
      layBench,
      /** Flatten the game rope to a plain ring at rest, to check the undone path. */
      unravel: () => {
        rouse();
        const r = rope();
        if (!r) return;
        const cx = (bounds.x0 + bounds.x1) / 2;
        const cy = (bounds.y0 + bounds.y1) / 2;
        const rad = (r.n * 6) / (2 * Math.PI);
        for (let i = 0; i < r.n; i++) {
          const a = (i / r.n) * Math.PI * 2;
          r.x[i] = r.px[i] = cx + Math.cos(a) * rad;
          r.y[i] = r.py[i] = cy + Math.sin(a) * rad;
          r.z[i] = r.pz[i] = R;
        }
      },
    };
  }
}
