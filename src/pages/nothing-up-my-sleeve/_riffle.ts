// The riffle seen from the edge of the table: two packets tipped up on their outer ends, letting their cards fall flat
// one at a time. The gaps left on each side are a record of exactly how the visitor shuffled.

import { INK } from './_faces';

export type Side = 'l' | 'r';

interface Bar {
  side: Side;
  /** Place in the finished pile, bottom first, once it has fallen. */
  at: number;
  x: number;
  y: number;
  a: number;
  jog: number;
}

const TILT = 0.3;
const HZ = 24;

export class Riffle {
  readonly el = document.createElement('canvas');
  readonly drops: Side[] = [];
  /** What is left to fall on each side, bottom card first. */
  private packs: Record<Side, Bar[]>;
  private fallen: Bar[] = [];
  private press: Side | null = null;
  private debt = 0;
  private w = 0;
  private h = 0;
  /** 0 while the halves are apart, 1 when pushed together. */
  private squared = 0;
  private squaring = false;
  onDrop: () => void = () => {};
  onEmpty: () => void = () => {};
  /** Colours for the cards in falling order, for the notes that explain it. */
  tint: ((i: number) => string) | null = null;

  constructor(
    left: number,
    right: number,
    readonly count = left + right,
  ) {
    const pack = (side: Side, n: number) =>
      Array.from({ length: n }, (): Bar => ({ side, at: -1, x: 0, y: 0, a: 0, jog: (Math.random() - 0.5) * 2 }));
    this.packs = { l: pack('l', left), r: pack('r', right) };
    this.el.className = 'riffle';
  }

  resize(w: number, h: number) {
    const dpr = Math.min(3, devicePixelRatio || 1);
    this.w = w;
    this.h = h;
    this.el.width = Math.round(w * dpr);
    this.el.height = Math.round(h * dpr);
    this.el.style.width = `${w}px`;
    this.el.style.height = `${h}px`;
    this.place(Infinity);
    this.draw();
  }

  get left() {
    return this.packs.l.length;
  }
  get right() {
    return this.packs.r.length;
  }

  hold(side: Side | null) {
    if (side && !this.press) this.debt = 1000 / HZ;
    this.press = side;
  }

  /** Let one card go. When that side has run out, the other side's card falls instead. */
  drop(side: Side): boolean {
    const from = this.packs[side].length ? side : side === 'l' ? 'r' : 'l';
    const bar = this.packs[from].shift();
    if (!bar) return false;
    bar.at = this.fallen.length;
    this.fallen.push(bar);
    this.drops.push(from);
    this.onDrop();
    if (!this.left && !this.right) {
      this.press = null;
      this.onEmpty();
    }
    return true;
  }

  square() {
    this.squaring = true;
  }

  private get gauge() {
    const barW = Math.min(330 * Math.max(1, this.h / 560), this.w * 0.46);
    const pitch = Math.min(14, (this.h * 0.8) / this.count);
    return { barW, pitch, floor: this.h / 2 + (this.count * pitch) / 2 + this.h * 0.03 };
  }

  private target(b: Bar, j: number): { x: number; y: number; a: number } {
    const { barW, pitch, floor } = this.gauge;
    const s = b.side === 'l' ? -1 : 1;
    const mid = this.w / 2;
    const apart = barW * 0.31 * (1 - this.squared);
    if (b.at >= 0) return { x: mid + s * apart + b.jog * (1 - this.squared), y: floor - (b.at + 0.5) * pitch, a: 0 };
    // Still in the hand: tipped up about its outer end, which rests on the pile so far.
    const top = floor - this.fallen.length * pitch;
    const out = { x: mid + s * (apart + barW / 2), y: top - pitch / 2 };
    const up = (j + 0.5) * pitch * 0.92;
    const inward = -s * (barW / 2);
    return {
      x: out.x + inward * Math.cos(TILT),
      y: out.y - Math.sin(TILT) * (barW / 2) - up,
      a: s * TILT,
    };
  }

  private place(dt: number) {
    const k = dt === Infinity ? 1 : Math.min(1, dt / 48);
    const go = (b: Bar, j: number) => {
      const t = this.target(b, j);
      b.x += (t.x - b.x) * k;
      b.y += (t.y - b.y) * k;
      b.a += (t.a - b.a) * k;
    };
    this.fallen.forEach((b) => go(b, 0));
    this.packs.l.forEach(go);
    this.packs.r.forEach(go);
  }

  step(dt: number) {
    if (this.press) {
      this.debt += dt;
      while (this.press && this.debt >= 1000 / HZ) {
        this.debt -= 1000 / HZ;
        if (!this.drop(this.press)) this.press = null;
      }
    }
    if (this.squaring) this.squared += (1 - this.squared) * Math.min(1, dt / 130);
    this.place(dt);
    this.draw();
  }

  draw() {
    const g = this.el.getContext('2d')!;
    const dpr = this.el.width / this.w;
    const { barW, pitch, floor } = this.gauge;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, this.w, this.h);
    g.fillStyle = 'rgb(7 10 48 / 0.35)';
    g.beginPath();
    g.ellipse(this.w / 2, floor + 5, barW * (0.92 - 0.3 * this.squared), 7, 0, 0, Math.PI * 2);
    g.fill();
    const thick = Math.max(2, pitch - 1.1);
    const bar = (b: Bar) => {
      g.save();
      g.translate(b.x, b.y);
      g.rotate(b.a);
      g.fillStyle = this.tint && b.at >= 0 ? this.tint(b.at) : INK.stock;
      g.beginPath();
      g.roundRect(-barW / 2, -thick / 2, barW, thick, Math.min(1.6, thick / 2));
      g.fill();
      g.fillStyle = 'rgb(23 21 60 / 0.16)';
      g.fillRect(-barW / 2 + 1, thick / 2 - Math.max(0.8, thick * 0.26), barW - 2, Math.max(0.8, thick * 0.26));
      g.restore();
    };
    this.fallen.forEach(bar);
    this.packs.l.forEach(bar);
    this.packs.r.forEach(bar);
  }
}
