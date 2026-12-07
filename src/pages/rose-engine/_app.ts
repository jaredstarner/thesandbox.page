// The bench: wires the pattern book, the engine, the dial, and the kiln together.

import { Dial, type Coat, type Frame } from './_dial';
import { COAT, ENAMELS, MAX_COATS, enamelById, type Enamel } from './_enamels';
import { EngineDrawing } from './_engine';
import {
  DIAL,
  PATTERNS,
  ROSETTES,
  WORM_CLICKS,
  lineWaveK,
  passesFor,
  patternById,
  proofPath,
  rayWaveK,
  rosetteName,
  thumbPasses,
  totalCuts,
  wave,
  type Pass,
  type Pattern,
  type Settings,
} from './_patterns';
import { Sound } from './_sound';

type Step = 'cut' | 'enamel' | 'finish';
type Phase = 'blank' | 'cutting' | 'cut' | 'finished';
type Rgb = [number, number, number];

const METALS: Record<'silver' | 'gold', Rgb> = {
  silver: [0.97, 0.96, 0.93],
  gold: [1.0, 0.78, 0.38],
};

/** Seconds per cut once the turner has found a rhythm, by family. Hurry divides by HURRY. */
const PACE = { rose: 0.85, line: 0.34, ray: 0.12 } as const;
const HURRY = 7;

const ease = (t: number) => t * t * (3 - 2 * t);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

const hexRgb = (hex: string): Rgb => {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};

const fmtMm = (v: number) => `${v.toFixed(2)} mm`;

interface FiredCoat {
  enamel: Enamel;
  top: number;
}

interface Anim {
  kind: 'fire' | 'polish';
  t: number;
  enamel?: Enamel;
  added?: boolean;
  pings?: number;
}

export const start = (root: HTMLElement): void => {
  const canvas = root.querySelector<HTMLCanvasElement>('canvas.dial')!;
  const dial = Dial.create(canvas);
  if (!dial) {
    root.querySelector<HTMLElement>('.nogl')!.hidden = false;
    root.querySelector<HTMLElement>('.caption')!.hidden = true;
    return;
  }

  const $ = <T extends Element>(sel: string) => root.querySelector<T>(sel)!;
  const $$ = <T extends Element>(sel: string) => [...root.querySelectorAll<T>(sel)];

  const engine = new EngineDrawing($<SVGSVGElement>('.engine-svg'));
  const sound = new Sound();
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------------------------------------------------------------- state
  let pattern: Pattern = PATTERNS[0];
  let settings: Settings = { ...pattern.settings };
  let metal: 'silver' | 'gold' = 'silver';
  let passes: Pass[] = passesFor(pattern, settings);
  let done = 0;
  let running = false;
  let hurry = false;
  let phase: Phase = 'blank';
  let step: Step = 'cut';
  let enamel: Enamel = ENAMELS[0];
  let coats: FiredCoat[] = [];
  let follow = 0;
  let glassRough = 0.02;
  let polished = false;
  let anim: Anim | null = null;
  let frit = 0;
  let heat = 0;
  let numerals: 'roman' | 'arabic' | 'none' = 'roman';
  let hands = true;

  let lamp: Rgb = [-0.52, 0.42, 0.74];
  let lampTarget: Rgb = lamp;
  let lastPointer = -1e9;
  let loupeOn = false;
  let loupeAt: [number, number] | null = null;
  let dirty = true;
  let visible = true;
  // Frame times while drawing every frame; a slow GPU drops to one sample a pixel while the light moves.
  let slow = 0;
  let moving = false;

  // ---------------------------------------------------------------- helpers
  const total = () => totalCuts(passes);

  /** Which pass and cut the global count falls in, and how far through it. */
  const locate = (d: number) => {
    let rest = d;
    for (let j = 0; j < passes.length; j++) {
      const p = passes[j];
      if (rest < p.cuts || j === passes.length - 1) {
        const i = Math.min(Math.floor(rest), p.cuts - 1);
        return { j, pass: p, i, part: Math.min(1, rest - i) };
      }
      rest -= p.cuts;
    }
    return { j: 0, pass: passes[0], i: 0, part: 0 };
  };

  /** Per-pass cut counts for the shader, the spin of the work, and the cutter's tip. */
  const cutPose = () => {
    const perPass = passes.map(() => 0);
    let rest = done;
    passes.forEach((p, j) => {
      perPass[j] = Math.max(0, Math.min(p.cuts, rest));
      rest -= p.cuts;
    });
    let spin = 0;
    let cutter: Frame['cutter'] = null;
    if (phase !== 'cutting' || done >= total()) return { perPass, spin, cutter, along: 0, loc: locate(done) };
    const loc = locate(done);
    const { pass, i, part, j } = loc;
    let along = part;
    if (pass.family === 'rose') {
      spin = hurry ? 0 : part * 2 * Math.PI;
      const th = hurry ? -part * 2 * Math.PI : 0;
      const thDial = th - spin;
      const r = pass.start + i * pass.pitch + pass.rock * wave(pass.lobes * thDial + i * pass.phaseStep, pass.shape)[0];
      const dir = [Math.cos(th + 0.33), Math.sin(th + 0.33)];
      cutter = { x: r * Math.cos(th), y: r * Math.sin(th), dx: dir[0], dy: dir[1] };
    } else if (pass.family === 'line') {
      const ex = [Math.cos(pass.angle), Math.sin(pass.angle)];
      const ey = [-ex[1], ex[0]];
      const qx = -DIAL.fieldOut + part * 2 * DIAL.fieldOut;
      const qy =
        pass.start + i * pass.pitch + pass.rock * wave(lineWaveK(pass.lobes) * qx + i * pass.phaseStep, pass.shape)[0];
      const x = ex[0] * qx + ey[0] * qy;
      const y = ex[1] * qx + ey[1] * qy;
      const inField = Math.hypot(x, y) < DIAL.fieldOut + 0.3;
      const d = [ey[0] + 0.35 * ex[0], ey[1] + 0.35 * ex[1]];
      const dl = Math.hypot(d[0], d[1]);
      cutter = inField ? { x, y, dx: d[0] / dl, dy: d[1] / dl } : null;
    } else {
      const da = (2 * Math.PI) / pass.cuts;
      const radial = Math.min(part / 0.8, 1);
      perPass[j] = Math.min(pass.cuts, i + radial);
      spin = hurry ? -((i + part) * da) : -(i + ease(clamp01((part - 0.8) / 0.2))) * da;
      const r = DIAL.fieldIn + radial * (DIAL.fieldOut - DIAL.fieldIn);
      const off =
        (pass.rock * wave(rayWaveK(pass.lobes) * (r - DIAL.fieldIn) + i * pass.phaseStep, pass.shape)[0]) /
        DIAL.fieldOut;
      const a = hurry ? i * da + spin + off : off;
      cutter = { x: r * Math.cos(a), y: r * Math.sin(a), dx: Math.cos(a + 1.3), dy: Math.sin(a + 1.3) };
      along = radial;
    }
    if (hurry && pass.family !== 'line') cutter = null;
    return { perPass, spin, cutter, along, loc };
  };

  const enamelCoats = (): Coat[] =>
    coats.map((c) => ({ absorb: c.enamel.absorb, scatter: c.enamel.scatter, top: c.top }));

  // ---------------------------------------------------------------- UI refs
  const turnBtn = $<HTMLButtonElement>('[data-act="turn"]');
  const hurryBtn = $<HTMLButtonElement>('[data-act="hurry"]');
  const fireBtn = $<HTMLButtonElement>('[data-act="fire"]');
  const polishBtn = $<HTMLButtonElement>('[data-act="polish"]');
  const bareBtn = $<HTMLButtonElement>('[data-act="bare"]');
  const progress = $<HTMLElement>('.progress');
  const kiln = $<HTMLElement>('.kiln');
  const kilnTemp = $<HTMLElement>('.kiln-temp');
  const kilnNote = $<HTMLElement>('.kiln-note');
  const loupeEl = $<HTMLElement>('.loupe');
  const sharedEl = $<HTMLElement>('.shared');
  const hint = $<HTMLElement>('.hint');
  const outs = {
    rosette: $<SVGTextElement>('[data-out="rosette"]'),
    settings: $<SVGTextElement>('[data-out="settings"]'),
    count: $<SVGTextElement>('[data-out="count"]'),
  };
  const shows = {
    rosette: $<HTMLOutputElement>('[data-show="rosette"]'),
    rock: $<HTMLOutputElement>('[data-show="rock"]'),
    worm: $<HTMLOutputElement>('[data-show="worm"]'),
    pitch: $<HTMLOutputElement>('[data-show="pitch"]'),
  };
  const ranges = {
    rock: $<HTMLInputElement>('input[data-adjust="rock"]'),
    worm: $<HTMLInputElement>('input[data-adjust="worm"]'),
    pitch: $<HTMLInputElement>('input[data-adjust="pitch"]'),
  };
  const handEls = {
    hour: $<SVGGElement>('.hand.hour'),
    minute: $<SVGGElement>('.hand.minute'),
    second: $<SVGGElement>('.hand.second'),
  };
  const hudPrint = $<SVGSVGElement>('.print');

  // ---------------------------------------------------------------- rendering of the panel
  const syncThumb = () => {
    const btn = $<HTMLButtonElement>(`[data-pattern="${pattern.id}"]`);
    const path = btn.querySelector<SVGPathElement>('.thumb-cuts');
    if (!path) return;
    const custom = { ...pattern, settings };
    path.setAttribute('d', proofPath(thumbPasses(custom), 40 / DIAL.fieldOut, 1, 180));
  };

  const syncPanel = () => {
    const ros = ROSETTES[settings.rosette] ?? ROSETTES[0];
    const name = rosetteName(ros, pattern.family);
    const locked = done > 0;
    shows.rosette.textContent = name;
    shows.rock.textContent = fmtMm(settings.rock);
    shows.worm.textContent = `${settings.worm} ${settings.worm === 1 ? 'click' : 'clicks'}`;
    shows.pitch.textContent = fmtMm(settings.pitch);
    ranges.rock.value = String(settings.rock);
    ranges.worm.value = String(settings.worm);
    ranges.pitch.value = String(settings.pitch);
    for (const el of $$<HTMLInputElement | HTMLButtonElement>('[data-adjust], [data-pattern], [data-metal]')) {
      el.disabled = locked;
    }
    // A plain wheel or straight bar has nothing to rock or shift.
    ranges.rock.disabled = locked || ros.lobes === 0;
    ranges.worm.disabled = locked || ros.lobes === 0;
    for (const b of $$<HTMLButtonElement>('[data-pattern]')) {
      b.setAttribute('aria-pressed', String(b.dataset.pattern === pattern.id));
    }
    for (const b of $$<HTMLButtonElement>('[data-metal]')) {
      b.setAttribute('aria-pressed', String(b.dataset.metal === metal));
    }
    outs.rosette.textContent = pattern.family === 'ray' ? `Dividing plate, ${passes[0].cuts} holes` : name;
    outs.settings.textContent = `${fmtMm(settings.rock)} · ${settings.worm} · ${fmtMm(settings.pitch)}`;
    syncCount();
    turnBtn.textContent = running ? 'Pause' : done > 0 && done < total() ? 'Carry on' : 'Turn the crank';
    turnBtn.disabled = done >= total();
    hurryBtn.setAttribute('aria-pressed', String(hurry));
    hurryBtn.disabled = done >= total();
    const canEnamel = done >= total();
    $<HTMLButtonElement>('[data-goto="enamel"]').disabled = !canEnamel;
    $<HTMLButtonElement>('[data-goto="finish"]').disabled = !canEnamel;
    // enamel panel
    for (const b of $$<HTMLButtonElement>('[data-enamel]')) {
      b.setAttribute('aria-pressed', String(b.dataset.enamel === enamel.id));
      b.disabled = anim !== null;
    }
    $$<HTMLLIElement>('.coats li').forEach((li, k) => {
      li.style.setProperty('--coat', coats[k] ? coats[k].enamel.swatch : 'transparent');
    });
    fireBtn.disabled = anim !== null || coats.length >= MAX_COATS;
    fireBtn.textContent =
      coats.length === 0 ? 'Fire a coat' : coats.length >= MAX_COATS ? 'Six coats fired' : 'Fire another coat';
    polishBtn.disabled = anim !== null || coats.length === 0 || polished;
    bareBtn.textContent = coats.length ? 'Finish the dial' : 'Leave it bare';
    bareBtn.disabled = anim !== null;
    root.style.setProperty('--accent', coats.length ? coats[coats.length - 1].enamel.swatch : '#cfae6c');
    root.dataset.phase = phase;
    root.dataset.numerals = numerals;
    root.dataset.hands = hands ? 'on' : 'off';
    for (const b of $$<HTMLButtonElement>('[data-numerals]'))
      b.setAttribute('aria-pressed', String(b.dataset.numerals === numerals));
    for (const b of $$<HTMLButtonElement>('[data-hands]'))
      b.setAttribute('aria-pressed', String((b.dataset.hands === 'on') === hands));
  };

  const syncCount = () => {
    const t = total();
    const n = Math.min(t, Math.floor(done));
    const loc = locate(done);
    const label =
      passes.length > 1 && done < t ? `${n} of ${t}, pass ${loc.j + 1} of ${passes.length}` : `${n} of ${t}`;
    outs.count.textContent = label;
    progress.style.setProperty('--done', `${((100 * Math.min(done, t)) / t).toFixed(2)}%`);
  };

  const setStep = (s: Step) => {
    step = s;
    root.dataset.step = s;
    for (const b of $$<HTMLButtonElement>('[data-goto]')) {
      if (b.dataset.goto === s) b.setAttribute('aria-current', 'step');
      else b.removeAttribute('aria-current');
    }
    for (const p of $$<HTMLElement>('[data-panel]')) p.hidden = p.dataset.panel !== s;
    if (s === 'finish' && phase !== 'finished') {
      phase = 'finished';
      tickHands();
    }
    if (s !== 'finish' && phase === 'finished') phase = 'cut';
    const touch = matchMedia('(pointer: coarse)').matches;
    const lampHint = touch ? 'drag across the dial to move the lamp' : 'move the pointer to move the lamp';
    hint.textContent =
      s === 'finish'
        ? `The hands keep your time · ${lampHint}`
        : `${lampHint[0].toUpperCase()}${lampHint.slice(1)}${touch ? '' : ' · L for the loupe'}`;
    syncPanel();
    dirty = true;
  };

  const reconfigure = () => {
    passes = passesFor(pattern, settings);
    engine.configure(pattern.family, settings);
    engine.pose(passes[0], 0, 0, 0.5);
    syncThumb();
    syncPanel();
    dirty = true;
  };

  const newBlank = () => {
    done = 0;
    running = false;
    hurry = false;
    phase = 'blank';
    coats = [];
    follow = 0;
    glassRough = 0.02;
    polished = false;
    anim = null;
    frit = 0;
    heat = 0;
    kiln.hidden = true;
    sharedEl.textContent = '';
    history.replaceState(null, '', location.pathname + location.search);
    setStep('cut');
    reconfigure();
  };

  // ---------------------------------------------------------------- cutting
  let lastWhole = 0;
  const advanceCut = (dt: number) => {
    if (!running) return;
    const t = total();
    const loc = locate(done);
    const pace = PACE[loc.pass.family];
    // The first few turns go slowly, as a turner feels the cut in.
    const warm = loc.pass.family === 'rose' ? 1 + 1.6 * Math.exp(-done / 2.5) : 1 + 2 * Math.exp(-done / 4);
    const per = (pace * warm) / (hurry ? HURRY : 1);
    done = Math.min(t, done + dt / per);
    const whole = Math.floor(done);
    if (whole > lastWhole) {
      const fam = loc.pass.family;
      if (fam === 'ray') {
        if (!hurry || whole % 6 === 0) sound.detent();
      } else if (!hurry || whole % 3 === 0) sound.ratchet(hurry ? 0.6 : 1);
      lastWhole = whole;
    }
    if (done >= t) {
      running = false;
      phase = 'cut';
      sound.ratchet(0.7);
      syncPanel();
      window.setTimeout(() => {
        if (done >= total() && step === 'cut') setStep('enamel');
      }, 1400);
    }
    syncCount();
    dirty = true;
  };

  // ---------------------------------------------------------------- enamel
  const FIRE = { pack: 0.9, into: 1.4, melt: 3.0, cool: 5.2 };
  const POLISH = { stone: 1.3, buff: 2.8 };

  const coatTop = (n: number) => (n + 1) * COAT;

  const advanceAnim = (dt: number) => {
    if (!anim) return;
    anim.t += dt;
    const t = anim.t;
    if (anim.kind === 'fire') {
      const e = anim.enamel!;
      if (t < FIRE.pack) {
        frit = ease(t / FIRE.pack);
      } else if (t < FIRE.into) {
        frit = 1;
        heat = ease((t - FIRE.pack) / (FIRE.into - FIRE.pack));
        kiln.hidden = false;
        kilnTemp.textContent = `${Math.round(20 + 780 * heat)} °C`;
        kilnNote.textContent = 'in the kiln';
      } else if (t < FIRE.melt) {
        heat = 1;
        const m = (t - FIRE.into) / (FIRE.melt - FIRE.into);
        frit = 1 - ease(clamp01(m * 1.6));
        if (!anim.added && m > 0.35) {
          coats.push({ enamel: e, top: coatTop(coats.length) });
          follow = polished ? 0.05 : 0.32 / Math.sqrt(coats.length);
          glassRough = 0.03;
          polished = false;
          anim.added = true;
          syncPanel();
        }
        kilnTemp.textContent = '800 °C';
      } else if (t < FIRE.cool) {
        frit = 0;
        const c = (t - FIRE.melt) / (FIRE.cool - FIRE.melt);
        heat = 1 - ease(c);
        kilnTemp.textContent = `${Math.round(20 + 780 * Math.pow(1 - c, 1.6))} °C`;
        kilnNote.textContent = 'cooling';
        // Pings come thick at first and thin out.
        const want = Math.floor(14 * Math.sqrt(c));
        while ((anim.pings ?? 0) < want) {
          anim.pings = (anim.pings ?? 0) + 1;
          if (Math.random() < 0.8) sound.ping();
        }
      } else {
        heat = 0;
        frit = 0;
        kiln.hidden = true;
        anim = null;
        syncPanel();
      }
      if (t >= FIRE.pack && t - dt < FIRE.pack) sound.kilnDoor();
      if (t >= FIRE.melt && t - dt < FIRE.melt) sound.kilnDoor();
    } else {
      if (t < POLISH.stone) {
        const s = ease(t / POLISH.stone);
        follow = follow * (1 - s);
        glassRough = 0.03 + 0.4 * s;
        if (Math.floor(t / 0.32) !== Math.floor((t - dt) / 0.32)) sound.stroke(false);
      } else if (t < POLISH.buff) {
        follow = 0;
        const b = ease((t - POLISH.stone) / (POLISH.buff - POLISH.stone));
        glassRough = 0.43 - 0.415 * b;
        if (Math.floor(t / 0.38) !== Math.floor((t - dt) / 0.38)) sound.stroke(true);
      } else {
        follow = 0;
        glassRough = 0.015;
        polished = true;
        anim = null;
        syncPanel();
      }
    }
    dirty = true;
  };

  // ---------------------------------------------------------------- hands
  let handTimer = 0;
  const tickHands = () => {
    window.clearTimeout(handTimer);
    if (phase !== 'finished') return;
    const now = new Date();
    const s = now.getSeconds() + now.getMilliseconds() / 1000;
    const m = now.getMinutes() + s / 60;
    const h = (now.getHours() % 12) + m / 60;
    handEls.hour.setAttribute('transform', `rotate(${(h * 30).toFixed(2)})`);
    handEls.minute.setAttribute('transform', `rotate(${(m * 6).toFixed(2)})`);
    handEls.second.setAttribute('transform', `rotate(${(Math.floor(s) * 6).toFixed(2)})`);
    handTimer = window.setTimeout(tickHands, 1000 - now.getMilliseconds() + 5);
  };

  // ---------------------------------------------------------------- sharing
  const encode = () => {
    const q = new URLSearchParams();
    q.set('p', pattern.id);
    q.set('r', String(settings.rosette));
    q.set('k', settings.rock.toFixed(2));
    q.set('w', String(settings.worm));
    q.set('t', settings.pitch.toFixed(2));
    q.set('m', metal);
    if (coats.length) q.set('c', coats.map((c) => c.enamel.id).join('.'));
    if (polished) q.set('g', 'p');
    q.set('n', numerals);
    if (!hands) q.set('h', '0');
    return q.toString();
  };

  const restore = (hash: string): boolean => {
    const q = new URLSearchParams(hash.replace(/^#/, ''));
    const id = q.get('p');
    if (!id || !PATTERNS.some((p) => p.id === id)) return false;
    pattern = patternById(id);
    const num = (k: string, lo: number, hi: number, fallback: number) => {
      const v = Number(q.get(k));
      return Number.isFinite(v) && q.has(k) ? Math.min(hi, Math.max(lo, v)) : fallback;
    };
    settings = {
      rosette: Math.round(num('r', 0, ROSETTES.length - 1, pattern.settings.rosette)),
      rock: num('k', 0, 0.8, pattern.settings.rock),
      worm: Math.round(num('w', 0, WORM_CLICKS, pattern.settings.worm)),
      pitch: num('t', 0.14, 0.6, pattern.settings.pitch),
    };
    metal = q.get('m') === 'gold' ? 'gold' : 'silver';
    passes = passesFor(pattern, settings);
    done = total();
    lastWhole = Math.floor(done);
    const ids = (q.get('c') ?? '').split('.').filter(Boolean).slice(0, MAX_COATS);
    coats = ids.map((cid, n) => ({ enamel: enamelById(cid), top: coatTop(n) }));
    if (coats.length) enamel = coats[coats.length - 1].enamel;
    polished = q.get('g') === 'p';
    follow = coats.length && !polished ? 0.32 / Math.sqrt(coats.length) : 0;
    glassRough = polished ? 0.015 : 0.03;
    const n = q.get('n');
    numerals = n === 'arabic' || n === 'none' ? n : 'roman';
    hands = q.get('h') !== '0';
    phase = 'cut';
    return true;
  };

  // ---------------------------------------------------------------- input
  root.addEventListener('click', (e) => {
    const el = (e.target as Element).closest<HTMLButtonElement>('button');
    if (!el || el.disabled) return;
    sound.unlock();
    if (el.dataset.pattern) {
      pattern = patternById(el.dataset.pattern);
      settings = { ...pattern.settings };
      // Reset every thumbnail to its own book settings, then draw this one live.
      reconfigure();
      for (const p of PATTERNS) {
        const path = root.querySelector(`[data-pattern="${p.id}"] .thumb-cuts`);
        if (path && p.id !== pattern.id) path.setAttribute('d', proofPath(thumbPasses(p), 40 / DIAL.fieldOut, 1, 180));
      }
    } else if (el.dataset.adjust === 'rosette') {
      const n = ROSETTES.length;
      settings.rosette = (settings.rosette + Number(el.dataset.dir) + n) % n;
      if (ROSETTES[settings.rosette].lobes > 0 && settings.rock === 0) settings.rock = 0.12;
      reconfigure();
    } else if (el.dataset.metal) {
      metal = el.dataset.metal === 'gold' ? 'gold' : 'silver';
      syncPanel();
      dirty = true;
    } else if (el.dataset.goto) {
      setStep(el.dataset.goto as Step);
    } else if (el.dataset.enamel) {
      enamel = enamelById(el.dataset.enamel);
      syncPanel();
    } else if (el.dataset.numerals) {
      numerals = el.dataset.numerals as typeof numerals;
      syncPanel();
    } else if (el.dataset.hands) {
      hands = el.dataset.hands === 'on';
      syncPanel();
    } else if (el.dataset.tool === 'loupe') {
      loupeOn = !loupeOn;
      el.setAttribute('aria-pressed', String(loupeOn));
      if (loupeOn && !loupeAt) loupeAt = [dial.layout.cx + dial.layout.d * 0.22, dial.layout.cy - dial.layout.d * 0.12];
      dirty = true;
    } else if (el.dataset.tool === 'sound') {
      sound.enabled = !sound.enabled;
      el.setAttribute('aria-pressed', String(sound.enabled));
      if (sound.enabled) sound.resume();
      else sound.suspend();
    } else if (el.dataset.act) {
      act(el.dataset.act);
    }
  });

  const act = (a: string) => {
    if (a === 'turn') {
      if (done >= total()) return;
      running = !running;
      if (running) phase = 'cutting';
      if (running && done === 0) sound.ratchet(0.6);
      syncPanel();
    } else if (a === 'hurry') {
      hurry = !hurry;
      if (hurry && !running && done < total()) {
        running = true;
        phase = 'cutting';
      }
      syncPanel();
    } else if (a === 'new' || a === 'again') {
      newBlank();
    } else if (a === 'fire') {
      if (anim || coats.length >= MAX_COATS) return;
      anim = { kind: 'fire', t: 0, enamel, pings: 0 };
      syncPanel();
    } else if (a === 'polish') {
      if (anim || !coats.length) return;
      anim = { kind: 'polish', t: 0 };
      syncPanel();
    } else if (a === 'bare') {
      setStep('finish');
    } else if (a === 'share') {
      const url = `${location.origin}${location.pathname}#${encode()}`;
      history.replaceState(null, '', url);
      const copied = () => (sharedEl.textContent = 'Link copied. Anyone who opens it sees this dial, finished.');
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(url).then(copied, () => (sharedEl.textContent = url));
      } else sharedEl.textContent = url;
    }
  };

  root.addEventListener('input', (e) => {
    const el = e.target as HTMLInputElement;
    const k = el.dataset.adjust as keyof typeof ranges | undefined;
    if (!k || !(k in ranges)) return;
    settings[k] = Number(el.value);
    reconfigure();
  });

  window.addEventListener('keydown', (e) => {
    const tag = (e.target as HTMLElement).tagName;
    if (tag === 'INPUT' || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'l' || e.key === 'L') {
      $<HTMLButtonElement>('[data-tool="loupe"]').click();
    } else if (e.key === ' ' && step === 'cut' && tag !== 'BUTTON' && tag !== 'SUMMARY') {
      e.preventDefault();
      sound.unlock();
      act('turn');
    }
  });

  for (const ev of ['pointerdown', 'keydown', 'touchend'] as const) {
    window.addEventListener(ev, () => sound.unlock(), { capture: true, passive: true });
  }

  const pointerLamp = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    const px = e.clientX - r.left;
    const py = e.clientY - r.top;
    if (loupeOn) {
      loupeAt = [px, py];
      dirty = true;
      if (e.pointerType === 'mouse') return;
    }
    const x = (px - dial.layout.cx) / (dial.layout.d / 2);
    const y = -(py - dial.layout.cy) / (dial.layout.d / 2);
    const len = Math.min(Math.hypot(x, y), 1.5);
    const az = Math.atan2(y, x);
    const el = ((82 - (len / 1.5) * 64) * Math.PI) / 180;
    lampTarget = [Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el)];
    lastPointer = performance.now();
  };
  canvas.addEventListener('pointermove', pointerLamp);
  canvas.addEventListener('pointerdown', (e) => {
    pointerLamp(e);
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic pointers can't be captured */
    }
  });

  new IntersectionObserver((entries) => {
    visible = entries.some((en) => en.isIntersecting);
  }).observe(canvas);

  // ---------------------------------------------------------------- frame loop
  const layout = () => {
    const l = dial.resize();
    root.style.setProperty('--dial-x', `${l.cx}px`);
    root.style.setProperty('--dial-y', `${l.cy}px`);
    root.style.setProperty('--dial-d', `${l.d}px`);
    root.style.setProperty('--mm10', `${((l.d / (DIAL.radius * 2)) * 10).toFixed(1)}px`);
    dirty = true;
  };
  new ResizeObserver(layout).observe(canvas);
  layout();

  let last = performance.now();
  const loop = (now: number) => {
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    advanceCut(dt);
    advanceAnim(dt);
    // The lamp eases toward the pointer, or wanders slowly when nobody is steering it.
    if (!reduced && now - lastPointer > 5000) {
      const t = now / 1000;
      const az = 2.2 + 0.9 * Math.sin(t * 0.19) + 0.35 * Math.sin(t * 0.41);
      const el = 0.62 + 0.2 * Math.sin(t * 0.27);
      lampTarget = [Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el)];
    }
    const k = 1 - Math.exp(-dt * 10);
    const nl: Rgb = [
      lamp[0] + (lampTarget[0] - lamp[0]) * k,
      lamp[1] + (lampTarget[1] - lamp[1]) * k,
      lamp[2] + (lampTarget[2] - lamp[2]) * k,
    ];
    const ln = Math.hypot(nl[0], nl[1], nl[2]);
    const moved = Math.abs(nl[0] / ln - lamp[0]) + Math.abs(nl[1] / ln - lamp[1]) + Math.abs(nl[2] / ln - lamp[2]);
    lamp = [nl[0] / ln, nl[1] / ln, nl[2] / ln];
    moving = moved > 1e-5 || running || anim !== null;
    if (moved > 1e-5) dirty = true;
    if (dirty && visible && !document.hidden) {
      slow = slow * 0.95 + (dt > 0.03 ? 0.05 : 0);
      render();
      dirty = false;
    } else if (!moving && slow > 0.5) {
      // Settled: one full-quality frame.
      slow = 0.49;
      dirty = true;
    }
    requestAnimationFrame(loop);
  };

  const render = () => {
    const pose = cutPose();
    if (phase === 'cutting' || done === 0) engine.pose(pose.loc.pass, pose.loc.i, pose.spin, pose.along);
    const loupe =
      loupeOn && loupeAt ? { x: loupeAt[0], y: loupeAt[1], r: Math.min(130, dial.layout.d * 0.2), mag: 4 } : null;
    loupeEl.hidden = !loupe;
    if (loupe) {
      loupeEl.style.setProperty('--loupe-x', `${loupe.x}px`);
      loupeEl.style.setProperty('--loupe-y', `${loupe.y}px`);
      loupeEl.style.setProperty('--loupe-d', `${loupe.r * 2}px`);
      // The loupe shows the dial beneath the print, so cut the print away inside it.
      const lx = loupe.x - (dial.layout.cx - dial.layout.d / 2);
      const ly = loupe.y - (dial.layout.cy - dial.layout.d / 2);
      const hole = `radial-gradient(circle ${loupe.r + 7}px at ${lx}px ${ly}px, transparent 98%, #000 100%)`;
      hudPrint.style.maskImage = hole;
      hudPrint.style.setProperty('-webkit-mask-image', hole);
    } else {
      hudPrint.style.maskImage = '';
      hudPrint.style.removeProperty('-webkit-mask-image');
    }
    // Hand shadows fall away from the lamp.
    const sx = (-lamp[0] / Math.max(lamp[2], 0.3)) * 0.32;
    const sy = (lamp[1] / Math.max(lamp[2], 0.3)) * 0.32;
    hudPrint.style.setProperty('--shx', `${sx.toFixed(3)}px`);
    hudPrint.style.setProperty('--shy', `${sy.toFixed(3)}px`);
    const fritColor = hexRgb((anim?.enamel ?? enamel).swatch).map((c) => 0.55 + 0.45 * c) as Rgb;
    dial.draw({
      passes,
      done: pose.perPass,
      metal: METALS[metal],
      lamp,
      spin: pose.spin,
      cutter: pose.cutter,
      loupe,
      coats: enamelCoats(),
      follow,
      glassRough,
      frit,
      fritColor,
      heat,
      samples: moving && slow > 0.5 ? 1 : 4,
    });
  };

  // ---------------------------------------------------------------- go
  if (restore(location.hash)) {
    engine.configure(pattern.family, settings);
    engine.pose(passes[0], 0, 0, 0.5);
    syncThumb();
    setStep('finish');
  } else {
    reconfigure();
    setStep('cut');
  }
  requestAnimationFrame(loop);

  (window as unknown as { roseDebug: unknown }).roseDebug = {
    state: () => ({
      pattern: pattern.id,
      settings,
      done,
      total: total(),
      phase,
      step,
      coats: coats.length,
      polished,
      hurry,
      running,
    }),
    setLamp: (l: Rgb) => {
      lampTarget = l;
      lamp = l;
      lastPointer = performance.now() + 1e9;
      dirty = true;
    },
    cutTo: (d: number) => {
      done = Math.min(total(), d);
      lastWhole = Math.floor(done);
      phase = done >= total() ? 'cut' : 'cutting';
      running = false;
      syncPanel();
      dirty = true;
    },
    fireNow: (id: string, n = 1) => {
      for (let k = 0; k < n && coats.length < MAX_COATS; k++)
        coats.push({ enamel: enamelById(id), top: coatTop(coats.length) });
      follow = 0.32 / Math.sqrt(Math.max(1, coats.length));
      polished = false;
      glassRough = 0.03;
      syncPanel();
      dirty = true;
    },
    animAt: (kind: 'fire' | 'polish', t: number, id = enamel.id) => {
      anim = { kind, t: 0, enamel: enamelById(id), pings: 99 };
      advanceAnim(t);
    },
    polishNow: () => {
      follow = 0;
      glassRough = 0.015;
      polished = true;
      syncPanel();
      dirty = true;
    },
    loupe: (x: number, y: number) => {
      loupeOn = true;
      loupeAt = [x, y];
      dirty = true;
    },
    step: setStep,
  };
  root.dataset.ready = 'true';
};
