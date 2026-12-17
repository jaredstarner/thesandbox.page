// The table and everything lying on it. A scene describes where its cards belong right now as a function; the table
// moves them there, and calls the same function again when the window changes size.

import type { Card } from './_tricks';
import { RATIO, type Deck } from './_faces';

/** Thrown into a scene that has been walked out on. */
export class Walkout extends Error {}

export interface Pose {
  /** Centre, in pixels from the middle of the table. */
  x: number;
  y: number;
  /** Degrees. */
  r?: number;
  /** Width in pixels. */
  w: number;
  up?: boolean;
  z?: number;
  /** Cards inside a pile cast no shadow of their own. */
  flat?: boolean;
  fade?: number;
}

export interface Placed {
  piece: Piece;
  pose: Pose;
}

export interface MoveOptions {
  ms?: number;
  /** Milliseconds between one card's start and the next. */
  stagger?: number;
  delay?: (piece: Piece, i: number) => number;
  /** How far the card rises off the table on the way, 0 to 1. */
  lift?: number;
  /** Extra height at the middle of the path, in pixels. */
  arc?: number;
  land?: (piece: Piece, i: number) => void;
  ease?: (t: number) => number;
}

interface State {
  x: number;
  y: number;
  r: number;
  w: number;
  /** 0 face down, 1 face up. */
  up: number;
  fade: number;
}

interface Flight {
  from: State | null;
  to: State;
  z: number;
  flat: boolean;
  wait: number;
  t: number;
  ms: number;
  lift: number;
  arc: number;
  ease: (t: number) => number;
  done: () => void;
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const easeOut = (t: number) => 1 - (1 - t) ** 3;
export const easeInOut = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

/** Cards narrower than this show the big single index instead of the full face. */
const MINI = 46;

export class Piece {
  readonly el = document.createElement('div');
  state: State = { x: 0, y: 0, r: 0, w: 100, up: 0, fade: 1 };
  flight: Flight | null = null;
  z = 0;
  private shown = '';

  constructor(
    readonly key: string,
    /** Height over width of this piece; torn halves are squat. */
    readonly ratio: number,
    /** Painted the first time the card is turned up, by when the lettering has loaded. */
    private readonly full: () => HTMLCanvasElement,
    private readonly small: (() => HTMLCanvasElement) | null,
    private readonly back: HTMLCanvasElement | null,
    readonly card: Card | null,
  ) {
    this.el.className = back ? 'piece half' : 'piece';
    this.el.setAttribute('aria-hidden', 'true');
  }

  draw() {
    const { x, y, r, w, up, fade } = this.state;
    const f = this.flight;
    const p = f && f.from && f.t > 0 ? Math.min(1, f.t / f.ms) : 0;
    const air = f ? Math.sin(Math.PI * p) : 0;
    const height = air * (f?.lift ?? 0);
    const turn = up < 0.5 ? up * 180 : up * 180 - 180;
    // Raster at the larger end of a resize, so a growing card is never blurred.
    const size = f?.from ? Math.max(f.from.w, f.to.w) : w;
    const h = size * this.ratio;
    const s = this.el.style;
    s.width = `${size}px`;
    s.height = `${h}px`;
    s.opacity = fade < 1 ? String(Math.max(0, fade)) : '';
    s.transform =
      `translate3d(${(x - size / 2).toFixed(2)}px, ${(y - h / 2 - air * (f?.arc ?? 0)).toFixed(2)}px, 0) ` +
      `rotate(${r.toFixed(2)}deg) rotateY(${turn.toFixed(1)}deg) scale(${((w / size) * (1 + height * 0.07)).toFixed(4)})`;
    this.el.classList.toggle('air', height > 0.25);
    const want = up < 0.5 ? 'back' : w < MINI && this.small ? 'mini' : 'face';
    if (want !== this.shown) {
      this.shown = want;
      this.el.classList.toggle('down', want === 'back');
      if (want === 'back') this.el.replaceChildren(...(this.back ? [this.back] : []));
      else this.el.replaceChildren(want === 'mini' ? this.small!() : this.full());
    }
  }
}

export class Table {
  /** The clear part of the table in pixels, kept current, and where its middle falls on the whole page. */
  w = 800;
  h = 500;
  ox = 0;
  oy = 0;
  /** Everything runs this much faster; checks use it. */
  speed = 1;
  readonly pieces = new Set<Piece>();
  private plan: (() => Placed[]) | null = null;
  private timers: { left: number; go: () => void; stop: (e: Error) => void }[] = [];
  private frames = new Set<(dt: number) => void>();
  private waiting = new Set<(e: Error) => void>();
  private last = 0;
  private calm = matchMedia('(prefers-reduced-motion: reduce)');

  constructor(
    /** Covers the whole page, so a card can cross it. */
    readonly el: HTMLElement,
    /** An empty box the page lays out; poses are measured from its middle. */
    readonly felt: HTMLElement,
    readonly deck: Deck,
  ) {
    this.measure();
    const changed = () => {
      const { w, h, ox, oy } = this;
      this.measure();
      if (w === this.w && h === this.h && ox === this.ox && oy === this.oy) return;
      this.settle();
      for (const f of this.resized) f();
    };
    const watch = new ResizeObserver(changed);
    watch.observe(el);
    watch.observe(felt);
    const tick = (now: number) => {
      const dt = Math.min(50, Math.max(0, now - this.last)) * this.speed;
      this.last = now;
      this.step(dt);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame((now) => {
      this.last = now;
      requestAnimationFrame(tick);
    });
  }

  readonly resized = new Set<() => void>();

  /** Read the felt's box again; scenes call this when they change the layout themselves. */
  measure() {
    const page = this.el.getBoundingClientRect();
    const box = this.felt.getBoundingClientRect();
    this.w = box.width;
    this.h = box.height;
    this.ox = box.left - page.left + box.width / 2;
    this.oy = box.top - page.top + box.height / 2;
  }

  /** A pointer's place, measured the way poses are. */
  local(e: { clientX: number; clientY: number }) {
    const page = this.el.getBoundingClientRect();
    return { x: e.clientX - page.left - this.ox, y: e.clientY - page.top - this.oy };
  }

  /** Cards grow with the room there is, once there is more than a laptop's worth. */
  get k() {
    return Math.max(1, Math.min(1.75, this.h / 560));
  }

  get narrow() {
    return this.w < 720;
  }

  /* ------------------------------------------------------------------------------------------------------- time */

  step(dt: number) {
    for (const t of [...this.timers]) {
      t.left -= dt;
      if (t.left <= 0) {
        this.timers.splice(this.timers.indexOf(t), 1);
        t.go();
      }
    }
    for (const f of [...this.frames]) f(dt);
    for (const p of this.pieces) {
      const f = p.flight;
      if (!f) continue;
      if (f.wait > 0) {
        f.wait -= dt;
        if (f.wait > 0) continue;
      }
      if (!f.from) {
        f.from = { ...p.state };
        p.el.style.willChange = 'transform';
        if (f.lift) p.el.style.zIndex = String(2000 + f.z);
        p.el.classList.toggle('flat', f.flat && !f.lift);
      }
      f.t += dt;
      const t = Math.min(1, f.t / f.ms);
      const e = f.ease(t);
      const a = f.from;
      const b = f.to;
      p.state = {
        x: mix(a.x, b.x, e),
        y: mix(a.y, b.y, e),
        r: mix(a.r, b.r, e),
        w: mix(a.w, b.w, e),
        up: mix(a.up, b.up, easeInOut(t)),
        fade: mix(a.fade, b.fade, e),
      };
      if (!f.lift && t > 0.4) p.el.style.zIndex = String(f.z);
      if (t === 1) {
        p.flight = null;
        p.state = { ...b };
        p.z = f.z;
        p.el.style.zIndex = String(f.z);
        p.el.style.willChange = '';
        p.el.classList.toggle('flat', f.flat);
        p.draw();
        f.done();
      } else p.draw();
    }
  }

  /** Run on every frame until the returned function is called or the scene ends. */
  onFrame(f: (dt: number) => void): () => void {
    this.frames.add(f);
    return () => this.frames.delete(f);
  }

  wait(ms: number): Promise<void> {
    return new Promise((go, stop) => this.timers.push({ left: ms, go, stop }));
  }

  /** A promise that a walkout breaks, for anything that waits on the visitor. */
  until<T>(start: (go: (value: T) => void) => (() => void) | void): Promise<T> {
    const promise = new Promise<T>((resolve, reject) => {
      let clean: (() => void) | void = undefined;
      let over = false;
      const end = () => {
        over = true;
        this.waiting.delete(stop);
        clean?.();
      };
      const stop = (e: Error) => {
        end();
        reject(e);
      };
      this.waiting.add(stop);
      clean = start((value) => {
        if (over) return;
        end();
        resolve(value);
      });
    });
    // Some moves are sent off and never waited for; a walkout is no news to them.
    promise.catch(() => undefined);
    return promise;
  }

  /** Break every promise the current scene is waiting on. */
  walkout() {
    const e = new Walkout();
    const timers = this.timers;
    this.timers = [];
    this.frames.clear();
    for (const t of timers) t.stop(e);
    for (const stop of [...this.waiting]) stop(e);
    this.plan = null;
  }

  /* ----------------------------------------------------------------------------------------------------- moving */

  add(piece: Piece, pose: Pose): Piece {
    this.pieces.add(piece);
    this.el.append(piece.el);
    this.place(piece, pose);
    return piece;
  }

  remove(pieces: Iterable<Piece>) {
    for (const p of [...pieces]) {
      p.flight?.done();
      p.el.remove();
      this.pieces.delete(p);
    }
  }

  clear() {
    this.remove(this.pieces);
    this.plan = null;
  }

  private goal(pose: Pose): State {
    return {
      x: pose.x + this.ox,
      y: pose.y + this.oy,
      r: pose.r ?? 0,
      w: pose.w,
      up: pose.up ? 1 : 0,
      fade: pose.fade ?? 1,
    };
  }

  /** Put a card somewhere at once. */
  place(piece: Piece, pose: Pose) {
    piece.flight = null;
    piece.state = this.goal(pose);
    piece.z = pose.z ?? 0;
    piece.el.style.zIndex = String(piece.z);
    piece.el.classList.toggle('flat', !!pose.flat);
    piece.draw();
  }

  /** Say where everything belongs without moving it, for a scene that sends its cards off one at a time. */
  keep(plan: () => Placed[]) {
    this.plan = plan;
  }

  private launch(piece: Piece, pose: Pose, i: number, o: MoveOptions, done: () => void) {
    const calm = this.calm.matches;
    piece.flight?.done();
    piece.flight = {
      from: null,
      to: this.goal(pose),
      z: pose.z ?? 0,
      flat: !!pose.flat,
      wait: (o.delay?.(piece, i) ?? i * (o.stagger ?? 0)) * (calm ? 0.6 : 1),
      t: 0,
      ms: (o.ms ?? 520) * (calm ? 0.5 : 1),
      lift: calm ? 0 : (o.lift ?? 0),
      arc: calm ? 0 : (o.arc ?? 0),
      ease: o.ease ?? easeOut,
      done: () => {
        o.land?.(piece, i);
        done();
      },
    };
  }

  /** Send one card somewhere, leaving the rest alone. */
  send(piece: Piece, pose: Pose, o: MoveOptions = {}): Promise<void> {
    return this.until<void>((go) => this.launch(piece, pose, 0, o, go));
  }

  /** Move the cards to where `plan` says, and keep them there through any resize. */
  arrange(plan: () => Placed[], o: MoveOptions = {}): Promise<void> {
    this.plan = plan;
    const placed = plan();
    return this.until<void>((go) => {
      let left = placed.length;
      if (!left) go();
      placed.forEach(({ piece, pose }, i) =>
        this.launch(piece, pose, i, o, () => {
          if (--left === 0) go();
        }),
      );
    });
  }

  /** Put everything where it belongs at once. */
  settle() {
    if (!this.plan) return;
    for (const { piece, pose } of this.plan()) {
      const f = piece.flight;
      this.place(piece, pose);
      f?.done();
    }
  }

  /* ------------------------------------------------------------------------------------------------------ cards */

  cardPiece(c: Card): Piece {
    return new Piece(
      `card-${c.id}`,
      RATIO,
      () => this.deck.face(c),
      () => this.deck.mini(c),
      null,
      c,
    );
  }
}

/** A squared-up pile: each card sits a hair above the last. `i` counts from the bottom. */
export const inPile = (i: number, n: number, x: number, y: number, w: number, up = false, z = 0): Pose => ({
  x: x - i * 0.22,
  y: y - i * 0.34,
  w,
  up,
  z: z + i,
  flat: i > 0 && i < n,
});
