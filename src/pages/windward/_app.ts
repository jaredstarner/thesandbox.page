// Windward: the loop, camera, controls, instruments, and race screens.

import { type Controls, wrap } from './_boat';
import { type View, type WakePoint, Deck, SUN } from './_draw';
import { autoSheet } from './_pilot';
import { COURSE, type Entry, Race, type RaceEvent } from './_race';
import { Sound } from './_sound';
import { CONDITIONS, type Conditions, KNOT } from './_wind';
import { Water } from './_water';

const STEP = 1 / 60;
const DEG = 180 / Math.PI;

const ord = (n: number) =>
  `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`;
const clock = (t: number) => {
  const s = Math.abs(t);
  const m = Math.floor(s / 60);
  const r = Math.floor(s % 60);
  return `${t < 0 ? '−' : ''}${m}:${String(r).padStart(2, '0')}`;
};
const fmtTime = (t: number) => {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
};

function start(root: HTMLElement): void {
  const q = <T extends Element>(sel: string) => root.querySelector<T>(sel)!;
  const params = new URLSearchParams(location.search);
  const debug = params.has('debug');
  const font = getComputedStyle(root).getPropertyValue('--font-ww-num').trim() || 'sans-serif';

  const waterCanvas = q<HTMLCanvasElement>('[data-water]');
  const deckCanvas = q<HTMLCanvasElement>('[data-deck]');
  const water = new Water(waterCanvas);
  const deck = new Deck(deckCanvas, font);
  if (!water.ok) {
    deck.fallback = true;
    root.dataset.fallback = '';
  }
  const chart = q<HTMLCanvasElement>('[data-chart]');
  const chartCtx = chart.getContext('2d')!;
  const sound = new Sound();

  let condId = (params.get('wind') as Conditions['id']) || 'moderate';
  if (!CONDITIONS[condId]) condId = 'moderate';
  let seed = Number(params.get('seed')) || Math.floor(Math.random() * 1e9);
  let race = new Race(CONDITIONS[condId], seed);
  let wakes: WakePoint[][] = race.entries.map(() => []);
  let simT = 0;
  let wakeClock = 0;
  let zoom = 1;
  let shownResults = false;
  let finishedAt = -1;
  const cam = { x: 0, y: -30 };

  // Controls.
  const keys = new Set<string>();
  let helm = 0;
  let sheetTarget = 0.6;
  let handSheet = false;
  let touchHelm: number | null = null;
  const view = deck.view;

  const setPhase = (p: string) => (root.dataset.phase = p);

  function resize(): void {
    const w = root.clientWidth;
    const h = root.clientHeight;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    water.resize(w, h, Math.min(1.5, dpr));
    deck.resize(w, h, dpr);
    const cw = chart.clientWidth;
    const ch = chart.clientHeight;
    chart.width = Math.round(cw * dpr);
    chart.height = Math.round(ch * dpr);
  }
  resize();
  new ResizeObserver(resize).observe(root);

  function baseScale(): number {
    const w = root.clientWidth;
    const h = root.clientHeight;
    return Math.max(9, Math.min(18, Math.min(w, h * 1.3) / 64));
  }

  // --- input ---------------------------------------------------------------
  const helmKeys = { left: ['ArrowLeft', 'a', 'A'], right: ['ArrowRight', 'd', 'D'] };
  const sheetKeys = { in: ['ArrowUp', 'w', 'W'], out: ['ArrowDown', 's', 'S'] };
  window.addEventListener('keydown', (e) => {
    if ((e.target as HTMLElement)?.closest?.('input, button, select') && e.key === ' ') return;
    const k = e.key;
    if ([...helmKeys.left, ...helmKeys.right, ...sheetKeys.in, ...sheetKeys.out].includes(k)) {
      if (root.dataset.phase !== 'intro') e.preventDefault();
      keys.add(k);
      if ([...sheetKeys.in, ...sheetKeys.out].includes(k) && !handSheet && race.phase !== 'attract') setHand(true);
    }
    if (k === '+' || k === '=') setZoom(zoom * 1.2);
    if (k === '-' || k === '_') setZoom(zoom / 1.2);
  });
  window.addEventListener('keyup', (e) => keys.delete(e.key));
  window.addEventListener('blur', () => keys.clear());
  root.addEventListener(
    'wheel',
    (e) => {
      if ((e.target as HTMLElement).closest('.card')) return;
      e.preventDefault();
      setZoom(zoom * Math.exp(-e.deltaY * 0.0015));
    },
    { passive: false },
  );

  function setZoom(z: number): void {
    zoom = Math.max(0.45, Math.min(2.4, z));
  }

  const sheetModeBtn = q<HTMLButtonElement>('[data-sheetmode]');
  function setHand(on: boolean): void {
    handSheet = on;
    if (on) sheetTarget = race.you.boat.sheet;
    root.dataset.sheetMode = on ? 'hand' : 'auto';
    sheetModeBtn.setAttribute('aria-pressed', String(!on));
    sheetModeBtn.textContent = on ? 'Sheet: by hand' : 'Sheet: auto';
  }
  sheetModeBtn.addEventListener('click', () => setHand(!handSheet));

  const soundBtn = q<HTMLButtonElement>('[data-sound]');
  soundBtn.addEventListener('click', () => {
    sound.start();
    sound.setEnabled(!sound.enabled);
    soundBtn.setAttribute('aria-pressed', String(sound.enabled));
    soundBtn.textContent = sound.enabled ? 'Sound on' : 'Sound off';
  });
  root
    .querySelectorAll<HTMLButtonElement>('[data-zoom]')
    .forEach((b) => b.addEventListener('click', () => setZoom(zoom * (Number(b.dataset.zoom) > 0 ? 1.25 : 0.8))));
  q<HTMLButtonElement>('[data-skip]').addEventListener('click', () => {
    race.skipTo(-60.5);
    for (const w of wakes) w.length = 0;
  });

  // Touch: a tiller pad (drag sideways) and a sheet slider (drag up and down).
  const tiller = q<HTMLElement>('[data-tiller]');
  const tillerKnob = q<HTMLElement>('[data-tiller-knob]');
  let tillerId = -1;
  let tillerX0 = 0;
  tiller.addEventListener('pointerdown', (e) => {
    tillerId = e.pointerId;
    tillerX0 = e.clientX;
    try {
      tiller.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic pointer */
    }
    touchHelm = 0;
    root.dataset.touched = '';
  });
  tiller.addEventListener('pointermove', (e) => {
    if (e.pointerId !== tillerId) return;
    const span = tiller.clientWidth * 0.38;
    touchHelm = Math.max(-1, Math.min(1, (e.clientX - tillerX0) / span));
  });
  const endTiller = (e: PointerEvent) => {
    if (e.pointerId !== tillerId) return;
    tillerId = -1;
    touchHelm = null;
  };
  tiller.addEventListener('pointerup', endTiller);
  tiller.addEventListener('pointercancel', endTiller);

  const sheetPad = q<HTMLElement>('[data-sheetpad]');
  const sheetKnob = q<HTMLElement>('[data-sheet-knob]');
  let sheetId = -1;
  const sheetAt = (e: PointerEvent) => {
    const r = sheetPad.getBoundingClientRect();
    sheetTarget = Math.max(0, Math.min(1, 1 - (e.clientY - r.top - 14) / (r.height - 28)));
  };
  sheetPad.addEventListener('pointerdown', (e) => {
    sheetId = e.pointerId;
    try {
      sheetPad.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic pointer */
    }
    if (!handSheet) setHand(true);
    sheetAt(e);
    root.dataset.touched = '';
  });
  sheetPad.addEventListener('pointermove', (e) => {
    if (e.pointerId === sheetId) sheetAt(e);
  });
  sheetPad.addEventListener('pointerup', (e) => {
    if (e.pointerId === sheetId) sheetId = -1;
  });

  function controls(dt: number): Controls {
    const you = race.you.boat;
    const left = helmKeys.left.some((k) => keys.has(k));
    const right = helmKeys.right.some((k) => keys.has(k));
    let pad: Gamepad | null = null;
    for (const g of navigator.getGamepads?.() ?? []) if (g) pad = g;
    if (touchHelm !== null) helm = touchHelm;
    else if (left !== right) helm += ((right ? 1 : -1) - helm) * Math.min(1, dt * 3.2);
    else if (pad && Math.abs(pad.axes[0]) > 0.12) helm = pad.axes[0];
    else helm += (0 - helm) * Math.min(1, dt * 6);
    if (sheetKeys.in.some((k) => keys.has(k))) sheetTarget = Math.min(1, sheetTarget + dt * 0.7);
    if (sheetKeys.out.some((k) => keys.has(k))) sheetTarget = Math.max(0, sheetTarget - dt * 0.9);
    if (pad) {
      const rt = pad.buttons[7]?.value ?? 0;
      const lt = pad.buttons[6]?.value ?? 0;
      if (rt > 0.1 || lt > 0.1) {
        if (!handSheet) setHand(true);
        sheetTarget = Math.max(0, Math.min(1, sheetTarget + (rt - lt) * dt * 0.9));
      }
    }
    if (you.righting > 0) you.righting = Math.max(0, you.righting - dt);
    const sheet = handSheet ? sheetTarget : autoSheet(you);
    return { helm, sheet };
  }

  // --- race screens ----------------------------------------------------------
  const intro = q<HTMLElement>('[data-intro]');
  const results = q<HTMLElement>('[data-results]');
  q<HTMLButtonElement>('[data-go]').addEventListener('click', () => {
    const picked = root.querySelector<HTMLInputElement>('input[name="ww-wind"]:checked');
    const id = (picked?.value as Conditions['id']) || condId;
    if (id !== condId) {
      condId = id;
      newRace(seed);
    }
    sound.start();
    race.begin();
    for (const w of wakes) w.length = 0;
    setPhase('race');
    intro.hidden = true;
  });
  q<HTMLButtonElement>('[data-again]').addEventListener('click', () => {
    newRace(Math.floor(Math.random() * 1e9));
    race.begin();
    setPhase('race');
    results.hidden = true;
  });
  q<HTMLButtonElement>('[data-menu]').addEventListener('click', () => {
    newRace(Math.floor(Math.random() * 1e9));
    setPhase('intro');
    results.hidden = true;
    intro.hidden = false;
  });
  root.querySelectorAll<HTMLInputElement>('input[name="ww-wind"]').forEach((r) => {
    if (r.value === condId) r.checked = true;
  });

  function newRace(s: number): void {
    seed = s;
    race = new Race(CONDITIONS[condId], seed);
    wakes = race.entries.map(() => []);
    shownResults = false;
    finishedAt = -1;
    handSheet = false;
    setHand(false);
    helm = 0;
  }

  // --- events -> sound and the status line -----------------------------------
  const toast = q<HTMLElement>('[data-toast]');
  let toastUntil = 0;
  function say(text: string, ms = 3200): void {
    toast.textContent = text;
    toast.dataset.show = '';
    toastUntil = performance.now() + ms;
  }

  function handle(ev: RaceEvent): void {
    const you = race.you.boat;
    const dist = Math.hypot(you.x - COURSE.committee.x, you.y - COURSE.committee.y);
    if (ev.sound === 'short' || ev.sound === 'long') sound.horn(ev.sound === 'long', dist);
    const mine = ev.entry?.you || ev.other?.you;
    switch (ev.kind) {
      case 'signal':
      case 'start':
      case 'ocs':
        if (ev.kind !== 'start' || !ev.entry) statusText = ev.text;
        if (ev.kind === 'ocs' && race.you.ocs)
          say('You were over the line at the start: dip back behind it and start again', 5000);
        if (ev.kind === 'start' && ev.entry?.you) say(ev.entry.wasOcs ? 'Restarted' : 'Clean start');
        break;
      case 'returned':
        if (ev.entry?.you) say('Back behind the line: now cross it to start');
        break;
      case 'rounded':
        if (ev.entry?.you) say(`Rounded the windward mark in ${ord(race.you.place)}`);
        break;
      case 'finish':
        if (ev.entry?.you) {
          finishedAt = performance.now();
          say(`Finished ${ord(race.entries.filter((e) => e.finish !== null).length)}`, 4000);
        }
        break;
      case 'penalty':
        if (mine) say(ev.text, 4500);
        break;
      case 'cleared':
        if (ev.entry?.you) say('Penalty turns done');
        break;
      case 'contact':
        if (mine) sound.knock();
        break;
      case 'capsize':
        if (ev.entry?.you) {
          sound.splash();
          say('Capsized! She comes back up in a few seconds. Ease the sheet in the puffs', 5000);
        }
        break;
      default:
        break;
    }
  }
  let statusText = 'Waiting for the warning signal';

  // --- instruments -------------------------------------------------------------
  const el = {
    clock: q<HTMLElement>('[data-clock]'),
    status: q<HTMLElement>('[data-status]'),
    speed: q<HTMLElement>('[data-speed]'),
    heading: q<HTMLElement>('[data-heading]'),
    shift: q<HTMLElement>('[data-shift]'),
    heel: q<HTMLElement>('[data-heel]'),
    needle: q<SVGElement>('[data-heel-needle]'),
    sheetFill: q<HTMLElement>('[data-sheet-fill]'),
    sheetIdeal: q<HTMLElement>('[data-sheet-ideal]'),
    trim: q<HTMLElement>('[data-trim]'),
    leg: q<HTMLElement>('[data-leg]'),
    place: q<HTMLElement>('[data-place]'),
    wind: q<HTMLElement>('[data-wind]'),
    skip: q<HTMLButtonElement>('[data-skip]'),
    flags: {
      cls: q<HTMLElement>('[data-flag="cls"]'),
      p: q<HTMLElement>('[data-flag="p"]'),
      x: q<HTMLElement>('[data-flag="x"]'),
    },
  };
  let hudClock = 0;
  function hud(): void {
    const e = race.you;
    const b = e.boat;
    const w = race.wind.at(b.x, b.y, race.t);
    el.flags.cls.hidden = !race.flags.cls;
    el.flags.p.hidden = !race.flags.p;
    el.flags.x.hidden = !race.flags.x;
    el.clock.textContent =
      race.phase === 'attract'
        ? ''
        : e.finish !== null
          ? fmtTime(e.finish)
          : clock(race.t < 0 ? Math.floor(race.t) : race.t);
    // The last signal stays up through the pre-start; once racing, only a recall.
    if (race.phase === 'racing' && race.t > 25) statusText = race.flags.x ? 'Individual recall: X flag' : '';
    el.status.textContent = statusText;
    el.skip.hidden = !(race.phase === 'sequence' && race.t < -65);
    el.speed.textContent = (b.speed / KNOT).toFixed(1);
    const hdg = ((((b.heading - race.wind.mean) * DEG) % 360) + 360) % 360;
    el.heading.textContent = String(Math.round(hdg)).padStart(3, '0');
    const beat = Math.abs(wrap(w.dir - b.heading)) < 1.2;
    if (beat && !b.capsized) {
      const shift = Math.round(wrap(w.dir - race.wind.mean) * DEG * b.tack);
      el.shift.textContent = shift >= 2 ? `Lift ${shift}°` : shift <= -2 ? `Header ${-shift}°` : 'Mean wind';
      el.shift.dataset.kind = shift >= 2 ? 'lift' : shift <= -2 ? 'header' : '';
    } else {
      el.shift.textContent = '';
    }
    const heel = b.heel * DEG;
    el.heel.textContent = `${Math.round(Math.abs(heel))}°`;
    el.needle.setAttribute('transform', `rotate(${Math.max(-70, Math.min(70, heel)).toFixed(1)} 40 40)`);
    el.heel.dataset.over = String(Math.abs(heel) > 28);
    el.sheetFill.style.height = `${(b.sheet * 100).toFixed(1)}%`;
    el.sheetIdeal.style.bottom = `${(autoSheet(b, 0.37, 9) * 100).toFixed(1)}%`;
    const trim = b.capsized
      ? 'Capsized'
      : { luffing: 'Luffing: sheet in', drawing: 'Drawing', stalled: 'Stalled: ease out', running: 'Running' }[b.trim];
    el.trim.textContent = trim;
    el.trim.dataset.kind = b.trim;
    el.wind.textContent = `${Math.round(w.speed / KNOT)} kn`;
    tillerKnob.style.transform = `translateX(${(helm * tiller.clientWidth * 0.38).toFixed(1)}px)`;
    sheetKnob.style.transform = `translateY(${((0.5 - (handSheet ? sheetTarget : b.sheet)) * (sheetPad.clientHeight - 40)).toFixed(1)}px)`;
    el.place.textContent = race.phase === 'racing' || e.leg > 0 ? `${ord(e.place)} of ${race.entries.length}` : '';
    el.leg.textContent = legText(e);
  }

  function legText(e: Entry): string {
    const b = e.boat;
    const { mark } = COURSE;
    if (race.phase === 'attract') return '';
    if (e.leg === 0) {
      if (race.t < 0) {
        const d = Math.max(0, -b.y);
        return b.y > 0
          ? `Over the line: get back below it before the gun`
          : `Start in ${clock(-Math.ceil(-race.t)).replace('−', '')} · line ${Math.round(d)} m ahead`;
      }
      if (e.ocs) return 'Over early: dip back behind the line, then start';
      return 'Cross the line to start';
    }
    if (e.owed > 0)
      return `Penalty: turn ${e.owed === 720 ? 'two full circles' : 'one full circle'} (${Math.round(Math.abs(e.turned) * DEG)}° of ${e.owed}°)`;
    if (e.leg === 1)
      return `Beat to the windward mark · ${Math.round(Math.hypot(b.x - mark.x, b.y - mark.y))} m · leave it to port`;
    if (e.leg === 2) return `Run to the finish · ${Math.round(Math.max(0, b.y))} m`;
    return `Finished ${ord(race.entries.filter((o) => o.finish !== null && o.finish <= (e.finish ?? 0)).length)} in ${fmtTime(e.finish ?? 0)}`;
  }

  // --- the race chart -----------------------------------------------------------
  function drawChart(): void {
    const c = chartCtx;
    const cssW = chart.clientWidth;
    if (!cssW) return;
    const want = Math.round(cssW * Math.min(2, window.devicePixelRatio || 1));
    if (chart.width !== want) {
      chart.width = want;
      chart.height = Math.round(chart.clientHeight * Math.min(2, window.devicePixelRatio || 1));
    }
    const W = chart.width;
    const H = chart.height;
    if (!W || !H) return;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, W, H);
    const x0 = -120;
    const x1 = 120;
    const y0 = -50;
    const y1 = 245;
    const k = Math.min(W / (x1 - x0), H / (y1 - y0));
    const ox = W / 2;
    const oy = H - (0 - y0) * k - (H - (y1 - y0) * k) / 2;
    const P = (x: number, y: number): [number, number] => [ox + x * k, oy - y * k];
    for (const p of race.wind.puffs) {
      const [px, py] = P(p.x, p.y);
      const g = c.createRadialGradient(px, py, 0, px, py, p.r * k * 1.1);
      const a = Math.min(0.7, Math.abs(p.s) * 1.5) * Math.min(1, p.age / 12);
      const rgb = p.s > 0 ? '0,8,16' : '120,170,195';
      g.addColorStop(0, `rgba(${rgb},${(p.s > 0 ? a : a * 0.5).toFixed(3)})`);
      g.addColorStop(0.7, `rgba(${rgb},${(p.s > 0 ? a * 0.6 : a * 0.3).toFixed(3)})`);
      g.addColorStop(1, `rgba(${rgb},0)`);
      c.fillStyle = g;
      c.fillRect(px - p.r * k * 1.2, py - p.r * k * 1.2, p.r * k * 2.4, p.r * k * 2.4);
    }
    const dpr = W / chart.clientWidth;
    c.strokeStyle = 'rgba(255,255,255,0.6)';
    c.lineWidth = dpr;
    c.setLineDash([3 * dpr, 3 * dpr]);
    c.beginPath();
    c.moveTo(...P(COURSE.pin.x, 0));
    c.lineTo(...P(COURSE.committee.x, 0));
    c.stroke();
    c.setLineDash([]);
    c.fillStyle = '#ff6a1f';
    for (const m of [COURSE.mark, COURSE.pin, COURSE.committee]) {
      const [mx, my] = P(m.x, m.y);
      c.beginPath();
      c.arc(mx, my, 2.6 * dpr, 0, Math.PI * 2);
      c.fill();
    }
    for (const e of race.entries) {
      const [bx, by] = P(e.boat.x, e.boat.y);
      c.save();
      c.translate(bx, by);
      c.rotate(e.boat.heading);
      c.fillStyle = e.you ? '#ffffff' : e.hull;
      c.strokeStyle = 'rgba(0,0,0,0.5)';
      c.lineWidth = 0.6 * dpr;
      const s = (e.you ? 5 : 3.8) * dpr;
      c.beginPath();
      c.moveTo(0, -s * 1.4);
      c.lineTo(s * 0.8, s);
      c.lineTo(-s * 0.8, s);
      c.closePath();
      c.fill();
      c.stroke();
      c.restore();
    }
    // Wind arrow, showing the current shift.
    const d = race.wind.dirAt(race.t);
    c.save();
    c.translate(W - 16 * dpr, 16 * dpr);
    c.rotate(d + Math.PI);
    c.strokeStyle = 'rgba(255,255,255,0.9)';
    c.fillStyle = 'rgba(255,255,255,0.9)';
    c.lineWidth = 1.5 * dpr;
    c.beginPath();
    c.moveTo(0, 9 * dpr);
    c.lineTo(0, -6 * dpr);
    c.stroke();
    c.beginPath();
    c.moveTo(0, -10 * dpr);
    c.lineTo(4 * dpr, -4 * dpr);
    c.lineTo(-4 * dpr, -4 * dpr);
    c.closePath();
    c.fill();
    c.restore();
  }

  // --- results --------------------------------------------------------------------
  const rows = q<HTMLElement>('[data-rows]');
  const track = q<HTMLCanvasElement>('[data-track]');
  function showResults(): void {
    const order = [...race.entries].sort((a, b) => {
      const fa = a.finish ?? Infinity;
      const fb = b.finish ?? Infinity;
      if (fa !== fb) return fa - fb;
      return b.progress - a.progress;
    });
    rows.replaceChildren(
      ...order.map((e, i) => {
        const tr = document.createElement('tr');
        if (e.you) tr.dataset.you = '';
        const notes: string[] = [];
        if (e.wasOcs) notes.push('Over early, restarted');
        if (e.penalties) notes.push(`${e.penalties} penalt${e.penalties > 1 ? 'ies' : 'y'}`);
        if (e.capsizes) notes.push(`${e.capsizes} capsize${e.capsizes > 1 ? 's' : ''}`);
        const cells = [
          e.finish !== null ? String(i + 1) : '–',
          e.you ? 'You' : e.sail,
          e.finish !== null ? fmtTime(e.finish) : 'Racing',
          notes.join(', '),
        ];
        for (const text of cells) {
          const td = document.createElement('td');
          td.textContent = text;
          tr.append(td);
        }
        return tr;
      }),
    );
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = (track.width = Math.round(track.clientWidth * dpr));
    const H = (track.height = Math.round(track.clientHeight * dpr));
    const c = track.getContext('2d')!;
    c.fillStyle = '#0d3a52';
    c.fillRect(0, 0, W, H);
    // On a wide canvas lay the course on its side, wind from the left.
    const wide = W > H * 1.2;
    const len = 320;
    const span = 210;
    const k = wide ? Math.min(W / len, H / span) : Math.min(W / span, H / len);
    const P = (x: number, y: number): [number, number] =>
      wide
        ? [W - (y + 75) * k - (W - len * k) / 2, H / 2 + x * k]
        : [W / 2 + x * k, H - (y + 75) * k - (H - len * k) / 2];
    c.strokeStyle = 'rgba(255,255,255,0.5)';
    c.setLineDash([3 * dpr, 3 * dpr]);
    c.beginPath();
    c.moveTo(...P(COURSE.pin.x, 0));
    c.lineTo(...P(COURSE.committee.x, 0));
    c.stroke();
    c.setLineDash([]);
    for (const e of [...race.entries].reverse()) {
      c.strokeStyle = e.you ? '#ffffff' : e.hull;
      c.globalAlpha = e.you ? 1 : 0.7;
      c.lineWidth = (e.you ? 2 : 1.2) * dpr;
      c.beginPath();
      e.track.forEach((p, i) => (i ? c.lineTo(...P(p.x, p.y)) : c.moveTo(...P(p.x, p.y))));
      c.stroke();
    }
    c.globalAlpha = 1;
    c.fillStyle = '#ff6a1f';
    const [mx, my] = P(COURSE.mark.x, COURSE.mark.y);
    c.beginPath();
    c.arc(mx, my, 3.5 * dpr, 0, Math.PI * 2);
    c.fill();
    // Labels: the mark, the line, and which way the wind blew.
    c.font = `600 ${11 * dpr}px ${font}`;
    c.fillStyle = 'rgba(255,255,255,0.75)';
    c.textAlign = 'center';
    const [lx, ly] = P(0, 0);
    c.fillText('MARK', mx, my + (wide ? 18 : -10) * dpr);
    c.fillText('START · FINISH', lx, wide ? ly - COURSE.committee.x * k - 8 * dpr : ly + 18 * dpr);
    c.textAlign = 'left';
    c.fillText(wide ? 'WIND →' : 'WIND ↓', 10 * dpr, 18 * dpr);
  }

  // --- loop -------------------------------------------------------------------------
  let last = performance.now();
  let lastResults = 0;
  function frame(now: number): void {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    simT += dt;
    let acc = dt;
    while (acc > 1e-6) {
      const h = Math.min(STEP, acc);
      acc -= h;
      tick(h);
    }
    render(now);
    requestAnimationFrame(frame);
  }

  function tick(h: number): void {
    const ctl = controls(h);
    const you = race.you.boat;
    race.step(h, race.phase === 'attract' ? null : ctl);
    if (you.tacked) sound.boom(0.15);
    if (you.gybeKick > 0) sound.boom(0.4 + you.gybeKick);
    for (const ev of race.events) handle(ev);
    race.events.length = 0;
    wakeClock += h;
    if (wakeClock >= 1 / 15) {
      wakeClock = 0;
      race.entries.forEach((e, i) => {
        const b = e.boat;
        const sx = Math.sin(b.heading);
        const sy = Math.cos(b.heading);
        const arr = wakes[i];
        arr.push({
          x: b.x - sx * 2.1,
          y: b.y - sy * 2.1,
          bx: b.x + sx * 1.9,
          by: b.y + sy * 1.9,
          h: b.heading,
          u: b.capsized ? 0 : b.speed,
          t: simT,
        });
        while (arr.length && simT - arr[0].t > 14) arr.shift();
      });
    }
  }

  function render(now: number): void {
    const you = race.you.boat;
    const s = baseScale() * zoom;
    // Follow your boat, looking a little ahead of it.
    let tx = you.x + you.vx * 2.2;
    let ty = you.y + you.vy * 2.2 + 6;
    if (race.phase === 'attract') {
      tx = Math.sin(simT * 0.05) * 25;
      ty = -28 + Math.cos(simT * 0.04) * 8;
    }
    const k = Math.min(1, (1 / 60) * 2.2);
    cam.x += (tx - cam.x) * k;
    cam.y += (ty - cam.y) * k;
    const v: View = view;
    v.cx = cam.x;
    v.cy = cam.y;
    v.scale = s;
    if (water.ok) {
      const w = race.wind;
      water.draw({ cx: v.cx, cy: v.cy, scale: s }, simT, w.dirAt(race.t), w.cond.speed, w.cond.gust, w.puffs, SUN);
    }
    deck.draw(race, wakes, simT);
    // The sail's flogging is only heard while you are racing, not behind the menus.
    sound.flog(race.phase === 'attract' || race.you.finish !== null || shownResults ? 0 : you.flog, you.aws);
    if (now - hudClock > 90) {
      hudClock = now;
      hud();
      drawChart();
    }
    if (toastUntil && now > toastUntil) {
      delete toast.dataset.show;
      toastUntil = 0;
    }
    if (race.you.finish !== null && finishedAt > 0 && now - finishedAt > 3500 && !shownResults) {
      shownResults = true;
      results.hidden = false;
      setPhase('results');
      delete toast.dataset.show;
      showResults();
      lastResults = now;
    }
    if (shownResults && now - lastResults > 1000) {
      lastResults = now;
      showResults();
    }
  }

  document.addEventListener('visibilitychange', () => (document.hidden ? sound.suspend() : sound.resume()));

  if (debug) {
    (window as unknown as Record<string, unknown>).windward = {
      get race() {
        return race;
      },
      view,
      cam,
      wakes: () => wakes,
      setZoom,
      setHand,
      /** Take the sheet by hand and set it (0 all out, 1 block to block). */
      sheet(v: number) {
        setHand(true);
        sheetTarget = v;
      },
      /** Run the simulation forward n seconds without rendering. */
      advance(sec: number, ctl?: Controls) {
        const n = Math.round(sec / STEP);
        for (let i = 0; i < n; i++) {
          simT += STEP;
          race.step(STEP, ctl ?? (race.phase === 'attract' ? null : controls(STEP)));
          race.events.forEach(handle);
          race.events.length = 0;
          if (i % 4 === 0) {
            race.entries.forEach((e, j) => {
              const b = e.boat;
              const sx = Math.sin(b.heading);
              const sy = Math.cos(b.heading);
              const arr = wakes[j];
              arr.push({
                x: b.x - sx * 2.1,
                y: b.y - sy * 2.1,
                bx: b.x + sx * 1.9,
                by: b.y + sy * 1.9,
                h: b.heading,
                u: b.capsized ? 0 : b.speed,
                t: simT,
              });
              while (arr.length && simT - arr[0].t > 14) arr.shift();
            });
          }
        }
        cam.x = race.you.boat.x + race.you.boat.vx * 2.2;
        cam.y = race.you.boat.y + race.you.boat.vy * 2.2 + 6;
      },
      go() {
        q<HTMLButtonElement>('[data-go]').click();
      },
      pilotYou() {
        // Let the visitor's boat sail itself (for render checks).
        const e = race.you;
        const step = race.step.bind(race);
        race.step = (h: number) => step(h, null);
        return e;
      },
      hud,
      showResults: () => {
        shownResults = true;
        results.hidden = false;
        setPhase('results');
        showResults();
      },
    };
  }

  requestAnimationFrame((t) => {
    last = t;
    frame(t);
  });
}

const root = document.querySelector<HTMLElement>('[data-ww]');
if (root) start(root);
