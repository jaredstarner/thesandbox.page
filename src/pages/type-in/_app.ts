// Wires the Linnet together: the machine and its screen, the keyboard (real
// and drawn), the cassette deck, the typist, and the magazine beside them.

import { Machine, checksum, splitLine, type Host } from './_basic';
import { COLS, FULL_H, FULL_W, ROWS, Screen, paint } from './_screen';
import { SoundChip } from './_sound';
import { TapeDeck } from './_tape';
import { Typist } from './_typist';
import { KEY_FOR_CHAR, ROWS as KEY_ROWS, type KeyDef } from './_keys';
import { FIRST_PROGRAM, LISTINGS, ONE_LINERS, coverTape } from './_listings';

/** Statements a second: about the pace of a home computer's BASIC in 1983. */
export const OPS_PER_SECOND = 2000;

const SPEEDS = [1, 3, 10];

interface Program {
  id: string;
  title: string;
  tape: string;
  source: string;
}

const PROGRAMS: Program[] = [
  ...LISTINGS.map((l) => ({ id: l.id, title: l.title, tape: l.tape, source: l.source })),
  ...ONE_LINERS.map((o) => ({ id: o.tape.toLowerCase(), title: o.title, tape: o.tape, source: o.source })),
  { id: 'hello', title: 'Your first program', tape: 'HELLO', source: FIRST_PROGRAM },
];

export function start(root: HTMLElement): void {
  const rig = root.querySelector<HTMLElement>('[data-rig]');
  const canvas = root.querySelector<HTMLCanvasElement>('[data-screen]');
  if (!rig || !canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const glow = root.querySelector<HTMLCanvasElement>('[data-glow]');
  const gctx = glow?.getContext('2d') ?? null;
  const img = ctx.createImageData(FULL_W, FULL_H);
  // The bitmap is painted at its own size, then blown up three times with a
  // darker third row on every pixel row, so the tube shows even scanlines.
  const low = document.createElement('canvas');
  low.width = FULL_W;
  low.height = FULL_H;
  const lctx = low.getContext('2d');
  const scanTile = document.createElement('canvas');
  scanTile.width = 1;
  scanTile.height = 3;
  const sctx = scanTile.getContext('2d');
  if (sctx) {
    sctx.fillStyle = 'rgb(0 0 0 / 0.38)';
    sctx.fillRect(0, 2, 1, 1);
  }
  const scan = ctx.createPattern(scanTile, 'repeat');
  canvas.width = FULL_W * 3;
  canvas.height = FULL_H * 3;
  const present = () => {
    if (!lctx) return;
    lctx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(low, 0, 0, canvas.width, canvas.height);
    if (scan) {
      ctx.fillStyle = scan;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    if (gctx && glow) gctx.drawImage(low, 0, 0, glow.width, glow.height);
  };
  const statusEl = root.querySelector<HTMLElement>('[data-status]');
  const speedBtn = root.querySelector<HTMLButtonElement>('[data-act="faster"]');
  const stopBtn = root.querySelector<HTMLButtonElement>('[data-act="stop"]');
  const volBtn = root.querySelector<HTMLButtonElement>('[data-act="volume"]');

  const screen = new Screen();
  const chip = new SoundChip();
  const secs = () => performance.now() / 1000;
  const boot = secs();
  const tape = new TapeDeck(root.querySelector<HTMLElement>('[data-deck]') ?? rig, chip, screen, coverTape());

  // ------------------------------------------------------------ keys
  const held: string[] = [];
  const typeahead: string[] = [];
  const pending: string[] = [];
  let anyKey = false;
  let caps = true;
  let shiftLatch = false;
  let physShift = false;
  const keyEls = new Map<string, HTMLElement>();
  const keyDefs = new Map<string, KeyDef>();
  for (const row of KEY_ROWS) for (const k of row) keyDefs.set(k.id, k);
  root.querySelectorAll<HTMLElement>('[data-key]').forEach((el) => keyEls.set(el.dataset.key ?? '', el));

  const showKey = (id: string, down: boolean) => {
    const el = keyEls.get(id);
    if (el) el.classList.toggle('down', down);
  };
  const flashKey = (id: string, shift = false) => {
    showKey(id, true);
    if (shift) showKey('SHIFT', true);
    window.setTimeout(() => {
      showKey(id, false);
      if (shift && !shiftLatch && !physShift) showKey('SHIFT', false);
    }, 85);
  };

  /** What INKEY$ and GET see for a key. */
  const inkeyOf = (name: string): string => {
    if (name.length === 1) return name.toUpperCase();
    const special: Record<string, string> = {
      Enter: '\r',
      Backspace: String.fromCharCode(127),
      ArrowLeft: String.fromCharCode(28),
      ArrowRight: String.fromCharCode(29),
      ArrowUp: String.fromCharCode(30),
      ArrowDown: String.fromCharCode(31),
    };
    return special[name] ?? '';
  };

  const hold = (name: string) => {
    const v = inkeyOf(name);
    if (v && !held.includes(v)) held.push(v);
  };
  const release = (name: string) => {
    const v = inkeyOf(name);
    const i = held.indexOf(v);
    if (i >= 0) held.splice(i, 1);
  };

  // ------------------------------------------------------------ editor
  const ed = { active: false, buf: '', caret: 0, row: 0, col: 0, drawn: 0, history: [] as string[], h: -1 };
  let proof = '';
  let proofUntil = 0;

  const edBegin = () => {
    ed.active = true;
    ed.buf = '';
    ed.caret = 0;
    ed.row = screen.row;
    ed.col = screen.col;
    ed.drawn = 0;
    ed.h = -1;
  };
  const edRender = () => {
    let end = ed.row * COLS + ed.col + ed.buf.length;
    while (Math.floor(end / COLS) >= ROWS) {
      screen.scroll();
      ed.row--;
      end -= COLS;
    }
    const len = Math.max(ed.buf.length, ed.drawn);
    for (let i = 0; i < len; i++) {
      const p = ed.row * COLS + ed.col + i;
      const r = Math.floor(p / COLS);
      if (r < 0 || r >= ROWS) continue;
      screen.putChar(i < ed.buf.length ? ed.buf.charCodeAt(i) : 32, r, p % COLS);
    }
    ed.drawn = ed.buf.length;
  };
  const caretCell = () => {
    const p = ed.row * COLS + ed.col + ed.caret;
    return { row: Math.floor(p / COLS), col: p % COLS };
  };
  const edSubmit = (): string => {
    const text = ed.buf;
    const p = ed.row * COLS + ed.col + ed.buf.length;
    // A line that ends exactly at the right edge has already moved the cursor down a row.
    const full = ed.buf.length > 0 && p % COLS === 0;
    screen.row = Math.max(0, Math.min(ROWS - 1, Math.floor(p / COLS) - (full ? 1 : 0)));
    screen.col = full ? COLS : p % COLS;
    screen.newline();
    ed.active = false;
    return text;
  };
  const edSet = (text: string) => {
    ed.buf = text.slice(0, 255);
    ed.caret = ed.buf.length;
    edRender();
  };

  // ------------------------------------------------------------ machine
  let editing: string | null = null;
  const host: Host = {
    screen,
    now: () => secs() - boot,
    inkey: () => held[held.length - 1] ?? '',
    getKey: () => typeahead.shift() ?? '',
    anyKey: () => {
      const f = anyKey;
      anyKey = false;
      return f;
    },
    sound: (v, p, f, vol) => chip.sound(v, p, f, vol),
    backlog: (v) => chip.backlog(v),
    play: (parts) => chip.play(parts),
    silence: () => chip.silence(),
    tape: (op, name, done) => {
      if (op === 'save') tape.save(name, machine.listing(), secs(), done);
      else
        tape.load(name, secs(), (err, text) => {
          if (!err && text !== undefined) machine.setProgram(text);
          done(err);
        });
    },
    catalog: () => tape.catalog(),
    edit: (text) => {
      if (ed.active) edSet(text);
      else editing = text;
    },
  };
  const machine = new Machine(host);
  machine.randomize(Math.floor(Math.random() * 4294967296));
  machine.onReady = () => {
    edBegin();
    if (editing !== null) {
      edSet(editing);
      editing = null;
    }
  };

  // ------------------------------------------------------------ magazine
  let active: Program | null = null;
  const lineEl = (id: string, num: number) =>
    root.querySelector<HTMLElement>(`[data-listing="${id}"] [data-num="${num}"]`);
  const progress = (id: string) => {
    const list = root.querySelector<HTMLElement>(`[data-listing="${id}"]`);
    const out = root.querySelector<HTMLElement>(`[data-progress="${id}"]`);
    if (!list || !out) return;
    const all = list.querySelectorAll('[data-num]').length;
    const ok = list.querySelectorAll('[data-num][data-proof="ok"]').length;
    out.textContent = ok ? `${ok} of ${all} lines check` : '';
  };
  const markLine = (text: string, sum: string) => {
    if (!active) return;
    const s = splitLine(text);
    if (!s) return;
    const el = lineEl(active.id, s.num);
    if (!el) return;
    el.dataset.proof = el.dataset.sum === sum ? 'ok' : 'bad';
    progress(active.id);
  };
  const clearMarks = (id: string) => {
    root.querySelectorAll<HTMLElement>(`[data-listing="${id}"] [data-num]`).forEach((el) => {
      delete el.dataset.proof;
      el.classList.remove('here');
    });
    progress(id);
  };
  let hereEl: HTMLElement | null = null;
  const setHere = (id: string | null, line: number) => {
    hereEl?.classList.remove('here');
    hereEl = null;
    if (id === null || line < 0) return;
    const el = root.querySelectorAll<HTMLElement>(`[data-listing="${id}"] [data-num]`)[line];
    if (!el) return;
    el.classList.add('here');
    hereEl = el;
  };

  // ------------------------------------------------------------ input
  const breakKey = () => {
    if (tape.busy) tape.stop();
    if (machine.state === 'running') machine.breakIn();
    else if (ed.active) {
      edSubmit();
      edBegin();
    }
  };

  const keyDown = (name: string) => {
    anyKey = true;
    chip.click();
    if (name === 'Escape') {
      breakKey();
      return;
    }
    if (machine.state === 'running' && !machine.waitingForInput) {
      // Typed ahead during a command at the prompt: kept for the prompt, as the keyboard buffer did.
      if (!machine.running) {
        if (pending.length < 64) pending.push(name);
        return;
      }
      const v = inkeyOf(name);
      if (v && typeahead.length < 16) typeahead.push(v);
      return;
    }
    if (!ed.active) return;
    switch (name) {
      case 'Enter': {
        const text = edSubmit();
        if (machine.waitingForInput) {
          machine.answer(text);
          return;
        }
        if (text.trim()) {
          ed.history.push(text);
          if (ed.history.length > 40) ed.history.shift();
        }
        const sum = machine.enter(text);
        if (sum) {
          proof = sum;
          proofUntil = secs() + 4;
          markLine(text, sum);
        }
        if (machine.state === 'ready' && !ed.active) edBegin();
        return;
      }
      case 'Backspace':
        if (ed.caret > 0) {
          ed.buf = ed.buf.slice(0, ed.caret - 1) + ed.buf.slice(ed.caret);
          ed.caret--;
          edRender();
        }
        return;
      case 'Delete':
        if (ed.caret < ed.buf.length) {
          ed.buf = ed.buf.slice(0, ed.caret) + ed.buf.slice(ed.caret + 1);
          edRender();
        }
        return;
      case 'ArrowLeft':
        ed.caret = Math.max(0, ed.caret - 1);
        return;
      case 'ArrowRight':
        ed.caret = Math.min(ed.buf.length, ed.caret + 1);
        return;
      case 'ArrowUp':
      case 'ArrowDown': {
        if (machine.waitingForInput || !ed.history.length) return;
        if (name === 'ArrowUp') ed.h = ed.h < 0 ? ed.history.length - 1 : Math.max(0, ed.h - 1);
        else ed.h = ed.h < 0 ? -1 : ed.h + 1;
        if (ed.h >= ed.history.length) ed.h = -1;
        edSet(ed.h < 0 ? '' : ed.history[ed.h]);
        return;
      }
    }
    if (name.length !== 1 || ed.buf.length >= 255) return;
    const code = name.charCodeAt(0);
    if (code < 32 || code > 126) return;
    ed.buf = ed.buf.slice(0, ed.caret) + name + ed.buf.slice(ed.caret);
    ed.caret++;
    edRender();
  };

  // The typist presses keys the same way a visitor does.
  const typist = new Typist({
    press: (key) => {
      const special: Record<string, string> = { Enter: 'RETURN', Backspace: 'DEL', Escape: 'BREAK' };
      const k = special[key] ? { id: special[key], shift: false } : KEY_FOR_CHAR.get(key);
      if (k) flashKey(k.id, k.shift);
      hold(key);
      window.setTimeout(() => release(key), 70);
      keyDown(key);
    },
    idle: () => machine.state === 'ready' && ed.active && !tape.busy,
    busy: () => machine.state === 'running',
    onLine: (line) => {
      setHere(active?.id ?? null, line);
      updateStatus();
    },
    onDone: () => updateStatus(),
  });

  let typingLine = -1;
  let mode: 'type' | 'load' | 'paste' = 'type';
  const updateStatus = () => {
    rig.dataset.typing = typist.active ? 'yes' : 'no';
    if (!statusEl) return;
    if (typist.active && mode === 'paste') {
      statusEl.textContent = 'Typing in what you pasted';
    } else if (typist.active && active && mode === 'load') {
      statusEl.textContent = `Loading ${active.title} from the cover tape`;
    } else if (typist.active && active) {
      const total = active.source.split('\n').length;
      typingLine = hereEl ? [...(hereEl.parentElement?.children ?? [])].indexOf(hereEl) : typingLine;
      const pace = typist.speed > 1 ? ` · ${typist.speed}×` : '';
      statusEl.textContent =
        hereEl && typingLine >= 0
          ? `Typing in ${active.title}: line ${typingLine + 1} of ${total}${pace}`
          : `${active.title}${pace}`;
    } else if (document.activeElement && rig.contains(document.activeElement)) {
      statusEl.textContent = 'Your typing goes to the Linnet. Press Esc for BREAK.';
    } else {
      statusEl.textContent = window.matchMedia('(pointer: coarse)').matches
        ? 'Tap the Linnet’s keys to type.'
        : 'Click the Linnet to type on it.';
    }
    if (speedBtn) speedBtn.textContent = typist.speed >= SPEEDS[SPEEDS.length - 1] ? 'Slower' : 'Faster';
  };

  const physical = (e: KeyboardEvent): string | null => {
    const k = e.key;
    if (k === 'Shift') return null;
    if (k === 'CapsLock') {
      caps = !caps;
      showKey('CAPS', !caps);
      return null;
    }
    if (['Enter', 'Backspace', 'Delete', 'Escape', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(k))
      return k;
    if (k.length !== 1) return null;
    if (/[a-z]/i.test(k)) return caps ? k.toUpperCase() : k;
    const code = k.charCodeAt(0);
    return code >= 32 && code <= 126 ? k : null;
  };
  const visualFor = (name: string): { id: string; shift: boolean } | null => {
    const special: Record<string, string> = {
      Enter: 'RETURN',
      Backspace: 'DEL',
      Delete: 'DEL',
      Escape: 'BREAK',
      ArrowLeft: 'LEFT',
      ArrowRight: 'RIGHT',
      ArrowUp: 'UP',
      ArrowDown: 'DOWN',
    };
    if (special[name]) return { id: special[name], shift: false };
    return KEY_FOR_CHAR.get(name.toUpperCase() === name ? name : name.toUpperCase()) ?? KEY_FOR_CHAR.get(name) ?? null;
  };

  const focused = () => !!document.activeElement && rig.contains(document.activeElement);
  window.addEventListener('keydown', (e) => {
    if (!focused() || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Shift') {
      physShift = true;
      showKey('SHIFT', true);
      return;
    }
    if (e.key === 'Tab') return;
    const name = physical(e);
    e.preventDefault();
    if (!name) return;
    chip.wake();
    if (typist.active) {
      typist.stop();
      setHere(null, -1);
    }
    const v = visualFor(name);
    if (v) showKey(v.id, true);
    if (!e.repeat) hold(name);
    keyDown(name);
  });
  window.addEventListener('keyup', (e) => {
    if (e.key === 'Shift') {
      physShift = false;
      if (!shiftLatch) showKey('SHIFT', false);
    }
    const name = physical(e);
    if (e.key === 'CapsLock') return;
    if (!name) {
      if (e.key.length === 1) release(e.key);
      return;
    }
    const v = visualFor(name);
    if (v) showKey(v.id, false);
    release(name);
  });
  window.addEventListener('blur', () => {
    held.length = 0;
    keyEls.forEach((el) => el.classList.remove('down'));
  });

  rig.addEventListener('pointerdown', (e) => {
    chip.wake();
    if (!(e.target as HTMLElement).closest('button:not([data-key]), a')) {
      rig.focus({ preventScroll: true });
    }
    updateStatus();
  });
  rig.addEventListener('focusin', updateStatus);
  rig.addEventListener('focusout', () => window.setTimeout(updateStatus, 0));
  rig.addEventListener('paste', (e) => {
    const text = e.clipboardData?.getData('text') ?? '';
    if (!text) return;
    e.preventDefault();
    const lines = text
      .replace(/\r/g, '')
      .split('\n')
      .filter((l) => l.trim());
    if (!lines.length) return;
    typist.speed = 10;
    mode = 'paste';
    typist.plan(lines, { human: false, listing: false, breakFirst: machine.state === 'running' });
    updateStatus();
  });

  // The drawn keyboard.
  keyEls.forEach((el, id) => {
    const def = keyDefs.get(id);
    if (!def) return;
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      chip.wake();
      rig.focus({ preventScroll: true });
      if (typist.active) typist.stop();
      if (id === 'SHIFT' || id === 'SHIFTR') {
        shiftLatch = !shiftLatch;
        showKey('SHIFT', shiftLatch);
        showKey('SHIFTR', shiftLatch);
        return;
      }
      if (id === 'CAPS') {
        caps = !caps;
        showKey('CAPS', !caps);
        return;
      }
      if (id === 'SHIFTL2') return;
      el.classList.add('down');
      const names: Record<string, string> = {
        BREAK: 'Escape',
        DEL: 'Backspace',
        RETURN: 'Enter',
        LEFT: 'ArrowLeft',
        RIGHT: 'ArrowRight',
        UP: 'ArrowUp',
        DOWN: 'ArrowDown',
      };
      let name = names[id];
      if (!name && def.char !== undefined) {
        const isLetter = /^[A-Z]$/.test(def.char);
        if (isLetter) name = caps !== shiftLatch ? def.char : def.char.toLowerCase();
        else name = shiftLatch && def.shiftChar !== undefined ? def.shiftChar : def.char;
      }
      if (shiftLatch) {
        shiftLatch = false;
        showKey('SHIFT', false);
        showKey('SHIFTR', false);
      }
      if (!name) return;
      const up = () => {
        el.classList.remove('down');
        release(name);
        el.removeEventListener('pointerup', up);
        el.removeEventListener('pointerleave', up);
      };
      el.addEventListener('pointerup', up);
      el.addEventListener('pointerleave', up);
      hold(name);
      keyDown(name);
    });
  });

  // Magazine buttons.
  root.querySelectorAll<HTMLButtonElement>('[data-act][data-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const prog = PROGRAMS.find((p) => p.id === btn.dataset.id);
      if (!prog) return;
      chip.wake();
      if (active && active.id !== prog.id) setHere(null, -1);
      active = prog;
      const act = btn.dataset.act;
      mode = act === 'load' ? 'load' : 'type';
      if (act === 'type') {
        clearMarks(prog.id);
        typist.speed = 1;
        typist.plan(prog.source.split('\n'), {
          human: true,
          listing: true,
          breakFirst: machine.state === 'running',
          after: ['RUN'],
        });
      } else if (act === 'load') {
        typist.speed = 3;
        typist.plan([`LOAD "${prog.tape}"`], {
          human: true,
          listing: false,
          breakFirst: machine.state === 'running',
          after: ['RUN'],
        });
      } else if (act === 'self') {
        if (typist.active) typist.stop();
        clearMarks(prog.id);
      }
      rig.focus({ preventScroll: true });
      if (window.matchMedia('(max-width: 899px)').matches) rig.scrollIntoView({ behavior: 'smooth', block: 'start' });
      updateStatus();
    });
  });
  speedBtn?.addEventListener('click', () => {
    typist.speed = SPEEDS[(SPEEDS.indexOf(typist.speed) + 1) % SPEEDS.length];
    updateStatus();
  });
  stopBtn?.addEventListener('click', () => {
    typist.stop();
    setHere(null, -1);
    updateStatus();
  });
  volBtn?.addEventListener('click', () => {
    chip.wake();
    chip.setMuted(!chip.muted);
    volBtn.setAttribute('aria-pressed', String(chip.muted));
    rig.dataset.muted = chip.muted ? 'yes' : 'no';
  });

  // ------------------------------------------------------------ photographs
  root.querySelectorAll<HTMLCanvasElement>('canvas[data-photo]').forEach((c) => {
    const id = c.dataset.photo;
    const l = LISTINGS.find((x) => x.id === id);
    const o = ONE_LINERS.find((x) => x.tape.toLowerCase() === id);
    const src = l?.source ?? o?.source;
    const photo = l?.photo ?? o?.photo;
    if (!src || !photo) return;
    takePhoto(src, photo, c);
  });

  // ------------------------------------------------------------ power on
  screen.reset();
  screen.box(262, 2, 309, 4, 2);
  screen.box(262, 7, 309, 9, 6);
  screen.box(262, 12, 309, 14, 13);
  screen.print(' LINNET BASIC 1.2\n (C) 1983 LINNET MICRO LTD\n');
  screen.print(` ${machine.free} BYTES FREE\n\nREADY\n`);
  edBegin();
  updateStatus();

  // ------------------------------------------------------------ the frame
  let last = secs();
  let painted = -1;
  let lastCursor = false;
  let lastProof = '';
  const frame = () => {
    const now = secs();
    const dt = Math.min(0.1, Math.max(0, now - last));
    last = now;
    tape.tick(now);
    typist.tick(performance.now());
    if (machine.state === 'running') machine.run(Math.max(1, Math.round(dt * OPS_PER_SECOND)));
    // A program that keeps calling PAUSE is shown only while it waits, so a sprite
    // rubbed out and drawn again is never caught half done.
    const syncing = machine.state === 'running' && host.now() - machine.lastPause < 0.2;
    const atSync =
      !syncing || machine.block?.kind === 'pause' || machine.block?.kind === 'key' || machine.waitingForInput;
    if (machine.waitingForInput && !ed.active) edBegin();
    if (ed.active && pending.length && machine.state === 'ready') {
      for (const k of pending.splice(0)) keyDown(k);
    }
    const cursorOn = ed.active && Math.floor(now * 2.6) % 2 === 0;
    const stripes = tape.stripes(now);
    if (machine.running) proofUntil = 0;
    const p = proof && now < proofUntil ? proof : '';
    if (atSync && (screen.version !== painted || cursorOn !== lastCursor || stripes || p !== lastProof)) {
      paint(screen, img, { cursor: ed.active ? caretCell() : null, cursorOn, proof: p, tape: stripes });
      present();
      painted = screen.version;
      lastCursor = cursorOn;
      lastProof = p;
    }
    rig.dataset.run = machine.state === 'running' ? 'yes' : 'no';
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) chip.suspend();
    else {
      chip.resume();
      last = secs();
    }
  });

  // A handle for checks: drive the machine without the keyboard.
  if (new URLSearchParams(location.search).has('debug')) {
    (window as unknown as { linnet: unknown }).linnet = {
      machine,
      screen,
      typist,
      type: (text: string) => {
        for (const ch of text) keyDown(ch === '\n' ? 'Enter' : ch);
      },
      key: keyDown,
      checksum,
    };
  }
}

/** Run a listing for a few seconds on a Linnet nobody can see, and print the screen. */
function takePhoto(
  src: string,
  photo: { seconds: number; inputs?: string[]; held?: string },
  canvas: HTMLCanvasElement,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const s = new Screen();
  let t = 0;
  const inputs = [...(photo.inputs ?? [])];
  const host: Host = {
    screen: s,
    now: () => t,
    inkey: () => photo.held ?? '',
    getKey: () => '',
    anyKey: () => false,
    sound: () => {},
    backlog: () => 0,
    play: () => {},
    silence: () => {},
    tape: (_op, _name, done) => done('TAPE NOT FOUND'),
    catalog: () => [],
    edit: () => {},
  };
  const m = new Machine(host);
  m.setProgram(src);
  s.reset();
  m.enter('RUN');
  const step = 0.02;
  for (let k = 0; k < photo.seconds / step && m.state === 'running'; k++) {
    m.run(OPS_PER_SECOND * step);
    t += step;
    if (m.waitingForInput) {
      const a = inputs.shift();
      if (a === undefined) break;
      t += 9.4;
      s.print(a);
      s.newline();
      m.answer(a);
    }
  }
  // Take it at a moment the program waits for the picture, not halfway through drawing one.
  for (let g = 0; g < 400 && m.state === 'running' && m.block?.kind !== 'pause' && m.lastPause >= 0; g++) m.run(1);
  const img = ctx.createImageData(FULL_W, FULL_H);
  paint(s, img, {});
  ctx.putImageData(img, 0, 0);
}
