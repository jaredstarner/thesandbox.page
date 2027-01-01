// Second contact: wiring for the sky, the globe, and the timeline.

import {
  contacts,
  covered,
  frame,
  local,
  sitePlane,
  utOf,
  SUN_RADIUS,
  T_MAX,
  T_MIN,
  type Contacts,
  type Local,
  type Site,
} from './_eclipse';
import { makeLimb, sunlight } from './_limb';
import { lights } from './_sky';
import { SkyRenderer, type Star, type V3 } from './_render';
import { Globe, type LandRings } from './_globe';
import { Timeline } from './_timeline';
import { PLACES } from './_places';

const RAD = Math.PI / 180;
/** Position angle of the Sun's rotation axis in early August. */
const SUN_AXIS = 11.4 * RAD;
/** Point-source scale: a magnitude-zero star's flux in sky-radiance steradians. */
const STAR_K = 1.9e-7;

interface Where extends Site {
  id: string;
  name: string;
  /** Hours ahead of UT, or null to show local solar time. */
  utc: number | null;
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const norm = (v: V3): V3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const dirOf = (az: number, alt: number): V3 => [
  Math.sin(az) * Math.cos(alt),
  Math.cos(az) * Math.cos(alt),
  Math.sin(alt),
];

const pad2 = (n: number) => String(n).padStart(2, '0');

function clockText(ut: number, where: Where) {
  const off = where.utc ?? where.lon / 15;
  const d = new Date(ut + off * 3_600_000);
  return `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}`;
}

function shortClock(ut: number, where: Where) {
  const off = where.utc ?? where.lon / 15;
  const d = new Date(ut + off * 3_600_000 + 30_000);
  return `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
}

function zoneText(where: Where) {
  if (where.utc === null) return 'solar time';
  const h = Math.trunc(where.utc);
  const m = Math.round(Math.abs(where.utc - h) * 60);
  return `UTC${where.utc >= 0 ? '+' : '−'}${Math.abs(h)}${m ? ':' + pad2(m) : ''}`;
}

function span(s: number) {
  const neg = s < 0;
  s = Math.abs(Math.round(s));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const body = h ? `${h}:${pad2(m)}:${pad2(sec)}` : `${m}:${pad2(sec)}`;
  return (neg ? '−' : '') + body;
}

function durationText(s: number) {
  const m = Math.floor(s / 60);
  const sec = Math.round(s % 60);
  return m ? `${m} min ${sec} s` : `${sec} s`;
}

function coordText(lat: number, lon: number) {
  return `${Math.abs(lat).toFixed(2)}° ${lat >= 0 ? 'N' : 'S'} · ${Math.abs(lon).toFixed(2)}° ${lon >= 0 ? 'E' : 'W'}`;
}

export function start(root: HTMLElement) {
  const q = <T extends Element>(s: string) => root.querySelector<T>(s)!;
  const skyCanvas = q<HTMLCanvasElement>('[data-sky]');
  const globeCanvas = q<HTMLCanvasElement>('[data-globe]');
  const limb = makeLimb();
  let sky: SkyRenderer;
  let globe: Globe;
  try {
    sky = new SkyRenderer(skyCanvas, limb);
    globe = new Globe(globeCanvas);
  } catch (err) {
    console.error(err);
    q<HTMLElement>('[data-nogl]').hidden = false;
    return;
  }

  const ui = {
    coords: q<HTMLElement>('[data-site-coords]'),
    verdict: q<HTMLElement>('[data-verdict]'),
    phase: q<HTMLElement>('[data-phase]'),
    big: q<HTMLElement>('[data-big]'),
    bigCap: q<HTMLElement>('[data-big-cap]'),
    local: q<HTMLElement>('[data-local]'),
    zone: q<HTMLElement>('[data-zone]'),
    globeTime: q<HTMLElement>('[data-globe-time]'),
    pin: q<HTMLElement>('[data-pin]'),
    globeWrap: q<HTMLElement>('[data-globe-wrap]'),
    place: q<HTMLSelectElement>('[data-place]'),
    custom: q<HTMLOptionElement>('[data-custom]'),
    trace: q<HTMLCanvasElement>('[data-trace]'),
    scrub: q<HTMLInputElement>('[data-scrub]'),
    marks: q<HTMLOListElement>('[data-marks]'),
    play: q<HTMLButtonElement>('[data-play]'),
    speeds: [...root.querySelectorAll<HTMLButtonElement>('[data-speed]')],
    views: [...root.querySelectorAll<HTMLButtonElement>('[data-view]')],
    glasses: q<HTMLButtonElement>('[data-glasses]'),
    names: q<HTMLButtonElement>('[data-names]'),
    labels: q<HTMLElement>('[data-labels]'),
    skyWrap: q<HTMLElement>('[data-sky-wrap]'),
  };

  let where: Where = { ...PLACES.find((p) => p.id === 'luxor')! };
  let c: Contacts = contacts(where);
  let line = new Timeline(where, c, [T_MIN, T_MAX]);
  let t = 0;
  let playing = true;
  let speed = 1;
  let view: 'sky' | 'sun' = 'sky';
  let glasses = false;
  let glassAmt = 0;
  let names = false;
  let exposure = 1;
  let slowed = false;

  // Camera: an automatic framing, the visitor's offsets on top, and a residual that eases away after a switch.
  const off = { yaw: 0, pitch: 0, zoom: 1 };
  const res = { yaw: 0, pitch: 0, half: 0 };
  let camNow = { yaw: 0, pitch: 0.6, half: 0.9 };

  function startTime() {
    if (c.c2 !== null) return c.c2 - 40 / 3600;
    if (c.c1 !== null) return c.max - 90 / 3600;
    return c.max;
  }

  function setWhere(next: Where, keepTime = false) {
    where = next;
    c = contacts(where);
    line = new Timeline(where, c, [T_MIN, T_MAX]);
    if (!keepTime) t = startTime();
    t = clamp(t, line.a, line.b);
    slowed = false;
    ui.coords.textContent = coordText(where.lat, where.lon);
    if (PLACES.some((p) => p.id === where.id)) ui.place.value = where.id;
    const alt = Math.round(c.alt / RAD);
    if (c.c2 !== null && c.up.c2) {
      ui.verdict.textContent = `In the path of totality: ${durationText(c.duration)} of it, with the Sun ${alt}° up`;
    } else if (c.c1 !== null && c.up.max) {
      ui.verdict.textContent = `Outside the path: at most ${(c.obsc * 100).toFixed(c.obsc > 0.99 ? 1 : 0)}% of the Sun covered`;
    } else if (c.c1 !== null) {
      ui.verdict.textContent = 'The Sun is below the horizon for most of it here';
    } else {
      ui.verdict.textContent = 'The Moon’s shadow misses this place: no eclipse';
    }
    ui.zone.textContent = zoneText(where);
    drawMarks();
    offReset();
  }

  function drawMarks() {
    ui.marks.replaceChildren();
    const add = (x: number, html: string) => {
      const li = document.createElement('li');
      li.style.left = `${(x * 100).toFixed(2)}%`;
      if (x < 0.07) li.className = 'start';
      else if (x > 0.93) li.className = 'end';
      li.innerHTML = html;
      ui.marks.append(li);
    };
    const tm = (h: number) => shortClock(utOf(h), where);
    if (c.c1 !== null) add(line.x(c.c1), `<b>C1</b>${tm(c.c1)}`);
    if (c.c2 !== null && c.c3 !== null) add(line.x((c.c2 + c.c3) / 2), `<b>Totality</b>${tm(c.c2)}–${tm(c.c3)}`);
    else if (c.c1 !== null) add(line.x(c.max), `<b>Max</b>${tm(c.max)}`);
    if (c.c4 !== null) add(line.x(c.c4), `<b>C4</b>${tm(c.c4)}`);
  }

  // Clear the visitor's offsets and ease from wherever the camera is to the new framing.
  let framed = false;
  function offReset() {
    L = local(t, where);
    const a = autoTarget();
    off.yaw = 0;
    off.pitch = 0;
    off.zoom = 1;
    if (!framed) {
      camNow = { ...a };
      framed = true;
    }
    res.yaw = wrap(camNow.yaw - a.yaw);
    res.pitch = camNow.pitch - a.pitch;
    res.half = camNow.half - a.half;
  }

  let L: Local = local(t, where);

  function autoTarget() {
    const aspect = skyCanvas.clientWidth / Math.max(1, skyCanvas.clientHeight);
    if (view === 'sun') {
      const half = (aspect < 1 ? 2.6 : 1.7) * RAD;
      return { yaw: L.az, pitch: L.alt, half };
    }
    // Frame the Sun with the horizon a little above the timeline. Fractions are of
    // the half-height: how far below centre the horizon sits, how far above the Sun may.
    const a = Math.max(L.alt, 2 * RAD);
    const portrait = aspect < 0.8;
    const horizonAt = portrait ? 0.3 : 0.6;
    const sunMax = portrait ? 0.52 : 0.76;
    let half = (portrait ? 34 : 30) * RAD;
    let pitch = 0;
    for (; half < (portrait ? 86 : 78) * RAD; half += RAD) {
      pitch = 2 * Math.atan(horizonAt * Math.tan(half / 2));
      const sunY = Math.tan((a - pitch) / 2) / Math.tan(half / 2);
      if (sunY < sunMax) break;
    }
    return { yaw: L.az, pitch, half };
  }

  // Labels for the brighter stars and the planets.
  const labelEls = new Map<string, HTMLSpanElement>();

  // Sizing.
  let scale = Math.min(1.5, window.devicePixelRatio || 1);
  function size() {
    const w = Math.max(1, Math.round(skyCanvas.clientWidth * scale));
    const h = Math.max(1, Math.round(skyCanvas.clientHeight * scale));
    if (skyCanvas.width !== w || skyCanvas.height !== h) {
      skyCanvas.width = w;
      skyCanvas.height = h;
    }
    const gs = globeCanvas.clientWidth;
    const gd = Math.round(gs * Math.min(2, window.devicePixelRatio || 1));
    if (globeCanvas.width !== gd) {
      globeCanvas.width = gd;
      globeCanvas.height = gd;
    }
  }
  new ResizeObserver(size).observe(skyCanvas);
  size();

  // The air around the observer, averaged: it lights the sky overhead in totality.
  function ambientAround(fr: ReturnType<typeof frame>) {
    let sum = 0;
    let wsum = 0;
    const l1 = fr.l1 - fr.zeta * fr.tanF1;
    const l2 = fr.l2 - fr.zeta * fr.tanF2;
    const k = (l1 - l2) / (l1 + l2);
    for (let r = 20; r <= 260; r += 30) {
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const ge = r * Math.sin(a);
        const gn = r * Math.cos(a);
        const px = fr.xi + fr.je[0] * ge + fr.jn[0] * gn;
        const py = fr.eta + fr.je[1] * ge + fr.jn[1] * gn;
        const m = Math.hypot(px - fr.x, py - fr.y);
        const s = (2 * m) / (l1 + l2);
        const F = Math.pow(Math.max(0, 1 - covered(s, k)), 1.12);
        sum += F * r;
        wsum += r;
      }
    }
    return sum / wsum;
  }

  let last = performance.now();
  let lastUi = 0;
  let frameTimes: number[] = [];

  function tick(now: number) {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    // Arm the drop to real time again whenever the playhead is back before second contact.
    if (c.c2 !== null && t < c.c2 - 25 / 3600) slowed = false;
    if (playing) {
      const before = t;
      t += (dt * speed) / 3600;
      // Drop to real time for second contact, so it is never missed at speed.
      if (c.c2 !== null && speed >= 60 && !slowed && before < c.c2 - 20 / 3600 && t >= c.c2 - 20 / 3600) {
        t = c.c2 - 20 / 3600;
        setSpeed(1);
        slowed = true;
      }
      if (t >= line.b) {
        t = line.b;
        setPlaying(false);
      }
    }
    render(now, dt);
    if (now - lastUi > 100) {
      lastUi = now;
      updateUi();
    }
    // Keep the frame rate: shed resolution when frames run long.
    frameTimes.push(dt);
    if (frameTimes.length >= 40) {
      const avg = frameTimes.reduce((a, b) => a + b, 0) / frameTimes.length;
      frameTimes = [];
      if (avg > 0.034 && scale > 0.5) {
        scale = Math.max(0.5, scale * 0.8);
        size();
      }
    }
    requestAnimationFrame(tick);
  }

  function render(now: number, dt: number) {
    L = local(t, where);
    const ut = utOf(t);
    const light = sunlight(L.sep, L.pa, L.k, limb);
    const sun = dirOf(L.az, L.alt);
    const zu = norm(cross(cross(sun, [0, 0, 1]), sun));
    const rt = cross(sun, zu);
    const at = (pa: number, dist: number): V3 => {
      const v = pa - L.q;
      const o = dist * SUN_RADIUS;
      return norm([
        sun[0] + o * (-Math.sin(v) * rt[0] + Math.cos(v) * zu[0]),
        sun[1] + o * (-Math.sin(v) * rt[1] + Math.cos(v) * zu[1]),
        sun[2] + o * (-Math.sin(v) * rt[2] + Math.cos(v) * zu[2]),
      ]);
    };
    const moon = at(L.pa, L.sep);
    const beads = light.beads.map((b) => ({ dir: at(Math.atan2(b.e, b.n), Math.hypot(b.e, b.n)), flux: b.flux }));
    const fr = frame(t, where);
    const ambient = ambientAround(fr);
    // How bright the sky is, and where the eye settles.
    const sinAlt = Math.max(0.08, Math.sin(L.alt));
    const lsky = Math.max(2e-5, light.flux * (0.35 + 0.65 * sinAlt) + 0.045 * ambient);
    const target = clamp(0.85 / Math.pow(lsky, 0.58), 0.5, 400);
    exposure = Math.exp(Math.log(exposure) + (Math.log(target) - Math.log(exposure)) * (1 - Math.exp(-dt * 2.4)));
    glassAmt += ((glasses ? 1 : 0) - glassAmt) * (1 - Math.exp(-dt * 8));
    if (Math.abs(glassAmt - (glasses ? 1 : 0)) < 0.002) glassAmt = glasses ? 1 : 0;

    const stars: Star[] = [];
    const objects = lights(ut, where.lat, where.lon);
    for (const o of objects) {
      if (o.dir[2] < -0.05) continue;
      stars.push({ dir: o.dir, flux: STAR_K * Math.pow(10, -0.4 * o.mag), tint: o.tint });
    }

    // Camera.
    const auto = autoTarget();
    const k = 1 - Math.exp(-dt * 4.5);
    res.yaw *= 1 - k;
    res.pitch *= 1 - k;
    res.half *= 1 - k;
    const half = clamp(auto.half * off.zoom + res.half, 0.5 * RAD, 80 * RAD);
    camNow = {
      yaw: auto.yaw + off.yaw + res.yaw,
      pitch: clamp(auto.pitch + off.pitch + res.pitch, -20 * RAD, 89.5 * RAD),
      half,
    };
    const fwd = dirOf(camNow.yaw, camNow.pitch);
    const right = norm(cross(fwd, [0, 0, 1]));
    const up = cross(right, fwd);
    const tanHalf = Math.tan(camNow.half / 2);

    sky.draw({
      fwd,
      right,
      up,
      tanHalf,
      sun,
      moon,
      sunR: SUN_RADIUS,
      moonR: SUN_RADIUS * L.k,
      q: L.q,
      sunAxis: SUN_AXIS,
      beads,
      stars,
      obs: [fr.xi, fr.eta],
      je: fr.je,
      jn: fr.jn,
      axis: [fr.x, fr.y],
      l: [fr.l1, fr.l2],
      tanF: [fr.tanF1, fr.tanF2],
      zeta: fr.zeta,
      ambient,
      exposure,
      glasses: glassAmt,
      time: now / 1000,
      flux: light.flux,
    });
    globe.draw(t);
    line.draw(ui.trace, t);

    // Pin the site on the globe.
    const sp = sitePlane(t, where);
    const gs = ui.globeWrap.clientWidth;
    if (sp.zeta > 0) {
      const pos = globe.place(sp.xi, sp.eta, gs);
      ui.pin.style.transform = `translate(${pos.x}px, ${pos.y}px)`;
      ui.pin.hidden = false;
    } else ui.pin.hidden = true;

    // Names.
    if (names) {
      const W = skyCanvas.clientWidth;
      const H = skyCanvas.clientHeight;
      const seen = new Set<string>();
      for (const o of objects) {
        if (!o.planet && o.mag > 1.6) continue;
        const d = o.dir;
        const x = dot(d, right);
        const y = dot(d, up);
        const z = dot(d, fwd);
        if (z < -0.5 || d[2] < 0.01) continue;
        const sx = W / 2 + (x / (1 + z) / tanHalf) * (H / 2);
        const sy = H / 2 - (y / (1 + z) / tanHalf) * (H / 2);
        if (sx < -40 || sx > W + 40 || sy < -20 || sy > H + 20) continue;
        let el = labelEls.get(o.name);
        if (!el) {
          el = document.createElement('span');
          el.textContent = o.name;
          if (o.planet) el.className = 'planet';
          ui.labels.append(el);
          labelEls.set(o.name, el);
        }
        el.style.left = `${sx}px`;
        el.style.top = `${sy}px`;
        el.hidden = false;
        seen.add(o.name);
      }
      for (const [n, el] of labelEls) if (!seen.has(n)) el.hidden = true;
    }
  }

  function updateUi() {
    const ut = utOf(t);
    ui.local.textContent = clockText(ut, where);
    const d = new Date(ut);
    ui.globeTime.textContent = `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())} UT`;
    ui.scrub.value = String(Math.round(line.x(t) * 1000));
    const s = (h: number) => (h - t) * 3600;
    let phase = '';
    let big: string;
    let cap: string;
    if (L.alt < -0.0145 && (c.c1 === null || t < (c.c1 ?? 0) || t > (c.c4 ?? 0))) {
      phase = 'The Sun is below the horizon';
    }
    if (c.c1 === null) {
      phase = phase || 'No eclipse here';
      big = '–';
      cap = 'the shadow passes by';
    } else if (t < c.c1) {
      phase = phase || 'Before the eclipse';
      big = span(-s(c.c1));
      cap = 'to first contact';
    } else if (c.c2 !== null && c.c3 !== null && t >= c.c2 && t < c.c3) {
      phase = 'Totality';
      big = span(s(c.c3));
      cap = 'of totality left';
    } else if (c.c4 !== null && t >= c.c4) {
      phase = phase || 'After the eclipse';
      big = '+' + span(-s(c.c4));
      cap = 'since fourth contact';
    } else {
      // Round down, so a sliver of Sun never reads as 100%.
      const dp = L.obsc > 0.995 ? 2 : L.obsc > 0.9 ? 1 : 0;
      const pct = Math.floor(L.obsc * 100 * 10 ** dp) / 10 ** dp;
      phase = `Partial eclipse · ${pct.toFixed(dp)}% covered`;
      if (c.c2 !== null && t < c.c2) {
        big = span(-s(c.c2));
        cap = 'to totality';
      } else if (c.c3 !== null && t >= c.c3) {
        big = '+' + span(-s(c.c3));
        cap = 'since totality';
      } else if (t < c.max) {
        big = span(-s(c.max));
        cap = 'to the deepest point';
      } else {
        big = '+' + span(-s(c.max));
        cap = 'since the deepest point';
      }
    }
    if (ui.phase.textContent !== phase) ui.phase.textContent = phase;
    ui.big.textContent = big;
    ui.bigCap.textContent = cap;
  }

  // Controls.
  function setPlaying(p: boolean) {
    playing = p;
    ui.play.setAttribute('aria-pressed', String(p));
    ui.play.setAttribute('aria-label', p ? 'Pause' : 'Play');
  }
  function setSpeed(v: number) {
    speed = v;
    for (const b of ui.speeds) b.setAttribute('aria-checked', String(Number(b.dataset.speed) === v));
  }
  ui.play.addEventListener('click', () => {
    if (!playing && t >= line.b - 1e-6) t = line.a;
    setPlaying(!playing);
  });
  for (const b of ui.speeds)
    b.addEventListener('click', () => {
      setSpeed(Number(b.dataset.speed));
    });
  for (const b of ui.views)
    b.addEventListener('click', () => {
      const prev = { ...camNow };
      view = b.dataset.view === 'sun' ? 'sun' : 'sky';
      for (const v of ui.views) v.setAttribute('aria-checked', String(v === b));
      camNow = prev;
      offReset();
    });
  ui.glasses.addEventListener('click', () => {
    glasses = !glasses;
    ui.glasses.setAttribute('aria-pressed', String(glasses));
  });
  ui.names.addEventListener('click', () => {
    names = !names;
    ui.names.setAttribute('aria-pressed', String(names));
    ui.labels.hidden = !names;
  });
  ui.labels.hidden = true;

  ui.scrub.addEventListener('input', () => {
    t = line.t(Number(ui.scrub.value) / 1000);
  });
  // Finer scrubbing than the range's steps: follow the pointer directly.
  const traceWrap = ui.scrub.parentElement!;
  let scrubbing = false;
  const scrubTo = (e: PointerEvent) => {
    const r = traceWrap.getBoundingClientRect();
    t = line.t((e.clientX - r.left) / r.width);
  };
  ui.scrub.addEventListener('pointerdown', (e) => {
    scrubbing = true;
    try {
      ui.scrub.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic pointers can't be captured */
    }
    scrubTo(e);
  });
  ui.scrub.addEventListener('pointermove', (e) => {
    if (scrubbing) scrubTo(e);
  });
  ui.scrub.addEventListener('pointerup', () => (scrubbing = false));
  ui.scrub.addEventListener('pointercancel', () => (scrubbing = false));

  let lastPlace = 'luxor';
  ui.place.addEventListener('change', () => {
    if (ui.place.value === 'locate') {
      locate();
      return;
    }
    const p = PLACES.find((x) => x.id === ui.place.value);
    if (p) {
      ui.custom.hidden = true;
      lastPlace = p.id;
      setWhere({ ...p });
    }
  });

  globeCanvas.addEventListener('click', (e) => {
    const r = globeCanvas.getBoundingClientRect();
    const g = globe.pick(e.clientX - r.left, e.clientY - r.top, r.width, t);
    if (!g) return;
    ui.custom.hidden = false;
    ui.custom.textContent = 'Where you tapped';
    ui.place.value = 'custom';
    lastPlace = 'custom';
    setWhere({ id: 'custom', name: 'Where you tapped', lat: g.lat, lon: g.lon, h: 0, utc: null });
  });

  function locate() {
    const back = () => {
      ui.place.value = lastPlace;
    };
    if (!navigator.geolocation) {
      back();
      ui.verdict.textContent = 'This browser can’t say where you are; tap the globe instead';
      return;
    }
    ui.verdict.textContent = 'Finding where you are…';
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        ui.custom.hidden = false;
        ui.custom.textContent = 'Where you are';
        ui.place.value = 'custom';
        lastPlace = 'custom';
        // This device's own clock offset on the day is the visitor's.
        const off = -new Date(utOf(0)).getTimezoneOffset() / 60;
        setWhere({
          id: 'here',
          name: 'Where you are',
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
          h: pos.coords.altitude ?? 0,
          utc: off,
        });
      },
      () => {
        back();
        setWhere(where, true);
        ui.verdict.textContent = 'Couldn’t get your location; tap the globe instead';
      },
      { timeout: 15000, maximumAge: 600000 },
    );
  }

  // Look around: drag to turn, wheel or pinch to zoom.
  const pointers = new Map<number, { x: number; y: number }>();
  let pinch = 0;
  ui.skyWrap.addEventListener('pointerdown', (e) => {
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try {
      ui.skyWrap.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic pointers can't be captured */
    }
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = Math.hypot(a.x - b.x, a.y - b.y);
    }
  });
  ui.skyWrap.addEventListener('pointermove', (e) => {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    const H = skyCanvas.clientHeight;
    if (pointers.size === 1) {
      const per = (4 * Math.tan(camNow.half / 2)) / H;
      off.yaw -= (e.clientX - p.x) * per;
      off.pitch += (e.clientY - p.y) * per;
    }
    p.x = e.clientX;
    p.y = e.clientY;
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch > 0) off.zoom = clamp(off.zoom * (pinch / d), 0.02, 2.5);
      pinch = d;
    }
  });
  const lift = (e: PointerEvent) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = 0;
  };
  ui.skyWrap.addEventListener('pointerup', lift);
  ui.skyWrap.addEventListener('pointercancel', lift);
  ui.skyWrap.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      off.zoom = clamp(off.zoom * Math.exp(e.deltaY * 0.0012), 0.02, 2.5);
    },
    { passive: false },
  );
  ui.skyWrap.addEventListener('dblclick', () => {
    const b = ui.views.find((v) => v.dataset.view === (view === 'sky' ? 'sun' : 'sky'));
    b?.click();
  });

  root.addEventListener('keydown', (e) => {
    const tag = (e.target as HTMLElement).tagName;
    if (tag === 'SELECT' || tag === 'INPUT' || tag === 'BUTTON') return;
    if (e.key === ' ') {
      e.preventDefault();
      setPlaying(!playing);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      t = clamp(t + ((e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 60 : 10)) / 3600, line.a, line.b);
    }
  });

  // Test handle for render checks.
  if (new URLSearchParams(location.search).has('debug')) {
    (window as unknown as Record<string, unknown>).contact = {
      seek: (secondsFromC2: number) => {
        t = (c.c2 ?? c.max) + secondsFromC2 / 3600;
      },
      at: (h: number) => (t = h),
      pause: () => setPlaying(false),
      place: (id: string) => {
        const p = PLACES.find((x) => x.id === id);
        if (p) setWhere({ ...p });
      },
      state: () => ({ t, exposure, flux: sunlight(L.sep, L.pa, L.k, limb).flux, scale, contacts: c }),
    };
  }

  // Coastlines for the globe, built alongside the page.
  fetch('/second-contact/land.json')
    .then((r) => (r.ok ? (r.json() as Promise<LandRings>) : null))
    .then((rings) => {
      if (rings) globe.setLand(rings);
    })
    .catch(() => {
      /* the globe still shows the sea, the path, and the shadow */
    });

  setWhere(where);
  requestAnimationFrame(tick);
}
