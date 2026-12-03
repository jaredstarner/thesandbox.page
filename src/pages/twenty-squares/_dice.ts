// Four tetrahedral dice built from CSS 3D triangles. Two tips of each are
// inlaid; a throw decides which dice land with an inlaid tip up, then each die
// tumbles through the air and settles into a pose that shows that result.

import type { Layout } from './_layout';

type V3 = [number, number, number];
type M3 = [V3, V3, V3]; // rows

const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => mul(a, 1 / Math.hypot(a[0], a[1], a[2]));
const apply = (m: M3, v: V3): V3 => [dot(m[0], v), dot(m[1], v), dot(m[2], v)];
const matmul = (a: M3, b: M3): M3 =>
  a.map((row) => [0, 1, 2].map((j) => row[0] * b[0][j] + row[1] * b[1][j] + row[2] * b[2][j])) as M3;

function axisAngle(axis: V3, angle: number): M3 {
  const [x, y, z] = norm(axis);
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const t = 1 - c;
  return [
    [t * x * x + c, t * x * y - s * z, t * x * z + s * y],
    [t * x * y + s * z, t * y * y + c, t * y * z - s * x],
    [t * x * z - s * y, t * y * z + s * x, t * z * z + c],
  ];
}

/** Half a turn about the line through the middles of edge 0-k and its opposite: swaps tip 0 and tip k. */
function swapTo(v: V3[], k: number): M3 {
  if (k === 0) {
    return [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ];
  }
  return axisAngle(add(v[0], v[k]), Math.PI);
}

// Light falls from the lamp at the upper left of the room, from above.
const TOWARD_LAMP = norm([-0.62, -0.78, 1.25]);
const BONE: V3 = [233, 220, 192];

let grain = '';
/** Fine specks and a few growth lines, laid over the bone's colour. */
function boneGrain(): string {
  if (grain) return grain;
  const c = document.createElement('canvas');
  c.width = c.height = 96;
  const ctx = c.getContext('2d')!;
  for (let i = 0; i < 900; i++) {
    const a = Math.random() * 0.1;
    ctx.fillStyle = Math.random() < 0.7 ? `rgba(110, 84, 50, ${a})` : `rgba(255, 250, 238, ${a})`;
    ctx.fillRect(Math.random() * 96, Math.random() * 96, 1 + Math.random(), 1 + Math.random());
  }
  ctx.strokeStyle = 'rgba(120, 92, 56, 0.12)';
  ctx.lineWidth = 0.8;
  for (let i = 0; i < 5; i++) {
    ctx.beginPath();
    const y = Math.random() * 96;
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(32, y + (Math.random() - 0.5) * 20, 64, y + (Math.random() - 0.5) * 20, 96, y);
    ctx.stroke();
  }
  grain = c.toDataURL();
  return grain;
}

interface Die {
  el: HTMLElement;
  faces: { el: HTMLElement; normal: V3 }[];
  shadow: HTMLElement;
  pos: { x: number; y: number };
  rot: M3;
  up: boolean;
}

export class Dice {
  private dice: Die[] = [];
  private layout: Layout | null = null;
  private verts: V3[] = [];
  private edge = 40;
  private height = 30;
  private contact: (strength: number) => void;
  private reduced = matchMedia('(prefers-reduced-motion: reduce)');

  constructor(layer: HTMLElement, contact: (strength: number) => void) {
    this.contact = contact;
    for (let i = 0; i < 4; i++) {
      const shadow = document.createElement('i');
      shadow.className = 'die-shadow';
      const el = document.createElement('div');
      el.className = 'die';
      const faces = [0, 1, 2, 3].map(() => {
        const f = document.createElement('i');
        f.className = 'face';
        el.append(f);
        return { el: f, normal: [0, 0, 1] as V3 };
      });
      layer.append(shadow, el);
      this.dice.push({ el, faces, shadow, pos: { x: 0, y: 0 }, rot: swapTo([], 0), up: false });
    }
  }

  setLayout(l: Layout) {
    const first = !this.layout;
    this.layout = l;
    const a = l.u * (l.portrait ? 0.6 : 0.64);
    this.edge = a;
    const H = a * Math.sqrt(2 / 3);
    this.height = H;
    const rb = a / Math.sqrt(3);
    const ring = (deg: number): V3 => [
      rb * Math.cos((deg * Math.PI) / 180),
      rb * Math.sin((deg * Math.PI) / 180),
      -H / 4,
    ];
    // Tips 0 and 1 are the inlaid ones.
    this.verts = [[0, 0, (3 * H) / 4], ring(-90), ring(30), ring(150)];
    const w = a;
    const h = (a * Math.sqrt(3)) / 2;
    for (const die of this.dice) {
      die.faces.forEach((face, i) => {
        const ids = [0, 1, 2, 3].filter((j) => j !== i);
        const A = ids[0];
        let [B, C] = [ids[1], ids[2]];
        const centre = mul(add(add(this.verts[A], this.verts[B]), this.verts[C]), 1 / 3);
        const frame = (b: number, c: number) => {
          const ex = mul(sub(this.verts[c], this.verts[b]), 1 / w);
          const ey = mul(add(sub(this.verts[b], this.verts[A]), mul(ex, w / 2)), 1 / h);
          return { ex, ey, ez: norm(cross(ex, ey)) };
        };
        let f = frame(B, C);
        if (dot(f.ez, centre) < 0) {
          [B, C] = [C, B];
          f = frame(B, C);
        }
        const O = sub(this.verts[B], mul(f.ey, h));
        face.normal = norm(centre);
        const el = face.el;
        el.style.width = `${w}px`;
        el.style.height = `${h}px`;
        el.style.transform = `matrix3d(${f.ex.join(',')},0,${f.ey.join(',')},0,${f.ez.join(',')},0,${O.join(',')},1)`;
        const mark = (v: number, at: string) =>
          v <= 1
            ? `radial-gradient(circle at ${at}, #f4e7c4 0 ${a * 0.07}px, #3456b8 ${a * 0.085}px ${a * 0.22}px, #1a2c66 ${a * 0.235}px, transparent ${a * 0.245}px)`
            : '';
        const marks = [mark(A, '50% 0%'), mark(B, '0% 100%'), mark(C, '100% 100%')].filter(Boolean);
        el.style.backgroundImage = [
          ...marks,
          'linear-gradient(170deg, rgba(255,255,255,0.18), rgba(255,255,255,0) 40%, rgba(60,40,20,0.12))',
          `url(${boneGrain()})`,
        ].join(',');
        el.style.backgroundSize = `${marks.map(() => 'auto').join(',')}${marks.length ? ',' : ''}auto, ${a * 0.9}px`;
      });
    }
    if (first) {
      const spots = this.spots();
      this.dice.forEach((die, i) => {
        die.pos = spots[i];
        die.up = i % 2 === 0;
        die.rot = this.rest(die.up);
      });
    } else {
      // Keep the dice where they lie, scaled to the new table.
      const spots = this.spots();
      this.dice.forEach((die, i) => (die.pos = spots[i]));
    }
    this.dice.forEach((d) => this.draw(d, 0));
  }

  /** Four resting places inside the dice ground, kept apart. */
  private spots() {
    const l = this.layout!;
    const r = l.dice;
    const pad = this.edge * 0.75;
    const out: { x: number; y: number }[] = [];
    let tries = 0;
    while (out.length < 4 && tries < 400) {
      tries++;
      const p = { x: r.x + pad + Math.random() * (r.w - 2 * pad), y: r.y + pad + Math.random() * (r.h - 2 * pad) };
      if (out.every((o) => Math.hypot(o.x - p.x, o.y - p.y) > this.edge * 1.5)) out.push(p);
    }
    while (out.length < 4) out.push({ x: r.x + r.w * (0.2 + out.length * 0.2), y: r.y + r.h / 2 });
    return out;
  }

  private rest(up: boolean): M3 {
    const k = up ? (Math.random() < 0.5 ? 0 : 1) : Math.random() < 0.5 ? 2 : 3;
    const yaw = axisAngle([0, 0, 1], Math.random() * Math.PI * 2);
    return matmul(yaw, swapTo(this.verts, k));
  }

  private draw(d: Die, z: number) {
    const r = d.rot;
    const lift = this.height / 4 + z;
    // CSS matrix3d is column-major: columns are the images of x, y, z.
    d.el.style.transform = `matrix3d(${r[0][0]},${r[1][0]},${r[2][0]},0,${r[0][1]},${r[1][1]},${r[2][1]},0,${r[0][2]},${r[1][2]},${r[2][2]},0,${d.pos.x},${d.pos.y},${lift},1)`;
    for (const f of d.faces) {
      const n = apply(r, f.normal);
      const lit = 0.66 + 0.42 * Math.max(0, dot(n, TOWARD_LAMP)) + 0.06 * Math.max(0, n[2]);
      f.el.style.backgroundColor = `rgb(${BONE.map((c) => Math.min(255, Math.round(c * lit))).join(',')})`;
    }
    const u = this.layout?.u ?? 100;
    const s = 1 + (z / u) * 0.5;
    const off = z * 0.55;
    d.shadow.style.transform = `translate3d(${d.pos.x + off * 0.62}px, ${d.pos.y + off * 0.78}px, 0.5px) translate(-50%, -50%) scale(${s})`;
    d.shadow.style.opacity = String(Math.max(0.12, 0.7 - z / (u * 3)));
    d.shadow.style.width = d.shadow.style.height = `${this.edge * 1.05}px`;
  }

  /** Throws the dice for `side`; resolves once they lie still. */
  throw(results: boolean[], side: 0 | 1): Promise<void> {
    const l = this.layout!;
    const spots = this.spots();
    const quick = this.reduced.matches;
    const duration = quick ? 420 : 1250;
    const u = l.u;
    const plans = this.dice.map((d, i) => {
      const from = l.throwFrom[side];
      const start = {
        x: from.x + (Math.random() - 0.5) * u * 1.2,
        y: from.y + (Math.random() - 0.5) * u * 1.2,
      };
      d.up = results[i];
      const rest = this.rest(results[i]);
      const axis = norm([Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5]);
      const turns = (quick ? 0.6 : 2.2 + Math.random() * 1.4) * Math.PI * 2;
      const delay = Math.random() * (quick ? 40 : 110);
      const hits = [0.36, 0.6, 0.76, 0.87];
      return { d, start, end: spots[i], rest, axis, turns, delay, hits, heard: 0 };
    });
    return new Promise((resolve) => {
      const t0 = performance.now();
      const step = (now: number) => {
        let done = true;
        for (const p of plans) {
          const t = Math.min(1, Math.max(0, (now - t0 - p.delay) / duration));
          if (t < 1) done = false;
          const travel = 1 - (1 - Math.min(1, t / 0.82)) ** 2;
          p.d.pos = {
            x: p.start.x + (p.end.x - p.start.x) * travel,
            y: p.start.y + (p.end.y - p.start.y) * travel,
          };
          const [a, b, c, e] = p.hits;
          const arc = (s: number, h: number) => 4 * h * s * (1 - s);
          let z = 0;
          if (quick) z = t < 0.6 ? u * 0.6 * (1 - (t / 0.6) ** 2) : 0;
          else if (t < a) z = u * 2.4 * (1 - (t / a) ** 2);
          else if (t < b) z = arc((t - a) / (b - a), u * 0.5);
          else if (t < c) z = arc((t - b) / (c - b), u * 0.15);
          else if (t < e) z = arc((t - c) / (e - c), u * 0.04);
          // A knock for each landing, loudest first.
          const passed = quick ? (t >= 0.6 ? 1 : 0) : p.hits.filter((h) => t >= h).length;
          while (p.heard < passed) {
            this.contact([1, 0.55, 0.3, 0.14][p.heard] ?? 0.1);
            p.heard++;
          }
          const settle = Math.min(1, t / 0.9);
          const spin = p.turns * (1 - settle) ** 2.2;
          p.d.rot = matmul(p.rest, axisAngle(p.axis, spin));
          this.draw(p.d, z);
        }
        if (!done) requestAnimationFrame(step);
        else resolve();
      };
      requestAnimationFrame(step);
    });
  }

  /** Marks the dice whose inlaid tip points up. */
  show(lit: boolean) {
    for (const d of this.dice) d.el.classList.toggle('dim', lit && !d.up);
  }
}
