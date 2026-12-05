// Everything above the water, drawn from straight above in Canvas 2D: wakes,
// shadows thrown by a low afternoon sun, the marks and committee boat, and
// each dinghy as a small 3D model (heeled hull, hiking sailor, a sail with
// camber and twist) projected onto the sea.

import { BOOM_LENGTH, type Boat, GOOSENECK, MAST_HEIGHT, MAST_X } from './_boat';
import { COURSE, type Entry, type Flags, type Race } from './_race';

export interface View {
  cx: number;
  cy: number;
  /** CSS pixels per metre. */
  scale: number;
  w: number;
  h: number;
  dpr: number;
}

export interface WakePoint {
  x: number;
  y: number;
  bx: number;
  by: number;
  h: number;
  u: number;
  t: number;
}

/** Direction toward the sun: low in the south-west, late afternoon. */
const SUN_AZ = (232 * Math.PI) / 180;
const SUN_EL = (44 * Math.PI) / 180;
export const SUN: [number, number, number] = [
  Math.sin(SUN_AZ) * Math.cos(SUN_EL),
  Math.cos(SUN_AZ) * Math.cos(SUN_EL),
  Math.sin(SUN_EL),
];
/** Shadow offset on the water per metre of height. */
const SHX = -SUN[0] / SUN[2];
const SHY = -SUN[1] / SUN[2];
/**
 * The camera looks down from a little south of overhead, so anything standing
 * is drawn lifted north by this much per metre of height.
 */
export const OBL = 0.36;

type P3 = [number, number, number];
type Proj = (x: number, s: number, z: number) => P3;

const LIFEJACKETS = ['#ffd21f', '#ff5a36', '#3fb3e8', '#ff8bc2', '#f2f2f2', '#9be05c'];

function setWorld(ctx: CanvasRenderingContext2D, v: View): void {
  const k = v.dpr * v.scale;
  ctx.setTransform(k, 0, 0, -k, v.dpr * (v.w / 2 - v.cx * v.scale), v.dpr * (v.h / 2 + v.cy * v.scale));
}

export function toScreen(v: View, x: number, y: number): [number, number] {
  return [(x - v.cx) * v.scale + v.w / 2, v.h / 2 - (y - v.cy) * v.scale];
}

function frame(b: Boat): Proj {
  const sh = Math.sin(b.heading);
  const ch = Math.cos(b.heading);
  const sp = Math.sin(b.heel);
  const cp = Math.cos(b.heel);
  return (x, s, z) => {
    const s2 = s * cp + z * sp;
    const z2 = -s * sp + z * cp;
    return [b.x + x * sh + s2 * ch, b.y + x * ch - s2 * sh, z2];
  };
}

/** Hull half-beam at a fraction of the length from transom (0) to bow (1). */
const HB: [number, number][] = [
  [0, 0.56],
  [0.12, 0.63],
  [0.32, 0.695],
  [0.5, 0.69],
  [0.66, 0.62],
  [0.8, 0.5],
  [0.9, 0.34],
  [0.96, 0.17],
  [1, 0],
];
function halfBeam(t: number): number {
  for (let i = 1; i < HB.length; i++) {
    if (t <= HB[i][0]) {
      const [t0, b0] = HB[i - 1];
      const [t1, b1] = HB[i];
      const f = (t - t0) / (t1 - t0);
      const s = f * f * (3 - 2 * f);
      return b0 + (b1 - b0) * (0.5 * f + 0.5 * s);
    }
  }
  return 0;
}
const HULL_T = Array.from({ length: 29 }, (_, i) => i / 28);

function poly(ctx: CanvasRenderingContext2D, pts: [number, number][]): void {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
}

function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.min(255, Math.round(((n >> 16) & 255) * k));
  const g = Math.min(255, Math.round(((n >> 8) & 255) * k));
  const b = Math.min(255, Math.round((n & 255) * k));
  return `rgb(${r},${g},${b})`;
}

/** Sail surface points: rows from the foot (along the boom) to the head. */
function sailGrid(b: Boat, P: Proj, t: number): P3[][] {
  const rows: P3[][] = [];
  const side = b.boomSide;
  const boom = Math.abs(b.boom);
  const twist = 0.1 + 0.22 * (1 - b.sheet);
  const cam = 0.06 + 0.07 * b.load;
  const NY = 9;
  const NX = 7;
  for (let j = 0; j <= NY; j++) {
    const eta = j / NY;
    const z = GOOSENECK + eta * (MAST_HEIGHT - 0.12 - GOOSENECK);
    const chord = BOOM_LENGTH * (1 - eta) * (1 - 0.06 * eta) + 0.3 * Math.sin(Math.PI * eta) * (1 - eta) + 0.12 * eta;
    const beta = Math.min(1.62, boom + twist * eta * eta * 0.9 + twist * eta * 0.3);
    const dx = -Math.cos(beta);
    const ds = side * Math.sin(beta);
    // Belly to leeward: forward and toward the boom side.
    const bx = Math.sin(beta);
    const bs = side * Math.cos(beta);
    const row: P3[] = [];
    for (let i = 0; i <= NX; i++) {
      const xi = i / NX;
      let depth = cam * chord * Math.sin(Math.PI * Math.pow(xi, 0.8));
      if (b.flog > 0.02) {
        const wave = Math.sin(xi * 9 - t * 21 + eta * 4) * Math.sin(Math.PI * xi);
        depth = depth * (1 - b.flog) + wave * chord * 0.07 * b.flog;
      }
      row.push(P(MAST_X + dx * chord * xi + bx * depth, ds * chord * xi + bs * depth, z));
    }
    rows.push(row);
  }
  return rows;
}

function hullPoints(P: Proj, s: number, z: number, scale = 1): P3[] {
  return HULL_T.map((t) => P(-2.1 + 4.2 * t, s * halfBeam(t) * scale, z + 0.04 * t * t));
}

export class Deck {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private shadow: HTMLCanvasElement;
  private sctx: CanvasRenderingContext2D;
  private font = 'sans-serif';
  view: View = { cx: 0, cy: 0, scale: 10, w: 1, h: 1, dpr: 1 };
  /** Draw puffs as blotches, for browsers without WebGL2. */
  fallback = false;
  laylines = true;

  constructor(canvas: HTMLCanvasElement, font: string) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.shadow = document.createElement('canvas');
    this.sctx = this.shadow.getContext('2d')!;
    this.font = font;
  }

  resize(w: number, h: number, dpr: number): void {
    for (const c of [this.canvas, this.shadow]) {
      c.width = Math.max(1, Math.round(w * dpr));
      c.height = Math.max(1, Math.round(h * dpr));
    }
    this.view.w = w;
    this.view.h = h;
    this.view.dpr = dpr;
  }

  draw(race: Race, wakes: WakePoint[][], t: number): void {
    const { ctx, sctx, view } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    if (this.fallback) this.drawFallbackWater(race);
    setWorld(ctx, view);
    // Wakes first, on the water.
    race.entries.forEach((_, i) => this.drawWake(wakes[i] ?? [], t));
    this.drawOverlays(race);

    // Shadows into their own layer so overlaps don't double up.
    sctx.setTransform(1, 0, 0, 1, 0, 0);
    sctx.clearRect(0, 0, this.shadow.width, this.shadow.height);
    setWorld(sctx, view);
    sctx.fillStyle = '#000';
    sctx.strokeStyle = '#000';
    this.markShadows(sctx);
    for (const e of race.entries) this.boatShadow(sctx, e.boat, t);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 0.3;
    ctx.drawImage(this.shadow, 0, 0);
    ctx.restore();

    this.drawMarks(race.flags, t, race);
    // Far boats first, so nearer ones (to the south) overlap them.
    const order = [...race.entries].sort((a, b) => b.boat.y - a.boat.y);
    for (const e of order) if (this.onScreen(e.boat.x, e.boat.y, 12)) this.drawBoat(e, t);
    this.drawLabels(race);
  }

  onScreen(x: number, y: number, pad: number): boolean {
    const v = this.view;
    const hw = v.w / 2 / v.scale + pad;
    const hh = v.h / 2 / v.scale + pad;
    return Math.abs(x - v.cx) < hw && Math.abs(y - v.cy) < hh;
  }

  private drawFallbackWater(race: Race): void {
    const { ctx, view } = this;
    ctx.fillStyle = '#0b4a63';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    setWorld(ctx, view);
    for (const p of race.wind.puffs) {
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 1.3);
      const a = Math.min(0.35, Math.abs(p.s)) * Math.min(1, p.age / 12);
      const c = p.s > 0 ? `rgba(2,22,36,${a})` : `rgba(120,170,190,${a * 0.5})`;
      g.addColorStop(0, c);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(p.x - p.r * 1.3, p.y - p.r * 1.3, p.r * 2.6, p.r * 2.6);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  private drawWake(pts: WakePoint[], t: number): void {
    const ctx = this.ctx;
    if (pts.length < 2) return;
    // Turbulent trail behind the transom, in short runs so overlapping
    // segments don't bead where they meet.
    ctx.lineCap = 'butt';
    ctx.lineJoin = 'round';
    const run = 5;
    for (let i = 1; i < pts.length; i += run) {
      const b = pts[Math.min(pts.length - 1, i + (run >> 1))];
      const age = t - b.t;
      const s = Math.min(1, b.u / 3.5);
      const alpha = 0.24 * s * Math.exp(-age / 3.2);
      if (alpha < 0.01) continue;
      ctx.strokeStyle = `rgba(228,242,246,${alpha.toFixed(3)})`;
      ctx.lineWidth = 0.28 + age * 0.07;
      ctx.beginPath();
      ctx.moveTo(pts[i - 1].x, pts[i - 1].y);
      for (let j = i; j <= Math.min(pts.length - 1, i + run - 1); j++) ctx.lineTo(pts[j].x, pts[j].y);
      ctx.stroke();
    }
    ctx.lineCap = 'round';
    // Kelvin arms spreading from where the bow passed, at about 19 degrees.
    ctx.lineWidth = 0.16;
    for (let i = 0; i < pts.length; i += 2) {
      const p = pts[i];
      const age = t - p.t;
      const s = Math.min(1, p.u / 2.6);
      const alpha = 0.24 * s * Math.exp(-age / 2.6) * Math.min(1, age * 3);
      if (alpha < 0.012) continue;
      const lat = 0.6 + age * p.u * 0.36;
      const rx = Math.cos(p.h);
      const ry = -Math.sin(p.h);
      const fx = Math.sin(p.h) * 0.35;
      const fy = Math.cos(p.h) * 0.35;
      ctx.strokeStyle = `rgba(232,246,248,${alpha.toFixed(3)})`;
      for (const side of [-1, 1]) {
        const x = p.bx + rx * lat * side;
        const y = p.by + ry * lat * side;
        ctx.beginPath();
        ctx.moveTo(x - fx + rx * side * 0.12, y - fy + ry * side * 0.12);
        ctx.lineTo(x + fx - rx * side * 0.12, y + fy - ry * side * 0.12);
        ctx.stroke();
      }
    }
  }

  private markShadows(c: CanvasRenderingContext2D): void {
    c.lineCap = 'round';
    // Windward mark: a 1.8 m inflatable cylinder.
    const m = COURSE.mark;
    c.lineWidth = 1.5;
    c.beginPath();
    c.moveTo(m.x, m.y);
    c.lineTo(m.x + SHX * 1.8, m.y + SHY * 1.8);
    c.stroke();
    // Pin buoy and its pole.
    const p = COURSE.pin;
    c.lineWidth = 0.9;
    c.beginPath();
    c.moveTo(p.x, p.y);
    c.lineTo(p.x + SHX * 0.6, p.y + SHY * 0.6);
    c.stroke();
    c.lineWidth = 0.07;
    c.beginPath();
    c.moveTo(p.x, p.y);
    c.lineTo(p.x + SHX * 2.6, p.y + SHY * 2.6);
    c.stroke();
    // Committee boat: hull, cabin, and mast.
    const cx = COURSE.committee.x + 1.6;
    const cy = COURSE.committee.y;
    const hull = this.launchOutline(cx, cy);
    poly(
      c,
      hull.map(([x, y]) => [x + SHX * 0.9, y + SHY * 0.9]),
    );
    c.fill();
    c.fillRect(cx - 1.0 + SHX * 2.1, cy - 1.6 + SHY * 2.1, 2.0, 2.6);
    c.lineWidth = 0.09;
    c.beginPath();
    c.moveTo(COURSE.committee.x, cy);
    c.lineTo(COURSE.committee.x + SHX * 5, cy + SHY * 5);
    c.stroke();
  }

  private launchOutline(cx: number, cy: number): [number, number][] {
    // A 9 m launch, bow to the north (into the wind the course was set to).
    const pts: [number, number][] = [];
    for (let i = 0; i <= 16; i++) {
      const t = i / 16;
      const y = -4.4 + 8.8 * t;
      const hb =
        t < 0.65 ? 1.45 - (0.12 * (0.65 - t)) / 0.65 : 1.45 * Math.sqrt(Math.max(0, 1 - ((t - 0.65) / 0.35) ** 2));
      pts.push([cx + hb, cy + y]);
    }
    for (let i = 16; i >= 0; i--) {
      const [x, y] = pts[i];
      pts.push([2 * cx - x, y]);
    }
    return pts;
  }

  private drawMarks(flags: Flags, t: number, race: Race): void {
    const ctx = this.ctx;
    const dir = race.wind.dirAt(race.t);
    // Windward mark: a 1.8 m inflatable cylinder, seen a little from the south.
    const m = COURSE.mark;
    const bob = Math.sin(t * 1.7) * 0.04;
    const top = 1.8 * OBL;
    ctx.fillStyle = 'rgba(220,240,245,0.35)';
    ctx.beginPath();
    ctx.arc(m.x, m.y, 1.05 + bob, 0, Math.PI * 2);
    ctx.fill();
    const side = ctx.createLinearGradient(m.x - 0.75, 0, m.x + 0.75, 0);
    side.addColorStop(0, '#ff8c3a');
    side.addColorStop(0.5, '#f0601a');
    side.addColorStop(1, '#b23a0c');
    ctx.fillStyle = side;
    ctx.beginPath();
    ctx.arc(m.x, m.y, 0.75, Math.PI, 0, true);
    ctx.lineTo(m.x + 0.75, m.y + top);
    ctx.arc(m.x, m.y + top, 0.75, 0, Math.PI, true);
    ctx.closePath();
    ctx.fill();
    const g = ctx.createRadialGradient(m.x - 0.25, m.y + top - 0.2, 0.1, m.x, m.y + top, 0.8);
    g.addColorStop(0, '#ffc08a');
    g.addColorStop(1, '#ff7a2c');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(m.x, m.y + top, 0.75, 0, Math.PI * 2);
    ctx.fill();

    // Pin end: a small buoy with a flag on a pole.
    const p = COURSE.pin;
    ctx.fillStyle = 'rgba(220,240,245,0.3)';
    ctx.beginPath();
    ctx.arc(p.x, p.y, 0.62, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e8581a';
    ctx.beginPath();
    ctx.arc(p.x, p.y + 0.12, 0.45, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#3a3f44';
    ctx.lineWidth = 0.06;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y + 0.2);
    ctx.lineTo(p.x, p.y + 2.6 * OBL);
    ctx.stroke();
    this.flag(
      p.x,
      p.y + 2.6 * OBL,
      dir,
      t,
      (c, w, h) => {
        c.fillStyle = '#ff7a2a';
        c.fillRect(0, -h / 2, w, h);
      },
      -1,
    );

    // Committee boat: deck 0.9 m up, cabin roof 1.8 m, signal mast 5 m.
    const cx = COURSE.committee.x + 1.6;
    const cy = COURSE.committee.y;
    const deckY = cy + 0.9 * OBL;
    const hull = this.launchOutline(cx, cy);
    ctx.fillStyle = '#c9cdcc';
    poly(ctx, hull);
    ctx.fill();
    ctx.fillStyle = '#f4f2ec';
    poly(
      ctx,
      hull.map(([x, y]) => [x, y + 0.9 * OBL]),
    );
    ctx.fill();
    ctx.strokeStyle = '#6f7a80';
    ctx.lineWidth = 0.08;
    ctx.stroke();
    ctx.fillStyle = '#b48a5a';
    ctx.fillRect(cx - 1.05, deckY - 3.9, 2.1, 2.2);
    // Cabin: sides, then the roof lifted by its height.
    ctx.fillStyle = '#c3c8c8';
    ctx.fillRect(cx - 1.05, deckY - 1.6, 2.1, 2.7);
    ctx.fillStyle = '#25343c';
    ctx.fillRect(cx - 1.0, deckY - 1.6, 2.0, 0.34);
    const roofY = cy + 1.8 * OBL;
    ctx.fillStyle = '#e8ebeb';
    ctx.fillRect(cx - 1.05, roofY - 1.6, 2.1, 2.7);
    ctx.strokeStyle = 'rgba(80,90,95,0.4)';
    ctx.lineWidth = 0.05;
    ctx.strokeRect(cx - 1.05, roofY - 1.6, 2.1, 2.7);
    // Anchor line running forward, fading into the water.
    const al = ctx.createLinearGradient(0, cy + 4.4, 0, cy + 11);
    al.addColorStop(0, 'rgba(240,240,230,0.55)');
    al.addColorStop(1, 'rgba(240,240,230,0)');
    ctx.strokeStyle = al;
    ctx.lineWidth = 0.05;
    ctx.beginPath();
    ctx.moveTo(cx, deckY + 4.4);
    ctx.lineTo(cx + 0.3, cy + 11);
    ctx.stroke();
    // Race officers in the cockpit.
    for (const [ox, oy, col] of [
      [-0.5, -2.6, '#1f4e8c'],
      [0.45, -3.0, '#c8302a'],
      [0.1, -2.1, '#2b2b2b'],
    ] as [number, number, string][]) {
      const y = deckY + oy;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.ellipse(cx + ox, y + 0.25, 0.26, 0.2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e0b48f';
      ctx.beginPath();
      ctx.arc(cx + ox, y + 0.55, 0.12, 0, Math.PI * 2);
      ctx.fill();
    }
    // Signal mast at the line end, with the flags flying from its top.
    const mx = COURSE.committee.x;
    ctx.strokeStyle = '#9aa4a8';
    ctx.lineWidth = 0.09;
    ctx.beginPath();
    ctx.moveTo(mx, deckY);
    ctx.lineTo(mx, cy + 5 * OBL);
    ctx.stroke();
    const list: ((c: CanvasRenderingContext2D, w: number, h: number) => void)[] = [
      (c, w, h) => {
        c.fillStyle = '#ff7a2a';
        c.fillRect(0, -h / 2, w, h);
      },
    ];
    if (flags.cls) list.push(classFlag);
    if (flags.p) list.push(flagP);
    if (flags.x) list.push(flagX);
    list.forEach((f, i) => this.flag(mx, cy + (5 - i * 0.9) * OBL, dir, t + i * 0.7, f, 0));
  }

  /** A flag streaming downwind from a staff at (x, y); seen flat for legibility. */
  private flag(
    x: number,
    y: number,
    dir: number,
    t: number,
    paint: (c: CanvasRenderingContext2D, w: number, h: number) => void,
    slot = 0,
  ): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(x, y);
    // Air moves toward dir + pi; flags point that way.
    ctx.rotate(-(dir + Math.PI) + Math.PI / 2);

    const w = slot < 0 ? 0.6 : 1.1;
    const h = slot < 0 ? 0.4 : 0.72;
    ctx.transform(1, Math.sin(t * 6.3) * 0.08, 0, 1, 0, 0);
    ctx.scale(1, -1);
    paint(ctx, w, h);
    ctx.restore();
  }

  private boatShadow(c: CanvasRenderingContext2D, b: Boat, t: number): void {
    const P = frame(b);
    const sh = (q: P3): [number, number] => [q[0] + SHX * Math.max(0, q[2]), q[1] + SHY * Math.max(0, q[2])];
    const rail = [...hullPoints(P, 1, 0.3), ...hullPoints(P, -1, 0.3).reverse()].map(sh);
    poly(c, rail);
    c.fill();
    const rows = sailGrid(b, P, t);
    for (let j = 0; j < rows.length - 1; j++) {
      const a = rows[j];
      const n = rows[j + 1];
      const pts: [number, number][] = [...a.map(sh), ...[...n].reverse().map(sh)];
      poly(c, pts);
      c.fill();
    }
    const top = sh(P(MAST_X, 0, MAST_HEIGHT));
    const base = sh(P(MAST_X, 0, 0.3));
    c.lineWidth = 0.08;
    c.beginPath();
    c.moveTo(base[0], base[1]);
    c.lineTo(top[0], top[1]);
    c.stroke();
    // The sailor's body hiking out.
    const p = b.sailor;
    const hip = sh(P(-0.85, Math.max(-0.66, Math.min(0.66, p * 0.72)), 0.4));
    const head = sh(P(-0.75, p * 1.38, 0.62));
    c.lineWidth = 0.32;
    c.beginPath();
    c.moveTo(hip[0], hip[1]);
    c.lineTo(head[0], head[1]);
    c.stroke();
  }

  private drawBoat(e: Entry, t: number): void {
    const ctx = this.ctx;
    const b = e.boat;
    const G = frame(b);
    const P: Proj = (x, s, z) => {
      const q = G(x, s, z);
      return [q[0], q[1] + q[2] * OBL, q[2]];
    };
    const xy = (q: P3): [number, number] => [q[0], q[1]];

    // The hull below the deck: its topsides show on the near side and as it heels.
    const chine = [...hullPoints(P, 1, -0.04, 0.92), ...hullPoints(P, -1, -0.04, 0.92).reverse()].map(xy);
    ctx.fillStyle = shade(e.hull, 0.92);
    poly(ctx, chine);
    ctx.fill();
    // Bow wave and spray at speed.
    if (b.speed > 1.4 && !b.capsized) {
      const s = Math.min(1, (b.speed - 1.4) / 2.5);
      ctx.strokeStyle = `rgba(240,250,252,${(0.35 + 0.4 * s).toFixed(2)})`;
      ctx.lineWidth = 0.1 + 0.12 * s;
      for (const side of [-1, 1]) {
        const pts = HULL_T.filter((tt) => tt > 0.62).map((tt) =>
          xy(P(-2.1 + 4.2 * tt, side * (halfBeam(tt) + 0.08), 0)),
        );
        ctx.beginPath();
        pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.stroke();
      }
    }
    // Deck.
    const rail = [...hullPoints(P, 1, 0.3), ...hullPoints(P, -1, 0.3).reverse()].map(xy);
    const deckLight = 0.92 + 0.08 * Math.cos(b.heel * 2);
    ctx.fillStyle = shade('#f4f1e8', deckLight);
    poly(ctx, rail);
    ctx.fill();
    ctx.strokeStyle = shade(e.hull, 0.7);
    ctx.lineWidth = 0.07;
    ctx.stroke();
    // Cockpit, daggerboard, mast step.
    const ck = [P(-1.5, -0.33, 0.14), P(-0.3, -0.36, 0.14), P(-0.3, 0.36, 0.14), P(-1.5, 0.33, 0.14)].map(xy);
    ctx.fillStyle = '#d8d3c4';
    poly(ctx, ck);
    ctx.fill();
    ctx.strokeStyle = 'rgba(80,80,70,0.35)';
    ctx.lineWidth = 0.03;
    ctx.stroke();
    const db = [P(0.0, -0.04, 0.34), P(0.34, -0.04, 0.34), P(0.34, 0.04, 0.34), P(0.0, 0.04, 0.34)].map(xy);
    ctx.fillStyle = '#3a3f44';
    poly(ctx, db);
    ctx.fill();

    // Rudder and tiller (the tiller swings opposite the blade).
    const r = b.rudder;
    const piv = P(-2.08, 0, 0.32);
    const blade = P(-2.08 - Math.cos(r) * 0.32, -Math.sin(r) * 0.32, 0.3);
    const tillerEnd = P(-2.08 + Math.cos(r) * 0.95, Math.sin(r) * 0.95, 0.42);
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#2d3135';
    ctx.lineWidth = 0.07;
    ctx.beginPath();
    ctx.moveTo(piv[0], piv[1]);
    ctx.lineTo(blade[0], blade[1]);
    ctx.stroke();
    ctx.strokeStyle = '#9a6b3c';
    ctx.lineWidth = 0.06;
    ctx.beginPath();
    ctx.moveTo(piv[0], piv[1]);
    ctx.lineTo(tillerEnd[0], tillerEnd[1]);
    ctx.stroke();

    this.drawSailor(e, P, tillerEnd);

    // Boom and mainsheet.
    const bs = b.boomSide;
    const bm = Math.abs(b.boom);
    const goose = P(MAST_X, 0, GOOSENECK);
    const clew = P(MAST_X - Math.cos(bm) * BOOM_LENGTH, bs * Math.sin(bm) * BOOM_LENGTH, GOOSENECK);
    const block = P(-1.95, 0, 0.36);
    ctx.strokeStyle = 'rgba(30,30,30,0.6)';
    ctx.lineWidth = 0.025;
    ctx.beginPath();
    ctx.moveTo(clew[0], clew[1]);
    ctx.lineTo(block[0], block[1]);
    const mid = P(MAST_X - Math.cos(bm) * BOOM_LENGTH * 0.6, bs * Math.sin(bm) * BOOM_LENGTH * 0.6, GOOSENECK);
    const hand = P(-0.8, b.sailor * 0.5, 0.5);
    ctx.moveTo(mid[0], mid[1]);
    ctx.lineTo(hand[0], hand[1]);
    ctx.stroke();
    ctx.strokeStyle = '#8c949a';
    ctx.lineWidth = 0.075;
    ctx.beginPath();
    ctx.moveTo(goose[0], goose[1]);
    ctx.lineTo(clew[0], clew[1]);
    ctx.stroke();

    // Sail, foot first so higher panels lie over lower ones.
    const rows = sailGrid(b, P, t);
    for (let j = 0; j < rows.length - 1; j++) {
      const a = rows[j];
      const n = rows[j + 1];
      for (let i = 0; i < a.length - 1; i++) {
        const p0 = a[i];
        const p1 = a[i + 1];
        const p2 = n[i + 1];
        const p3 = n[i];
        const ux = p1[0] - p0[0];
        const uy = p1[1] - p0[1];
        const uz = p1[2] - p0[2];
        const vx = p3[0] - p0[0];
        const vy = p3[1] - p0[1];
        const vz = p3[2] - p0[2];
        let nx = uy * vz - uz * vy;
        let ny = uz * vx - ux * vz;
        let nz = ux * vy - uy * vx;
        const nl = Math.hypot(nx, ny, nz) || 1;
        nx /= nl;
        ny /= nl;
        nz /= nl;
        const lit = Math.abs(nx * SUN[0] + ny * SUN[1] + nz * SUN[2]);
        const top = Math.max(0, nz) * 0.12;
        const k = 0.66 + 0.3 * lit + top;
        const window = j === 2 && i >= 2 && i <= 4;
        ctx.fillStyle = window
          ? `rgba(150,190,205,0.55)`
          : `rgb(${Math.round(246 * k)},${Math.round(244 * k)},${Math.round(236 * k)})`;
        ctx.beginPath();
        ctx.moveTo(p0[0], p0[1]);
        ctx.lineTo(p1[0], p1[1]);
        ctx.lineTo(p2[0], p2[1]);
        ctx.lineTo(p3[0], p3[1]);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = ctx.fillStyle;
        ctx.lineWidth = 0.02;
        ctx.stroke();
      }
      // Panel seams and battens.
      if (j % 2 === 1) {
        ctx.strokeStyle = 'rgba(120,115,100,0.35)';
        ctx.lineWidth = 0.018;
        ctx.beginPath();
        a.forEach((q, i) => (i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1])));
        ctx.stroke();
      }
      if (j === 2 || j === 4 || j === 6) {
        const q0 = a[a.length - 1];
        const q1 = a[a.length - 3];
        ctx.strokeStyle = 'rgba(90,90,90,0.45)';
        ctx.lineWidth = 0.035;
        ctx.beginPath();
        ctx.moveTo(q0[0], q0[1]);
        ctx.lineTo(q1[0], q1[1]);
        ctx.stroke();
      }
    }
    // Leech edge and mast.
    ctx.strokeStyle = 'rgba(110,105,95,0.55)';
    ctx.lineWidth = 0.025;
    ctx.beginPath();
    rows.forEach((row, j) => {
      const q = row[row.length - 1];
      if (j) ctx.lineTo(q[0], q[1]);
      else ctx.moveTo(q[0], q[1]);
    });
    ctx.stroke();
    const mb = P(MAST_X, 0, 0.3);
    const mt = P(MAST_X, 0, MAST_HEIGHT);
    ctx.strokeStyle = '#7d868c';
    ctx.lineWidth = 0.075;
    ctx.beginPath();
    ctx.moveTo(mb[0], mb[1]);
    ctx.lineTo(mt[0], mt[1]);
    ctx.stroke();
    ctx.fillStyle = '#5c6469';
    ctx.beginPath();
    ctx.arc(mt[0], mt[1], 0.055, 0, Math.PI * 2);
    ctx.fill();
  }

  private drawSailor(e: Entry, P: Proj, hand: P3): void {
    const ctx = this.ctx;
    const b = e.boat;
    const p = b.capsized ? b.capsizeSide * -0.2 : b.sailor;
    const hike = Math.min(1, Math.abs(p) / 1.0);
    const sitS = Math.max(-0.64, Math.min(0.64, p * 0.72));
    const hip = P(-0.85, sitS, 0.42);
    const chest = P(-0.8, p * 1.12, 0.62 - hike * 0.12);
    const head = P(-0.76, p * 1.4 + Math.sign(p || 1) * 0.06, 0.78 - hike * 0.26);
    const foot = P(-1.0, -sitS * 0.15, 0.2);
    const foot2 = P(-0.62, -sitS * 0.1, 0.2);
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#26303a';
    ctx.lineWidth = 0.13;
    for (const f of [foot, foot2]) {
      ctx.beginPath();
      ctx.moveTo(hip[0], hip[1]);
      ctx.lineTo(f[0], f[1]);
      ctx.stroke();
    }
    // Arms: one on the tiller extension, one on the mainsheet.
    ctx.strokeStyle = '#d9a982';
    ctx.lineWidth = 0.075;
    ctx.beginPath();
    ctx.moveTo(chest[0], chest[1]);
    ctx.lineTo(hand[0] + (chest[0] - hand[0]) * 0.35, hand[1] + (chest[1] - hand[1]) * 0.35);
    const sheetHand = P(-0.55, p * 0.55, 0.55);
    ctx.moveTo(chest[0], chest[1]);
    ctx.lineTo(sheetHand[0], sheetHand[1]);
    ctx.stroke();
    // Tiller extension.
    ctx.strokeStyle = '#1e1e1e';
    ctx.lineWidth = 0.025;
    ctx.beginPath();
    ctx.moveTo(hand[0], hand[1]);
    ctx.lineTo(hand[0] + (chest[0] - hand[0]) * 0.4, hand[1] + (chest[1] - hand[1]) * 0.4);
    ctx.stroke();
    // Torso in a buoyancy aid.
    ctx.strokeStyle = LIFEJACKETS[e.id % LIFEJACKETS.length];
    ctx.lineWidth = 0.34;
    ctx.beginPath();
    ctx.moveTo(hip[0] + (chest[0] - hip[0]) * 0.25, hip[1] + (chest[1] - hip[1]) * 0.25);
    ctx.lineTo(chest[0], chest[1]);
    ctx.stroke();
    // Head and cap.
    ctx.fillStyle = '#d9a982';
    ctx.beginPath();
    ctx.arc(head[0], head[1], 0.115, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = e.you ? '#ffffff' : '#20262c';
    ctx.beginPath();
    ctx.arc(head[0], head[1], 0.105, Math.PI * 0.1, Math.PI * 1.9);
    ctx.fill();
  }

  private drawOverlays(race: Race): void {
    const ctx = this.ctx;
    const k = 1 / this.view.scale;
    const { pin, committee, mark } = COURSE;
    const you = race.you;
    const showLine = race.phase !== 'racing' || race.t < 40 || you.leg === 2 || you.leg === 0;
    if (showLine) {
      ctx.setLineDash([6 * k, 5 * k]);
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      ctx.lineWidth = 1.4 * k;
      ctx.beginPath();
      ctx.moveTo(pin.x, pin.y);
      ctx.lineTo(committee.x, committee.y);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (this.laylines && you.leg === 1) {
      const d = race.wind.dirAt(race.t);
      const up = 0.78;
      ctx.lineWidth = 1.2 * k;
      ctx.setLineDash([3 * k, 7 * k]);
      for (const [side, col] of [
        [1, 'rgba(90,220,120,0.5)'],
        [-1, 'rgba(255,90,80,0.5)'],
      ] as [number, string][]) {
        const hd = d - side * up + Math.PI;
        ctx.strokeStyle = col;
        ctx.beginPath();
        ctx.moveTo(mark.x, mark.y);
        ctx.lineTo(mark.x + Math.sin(hd) * 160, mark.y + Math.cos(hd) * 160);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }
  }

  private drawLabels(race: Race): void {
    const ctx = this.ctx;
    const v = this.view;
    ctx.setTransform(v.dpr, 0, 0, v.dpr, 0, 0);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const e of race.entries) {
      const b = e.boat;
      if (!this.onScreen(b.x, b.y, 4)) continue;
      const [x, y] = toScreen(v, b.x, b.y);
      const off = Math.max(30, (MAST_HEIGHT * OBL + 1.2) * v.scale);
      if (e.you) {
        ctx.font = `700 12px ${this.font}`;
        const label = e.owed > 0 ? `YOU · ${e.owed === 720 ? 'TWO TURNS' : 'ONE TURN'}` : 'YOU';
        const w = ctx.measureText(label).width + 14;
        ctx.fillStyle = e.owed > 0 ? '#ffcf3a' : '#ffffff';
        ctx.beginPath();
        ctx.roundRect(x - w / 2, y - off - 10, w, 19, 3);
        ctx.fill();
        ctx.fillStyle = '#0a2433';
        ctx.fillText(label, x, y - off);
      } else {
        ctx.font = `600 11px ${this.font}`;
        ctx.fillStyle = 'rgba(255,255,255,0.85)';
        const tag = e.owed > 0 ? `${e.sail} ⟲` : e.sail;
        ctx.fillText(tag, x, y - off + 4);
      }
    }
    // Arrow at the screen edge toward the next mark when it is off screen.
    const you = race.you;
    let target: { x: number; y: number } | null = null;
    let name = '';
    if (you.leg === 1) {
      target = COURSE.mark;
      name = 'MARK';
    } else if (you.leg === 2 || (you.leg === 0 && race.t > -60)) {
      target = { x: 0, y: 0 };
      name = you.leg === 2 ? 'FINISH' : 'LINE';
    }
    if (target && !this.onScreen(target.x, target.y, -2)) {
      const [tx, ty] = toScreen(v, target.x, target.y);
      const cx = v.w / 2;
      const cy = v.h / 2;
      const ang = Math.atan2(ty - cy, tx - cx);
      const m = 34;
      const sx = Math.cos(ang);
      const sy = Math.sin(ang);
      // Keep clear of the clock at the top and the instruments at the bottom.
      const top = 190;
      const bottom = 130;
      const kx = sx ? (v.w / 2 - m) / Math.abs(sx) : Infinity;
      const ky = sy < 0 ? (cy - top) / -sy : sy > 0 ? (v.h - bottom - cy) / sy : Infinity;
      const r = Math.max(0, Math.min(kx, ky));
      const ex = cx + sx * r;
      const ey = cy + sy * r;
      const dist = Math.hypot(target.x - you.boat.x, target.y - you.boat.y);
      ctx.save();
      ctx.translate(ex, ey);
      ctx.rotate(ang);
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.beginPath();
      ctx.moveTo(12, 0);
      ctx.lineTo(-6, -8);
      ctx.lineTo(-2, 0);
      ctx.lineTo(-6, 8);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      ctx.font = `600 11px ${this.font}`;
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.fillText(`${name} ${Math.round(dist)} m`, ex - sx * 30, ey - sy * 22);
    }
  }
}

// Signal flags, painted in a w x h box with the hoist at x = 0.
function classFlag(c: CanvasRenderingContext2D, w: number, h: number): void {
  c.fillStyle = '#f6f3ea';
  c.fillRect(0, -h / 2, w, h);
  c.fillStyle = '#1f5fae';
  c.beginPath();
  c.moveTo(w * 0.18, h * 0.28);
  c.lineTo(w * 0.82, h * 0.28);
  c.lineTo(w * 0.5, -h * 0.32);
  c.closePath();
  c.fill();
}
function flagP(c: CanvasRenderingContext2D, w: number, h: number): void {
  c.fillStyle = '#1d4fa3';
  c.fillRect(0, -h / 2, w, h);
  c.fillStyle = '#f6f3ea';
  c.fillRect(w * 0.3, -h * 0.2, w * 0.4, h * 0.4);
}
function flagX(c: CanvasRenderingContext2D, w: number, h: number): void {
  c.fillStyle = '#f6f3ea';
  c.fillRect(0, -h / 2, w, h);
  c.fillStyle = '#1d4fa3';
  c.fillRect(w * 0.4, -h / 2, w * 0.2, h);
  c.fillRect(0, -h * 0.13, w, h * 0.26);
}
