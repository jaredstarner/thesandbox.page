// The booklet: leaves hinged on a horizontal spine, turned by tapping, by
// dragging a page up or down, or from the keyboard. `pos` counts turned
// leaves and is fractional while one is in the air.

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

export class Book {
  readonly n: number;
  pos = 0;
  private leaves: HTMLElement[];
  private from = 0;
  private to = 0;
  private t0 = 0;
  private dur = 0;
  private raf = 0;
  private drag: {
    id: number;
    y0: number;
    t0: number;
    pos0: number;
    dir: 1 | -1;
    moved: boolean;
    last: number;
    lastT: number;
    v: number;
  } | null = null;
  private reduced = matchMedia('(prefers-reduced-motion: reduce)');
  /** Set when a drag ends, so the click that follows it doesn't turn another page. */
  private dragged = false;

  constructor(
    private root: HTMLElement,
    private book: HTMLElement,
    private onTurn: (spread: number) => void,
  ) {
    this.leaves = [...book.querySelectorAll<HTMLElement>('[data-leaf]')];
    this.n = this.leaves.length;
    this.apply();
    this.bindPointer();
    this.bindKeys();
  }

  get spread(): number {
    return Math.round(this.to);
  }

  go(target: number): void {
    const t = clamp(Math.round(target), 0, this.n);
    if (t === this.to && !this.raf && this.pos === t) return;
    this.from = this.pos;
    this.to = t;
    this.t0 = performance.now();
    const span = Math.abs(t - this.pos);
    this.dur = this.reduced.matches ? 1 : 520 + 260 * Math.min(span, 3);
    this.onTurn(t);
    if (!this.raf) this.raf = requestAnimationFrame(this.tick);
  }

  next(): void {
    this.go(this.to + 1);
  }

  prev(): void {
    this.go(this.to - 1);
  }

  private tick = (now: number) => {
    const k = clamp((now - this.t0) / this.dur, 0, 1);
    this.pos = this.from + (this.to - this.from) * easeInOut(k);
    this.apply();
    if (k < 1) this.raf = requestAnimationFrame(this.tick);
    else this.raf = 0;
  };

  /** Pose every leaf for the current `pos`. */
  apply(): void {
    const { pos, n } = this;
    for (let i = 0; i < n; i++) {
      const f = clamp(pos - i, 0, 1);
      const leaf = this.leaves[i];
      leaf.style.transform = `rotateX(${(f * 180).toFixed(2)}deg)`;
      const moving = f > 0 && f < 1;
      leaf.style.zIndex = String(moving ? 3 * n : f >= 0.5 ? n + i + 1 : n - i);
      leaf.style.setProperty('--shade', (Math.sin(f * Math.PI) * 0.9).toFixed(3));
    }
    this.root.style.setProperty('--open', clamp(pos, 0, 1).toFixed(4));
    this.root.style.setProperty('--top-shadow', clamp(pos * 1.6 - 0.6, 0, 1).toFixed(3));
  }

  private bindPointer(): void {
    const book = this.book;
    book.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || this.drag) return;
      this.dragged = false;
      const target = e.target as Element;
      if (target.closest('a, button')) return;
      const rect = book.getBoundingClientRect();
      const ph = rect.height / 2;
      const spineY = rect.top + ph;
      const below = e.clientY > spineY;
      // Below the spine turns forward, above turns back.
      const dir: 1 | -1 = below ? 1 : -1;
      if ((dir === 1 && this.to >= this.n) || (dir === -1 && this.to <= 0)) return;
      this.drag = {
        id: e.pointerId,
        y0: e.clientY,
        t0: performance.now(),
        pos0: this.to,
        dir,
        moved: false,
        last: e.clientY,
        lastT: performance.now(),
        v: 0,
      };
      book.setPointerCapture(e.pointerId);
    });
    book.addEventListener('pointermove', (e) => {
      const d = this.drag;
      if (!d || e.pointerId !== d.id) return;
      const dy = e.clientY - d.y0;
      if (!d.moved && Math.abs(dy) < 7) return;
      if (!d.moved) {
        d.moved = true;
        cancelAnimationFrame(this.raf);
        this.raf = 0;
      }
      const ph = this.book.getBoundingClientRect().height / 2;
      // A full turn takes a drag of about two page heights; the free edge follows the finger.
      const f = clamp((-dy * d.dir) / (ph * 1.7), 0, 1);
      this.pos = d.pos0 + f * d.dir;
      const now = performance.now();
      const dt = Math.max(1, now - d.lastT);
      d.v = ((e.clientY - d.last) / dt) * -d.dir;
      d.last = e.clientY;
      d.lastT = now;
      this.apply();
    });
    const end = (e: PointerEvent) => {
      const d = this.drag;
      if (!d || e.pointerId !== d.id) return;
      this.drag = null;
      // A tap is left to the click handler, which keyboards and assistive tools also reach.
      if (!d.moved) return;
      this.dragged = true;
      const f = Math.abs(this.pos - d.pos0);
      const flick = d.v > 0.5 ? 1 : d.v < -0.5 ? -1 : 0;
      const done = flick === 1 || (flick === 0 && f > 0.4);
      this.to = d.pos0;
      this.go(done ? d.pos0 + d.dir : d.pos0);
    };
    book.addEventListener('pointerup', end);
    book.addEventListener('pointercancel', end);
    book.addEventListener('click', (e) => {
      if (this.dragged) {
        this.dragged = false;
        return;
      }
      if ((e.target as Element).closest('a, button')) return;
      // Below the spine turns on, above turns back; a click with no position (a keyboard or a script) turns on.
      const rect = book.getBoundingClientRect();
      const below = e.detail === 0 || e.clientY > rect.top + rect.height / 2;
      if (below) this.next();
      else this.prev();
    });
  }

  private bindKeys(): void {
    window.addEventListener('keydown', (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const el = document.activeElement;
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) return;
      const key = e.key;
      if (key === 'ArrowRight' || key === 'ArrowDown' || key === 'PageDown') this.next();
      else if (key === 'ArrowLeft' || key === 'ArrowUp' || key === 'PageUp') this.prev();
      else if (key === 'Home') this.go(0);
      else if (key === 'End') this.go(this.n);
      else return;
      e.preventDefault();
    });
  }
}
