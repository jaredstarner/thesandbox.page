// Halflight: the setup panel, the precalc, and playback. The song is rendered
// to a buffer before the demo starts; the picture reads the audio clock every
// frame, so seeking, pausing, and looping keep them together.

import { attractCamera, camera, liftAt, project, sunDir } from './_cameras';
import { Renderer, type FrameInput } from './_gl';
import { BEAT, PARTS, SONG_LENGTH, partAt, sync } from './_song';
import { renderSong, type Stem } from './_synth';

type State = 'setup' | 'play' | 'pause' | 'still';

const DETAIL: Record<string, number> = { low: 0.22e6, medium: 0.46e6, high: 0.95e6 };
const EXPOSURE: Record<string, number> = { orb: 1.0, colonnade: 1.0, engine: 1.0, monolith: 0.9 };

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const clock = (t: number) => {
  const s = Math.max(0, Math.floor(t));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

function start(root: HTMLElement) {
  const $ = <T extends Element>(sel: string) => root.querySelector<T>(sel);
  const canvas = $<HTMLCanvasElement>('[data-screen]');
  const run = $<HTMLButtonElement>('[data-run]');
  const fill = $<HTMLElement>('[data-precalc-fill]');
  const label = $<HTMLElement>('[data-precalc-label]');
  const errorBox = $<HTMLElement>('[data-error]');
  const titleCard = $<HTMLElement>('[data-title]');
  const caption = $<HTMLElement>('[data-caption]');
  const credits = [...root.querySelectorAll<HTMLElement>('[data-credit]')];
  const timeline = $<HTMLElement>('[data-timeline]');
  const head = $<HTMLElement>('[data-head]');
  const tip = $<HTMLElement>('[data-tip]');
  const timeEl = $<HTMLElement>('[data-time]');
  const toggleBtn = $<HTMLButtonElement>('[data-toggle]');
  const fullBtn = $<HTMLButtonElement>('[data-full]');
  const stopBtn = $<HTMLButtonElement>('[data-stop]');
  const jumps = [...root.querySelectorAll<HTMLButtonElement>('[data-jump]')];
  if (!canvas || !run || !fill || !label || !errorBox || !titleCard || !caption || !timeline) return;
  if (!head || !tip || !timeEl || !toggleBtn || !fullBtn || !stopBtn) return;

  const fail = (msg: string) => {
    errorBox.textContent = msg;
    errorBox.hidden = false;
    label.textContent = 'stopped';
  };

  // Phones and small screens start on low detail.
  if (matchMedia('(pointer: coarse)').matches || innerWidth < 700) {
    const low = root.querySelector<HTMLInputElement>('input[name="hl-detail"][value="low"]');
    if (low) low.checked = true;
  }

  let renderer: Renderer;
  try {
    renderer = new Renderer(canvas);
  } catch {
    fail('This demo draws with WebGL 2, and this browser is not offering it.');
    return;
  }
  if (typeof OfflineAudioContext !== 'function' || typeof AudioContext !== 'function') {
    fail('This demo plays its music through Web Audio, and this browser does not have it.');
    return;
  }

  let state: State = 'setup';
  let ready = false;
  let shadersReady = false;
  let buffer: AudioBuffer | null = null;
  let actx: AudioContext | null = null;
  let out: GainNode | null = null;
  let source: AudioBufferSourceNode | null = null;
  let startedAt = 0;
  let pausedAt = 0;
  let autoScale = 1;
  let stillT = 0;
  const setState = (s: State) => {
    state = s;
    root.dataset.state = s;
    toggleBtn.setAttribute('aria-label', s === 'pause' ? 'Play' : 'Pause');
  };

  // Precalc: shaders and sound together, a quarter and three quarters of the bar.
  let shaderP = 0;
  let soundP = 0;
  const showProgress = () => {
    const p = shaderP * 0.25 + soundP * 0.75;
    fill.style.setProperty('--p', p.toFixed(3));
    if (!ready)
      label.textContent = `precalc · shaders ${Math.round(shaderP * 100)}% · sound ${Math.round(soundP * 100)}%`;
  };
  const compiled = renderer
    .compile((f) => {
      shaderP = f;
      showProgress();
    })
    .then(() => {
      shadersReady = true;
    });
  const rendered = renderSong({
    onProgress: (f) => {
      soundP = f;
      showProgress();
    },
  }).then((b) => {
    buffer = b;
  });
  const whenReady = Promise.all([compiled, rendered])
    .then(() => {
      ready = true;
      run.disabled = false;
      jumps.forEach((j) => (j.disabled = false));
      label.textContent = 'ready';
      fill.style.setProperty('--p', '1');
    })
    .catch((err: unknown) => {
      const msg = err instanceof Error ? err.message : '';
      if (msg.startsWith('shader')) fail('The graphics card refused one of the scenes. Try another browser.');
      else fail('The music could not be prepared in this browser.');
    });
  jumps.forEach((j) => (j.disabled = true));

  // Sizing --------------------------------------------------------------------
  const detail = () => root.querySelector<HTMLInputElement>('input[name="hl-detail"]:checked')?.value ?? 'medium';
  const resize = () => {
    const dpr = Math.min(devicePixelRatio || 1, 1.5);
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const px = w * dpr * h * dpr;
    const target = DETAIL[detail()] ?? DETAIL.medium;
    const scale = Math.min(1, Math.sqrt(target / Math.max(px, 1))) * autoScale;
    renderer.resize(w, h, dpr, Math.max(0.15, scale));
  };
  resize();
  addEventListener('resize', resize);
  root.querySelectorAll('input[name="hl-detail"]').forEach((el) =>
    el.addEventListener('change', () => {
      autoScale = 1;
      resize();
    }),
  );

  // Audio ---------------------------------------------------------------------
  const ensureAudio = () => {
    if (!actx) {
      actx = new AudioContext({ latencyHint: 'playback' });
      out = actx.createGain();
      out.gain.value = 0.9;
      out.connect(actx.destination);
    }
    if (actx.state === 'suspended') void actx.resume();
    return actx;
  };
  const stopSource = () => {
    if (!source) return;
    try {
      source.stop();
    } catch {
      /* already stopped */
    }
    source.disconnect();
    source = null;
  };
  const songTime = () => {
    if (state === 'still') return stillT;
    if (state !== 'play' || !actx) return pausedAt;
    const latency = actx.outputLatency || 0;
    return Math.max(0, actx.currentTime - startedAt - latency);
  };
  const playFrom = (offset: number) => {
    const ctx = ensureAudio();
    if (!buffer || !out) return;
    stopSource();
    const off = Math.min(Math.max(0, offset), SONG_LENGTH - 0.05);
    source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(out);
    source.start(0, off);
    startedAt = ctx.currentTime - off;
    pausedAt = off;
    setState('play');
    poke();
  };
  const pause = () => {
    if (state !== 'play') return;
    pausedAt = songTime();
    stopSource();
    setState('pause');
    poke();
  };
  const toggle = () => {
    if (state === 'play') pause();
    else if (state === 'pause') playFrom(pausedAt);
  };
  const seek = (t: number) => {
    const to = Math.min(Math.max(0, t), SONG_LENGTH - 0.05);
    if (state === 'play') playFrom(to);
    else pausedAt = to;
  };
  const toSetup = (ended: boolean) => {
    stopSource();
    pausedAt = 0;
    setState('setup');
    run.textContent = ended ? 'Run again' : 'Run demo';
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    if (actx) void actx.suspend();
    run.focus({ preventScroll: true });
  };
  const fullscreen = (on: boolean) => {
    if (on && !document.fullscreenElement && root.requestFullscreen) void root.requestFullscreen().catch(() => {});
    if (!on && document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  };

  const begin = (offset: number) => {
    if (!ready) return;
    const screen = root.querySelector<HTMLInputElement>('input[name="hl-screen"]:checked')?.value;
    if (screen === 'full') fullscreen(true);
    autoScale = 1;
    resize();
    // The setup panel hides; don't leave a hidden button holding the keyboard.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    playFrom(offset);
  };
  run.addEventListener('click', () => begin(0));
  jumps.forEach((j) => j.addEventListener('click', () => begin(PARTS[Number(j.dataset.jump)].start)));
  toggleBtn.addEventListener('click', toggle);
  fullBtn.addEventListener('click', () => fullscreen(!document.fullscreenElement));
  stopBtn.addEventListener('click', () => toSetup(false));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause();
  });

  addEventListener('keydown', (e) => {
    if (state === 'setup' || state === 'still') return;
    if (e.key === ' ' || e.key === 'k') {
      e.preventDefault();
      toggle();
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      seek(songTime() + (e.key === 'ArrowRight' ? 5 : -5));
    } else if (e.key === 'f' || e.key === 'F') {
      fullscreen(!document.fullscreenElement);
    } else if (e.key === 'Escape' && !document.fullscreenElement) {
      toSetup(false);
    } else return;
    poke();
  });

  // Controls show while the pointer moves and fade when it rests.
  let idleTimer = 0;
  const poke = () => {
    root.dataset.idle = 'false';
    clearTimeout(idleTimer);
    idleTimer = window.setTimeout(() => {
      if (!timeline.matches(':hover')) root.dataset.idle = 'true';
    }, 2200);
  };
  root.addEventListener('pointermove', poke);
  root.addEventListener('pointerdown', poke);

  const fracAt = (e: PointerEvent) => {
    const r = timeline.getBoundingClientRect();
    return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
  };
  let dragging = false;
  let resumeAfter = false;
  timeline.addEventListener('pointerdown', (e) => {
    dragging = true;
    resumeAfter = state === 'play';
    if (resumeAfter) pause();
    pausedAt = fracAt(e) * SONG_LENGTH;
    try {
      timeline.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic pointer */
    }
  });
  timeline.addEventListener('pointermove', (e) => {
    const f = fracAt(e);
    const t = f * SONG_LENGTH;
    const part = PARTS[partAt(t)];
    tip.textContent = `${part.numeral}  ${part.name}  ${clock(t)}`;
    tip.style.setProperty('--x', f.toFixed(4));
    if (dragging) pausedAt = t;
  });
  const endDrag = () => {
    if (!dragging) return;
    dragging = false;
    if (resumeAfter) playFrom(pausedAt);
  };
  timeline.addEventListener('pointerup', endDrag);
  timeline.addEventListener('pointercancel', endDrag);
  timeline.addEventListener('keydown', (e) => {
    if (e.key === 'Home') seek(0);
    else if (e.key === 'End') seek(SONG_LENGTH - 1);
  });

  // Overlays, set from the song time every frame so seeking can't strand them.
  const setShow = (el: HTMLElement, on: boolean) => {
    const v = on ? 'true' : 'false';
    if (el.dataset.show !== v) el.dataset.show = v;
  };
  let captionPart = -1;
  const overlays = (t: number) => {
    const i = partAt(t);
    const local = t - PARTS[i].start;
    const playing = state !== 'setup';
    setShow(titleCard, playing && t >= 3.5 && t < 12.5);
    if (i !== captionPart) {
      captionPart = i;
      caption.textContent = `${PARTS[i].numeral}   ${PARTS[i].name}`;
    }
    setShow(caption, playing && i > 0 && local >= 0.8 && local < 4.6);
    const at = [2.5, 5.5, 9, 13];
    credits.forEach((c, k) => setShow(c, playing && i === PARTS.length - 1 && local >= at[k] && local < 18.6));
    head.style.setProperty('--t', (t / SONG_LENGTH).toFixed(4));
    const time = `${clock(t)} / ${clock(SONG_LENGTH)}`;
    if (timeEl.textContent !== time) {
      timeEl.textContent = time;
      timeline.setAttribute('aria-valuenow', String(Math.round(t)));
      timeline.setAttribute('aria-valuetext', `${clock(t)}, ${PARTS[i].numeral} ${PARTS[i].name}`);
    }
  };
  timeline.setAttribute('aria-valuemin', '0');
  timeline.setAttribute('aria-valuemax', String(Math.round(SONG_LENGTH)));

  const fadeAt = (t: number) => {
    let f = 1 - smooth(0, 1.8, t);
    for (const k of [3, 5]) {
      const s = PARTS[k].start;
      if (t >= s) f = Math.max(f, 1 - smooth(s, s + 1.3, t));
    }
    // A short dip into the dawn and into the last part.
    f = Math.max(f, smooth(PARTS[3].start - 0.6, PARTS[3].start, t) * (t < PARTS[3].start ? 1 : 0));
    f = Math.max(f, smooth(SONG_LENGTH - 3.4, SONG_LENGTH - 0.6, t));
    return f;
  };
  const flashAt = (t: number) => {
    let f = 0;
    for (const k of [2, 4]) {
      const s = PARTS[k].start;
      if (t >= s) f = Math.max(f, 0.8 * Math.exp(-(t - s) * 5));
    }
    return f;
  };

  const frameAt = (t: number): FrameInput => {
    const i = partAt(t);
    const part = PARTS[i];
    const local = t - part.start;
    const cam = camera(part.program, part.mode, local);
    const sun = sunDir(part.program, part.mode, local);
    const s = sync(t, part.start);
    const aspect = renderer.outW / renderer.outH;
    const sunUV = part.program === 'monolith' ? project(cam, sun, aspect) : null;
    let rays = part.program === 'monolith' ? (part.mode === 0 ? 0.55 : 0.45) : 0;
    if (sunUV) rays *= smooth(1.6, 0.7, Math.hypot(sunUV[0] - 0.5, sunUV[1] - 0.5));
    return {
      program: part.program,
      mode: part.mode,
      t,
      local,
      kick: s.kick,
      clap: s.clap,
      hat: s.hat,
      claps: s.claps,
      beat: t / BEAT,
      lift: liftAt(part.mode, local),
      camPos: cam.pos,
      camTarget: cam.target,
      roll: cam.roll,
      focal: cam.focal,
      sun,
      exposure: EXPOSURE[part.program],
      bloom: renderer.half ? 0.14 : 0,
      fade: fadeAt(t),
      flash: flashAt(t),
      sunUV,
      rays,
      rayCol: [1.0, 0.6, 0.32],
    };
  };

  const attractFrame = (now: number): FrameInput => {
    const cam = attractCamera(now);
    return {
      program: 'orb',
      mode: 0,
      t: now,
      local: 15,
      kick: 0,
      clap: 0,
      hat: 0,
      claps: 0,
      beat: 0,
      lift: 0,
      camPos: cam.pos,
      camTarget: cam.target,
      roll: 0,
      focal: cam.focal,
      sun: [0, 1, 0],
      exposure: 0.7,
      bloom: renderer.half ? 0.14 : 0,
      fade: 1 - smooth(0, 2.5, now - attractStart),
      flash: 0,
      sunUV: null,
      rays: 0,
      rayCol: [0, 0, 0],
    };
  };

  // The loop ------------------------------------------------------------------
  let attractStart = -1;
  let last = 0;
  let slow = 0;
  let playFrames = 0;
  let lastT = -1;
  const loop = (ms: number) => {
    requestAnimationFrame(loop);
    const now = ms / 1000;
    const dt = last ? now - last : 0.016;
    last = now;
    if (!shadersReady) return;
    if (state === 'setup') {
      if (attractStart < 0) attractStart = now;
      renderer.render(attractFrame(now));
      overlays(0);
      return;
    }
    if (state === 'still') return;
    let t = songTime();
    if (state === 'play' && t >= SONG_LENGTH - 0.02) {
      const loopOn = root.querySelector<HTMLInputElement>('input[name="hl-loop"]')?.checked;
      if (loopOn) {
        playFrom(0);
        t = 0;
      } else {
        toSetup(true);
        return;
      }
    }
    // Drop the resolution if frames run long, a step at a time.
    if (state === 'play') {
      playFrames++;
      slow = slow * 0.95 + (dt > 0.03 ? 1 : 0) * 0.05;
      if (playFrames > 90 && slow > 0.6 && autoScale > 0.4) {
        autoScale *= 0.85;
        slow = 0;
        resize();
      }
    } else playFrames = 0;
    // After a seek or a loop, overlays jump to their new state instead of fading.
    const jumped = lastT >= 0 && Math.abs(t - lastT) > 0.5;
    if (jumped) root.dataset.still = 'true';
    else if (root.dataset.still) delete root.dataset.still;
    lastT = t;
    renderer.render(frameAt(t));
    overlays(t);
  };
  requestAnimationFrame(loop);

  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    stopSource();
    setState('setup');
    fail('The graphics card dropped the picture. Reload the page to run it again.');
    run.disabled = true;
  });

  // Checks: ?debug exposes stills and an offline level meter.
  if (new URLSearchParams(location.search).has('debug')) {
    const w = window as unknown as Record<string, unknown>;
    w.__hl = {
      ready: whenReady,
      still(t: number) {
        stillT = t;
        root.dataset.still = 'true';
        setState('still');
        resize();
        renderer.render(frameAt(t));
        overlays(t);
        renderer.sync();
        return t;
      },
      time(t: number, n = 10) {
        const t0 = performance.now();
        for (let k = 0; k < n; k++) renderer.render(frameAt(t + k / 60));
        renderer.sync();
        return (performance.now() - t0) / n;
      },
      scale: () => [renderer.outW, renderer.outH, renderer.sceneScale],
      now: () => [state, Math.round(songTime() * 100) / 100, actx?.state ?? 'none'],
      async levels(only?: Stem[], win = 2) {
        const b = await renderSong({ only });
        const rows: number[][] = [];
        const L = b.getChannelData(0);
        const R = b.getChannelData(1);
        const n = Math.floor(win * b.sampleRate);
        let peak = 0;
        for (let s = 0; s < L.length; s += n) {
          let sum = 0;
          let pk = 0;
          for (let k = s; k < Math.min(s + n, L.length); k++) {
            const v = Math.max(Math.abs(L[k]), Math.abs(R[k]));
            sum += L[k] * L[k] + R[k] * R[k];
            if (v > pk) pk = v;
          }
          peak = Math.max(peak, pk);
          rows.push([s / b.sampleRate, 20 * Math.log10(Math.sqrt(sum / (2 * n)) + 1e-9), 20 * Math.log10(pk + 1e-9)]);
        }
        return { peak, rows: rows.map((r) => r.map((x) => Math.round(x * 10) / 10)) };
      },
    };
  }
}

const root = document.querySelector<HTMLElement>('.halflight');
if (root) start(root);
