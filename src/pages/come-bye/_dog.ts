// The dog on /come-bye/. She knows seven whistles and one instinct: left to herself she works round to the far
// side of the sheep from her handler, the balance point, and brings them to him. That is what makes the fetch,
// and it is exactly what the drive has to fight.

import { approach, clamp, wrap } from './_math';
import { keepInField } from './_world';

export type Command = 'comebye' | 'away' | 'walkup' | 'liedown' | 'steady' | 'shed' | 'thatlldo';

export interface DogKind {
  id: string;
  name: string;
  she: boolean;
  /** Top speed on the outrun, m/s. */
  speed: number;
  /** Speed round a flank, m/s. */
  flank: number;
  /** Walking-up pace, m/s. */
  walk: number;
  /** Distance she likes to keep off her sheep, m. */
  work: number;
  /** How wide she runs at the sides of the outrun, m. */
  width: number;
  /** How far in she creeps while walking up with no steady, as a fraction of her working distance. */
  keen: number;
  /** Seconds to come down on a lie down. */
  stop: number;
  /** Seconds before she takes a flank. */
  lag: number;
  /** Pull round toward the balance point while walking up, m/s. */
  balance: number;
  /** How well she covers the sheep's drift off line, 0 to 1. */
  cover: number;
}

export const DOGS: DogKind[] = [
  {
    id: 'fly',
    name: 'Fly',
    she: true,
    speed: 9.5,
    flank: 7.2,
    walk: 1.9,
    work: 10.5,
    width: 46,
    keen: 0.42,
    stop: 0.25,
    lag: 0.15,
    balance: 0.5,
    cover: 0.7,
  },
  {
    id: 'nell',
    name: 'Nell',
    she: true,
    speed: 8.4,
    flank: 6.4,
    walk: 1.6,
    work: 13,
    width: 58,
    keen: 0.16,
    stop: 0.95,
    lag: 0.25,
    balance: 0.35,
    cover: 1,
  },
  {
    id: 'moss',
    name: 'Moss',
    she: false,
    speed: 9.8,
    flank: 7.6,
    walk: 1.8,
    work: 11.5,
    width: 34,
    keen: 0.3,
    stop: 0.3,
    lag: 0.75,
    balance: 0.7,
    cover: 0.35,
  },
];

export type Mode = 'heel' | 'outrun' | 'set' | 'flank' | 'walkup' | 'stand' | 'down' | 'recall' | 'shed' | 'hold';

/** How far round one flank whistle takes her, radians. Repeat it, or hold it, for more. */
export const FLANK_STEP = 0.35;

export interface Ctx {
  /** Centre of the sheep she is working. */
  cx: number;
  cy: number;
  /** Nearest ewe to her. */
  nearest: number;
  /** Handler position. */
  hx: number;
  hy: number;
  /** Where she sits at heel. */
  heelX: number;
  heelY: number;
  /** The sheep's mean heading and speed. */
  flockHeading: number;
  flockSpeed: number;
  /** Close work (shed and pen): she comes in nearer and quieter. */
  close: boolean;
}

export class Dog {
  kind: DogKind;
  x: number;
  y: number;
  vx = 0;
  vy = 0;
  heading = Math.PI / 2;
  speed = 0;
  mode: Mode = 'heel';
  dir = 1;
  /** Seconds of steady left: a steady slows her for a few seconds, then she picks up again. */
  steadyT = 0;
  /** Radians of flank still to run, and what she goes back to after. */
  flankLeft = 0;
  private resume: Mode = 'walkup';
  private lastTheta = 0;
  /** Time spent walking up without a steady; her keenness grows with it. */
  creep = 0;
  /** A command waiting out her reaction time. */
  private pending: { cmd: Command; t: number } | null = null;
  /** Shed and hold targets set by the trial. */
  gapX = 0;
  gapY = 0;
  holdX = 0;
  holdY = 0;
  /** Pose for drawing: 0..1 each. */
  crouch = 0;
  lie = 1;
  gait = 0;
  /** Seconds since she arrived behind the sheep on the outrun. */
  setTime = 0;
  /** Outrun progress round the flock, 0 at the handler to PI behind. */
  progress = 0;

  constructor(kind: DogKind, x: number, y: number) {
    this.kind = kind;
    this.x = x;
    this.y = y;
  }

  /** A whistle reaches her. Returns false if she has nothing to do with it right now. */
  hear(cmd: Command): boolean {
    if (this.mode === 'heel' && cmd !== 'comebye' && cmd !== 'away') return false;
    if (cmd === 'steady') {
      this.steadyT = 4;
      this.creep = 0;
      return true;
    }
    let delay = 0.12;
    if (cmd === 'comebye' || cmd === 'away') delay += this.kind.lag * (this.mode === 'heel' ? 0.2 : 1);
    if (cmd === 'liedown') delay = 0.08;
    this.pending = { cmd, t: delay };
    return true;
  }

  private obey(cmd: Command): void {
    switch (cmd) {
      case 'comebye':
      case 'away': {
        const dir = cmd === 'comebye' ? -1 : 1;
        if (this.mode === 'heel') {
          this.dir = dir;
          this.mode = 'outrun';
          this.progress = 0;
        } else if (this.mode === 'flank' && this.dir === dir) {
          this.flankLeft = Math.min(Math.PI * 1.2, this.flankLeft + FLANK_STEP);
        } else {
          if (this.mode !== 'flank') {
            this.resume = this.mode === 'down' || this.mode === 'stand' || this.mode === 'set' ? 'stand' : 'walkup';
          }
          this.dir = dir;
          this.mode = 'flank';
          this.flankLeft = FLANK_STEP;
          this.lastTheta = NaN;
        }
        break;
      }
      case 'walkup':
        this.mode = 'walkup';
        this.creep = 0;
        break;
      case 'liedown':
        this.mode = 'down';
        break;
      case 'thatlldo':
        this.mode = 'recall';
        break;
      case 'shed':
        this.mode = 'shed';
        break;
      default:
        break;
    }
  }

  /** Send her straight to a mode (used by the trial for set pieces). */
  force(mode: Mode): void {
    this.mode = mode;
    this.pending = null;
  }

  step(dt: number, c: Ctx): void {
    if (this.pending) {
      this.pending.t -= dt;
      if (this.pending.t <= 0) {
        const cmd = this.pending.cmd;
        this.pending = null;
        this.obey(cmd);
      }
    }
    const k = this.kind;
    if (this.steadyT > 0) this.steadyT -= dt;
    const steady = this.steadyT > 0;
    const relx = this.x - c.cx;
    const rely = this.y - c.cy;
    const r = Math.hypot(relx, rely) || 1e-3;
    const theta = Math.atan2(rely, relx);
    const thetaH = Math.atan2(c.hy - c.cy, c.hx - c.cx);
    const alpha = wrap(theta - thetaH);
    let tx = this.x;
    let ty = this.y;
    let want = 0;
    let accel = 13;
    let lieTarget = 0;

    const toward = (px: number, py: number, sp: number) => {
      tx = px;
      ty = py;
      want = sp;
    };

    switch (this.mode) {
      case 'heel': {
        toward(c.heelX, c.heelY, Math.min(2.5, Math.hypot(c.heelX - this.x, c.heelY - this.y) * 2));
        lieTarget = 1;
        break;
      }
      case 'outrun': {
        this.progress = Math.max(this.progress, this.dir * alpha);
        const p = this.progress;
        const behind = Math.PI - 0.1;
        const liftDist = k.work + 7;
        if (p >= behind) {
          this.mode = 'set';
          this.setTime = 0;
          break;
        }
        const wide = k.width;
        const radius =
          p < Math.PI * 0.5 ? wide : wide + (liftDist - wide) * smooth((p - Math.PI * 0.5) / (Math.PI * 0.5));
        const lead = 0.42 + 1.15 * clamp((r - radius) / 140, 0, 1);
        const ta = theta + this.dir * Math.min(lead, behind - p + 0.25);
        const finalR = p + lead >= behind ? liftDist : radius;
        const px = c.cx + Math.cos(ta) * finalR;
        const py = c.cy + Math.sin(ta) * finalR;
        const behindX = c.cx - Math.cos(thetaH) * liftDist;
        const behindY = c.cy - Math.sin(thetaH) * liftDist;
        const dBehind = Math.hypot(behindX - this.x, behindY - this.y);
        const sp = k.speed * clamp(0.35 + dBehind / 55, 0.35, 1);
        toward(px, py, sp);
        accel = 16;
        break;
      }
      case 'set': {
        this.setTime += dt;
        lieTarget = this.setTime > 0.6 ? 0.35 : 0;
        want = 0;
        if (this.setTime > 2.4) {
          this.mode = 'walkup';
          this.creep = 0;
        }
        break;
      }
      case 'flank': {
        if (!Number.isNaN(this.lastTheta)) this.flankLeft -= this.dir * wrap(theta - this.lastTheta);
        this.lastTheta = theta;
        if (this.flankLeft <= 0) {
          this.mode = this.resume;
          this.creep = 0;
          break;
        }
        const fw = c.close ? k.work * 0.55 : k.work;
        const rt = clamp(r, fw * 0.9, fw * 2.6);
        const ta = theta + this.dir * Math.min(0.55, this.flankLeft + 0.15);
        const sp = (steady ? 0.45 : 1) * k.flank * clamp(r / 10, 0.45, 1) * clamp(this.flankLeft / 0.25, 0.4, 1);
        toward(c.cx + Math.cos(ta) * rt, c.cy + Math.sin(ta) * rt, sp);
        break;
      }
      case 'walkup': {
        if (!steady) this.creep = Math.min(1, this.creep + dt / 9);
        const work = c.close ? k.work * 0.5 : k.work;
        const close = work * (steady ? 1.12 : 1 - k.keen * this.creep);
        const gap = c.nearest - close;
        let vr = clamp(gap * 0.9, 0, (steady ? 0.55 : 1 + 0.5 * this.creep) * k.walk);
        if (c.nearest > 40) vr = Math.min(k.speed * 0.6, gap * 0.5);
        // Her own pull round toward the balance point, on the far side of the sheep from her handler.
        // A good dog also covers: if the sheep drift off the line to her handler she leans the other way.
        let target = thetaH + Math.PI;
        if (c.flockSpeed > 0.35) {
          const drift = wrap(c.flockHeading - (theta + Math.PI));
          target -= clamp(drift, -0.6, 0.6) * k.cover;
        }
        const off = wrap(target - theta);
        const a = Math.abs(off);
        let g = a < 1.2 ? clamp(off * 3.2, -1.7, 1.7) : Math.sign(off) * 1.7 * (Math.sin(a) / Math.sin(1.2));
        if (a > Math.PI / 2) g *= 0.65;
        const vt = k.balance * g * (steady ? 0.5 : 1);
        const ux = -relx / r;
        const uy = -rely / r;
        // Unit tangent that carries her anticlockwise round the sheep (alpha increasing).
        const px = uy;
        const py = -ux;
        const vx = ux * vr + px * vt;
        const vy = uy * vr + py * vt;
        const sp = Math.hypot(vx, vy);
        toward(this.x + vx, this.y + vy, sp);
        accel = 6;
        break;
      }
      case 'stand': {
        want = 0;
        accel = 9;
        break;
      }
      case 'down': {
        want = 0;
        accel = k.stop > 0.5 ? 5 : 14;
        lieTarget = this.speed < 1.2 ? 1 : 0;
        break;
      }
      case 'recall': {
        const d = Math.hypot(c.heelX - this.x, c.heelY - this.y);
        toward(c.heelX, c.heelY, clamp(d * 0.8, 1, k.speed * 0.8));
        if (d < 1.2) this.mode = 'heel';
        break;
      }
      case 'shed': {
        // Through the gap toward her handler, then round to face what she is taking off.
        const d = Math.hypot(this.gapX - this.x, this.gapY - this.y);
        toward(this.gapX, this.gapY, Math.max(3, k.flank * 0.9));
        accel = 18;
        if (d < 1.4) this.mode = 'hold';
        break;
      }
      case 'hold': {
        const hx = this.holdX - this.x;
        const hy = this.holdY - this.y;
        const d = Math.hypot(hx, hy) || 1;
        const sp = d > k.work * 0.9 ? k.walk * 0.9 : 0;
        toward(this.x + (hx / d) * 2, this.y + (hy / d) * 2, sp);
        break;
      }
    }

    // Steer.
    const dx = tx - this.x;
    const dy = ty - this.y;
    const dl = Math.hypot(dx, dy);
    let dvx = 0;
    let dvy = 0;
    if (dl > 1e-3 && want > 0) {
      dvx = (dx / dl) * want;
      dvy = (dy / dl) * want;
    }
    const ax = dvx - this.vx;
    const ay = dvy - this.vy;
    const al = Math.hypot(ax, ay);
    const maxA = accel * dt;
    if (al > maxA) {
      this.vx += (ax / al) * maxA;
      this.vy += (ay / al) * maxA;
    } else {
      this.vx = dvx;
      this.vy = dvy;
    }
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    keepInField(this, 1.2);
    this.speed = Math.hypot(this.vx, this.vy);
    if (this.speed > 0.35) {
      const h = Math.atan2(this.vy, this.vx);
      this.heading = wrap(this.heading + clamp(wrap(h - this.heading), -9 * dt, 9 * dt));
    } else if (this.mode !== 'heel' && this.mode !== 'recall') {
      // Standing or down, she keeps her eye on the sheep.
      const h = Math.atan2(c.cy - this.y, c.cx - this.x);
      this.heading = wrap(this.heading + clamp(wrap(h - this.heading), -3 * dt, 3 * dt));
    }
    const nearSheep = c.nearest < 30 && this.mode !== 'heel' && this.mode !== 'recall';
    const crouchTarget = nearSheep && this.speed < 4.5 ? 1 : 0;
    this.crouch = approach(this.crouch, crouchTarget, 4, dt);
    this.lie = approach(this.lie, lieTarget, this.mode === 'down' ? 1.4 / Math.max(0.2, k.stop) : 6, dt);
    this.gait += dt * (this.speed < 2.6 ? this.speed * 3.1 : 7 + this.speed * 1.25);
  }

  /** What the sheep feel from her. */
  threat(): { reach: number; press: number } {
    const lying = this.lie > 0.6;
    // A dog creeping quietly makes a smaller flight zone than one coming in fast.
    return {
      reach: 15 * (lying ? 0.72 : 1) * Math.min(1.4, 0.62 + 0.13 * this.speed),
      press: lying ? 0.55 : 1,
    };
  }
}

function smooth(t: number): number {
  t = clamp(t, 0, 1);
  return t * t * (3 - 2 * t);
}
