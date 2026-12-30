// The five ewes on /come-bye/. Each one grazes until something comes inside her flight zone, then moves
// away from it while holding to her neighbours, after the self-propelled particle model in Strömbom et al.
// (2014): a new heading mixed from inertia, attraction to the local centre of her nearest neighbours,
// repulsion from any ewe too close, repulsion from the threat, and a little noise. On top of that sits
// fear that rises fast and fades slowly, spreads between neighbours, and sets the pace from walk to run,
// and the draw: a steady pull back toward the rest of the flock at the set-out.

import { clamp, rng, wrap } from './_math';
import { DRAW, FIELD, keepInField, pushOutOfSegment, type Segment } from './_world';

export interface Sheep {
  id: number;
  x: number;
  y: number;
  heading: number;
  speed: number;
  /** 0 calm to 1 running for her life. */
  fear: number;
  /** Head down to the grass, 0 to 1. */
  graze: number;
  /** Leg cycle, radians. */
  phase: number;
  /** Personal scale on the flight zone. */
  flight: number;
  /** Personal pull of the draw. */
  pull: number;
  /** A short amble while grazing. */
  amble: number;
  ambleDir: number;
  /** Which side of a shed she ended on: 0 or 1. */
  group: number;
  /** Inside the closed pen. */
  penned: boolean;
}

export interface Threat {
  x: number;
  y: number;
  /** Flight zone radius this threat makes, before each ewe's own scale. */
  reach: number;
  /** How hard it presses, 0 to 1. */
  press: number;
}

export interface FlockOptions {
  segments: Segment[];
  /** When set, ewes inside this box stay inside it. */
  penBox?: { x0: number; x1: number; y0: number; y1: number } | null;
  /** The open pen during penning: ewes inside it crowd in closer and press to the back. */
  pen?: { x0: number; x1: number; y0: number; y1: number } | null;
  draw?: number;
}

const BODY = 0.38;
/** Half her width, for squeezing past hurdles. */
const SLIM = 0.28;
const SPACE = 1.6;
// Strömbom weights: attraction, repulsion from ewes, repulsion from the threat, inertia, noise.
const C_ATTRACT = 1.05;
const RHO_A = 2;
const RHO_S = 1.25;
const INERTIA = 0.5;
const NOISE = 0.3;

export class Flock {
  sheep: Sheep[] = [];
  private rand: () => number;

  constructor(seed: number, count: number, cx: number, cy: number) {
    this.rand = rng(seed);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + this.rand() * 0.8;
      const r = 1.2 + this.rand() * 2.2;
      this.sheep.push({
        id: i,
        x: cx + Math.cos(a) * r,
        y: cy + Math.sin(a) * r,
        heading: this.rand() * Math.PI * 2,
        speed: 0,
        fear: 0,
        graze: this.rand(),
        phase: this.rand() * 6,
        flight: 0.86 + this.rand() * 0.3,
        pull: 0.7 + this.rand() * 0.6,
        amble: 0,
        ambleDir: 0,
        group: 0,
        penned: false,
      });
    }
  }

  /** Centre of the ewes passed in (all of them by default). */
  centre(list: Sheep[] = this.sheep): { x: number; y: number } {
    let x = 0;
    let y = 0;
    for (const s of list) {
      x += s.x;
      y += s.y;
    }
    const n = list.length || 1;
    return { x: x / n, y: y / n };
  }

  /** Mean velocity of the flock. */
  velocity(list: Sheep[] = this.sheep): { x: number; y: number } {
    let x = 0;
    let y = 0;
    for (const s of list) {
      x += Math.cos(s.heading) * s.speed;
      y += Math.sin(s.heading) * s.speed;
    }
    const n = list.length || 1;
    return { x: x / n, y: y / n };
  }

  /** Largest distance of any ewe from the centre. */
  spread(list: Sheep[] = this.sheep): number {
    const c = this.centre(list);
    let m = 0;
    for (const s of list) m = Math.max(m, Math.hypot(s.x - c.x, s.y - c.y));
    return m;
  }

  step(dt: number, threats: Threat[], opts: FlockOptions): void {
    const list = this.sheep;
    const n = list.length;
    const drawWeight = opts.draw ?? 0.12;
    let penCount = 0;
    if (opts.pen) {
      const p = opts.pen;
      for (const s of list) if (s.x > p.x0 && s.x < p.x1 && s.y > p.y0 && s.y < p.y1) penCount++;
    }
    for (const s of list) {
      if (s.penned) {
        s.speed *= Math.exp(-4 * dt);
        s.fear *= Math.exp(-1 * dt);
        s.graze = Math.min(1, s.graze + dt * 0.3);
        continue;
      }
      const pen = opts.pen;
      const inPen = !!pen && s.x > pen.x0 && s.x < pen.x1 && s.y > pen.y0 && s.y < pen.y1;
      const space = inPen ? 0.95 : SPACE;
      // Threats: how deep inside her flight zone is anything, and which way is away?
      let fx = 0;
      let fy = 0;
      let target = 0;
      for (const t of threats) {
        const dx = s.x - t.x;
        const dy = s.y - t.y;
        const d = Math.hypot(dx, dy) || 1e-3;
        const reach = t.reach * s.flight;
        if (d < reach) {
          const k = (1 - d / reach) * t.press;
          target = Math.max(target, Math.pow(k, 0.75));
          fx += (dx / d) * k;
          fy += (dy / d) * k;
        }
      }
      // Neighbours: nearest few for the local centre, any too close for spacing, and their fear.
      let lx = 0;
      let ly = 0;
      let ln = 0;
      let rx = 0;
      let ry = 0;
      let contagion = 0;
      const near: { s: Sheep; d: number }[] = [];
      for (const o of list) {
        if (o === s || o.penned) continue;
        const d = Math.hypot(o.x - s.x, o.y - s.y);
        near.push({ s: o, d });
        if (d < space && d > 1e-4) {
          const k = (space - d) / space;
          rx += ((s.x - o.x) / d) * k;
          ry += ((s.y - o.y) / d) * k;
        }
        if (d < 7) contagion = Math.max(contagion, o.fear * (1 - d / 7) * 0.75);
      }
      near.sort((a, b) => a.d - b.d);
      for (let i = 0, used = 0; i < near.length && used < 4; i++) {
        if (near[i].d > 26) break;
        // After a shed the two lots stop seeking each other until they are let back together.
        if (near[i].s.group !== s.group) continue;
        used++;
        lx += near[i].s.x;
        ly += near[i].s.y;
        ln++;
      }
      target = Math.max(target, contagion);
      const rate = target > s.fear ? 5 : 0.45;
      s.fear += (target - s.fear) * (1 - Math.exp(-rate * dt));

      // Walls press inward when she gets close.
      let wx = 0;
      let wy = 0;
      const wm = 5;
      if (s.x < FIELD.x0 + wm) wx += (FIELD.x0 + wm - s.x) / wm;
      if (s.x > FIELD.x1 - wm) wx -= (s.x - (FIELD.x1 - wm)) / wm;
      if (s.y < FIELD.y0 + wm) wy += (FIELD.y0 + wm - s.y) / wm;
      if (s.y > FIELD.y1 - wm) wy -= (s.y - (FIELD.y1 - wm)) / wm;

      const moving = s.fear > 0.04;
      if (moving) {
        let hx = Math.cos(s.heading) * INERTIA;
        let hy = Math.sin(s.heading) * INERTIA;
        if (ln) {
          const cx = lx / ln - s.x;
          const cy = ly / ln - s.y;
          const cl = Math.hypot(cx, cy);
          if (cl > 0.5) {
            const k = C_ATTRACT * Math.min(1, cl / 3);
            hx += (cx / cl) * k;
            hy += (cy / cl) * k;
          }
        }
        hx += rx * RHO_A;
        hy += ry * RHO_A;
        const fl = Math.hypot(fx, fy);
        if (fl > 1e-4) {
          hx += (fx / fl) * RHO_S * (0.6 + 0.4 * Math.min(1, fl));
          hy += (fy / fl) * RHO_S * (0.6 + 0.4 * Math.min(1, fl));
        }
        const dxd = DRAW.x - s.x;
        const dyd = DRAW.y - s.y;
        const dl = Math.hypot(dxd, dyd) || 1;
        hx += (dxd / dl) * drawWeight * s.pull * (1 - 0.5 * s.fear);
        hy += (dyd / dl) * drawWeight * s.pull * (1 - 0.5 * s.fear);
        hx += wx * 1.6;
        hy += wy * 1.6;
        if (inPen && pen) {
          // Once in, the back of the pen is the safest place.
          hx += 1.6;
          hy += ((pen.y0 + pen.y1) / 2 - s.y) * 0.8;
        } else if (pen) {
          // In the mouth of the funnel with pressure behind her, the way on is in; and where one goes
          // the others follow.
          const my = (pen.y0 + pen.y1) / 2;
          const ahead = pen.x0 - s.x;
          const cone = 1.4 + ahead * 0.55;
          const following = penCount > 0 && Math.hypot(s.x - pen.x0, s.y - my) < 6;
          if ((ahead > -0.2 && ahead < 5 && Math.abs(s.y - my) < cone && fx > 0.05) || following) {
            const gx = pen.x0 + 1 - s.x;
            const gy = my - s.y;
            const gl = Math.hypot(gx, gy) || 1;
            const w = following ? 1.2 : 1.5 * Math.min(1, s.fear * 2.5);
            hx += (gx / gl) * w;
            hy += (gy / gl) * w;
          }
        }
        const na = this.rand() * Math.PI * 2;
        hx += Math.cos(na) * NOISE * 0.5;
        hy += Math.sin(na) * NOISE * 0.5;
        // Hurdles: slide along one rather than pushing into it, and round its nearer end if head on.
        for (const seg of opts.segments) {
          if (seg.hard && opts.pen) continue;
          const sx = seg.bx - seg.ax;
          const sy = seg.by - seg.ay;
          const l2 = sx * sx + sy * sy || 1;
          let u = ((s.x - seg.ax) * sx + (s.y - seg.ay) * sy) / l2;
          u = clamp(u, 0, 1);
          const qx = s.x - (seg.ax + sx * u);
          const qy = s.y - (seg.ay + sy * u);
          const d = Math.hypot(qx, qy);
          if (d > 2.2 || d < 1e-4) continue;
          const nx = qx / d;
          const ny = qy / d;
          const into = hx * nx + hy * ny;
          if (into < 0) {
            hx -= nx * into;
            hy -= ny * into;
            const l = Math.sqrt(l2);
            const tx = sx / l;
            const ty = sy / l;
            const along = hx * tx + hy * ty;
            const end = u < 0.5 ? -1 : 1;
            const push = Math.abs(along) < 0.35 ? end * 0.8 : Math.sign(along) * 0.35;
            hx += tx * push;
            hy += ty * push;
          }
          hx += nx * (2.2 - d) * 0.4;
          hy += ny * (2.2 - d) * 0.4;
        }
        const want = Math.atan2(hy, hx);
        const turn = clamp(wrap(want - s.heading), -3.2 * dt, 3.2 * dt);
        s.heading = wrap(s.heading + turn);
        const pace = (0.9 + 3.6 * Math.pow(s.fear, 1.8)) * (0.92 + 0.16 * s.flight);
        s.speed += clamp(pace - s.speed, -3.5 * dt, 2.6 * dt);
        s.graze = Math.max(0, s.graze - dt * 3);
        s.amble = 0;
      } else {
        // Grazing: head down, now and then a few steps on to fresh grass, drifting back to the others.
        if (s.amble > 0) {
          s.amble -= dt;
          s.heading = wrap(s.heading + clamp(wrap(s.ambleDir - s.heading), -1.5 * dt, 1.5 * dt));
          s.speed += (0.32 - s.speed) * (1 - Math.exp(-3 * dt));
        } else {
          s.speed *= Math.exp(-3 * dt);
          if (this.rand() < dt * 0.22) {
            s.amble = 0.8 + this.rand() * 1.6;
            let ax = Math.cos(this.rand() * 6.283);
            let ay = Math.sin(this.rand() * 6.283);
            if (ln) {
              const cx = lx / ln - s.x;
              const cy = ly / ln - s.y;
              const cl = Math.hypot(cx, cy);
              if (cl > 4) {
                ax += (cx / cl) * 1.4;
                ay += (cy / cl) * 1.4;
              }
            }
            const dxd = DRAW.x - s.x;
            const dyd = DRAW.y - s.y;
            const dl = Math.hypot(dxd, dyd) || 1;
            ax += (dxd / dl) * 0.5 * s.pull;
            ay += (dyd / dl) * 0.5 * s.pull;
            ax += wx * 3;
            ay += wy * 3;
            s.ambleDir = Math.atan2(ay, ax);
          }
        }
        const head = s.amble > 0 ? 0.35 : 1;
        s.graze += (head - s.graze) * (1 - Math.exp(-1.6 * dt));
        if (rx || ry) {
          s.x += rx * dt * 0.6;
          s.y += ry * dt * 0.6;
        }
      }
      s.x += Math.cos(s.heading) * s.speed * dt;
      s.y += Math.sin(s.heading) * s.speed * dt;
      s.phase += s.speed * dt * 5.2;
    }

    // Hard contacts: ewes against ewes, hurdles, the pen, and the walls.
    for (let it = 0; it < 2; it++) {
      for (let i = 0; i < n; i++) {
        const a = list[i];
        for (let j = i + 1; j < n; j++) {
          const b = list[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const d = Math.hypot(dx, dy);
          const min = BODY * 2;
          if (d < min && d > 1e-5) {
            const k = ((min - d) / d) * 0.5;
            a.x -= dx * k;
            a.y -= dy * k;
            b.x += dx * k;
            b.y += dy * k;
          }
        }
      }
      for (const s of list) {
        for (const seg of opts.segments) pushOutOfSegment(s, SLIM, seg);
        if (opts.penBox && s.penned) {
          const b = opts.penBox;
          s.x = clamp(s.x, b.x0 + BODY * 0.8, b.x1 - BODY * 0.8);
          s.y = clamp(s.y, b.y0 + BODY * 0.8, b.y1 - BODY * 0.8);
        }
        keepInField(s, 1);
      }
    }
  }
}
