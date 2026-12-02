import { Fire, PROBE_H, PROBE_W, SHEET_H, SHEET_W, type Inputs, type Placement } from './_fire';
import { letterText } from './_letter';
import { Particles } from './_particles';
import { Sound } from './_sound';

type Tool = 'write' | 'match' | 'blow';

type DrawableCanvas = HTMLCanvasElement & {
  content?: string;
  getElementImageDefaultSize?(el: Element): { width: number; height: number };
  updateElementGeometry?(el: Element, options: { canvasTransform: DOMMatrix }): void;
  requestPaint?(): void;
};

type ElementGL = WebGL2RenderingContext & {
  texElementSubImage2D?(target: number, level: number, x: number, y: number, el: Element): void;
};

const HINTS: Record<Tool, string> = {
  write: 'Type on the sheet. Every word on it is real, selectable text.',
  match: 'Press and hold to strike a match, and hold it to the paper.',
  blow: 'Press and drag to blow on the flames. Small ones go out; embers brighten.',
};

const MATCH_LIFE = 22;
const NBSP = ' ';

export function start(root: HTMLElement) {
  const canvas = root.querySelector<HTMLCanvasElement>('[data-stage]') as DrawableCanvas | null;
  const sheet = root.querySelector<HTMLElement>('[data-sheet]');
  const letter = root.querySelector<HTMLElement>('[data-letter]');
  const hint = root.querySelector<HTMLElement>('[data-hint]');
  const notice = root.querySelector<HTMLElement>('[data-notice]');
  const matchEl = root.querySelector<HTMLElement>('[data-match]');
  const breathEl = root.querySelector<HTMLElement>('[data-breath]');
  const masthead = root.querySelector<HTMLElement>('.masthead');
  const soundBtn = root.querySelector<HTMLButtonElement>('[data-sound]');
  if (!canvas || !sheet || !letter || !hint || !notice || !matchEl || !breathEl || !soundBtn) return;
  const breath: HTMLElement = breathEl;
  const stage: HTMLCanvasElement = canvas;

  // Opt the canvas into drawing its children (HTML-in-Canvas) before it lays them out.
  canvas.setAttribute('content', 'drawable');
  sheet.setAttribute('drawable', '');
  letter.textContent = letterText(new Date());

  const say = (text: string) => {
    notice.textContent = text;
    notice.hidden = false;
  };

  const live = canvas.content === 'drawable' && typeof canvas.updateElementGeometry === 'function';
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    premultipliedAlpha: false,
  }) as ElementGL | null;
  if (!gl) {
    say('This page burns its paper on the GPU, and this browser has no WebGL 2.');
    return;
  }
  let fire: Fire;
  try {
    fire = new Fire(gl);
  } catch (err) {
    console.error(err);
    say('This page needs WebGL 2 with floating-point render targets, which this browser does not offer.');
    return;
  }
  const canUpload = live && typeof gl.texElementSubImage2D === 'function';
  if (!canUpload) {
    say(
      'This browser can’t draw live HTML into a canvas yet, so the letter here is a printed copy: it burns, but you can’t rewrite it. Chrome and Edge 157 or later can.',
    );
    root.querySelector<HTMLButtonElement>('[data-tool-btn="write"]')?.setAttribute('disabled', '');
  }

  const sound = new Sound();
  const bits = new Particles(gl);
  const inputs: Inputs = { match: null, puff: 0, blow: null };

  // ---- Layout

  let place: Placement = { left: 0, top: 0, scale: 1 };
  let matrix = new DOMMatrix();
  const layout = () => {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const phone = w < 760;
    const mh = masthead?.getBoundingClientRect();
    const topSpace = phone ? Math.max(120, (mh?.bottom ?? 90) + 46) : 84;
    const bottomSpace = phone ? 122 : 100;
    const side = phone ? 14 : 40;
    const scale = Math.max(0.2, Math.min((h - topSpace - bottomSpace) / SHEET_H, (w - 2 * side) / SHEET_W, 1.05));
    const sw = SHEET_W * scale;
    const sh = SHEET_H * scale;
    let left = (w - sw) / 2;
    if (!phone && mh && left < mh.right + 28 && w - sw - side > mh.right + 28) left = mh.right + 28;
    const top = topSpace + Math.max(0, (h - topSpace - bottomSpace - sh) / 2);
    place = { left, top, scale };
    matrix = new DOMMatrix().translate(left, top).scale(scale);
    const gw = Math.max(1, Math.round(w * dpr));
    const gh = Math.max(1, Math.round(h * dpr));
    if (canvas.width !== gw || canvas.height !== gh) {
      canvas.width = gw;
      canvas.height = gh;
    }
    fire.resize(w, h, gw, gh, place);
    if (live) {
      canvas.updateElementGeometry?.(sheet, { canvasTransform: matrix });
      canvas.requestPaint?.();
    }
    dirty = true;
  };

  // ---- The sheet's HTML, drawn into the canvas whenever it changes

  if (canUpload) {
    canvas.addEventListener('paint', () => {
      try {
        const size = canvas.getElementImageDefaultSize?.(sheet);
        if (!size || size.width < 1 || size.height < 1) return;
        fire.allocDom(size.width, size.height);
        gl.bindTexture(gl.TEXTURE_2D, fire.dom);
        gl.texElementSubImage2D?.(gl.TEXTURE_2D, 0, 0, 0, sheet);
        fire.domUpdated();
        canvas.updateElementGeometry?.(sheet, { canvasTransform: matrix });
        dirty = true;
      } catch (err) {
        console.error(err);
      }
    });
  } else {
    void printLetter(gl, fire, letter).then(() => {
      dirty = true;
    });
  }

  // Keep the letter on its sheet: typing that would run off the bottom is undone.
  letter.addEventListener('input', () => {
    if (letter.scrollHeight > letter.clientHeight + 2) document.execCommand('undo');
    charsDirty = true;
  });

  // ---- Tools

  let tool: Tool = 'write';
  const setTool = (next: Tool) => {
    tool = next;
    root.dataset.tool = next;
    hint.textContent = HINTS[next];
    for (const b of root.querySelectorAll<HTMLButtonElement>('[data-tool-btn]')) {
      b.setAttribute('aria-pressed', String(b.dataset.toolBtn === next));
    }
    if (next !== 'write' && document.activeElement === letter) letter.blur();
    endMatch(false);
    endBlow();
  };
  for (const b of root.querySelectorAll<HTMLButtonElement>('[data-tool-btn]')) {
    b.addEventListener('click', () => setTool(b.dataset.toolBtn as Tool));
  }

  const setSound = (on: boolean) => {
    sound.setEnabled(on);
    soundBtn.setAttribute('aria-pressed', String(on));
    const label = soundBtn.querySelector('[data-sound-label]');
    if (label) label.textContent = on ? 'Sound on' : 'Sound off';
  };
  soundBtn.addEventListener('click', () => {
    setSound(soundBtn.getAttribute('aria-pressed') !== 'true');
    sound.unlock();
  });
  setSound(true);

  root.querySelector('[data-fresh]')?.addEventListener('click', () => {
    fire.resetSheet();
    bits.clear();
    letter.textContent = letterText(new Date());
    ended = false;
    hint.textContent = HINTS[tool];
    lastHoles = 0;
    awake();
  });

  // ---- Pointer: match and breath

  let pointer = { x: -100, y: -100, inside: false };
  let matchLit = false;
  let matchAge = 0;
  let puffT = 0;
  let blowing = false;
  let blowStrength = 0;
  let drag = { dx: 0, dy: 0 };

  const placeMatch = () => {
    const angle = 32;
    matchEl.style.transform = `translate(${pointer.x - 12}px, ${pointer.y - 10}px) rotate(${-angle}deg)`;
    const scorch = matchEl.querySelector('.scorch');
    if (scorch) scorch.setAttribute('height', String(matchLit ? Math.min(60, matchAge * 2.6) : 0));
    const head = matchEl.querySelector<SVGElement>('.head');
    if (head) head.style.fill = matchLit || matchAge > 0 ? '#1d1310' : '';
  };

  function endMatch(puff: boolean) {
    if (matchLit && puff) {
      puffT = 0.45;
      sound.matchOut();
    }
    matchLit = false;
  }
  function endBlow() {
    blowing = false;
    sound.blow(0);
    breath.removeAttribute('data-blowing');
  }

  canvas.addEventListener(
    'pointerdown',
    (e) => {
      // Burnt-through paper takes no clicks: they fall through the hole.
      if (tool === 'write' && overHole(e.clientX, e.clientY)) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    { capture: true },
  );

  canvas.addEventListener('pointerdown', (e) => {
    if (tool === 'write') return;
    pointer = { x: e.clientX, y: e.clientY, inside: true };
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic pointers can't be captured */
    }
    sound.unlock();
    if (tool === 'match') {
      matchLit = true;
      matchAge = 0;
      sound.strike();
      matchEl.dataset.shown = '';
      placeMatch();
    } else {
      blowing = true;
      drag = { dx: 0, dy: 0 };
      breathEl.dataset.blowing = '';
    }
    awake();
  });
  canvas.addEventListener('pointermove', (e) => {
    const dx = e.clientX - pointer.x;
    const dy = e.clientY - pointer.y;
    pointer = { x: e.clientX, y: e.clientY, inside: true };
    if (blowing) {
      const k = Math.min(1, Math.hypot(dx, dy) / 30);
      const len = Math.hypot(dx, dy) || 1;
      drag = { dx: drag.dx * 0.7 + (dx / len) * k * 0.3, dy: drag.dy * 0.7 + (dy / len) * k * 0.3 };
    }
    if (tool === 'match') {
      if (e.pointerType === 'mouse' || matchLit) matchEl.dataset.shown = '';
      placeMatch();
    }
    if (tool === 'blow') {
      breathEl.dataset.shown = '';
      breathEl.style.transform = `translate(${pointer.x}px, ${pointer.y}px) scale(${0.6 + place.scale * 0.8})`;
    }
  });
  const release = (e: PointerEvent) => {
    if (tool === 'match') endMatch(true);
    if (tool === 'blow') endBlow();
    // A finger lifts away; a mouse stays where it is.
    if (e.pointerType !== 'mouse') {
      delete matchEl.dataset.shown;
      delete breath.dataset.shown;
    }
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('pointerleave', (e) => {
    if (e.pointerType === 'mouse' && !matchLit) {
      delete matchEl.dataset.shown;
      delete breathEl.dataset.shown;
    }
  });
  window.addEventListener('blur', () => {
    endMatch(true);
    endBlow();
  });

  // ---- Reading the sheet back: holes, flames, and the letters they took

  let holes = new Float32Array(PROBE_W * PROBE_H);
  let lastHoles = 0;
  let charsDirty = true;
  let burning = 0;
  let smoulder = 0;
  let ended = false;
  let endT = 0;

  let flameCells: number[] = [];
  const cellToCss = (i: number): [number, number] => {
    const px = (i % PROBE_W) + Math.random();
    const py = Math.floor(i / PROBE_W) + Math.random();
    return [
      place.left + (px / PROBE_W) * SHEET_W * place.scale,
      place.top + (1 - py / PROBE_H) * SHEET_H * place.scale,
    ];
  };
  const holeAt = (sx: number, sy: number) => {
    if (sx < 0 || sy < 0 || sx >= SHEET_W || sy >= SHEET_H) return 1;
    const px = Math.min(PROBE_W - 1, Math.floor((sx / SHEET_W) * PROBE_W));
    const py = Math.min(PROBE_H - 1, Math.floor((1 - sy / SHEET_H) * PROBE_H));
    return holes[py * PROBE_W + px];
  };
  function overHole(x: number, y: number) {
    const sx = (x - place.left) / place.scale;
    const sy = (y - place.top) / place.scale;
    if (sx < 0 || sy < 0 || sx >= SHEET_W || sy >= SHEET_H) return false;
    return holeAt(sx, sy) > 0.5;
  }

  const analyse = (data: Uint8Array) => {
    let holeSum = 0;
    let burnSum = 0;
    let smSum = 0;
    const next = new Float32Array(PROBE_W * PROBE_H);
    flameCells = [];
    for (let i = 0; i < PROBE_W * PROBE_H; i++) {
      const h = data[i * 4] / 255;
      const fl = data[i * 4 + 1] / 255;
      next[i] = h;
      holeSum += h;
      burnSum += fl;
      smSum += data[i * 4 + 3] / 255;
      if (fl > 0.3) flameCells.push(i);
      // Fresh holes shed a flake of ash, now and then still glowing.
      if (h - holes[i] > 0.3 && Math.random() < 0.4) {
        const [x, y] = cellToCss(i);
        bits.ash(x, y, place.scale, data[i * 4 + 3] > 40 || fl > 0.1);
      }
    }
    holes = next;
    const n = PROBE_W * PROBE_H;
    burning = burnSum / n;
    smoulder = smSum / n;
    const holeFrac = holeSum / n;
    if (holeFrac - lastHoles > 0.0005 || charsDirty) {
      if (holeFrac - lastHoles > 0.0005) dropLoosePieces();
      lastHoles = holeFrac;
      if (canUpload) burnCharacters();
      charsDirty = false;
    }
    // Once it stops: either it's gone, or it went out with paper left.
    if (burning < 0.0012 && smoulder < 0.0025 && holeFrac > 0.002) {
      endT += 0.2;
      if (!ended && endT > 1.6) {
        ended = true;
        hint.textContent =
          holeFrac > 0.95
            ? 'Nothing left of it but the scrap in the clip. Fresh sheet when you’re ready.'
            : 'It went out. Strike another match, or leave what’s left.';
      }
    } else {
      endT = 0;
      if (ended && burning > 0.0003) {
        ended = false;
        hint.textContent = HINTS[tool];
      }
    }
  };

  // Only the clip holds the sheet up. Any paper the fire has cut off from the
  // scrap in its jaws drops: flood out from the clip, and let the rest fall.
  const dropLoosePieces = () => {
    const n = PROBE_W * PROBE_H;
    const seen = new Uint8Array(n);
    const queue = new Int32Array(n);
    const present = (i: number) => holes[i] < 0.5;
    const flood = (start: number, cells: number[] | null) => {
      let head = 0;
      let tail = 0;
      queue[tail++] = start;
      seen[start] = 1;
      while (head < tail) {
        const i = queue[head++];
        cells?.push(i);
        const x = i % PROBE_W;
        const y = (i / PROBE_W) | 0;
        const next = [
          x > 0 ? i - 1 : -1,
          x < PROBE_W - 1 ? i + 1 : -1,
          y > 0 ? i - PROBE_W : -1,
          y < PROBE_H - 1 ? i + PROBE_W : -1,
        ];
        for (const j of next) {
          if (j >= 0 && !seen[j] && present(j)) {
            seen[j] = 1;
            queue[tail++] = j;
          }
        }
      }
    };
    const mid = PROBE_W / 2;
    for (let y = PROBE_H - 4; y < PROBE_H; y++) {
      for (let x = Math.floor(mid - 7); x <= Math.ceil(mid + 7); x++) {
        const i = y * PROBE_W + x;
        if (!seen[i] && present(i)) flood(i, null);
      }
    }
    for (let i = 0; i < n; i++) {
      if (seen[i] || !present(i)) continue;
      const cells: number[] = [];
      flood(i, cells);
      if (cells.length < 2) continue;
      let x0 = PROBE_W;
      let y0 = PROBE_H;
      let x1 = 0;
      let y1 = 0;
      const mask = new Uint8Array(n);
      for (const c of cells) {
        mask[c] = 255;
        const x = c % PROBE_W;
        const y = (c / PROBE_W) | 0;
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
      }
      x0 = Math.max(0, x0 - 1);
      y0 = Math.max(0, y0 - 1);
      x1 = Math.min(PROBE_W - 1, x1 + 1);
      y1 = Math.min(PROBE_H - 1, y1 + 1);
      fire.detach(mask, {
        u: x0 / PROBE_W,
        v: y0 / PROBE_H,
        du: (x1 - x0 + 1) / PROBE_W,
        dv: (y1 - y0 + 1) / PROBE_H,
      });
      for (const c of cells) holes[c] = 1;
      sound.drop(Math.min(1, cells.length / 400));
    }
  };

  // Characters whose paper has burnt away leave the text too, as no-break
  // spaces, so nothing reflows and a copy of the page holds only what survived.
  const burnCharacters = () => {
    const walker = document.createTreeWalker(letter, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
      const text = node.data;
      for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (ch === ' ' || ch === '\n' || ch === NBSP || ch === '\t') continue;
        range.setStart(node, i);
        range.setEnd(node, i + 1);
        const r = range.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue;
        const sx = (r.left + r.width / 2 - place.left) / place.scale;
        const sy = (r.top + r.height / 2 - place.top) / place.scale;
        if (holeAt(sx, sy) > 0.6) node.replaceData(i, 1, NBSP);
      }
    }
  };

  // ---- Loop

  let dirty = true;
  let idle = 0;
  let probeT = 0;
  let last = performance.now();
  let running = false;

  function awake() {
    idle = 0;
    if (!running) {
      running = true;
      last = performance.now();
      requestAnimationFrame(frame);
    }
  }

  function frame(now: number) {
    const dt = Math.min(1 / 30, Math.max(0.001, (now - last) / 1000));
    last = now;

    if (matchLit) {
      matchAge += dt;
      if (matchAge > MATCH_LIFE) endMatch(true);
      placeMatch();
    }
    const flare = matchAge < 0.35 ? 1.7 - matchAge * 2 : 1;
    const fade = Math.min(1, Math.max(0, (MATCH_LIFE - matchAge) / 3));
    inputs.match = matchLit ? { x: pointer.x, y: pointer.y, power: flare * fade } : null;
    puffT = Math.max(0, puffT - dt);
    inputs.puff = puffT > 0 ? 3.5 : 0;
    blowStrength += ((blowing ? 1 : 0) - blowStrength) * Math.min(1, dt * 8);
    inputs.blow =
      blowStrength > 0.01 ? { x: pointer.x, y: pointer.y, strength: blowStrength, dx: drag.dx, dy: drag.dy } : null;
    if (blowing) sound.blow(blowStrength);

    const active =
      matchLit || blowing || puffT > 0 || burning > 0.00005 || smoulder > 0.00005 || bits.count > 0 || fire.falling > 0;
    idle = active ? 0 : idle + dt;
    let sparks = flameCells.length ? dt * Math.min(30, 420 * burning) : 0;
    while (sparks > 0) {
      if (Math.random() < sparks) {
        const [x, y] = cellToCss(flameCells[Math.floor(Math.random() * flameCells.length)]);
        bits.spark(x, y, place.scale);
      }
      sparks -= 1;
    }
    bits.step(dt, place.scale, stage.clientHeight);
    fire.stepPieces(dt);
    if (idle < 7) {
      fire.step(dt, inputs);
      fire.render();
      bits.render(stage.clientWidth, stage.clientHeight, stage.width, stage.height);
      probeT += dt;
      if (probeT > 0.2) {
        probeT = 0;
        analyse(fire.probe());
      }
      dirty = false;
    } else if (dirty) {
      fire.render();
      analyse(fire.probe());
      dirty = false;
    }
    sound.fire(burning, smoulder, dt);
    if (idle < 7 || dirty) {
      requestAnimationFrame(frame);
    } else {
      running = false;
      sound.fire(0, 0, dt);
    }
  }

  // A printed copy can't be written on, so start with the match in hand.
  if (!canUpload) setTool('match');

  new ResizeObserver(() => {
    layout();
    awake();
  }).observe(canvas);
  layout();
  awake();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      endMatch(false);
      endBlow();
      sound.suspend();
    } else {
      sound.resume();
      awake();
    }
  });

  // Paint events wake the loop too, so typing shows while the sheet sits still.
  canvas.addEventListener('paint', () => awake());

  // A handle for checks: ?debug exposes the engine's readings.
  if (new URLSearchParams(location.search).has('debug')) {
    (window as unknown as { slowburn: unknown }).slowburn = {
      state: () => ({ burning, smoulder, holes: lastHoles, ended, place, tool }),
      fire,
    };
  }
}

/** Without live HTML in the canvas, typeset the letter ourselves into the sheet texture. */
async function printLetter(gl: WebGL2RenderingContext, fire: Fire, letter: HTMLElement) {
  try {
    await document.fonts.ready;
  } catch {
    /* draw with whatever font is ready */
  }
  const k = 2;
  const c = document.createElement('canvas');
  c.width = SHEET_W * k;
  c.height = SHEET_H * k;
  const ctx = c.getContext('2d');
  if (!ctx) return;
  const style = getComputedStyle(letter);
  ctx.scale(k, k);
  ctx.font = `16px ${style.fontFamily}`;
  ctx.fillStyle = '#1d1a1f';
  ctx.textBaseline = 'top';
  const maxW = SHEET_W - 140;
  let y = 84 + 4;
  for (const para of (letter.textContent ?? '').split('\n')) {
    let line = '';
    for (const word of para.split(' ')) {
      const test = line ? `${line} ${word}` : word;
      if (ctx.measureText(test).width > maxW && line) {
        ctx.fillText(line, 70, y);
        y += 25;
        line = word;
      } else {
        line = test;
      }
    }
    ctx.fillText(line, 70, y);
    y += 25;
  }
  fire.allocDom(c.width, c.height);
  gl.bindTexture(gl.TEXTURE_2D, fire.dom);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, c);
  fire.domUpdated();
}
