// Wires the console, the programme, and the roll together: live keys from the
// keyboard, a pointer, or a pen; the operator's demonstrations; play-along takes,
// recorded, graded against the score, and played back.

import {
  BANDS,
  BAR_CODE,
  KEY_CODES,
  PEDAL_DOWN,
  PEDAL_REST,
  PEDAL_UP,
  STOP_CODES,
  pedalFromPitch,
  pitchFromPedal,
  type StopKind,
} from './_bands';
import { Engine } from './_engine';
import { PHRASES, type Phrase } from './_phonemes';
import { Roll, type Live } from './_roll';
import { DOWN, compile, sample, type Score } from './_score';

type Mode = 'free' | 'demo' | 'play' | 'take';

interface TakeEvent {
  /** Score time. */
  s: number;
  kind: 'key' | 'bar' | 'stop' | 'pedal';
  i: number;
  v: number;
}

interface Take {
  phrase: string;
  speed: number;
  operatorFoot: boolean;
  events: TakeEvent[];
  score: Score;
}

interface Run {
  mode: Mode;
  /** AudioContext time at which score time 0 plays. */
  t0: number;
  speed: number;
  score: Score;
  take?: Take;
  done: boolean;
}

/** Seconds of lead-in before score time 0: long enough to get the hands ready for a take. */
const LEAD: Record<Mode, number> = { free: 0, demo: 0.9, play: 2.2, take: 0.9 };
/** Where the score waits, just ahead of the reading line, in CSS pixels. */
const PARK = 36;
/** RMS at 0 VU on the meter. */
const VU_REF = 0.12;
const BEST_KEY = 'voder-best';
const TEMPO_NAMES: Record<string, string> = { '0.34': 'slow', '0.55': 'half', '1': 'spoken' };

export function start(root: HTMLElement): void {
  const canvas = root.querySelector<HTMLCanvasElement>('.roll canvas');
  if (!canvas) return;
  const $ = <T extends Element>(sel: string) => root.querySelector<T>(sel);
  const $$ = <T extends Element>(sel: string) => Array.from(root.querySelectorAll<T>(sel));

  const keyEls = $$<HTMLButtonElement>('.key');
  const stopEls = $$<HTMLButtonElement>('.stop');
  const barEl = $<HTMLButtonElement>('.bar');
  const barState = $<HTMLElement>('.bar .state');
  const pedalEl = $<HTMLElement>('.pedal');
  const treadle = $<SVGGElement>('.treadle');
  const pitchOut = $<HTMLElement>('.pitch .hz');
  const phraseBtns = $$<HTMLButtonElement>('.phrases button');
  const noteEl = $<HTMLElement>('.phrase-note');
  const stressEl = $<HTMLElement>('.stress');
  const stressOpts = $<HTMLElement>('.stress-opts');
  const demoBtn = $<HTMLButtonElement>('[data-act="demo"]');
  const playBtn = $<HTMLButtonElement>('[data-act="play"]');
  const takeBtn = $<HTMLButtonElement>('[data-act="take"]');
  const footBox = $<HTMLInputElement>('.foot input');
  const resultEl = $<HTMLElement>('.result');
  const verdictEl = $<HTMLElement>('.verdict');
  const gradedEl = $<HTMLElement>('.graded');
  const hintEl = $<HTMLElement>('.roll-hint');
  const needle = $<SVGGElement>('.needle');

  const roll = new Roll(canvas, root);
  let engine: Engine | null = null;
  let spectrum: Float32Array<ArrayBuffer> | null = null;
  let wave: Float32Array<ArrayBuffer> | null = null;
  let vuAmp = 0;

  // Live controls, from the visitor.
  const liveKeys = new Array<number>(BANDS).fill(0);
  let liveBar = 0;
  let pedalTarget = PEDAL_REST;
  let pedalShown = PEDAL_REST;
  const pedalKeys = { up: false, down: false };
  let pedalDrag: number | null = null;
  const struck: StopKind[] = [];
  const stopFlash = new Map<StopKind, number>();

  let phrase: Phrase = PHRASES[0];
  let variant = 0;
  let speed = 0.34;
  let score: Score = compile(phrase);
  let run: Run | null = null;
  let lastTake: Take | null = null;
  let parked = true;
  let lastActive = -Infinity;
  let stopsSeen = 0;
  let takeIdx = 0;
  let takeState = { keys: new Array<number>(BANDS).fill(0), bar: 0, pedal: PEDAL_REST };

  const footMine = () => !!footBox?.checked;

  // ---- Audio ----

  const ensureEngine = (): Engine | null => {
    if (engine) {
      void engine.resume();
      return engine;
    }
    try {
      engine = new Engine();
      spectrum = new Float32Array(engine.analyser.frequencyBinCount);
      wave = new Float32Array(engine.analyser.fftSize);
      void engine.resume();
      engine.setPedal(pedalTarget);
    } catch {
      if (hintEl) hintEl.textContent = 'This browser has no Web Audio, so the machine cannot sound here.';
      engine = null;
    }
    return engine;
  };

  const scoreTime = (): number | null => {
    if (!run || !engine) return null;
    return (engine.now - run.t0) * run.speed;
  };

  const record = (kind: TakeEvent['kind'], i: number, v: number) => {
    if (!run || run.mode !== 'play' || !run.take) return;
    const s = scoreTime();
    if (s === null || s < -0.3) return;
    run.take.events.push({ s, kind, i, v });
  };

  // ---- Live input ----

  const operatorPlaying = () => !!run && !run.done && (run.mode === 'demo' || run.mode === 'take');

  const press = (b: number, level: number) => {
    if (operatorPlaying()) return;
    const e = ensureEngine();
    if (liveKeys[b] === level) return;
    liveKeys[b] = level;
    e?.setKey(b, level);
    record('key', b, level);
    lastActive = performance.now();
    root.dataset.played = 'true';
  };

  const setBar = (on: number) => {
    if (operatorPlaying()) return;
    const e = ensureEngine();
    if (liveBar === on) return;
    liveBar = on;
    e?.setBar(on);
    record('bar', 0, on);
    lastActive = performance.now();
  };

  const strike = (k: StopKind) => {
    if (operatorPlaying()) return;
    const e = ensureEngine();
    const voiced = liveBar < 0.5 && liveKeys[0] >= DOWN;
    e?.strike(k, voiced);
    struck.push(k);
    stopFlash.set(k, performance.now());
    record('stop', ['p', 't', 'k'].indexOf(k), voiced ? 1 : 0);
    lastActive = performance.now();
  };

  const operatorHasFoot = () =>
    !!run &&
    !run.done &&
    (run.mode === 'demo' || (run.mode === 'play' && !footMine()) || (run.mode === 'take' && !!lastTake?.operatorFoot));

  const updatePedalTarget = () => {
    let p = PEDAL_REST;
    if (pedalDrag !== null) p = pedalDrag;
    else if (pedalKeys.up && !pedalKeys.down) p = 0.9;
    else if (pedalKeys.down && !pedalKeys.up) p = 0.06;
    if (p === pedalTarget) return;
    pedalTarget = p;
    if (operatorHasFoot() || operatorPlaying()) return;
    ensureEngine()?.setPedal(p);
    record('pedal', 0, p);
  };

  const releaseAll = () => {
    for (let b = 0; b < BANDS; b++) if (liveKeys[b]) press(b, 0);
    if (liveBar) setBar(0);
    pedalKeys.up = pedalKeys.down = false;
    pedalDrag = null;
    updatePedalTarget();
  };

  const typing = (t: EventTarget | null) =>
    t instanceof HTMLElement && (t.isContentEditable || (t instanceof HTMLInputElement && t.type === 'text'));

  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
    const b = (KEY_CODES as readonly string[]).indexOf(e.code);
    if (b >= 0) {
      e.preventDefault();
      if (!e.repeat) press(b, 1);
      return;
    }
    if (e.code in STOP_CODES) {
      e.preventDefault();
      if (!e.repeat) strike(STOP_CODES[e.code]);
      return;
    }
    if (e.code === BAR_CODE) {
      e.preventDefault();
      if (!e.repeat) setBar(1);
      return;
    }
    if ((e.code === PEDAL_UP || e.code === PEDAL_DOWN) && !(e.target instanceof HTMLInputElement)) {
      e.preventDefault();
      ensureEngine();
      if (e.code === PEDAL_UP) pedalKeys.up = true;
      else pedalKeys.down = true;
      updatePedalTarget();
    }
  });
  window.addEventListener('keyup', (e) => {
    const b = (KEY_CODES as readonly string[]).indexOf(e.code);
    if (b >= 0) return press(b, 0);
    if (e.code === BAR_CODE) {
      e.preventDefault();
      return setBar(0);
    }
    if (e.code === PEDAL_UP || e.code === PEDAL_DOWN) {
      if (e.code === PEDAL_UP) pedalKeys.up = false;
      else pedalKeys.down = false;
      updatePedalTarget();
    }
  });
  window.addEventListener('blur', releaseAll);

  // Pointer, touch, and pen: pens and pressure screens press as hard as they report.
  const pressure = (e: PointerEvent) =>
    e.pointerType === 'pen' && e.pressure > 0 ? Math.min(1, e.pressure * 1.25) : 1;
  keyEls.forEach((el, b) => {
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      el.setPointerCapture?.(e.pointerId);
      press(b, pressure(e));
    });
    el.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'pen' && el.hasPointerCapture?.(e.pointerId)) press(b, pressure(e));
    });
    const up = () => press(b, 0);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('lostpointercapture', up);
    el.addEventListener('click', (e) => e.preventDefault());
  });
  stopEls.forEach((el) => {
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      strike(el.dataset.stop as StopKind);
    });
  });
  if (barEl) {
    barEl.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      barEl.setPointerCapture?.(e.pointerId);
      setBar(1);
    });
    const up = () => setBar(0);
    barEl.addEventListener('pointerup', up);
    barEl.addEventListener('pointercancel', up);
    barEl.addEventListener('lostpointercapture', up);
  }
  if (pedalEl) {
    const fromPointer = (e: PointerEvent) => {
      const r = pedalEl.getBoundingClientRect();
      return Math.max(0, Math.min(1, 1 - (e.clientY - r.top) / r.height));
    };
    pedalEl.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      ensureEngine();
      pedalEl.setPointerCapture?.(e.pointerId);
      pedalDrag = fromPointer(e);
      updatePedalTarget();
    });
    pedalEl.addEventListener('pointermove', (e) => {
      if (pedalDrag === null) return;
      pedalDrag = fromPointer(e);
      updatePedalTarget();
    });
    const up = () => {
      pedalDrag = null;
      updatePedalTarget();
    };
    pedalEl.addEventListener('pointerup', up);
    pedalEl.addEventListener('pointercancel', up);
  }

  // Key caps lettered for the visitor's own keyboard layout, where the browser can say.
  const nav = navigator as Navigator & { keyboard?: { getLayoutMap?: () => Promise<Map<string, string>> } };
  nav.keyboard
    ?.getLayoutMap?.()
    .then((map) => {
      for (const el of $$<HTMLElement>('[data-code-index]')) {
        const code = KEY_CODES[Number(el.dataset.codeIndex)];
        const ch = map.get(code);
        if (ch) el.textContent = ch.toUpperCase();
      }
      for (const el of $$<HTMLElement>('.stop kbd')) {
        const code = Object.keys(STOP_CODES).find(
          (c) => STOP_CODES[c] === (el.closest<HTMLElement>('.stop')?.dataset.stop as StopKind),
        );
        const ch = code ? map.get(code) : undefined;
        if (ch) el.textContent = ch.toUpperCase();
      }
    })
    .catch(() => {});

  // ---- Programme ----

  const tempoName = () => TEMPO_NAMES[String(speed)] ?? 'slow';

  const bestFor = (): number | null => {
    try {
      const all = JSON.parse(localStorage.getItem(BEST_KEY) ?? '{}') as Record<string, number>;
      return all[`${phrase.id}@${speed}`] ?? null;
    } catch {
      return null;
    }
  };
  const saveBest = (pct: number) => {
    try {
      const all = JSON.parse(localStorage.getItem(BEST_KEY) ?? '{}') as Record<string, number>;
      const k = `${phrase.id}@${speed}`;
      if (!(k in all) || pct > all[k]) all[k] = pct;
      localStorage.setItem(BEST_KEY, JSON.stringify(all));
    } catch {
      /* storage may be off */
    }
  };

  const recompile = () => {
    const accents = phrase.variants?.[variant]?.accents ?? phrase.accents;
    score = compile(phrase, accents);
    roll.setScore(score, speed);
    parked = true;
  };

  const renderStress = () => {
    if (!stressEl || !stressOpts) return;
    stressOpts.textContent = '';
    if (!phrase.variants) {
      stressEl.hidden = true;
      return;
    }
    stressEl.hidden = false;
    phrase.variants.forEach((v, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = v.label;
      b.setAttribute('aria-pressed', String(i === variant));
      b.addEventListener('click', () => {
        stopRun();
        variant = i;
        renderStress();
        recompile();
      });
      stressOpts.append(b);
    });
  };

  const selectPhrase = (id: string) => {
    stopRun();
    phrase = PHRASES.find((p) => p.id === id) ?? PHRASES[0];
    variant = 0;
    for (const b of phraseBtns) b.setAttribute('aria-pressed', String(b.dataset.phrase === phrase.id));
    if (noteEl) noteEl.textContent = phrase.note;
    if (resultEl) resultEl.hidden = true;
    lastTake = null;
    renderStress();
    recompile();
  };

  for (const b of phraseBtns) b.addEventListener('click', () => selectPhrase(b.dataset.phrase ?? ''));
  for (const r of $$<HTMLInputElement>('.tempo input')) {
    r.addEventListener('change', () => {
      stopRun();
      speed = Number(r.value) || 0.34;
      if (resultEl) resultEl.hidden = true;
      lastTake = null;
      recompile();
    });
  }
  footBox?.addEventListener('change', () => {
    root.dataset.foot = footMine() ? 'me' : 'operator';
  });
  root.dataset.foot = 'operator';

  // ---- Runs ----

  const setActs = () => {
    demoBtn?.setAttribute('aria-pressed', String(run?.mode === 'demo' && !run.done));
    playBtn?.setAttribute('aria-pressed', String(run?.mode === 'play' && !run.done));
    takeBtn?.setAttribute('aria-pressed', String(run?.mode === 'take' && !run.done));
    const label = (el: HTMLButtonElement | null, idle: string, busy: string, mode: Mode) => {
      if (!el) return;
      const g = el.querySelector('.glyph');
      el.textContent = '';
      if (g) el.append(g);
      el.append(run?.mode === mode && !run.done ? busy : idle);
    };
    label(demoBtn, 'Hear the operator', 'Stop', 'demo');
    label(playBtn, 'Play it yourself', 'Stop', 'play');
    label(takeBtn, 'Hear your take', 'Stop', 'take');
    root.dataset.mode = run && !run.done ? run.mode : 'free';
  };

  function stopRun() {
    if (!run) return;
    if (!run.done && engine) {
      engine.stopSchedule();
      engine.setPedal(pedalTarget);
    }
    run = null;
    parked = true;
    setActs();
  }

  const startRun = (mode: Mode) => {
    const e = ensureEngine();
    if (!e) return;
    stopRun();
    releaseAll();
    const t0 = e.now + LEAD[mode];
    stopsSeen = 0;
    takeIdx = 0;
    takeState = { keys: new Array<number>(BANDS).fill(0), bar: 0, pedal: PEDAL_REST };
    if (mode === 'take') {
      if (!lastTake) return;
      const tk = lastTake;
      run = { mode, t0, speed: tk.speed, score: tk.score, done: false };
      e.stopSchedule(e.now);
      for (const ev of tk.events) {
        const at = t0 + ev.s / tk.speed;
        if (at < e.now) continue;
        if (ev.kind === 'key') e.setKey(ev.i, ev.v, at);
        else if (ev.kind === 'bar') e.setBar(ev.v, at);
        else if (ev.kind === 'stop') e.strike((['p', 't', 'k'] as StopKind[])[ev.i], ev.v > 0, at);
        else if (ev.kind === 'pedal' && !tk.operatorFoot) e.setPedal(ev.v, at);
      }
      if (tk.operatorFoot) e.schedule(tk.score, t0, tk.speed, { keys: false, pitch: true });
      const endAt = t0 + (tk.score.duration + 0.3) / tk.speed;
      for (let b = 0; b < BANDS; b++) e.setKey(b, 0, endAt);
      e.setBar(0, endAt);
    } else {
      run = { mode, t0, speed, score, done: false };
      if (mode === 'demo') e.schedule(score, t0, speed);
      else {
        run.take = { phrase: phrase.id, speed, operatorFoot: !footMine(), events: [], score };
        if (!footMine()) e.schedule(score, t0, speed, { keys: false, pitch: true });
        else record('pedal', 0, pedalTarget);
      }
    }
    if (resultEl && mode !== 'take') resultEl.hidden = true;
    roll.wipe();
    parked = false;
    setActs();
  };

  const finishRun = () => {
    if (!run || run.done) return;
    const hadFoot = operatorHasFoot();
    run.done = true;
    if (run.mode === 'play' && run.take) {
      lastTake = run.take;
      grade(run.take);
    }
    // The pedal goes back to the visitor.
    if (engine && hadFoot) engine.setPedal(pedalTarget);
    setActs();
  };

  demoBtn?.addEventListener('click', () => (run?.mode === 'demo' && !run.done ? stopRun() : startRun('demo')));
  playBtn?.addEventListener('click', () => (run?.mode === 'play' && !run.done ? stopRun() : startRun('play')));
  takeBtn?.addEventListener('click', () => (run?.mode === 'take' && !run.done ? stopRun() : startRun('take')));

  // ---- Grading ----

  /** The visitor's key state through a take, sampled every 10 ms of score time. */
  function grade(tk: Take) {
    const sc = tk.score;
    const dt = 0.01;
    const n = Math.ceil(sc.duration / dt) + 1;
    const lanes = BANDS + 1;
    const tgt = Array.from({ length: lanes }, () => new Uint8Array(n));
    const ply = Array.from({ length: lanes }, () => new Uint8Array(n));
    for (let f = 0; f < n; f++) {
      const s = f * dt;
      for (let b = 0; b < BANDS; b++) tgt[b][f] = sample(sc.bands[b], s) >= DOWN ? 1 : 0;
      tgt[BANDS][f] = sample(sc.bar, s) > 0.5 ? 1 : 0;
    }
    const state = new Array<number>(lanes).fill(0);
    let ei = 0;
    const evs = tk.events.filter((e) => e.kind === 'key' || e.kind === 'bar');
    for (let f = 0; f < n; f++) {
      const s = f * dt;
      while (ei < evs.length && evs[ei].s <= s) {
        const ev = evs[ei++];
        state[ev.kind === 'bar' ? BANDS : ev.i] = ev.v >= DOWN ? 1 : 0;
      }
      for (let k = 0; k < lanes; k++) ply[k][f] = state[k];
    }
    const w = Math.max(2, Math.round((0.11 * tk.speed) / dt));
    const near = (arr: Uint8Array, f: number) => {
      for (let j = Math.max(0, f - w); j <= Math.min(n - 1, f + w); j++) if (arr[j]) return true;
      return false;
    };
    const hits = new Float32Array(n);
    const misses = new Float32Array(n);
    for (let f = 0; f < n; f++) {
      for (let k = 0; k < lanes; k++) {
        const T = tgt[k][f];
        const P = ply[k][f];
        if (T && (P || near(ply[k], f))) hits[f]++;
        else if (T) misses[f]++;
        else if (P && !near(tgt[k], f)) misses[f]++;
      }
    }
    // Stop keys: each one in the score is worth a few frames, struck within a window either side.
    const struckEvs = tk.events.filter((e) => e.kind === 'stop');
    const used = new Set<TakeEvent>();
    const stopWin = 0.16 * tk.speed;
    let stopHits = 0;
    let stopMiss = 0;
    for (const st of sc.stops) {
      const kind = ['p', 't', 'k'].indexOf(st.kind);
      const m = struckEvs.find((e) => !used.has(e) && e.i === kind && Math.abs(e.s - st.at) <= stopWin);
      if (m) {
        used.add(m);
        stopHits += 6;
      } else stopMiss += 6;
    }
    stopMiss += (struckEvs.length - used.size) * 3;
    let H = stopHits;
    let M = stopMiss;
    for (let f = 0; f < n; f++) {
      H += hits[f];
      M += misses[f];
    }
    const pct = H + M > 0 ? Math.round((100 * H) / (H + M)) : 0;
    const before = bestFor();
    saveBest(pct);
    if (verdictEl) {
      const best =
        before !== null && before > pct
          ? ` Your best here is ${before}%.`
          : before !== null && pct > before
            ? ' A new best.'
            : '';
      verdictEl.textContent = `You matched ${pct}% of the operator’s keying at ${tempoName()} tempo.${best}`;
    }
    if (gradedEl) {
      gradedEl.textContent = '';
      sc.segments.forEach((seg, i) => {
        if (!seg.say) return;
        const f0 = Math.floor(seg.start / dt);
        const f1 = Math.min(n - 1, Math.ceil(seg.end / dt));
        let h = 0;
        let m = 0;
        for (let f = f0; f <= f1; f++) {
          h += hits[f];
          m += misses[f];
        }
        const r = h + m > 0 ? h / (h + m) : 1;
        const span = document.createElement('span');
        span.className = `g ${r >= 0.7 ? 'good' : r >= 0.45 ? 'fair' : 'poor'}`;
        span.textContent = seg.say;
        const next = sc.segments[i + 1];
        gradedEl.append(span, next && next.word !== seg.word ? '  ' : ' ');
      });
    }
    if (resultEl) resultEl.hidden = false;
  }

  // ---- Frame loop ----

  const live: Live = {
    keys: new Array<number>(BANDS).fill(0),
    bar: 0,
    pitch: pitchFromPedal(PEDAL_REST),
    stops: [],
    voiced: false,
  };

  const takeStateAt = (tk: Take, s: number) => {
    if (s < 0) {
      takeIdx = 0;
      takeState = { keys: new Array<number>(BANDS).fill(0), bar: 0, pedal: PEDAL_REST };
      return takeState;
    }
    while (takeIdx < tk.events.length && tk.events[takeIdx].s <= s) {
      const ev = tk.events[takeIdx++];
      if (ev.kind === 'key') takeState.keys[ev.i] = ev.v;
      else if (ev.kind === 'bar') takeState.bar = ev.v;
      else if (ev.kind === 'pedal') takeState.pedal = ev.v;
      else if (ev.kind === 'stop') {
        struck.push((['p', 't', 'k'] as StopKind[])[ev.i]);
        stopFlash.set((['p', 't', 'k'] as StopKind[])[ev.i], performance.now());
      }
    }
    return takeState;
  };

  let prevT = performance.now();
  // The roll redraws only while something changes: a quiet machine with a parked score is a still page.
  let idleFrames = 0;
  let lastStripX: number | null = null;
  let needsDraw = true;
  const frame = (now: number) => {
    const dt = Math.min(0.1, Math.max(0, (now - prevT) / 1000));
    prevT = now;
    const s = scoreTime();
    const L = roll.layout;

    // What the machine is doing now.
    let keysNow = liveKeys;
    let barNow = liveBar;
    let pedalNow = pedalTarget;
    if (run && s !== null) {
      if (run.mode === 'demo') {
        keysNow = run.score.bands.map((c) => sample(c, s));
        barNow = sample(run.score.bar, s);
        while (stopsSeen < run.score.stops.length && run.score.stops[stopsSeen].at <= s) {
          const st = run.score.stops[stopsSeen++];
          struck.push(st.kind);
          stopFlash.set(st.kind, now);
        }
      } else if (run.mode === 'take' && lastTake) {
        const ts = takeStateAt(lastTake, s);
        keysNow = ts.keys;
        barNow = ts.bar;
        if (!lastTake.operatorFoot) pedalNow = ts.pedal;
      }
      if (operatorHasFoot()) {
        pedalNow = pedalFromPitch(sample(run.score.pitch, Math.max(0, s)));
      }
      if (!run.done && s > run.score.duration + 0.35) finishRun();
    }
    pedalShown += (pedalNow - pedalShown) * Math.min(1, dt * 18);

    const anyDown = keysNow.some((v) => v >= 0.04) || barNow > 0.5;
    if (anyDown) lastActive = now;
    live.keys = keysNow;
    live.bar = barNow;
    live.pitch = pitchFromPedal(pedalShown);
    live.stops = struck.splice(0);
    live.voiced = barNow < 0.5 && keysNow.some((v) => v >= DOWN);

    // Where the score strip sits: parked just ahead of the line, held there through the count-in.
    let stripX: number | null = null;
    let countIn: string | null = null;
    if (run && engine) {
      const ahead = (run.t0 - engine.now) * L.pps;
      stripX = L.nowX + Math.min(PARK, ahead);
      if (run.mode === 'play' && ahead > PARK) {
        const hold = LEAD.play - PARK / L.pps;
        const left = run.t0 - engine.now - PARK / L.pps;
        countIn = String(Math.min(3, Math.max(1, Math.ceil((left / hold) * 3))));
      }
      if (run.done && stripX + roll.stripWidth() < L.lw) {
        run = null;
        parked = true;
        setActs();
      }
    }
    if (!run || parked) stripX = L.nowX + PARK;

    const moving = !!run || now - lastActive < 3200;
    idleFrames = moving ? 0 : idleFrames + 1;
    const draw = needsDraw || idleFrames < 3 || stripX !== lastStripX;
    needsDraw = false;
    lastStripX = stripX;
    if (engine && spectrum && moving) engine.analyser.getFloatFrequencyData(spectrum);

    // The VU meter: an RMS reading with the meter's slow, damped swing.
    if (engine && wave && moving) {
      engine.analyser.getFloatTimeDomainData(wave);
      let sum = 0;
      for (let i = 0; i < wave.length; i++) sum += wave[i] * wave[i];
      const rms = Math.sqrt(sum / wave.length);
      vuAmp += (rms - vuAmp) * Math.min(1, dt / 0.065);
    } else vuAmp *= Math.max(0, 1 - dt / 0.065);
    if (needle) {
      const amp = Math.min(1.5, vuAmp / VU_REF);
      const angle = -48 + (96 * (amp - 0.1)) / (Math.pow(10, 3 / 20) - 0.1);
      needle.style.setProperty('--vu', `${Math.max(-52, Math.min(52, angle)).toFixed(2)}deg`);
    }
    if (draw)
      roll.frame(
        dt,
        moving,
        stripX,
        live,
        engine && spectrum ? spectrum : null,
        engine ? engine.ctx.sampleRate / engine.analyser.fftSize : 24,
        engine ? engine.analyser.minDecibels : -96,
        engine ? engine.analyser.maxDecibels : -18,
        countIn,
      );

    // The console follows.
    keyEls.forEach((el, b) => el.style.setProperty('--press', keysNow[b].toFixed(3)));
    barEl?.classList.toggle('down', barNow > 0.5);
    if (barState) barState.textContent = barNow > 0.5 ? 'hiss' : 'buzz';
    for (const el of stopEls) {
      const t = stopFlash.get(el.dataset.stop as StopKind) ?? -1e9;
      el.classList.toggle('down', now - t < 110);
    }
    treadle?.style.setProperty('--tread', pedalShown.toFixed(3));
    if (pitchOut) pitchOut.textContent = String(Math.round(pitchFromPedal(pedalShown)));

    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  // ---- Page lifecycle ----

  new ResizeObserver(() => {
    roll.resize();
    needsDraw = true;
  }).observe(canvas);
  document.fonts?.ready
    .then(() => {
      roll.setFont();
      needsDraw = true;
    })
    .catch(() => {});
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stopRun();
      releaseAll();
      void engine?.ctx.suspend();
    } else if (engine) void engine.resume();
  });

  recompile();
  renderStress();
  setActs();

  if (new URLSearchParams(location.search).has('debug')) {
    (window as unknown as { voder: unknown }).voder = {
      get engine() {
        return engine;
      },
      ensureEngine,
      startRun,
      stopRun,
      selectPhrase,
      press,
      setBar,
      strike,
      get score() {
        return score;
      },
      get run() {
        return run;
      },
      setSpeed(v: number) {
        speed = v;
        recompile();
      },
      grade: (events: TakeEvent[]) => grade({ phrase: phrase.id, speed, operatorFoot: true, events, score }),
    };
  }
}
