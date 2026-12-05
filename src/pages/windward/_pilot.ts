// Trimming and steering: the auto-sheet the visitor can switch on, and the
// helmsmen sailing the other five boats.

import { type Boat, type Controls, sheetFor, wrap } from './_boat';

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/**
 * The sheet that holds the sail at a working angle of attack, eased when the
 * boat heels past about 16 degrees.
 */
export function autoSheet(b: Boat, attack = 0.37, heelLimit = 0.28): number {
  const a = Math.abs(b.awa);
  let s: number;
  if (a > 2.35) s = 0;
  else s = sheetFor(clamp(a - attack, 0.07, 1.55));
  const over = Math.abs(b.heel) - heelLimit;
  if (over > 0) s -= over * 2.4;
  return clamp(s, 0, 1);
}

/** Tiller to bring the bow onto a heading. */
export function steer(b: Boat, heading: number, gain = 2.2): number {
  const err = wrap(heading - b.heading);
  const helm = clamp(err * gain - b.yawRate * 0.7, -1, 1);
  // Going astern the rudder works the other way.
  return b.u < -0.05 ? -helm : helm;
}

export interface Skill {
  /** True wind angle sailed close-hauled, radians. */
  up: number;
  /** True wind angle sailed on the run. */
  down: number;
  /** Working angle of attack. */
  attack: number;
  /** How much better the other tack must look before tacking. */
  tackGain: number;
  /** Seconds of margin aimed for when timing the start; negative risks being over. */
  margin: number;
  /** Where on the line they like to start, 0 (pin) to 1 (committee boat). */
  spot: number;
  /** Heel the helmsman sails to before easing. */
  heel: number;
}

export interface Target {
  x: number;
  y: number;
}

/** What the race tells a pilot to do this step. */
export type Plan =
  | { kind: 'hold'; spot: Target; launchIn: number; line: Target }
  | { kind: 'go'; to: Target }
  | { kind: 'round'; mark: Target }
  | { kind: 'spin'; dir: 1 | -1 }
  | { kind: 'drift' };

export class Pilot {
  skill: Skill;
  private lastTack = -99;
  /** The tack or gybe this helmsman has decided on, 0 until it chooses. */
  private side: 1 | -1 | 0 = 0;
  private mode: 'up' | 'down' | 'reach' | '' = '';
  /** A heading offset while keeping clear of another boat, and until when. */
  private dodge = 0;
  private dodgeUntil = -1;
  /** Bearing away to get going again after being caught head to wind. */
  private recovering = false;

  constructor(skill: Skill) {
    this.skill = skill;
  }

  avoid(offset: number, until: number): void {
    this.dodge = offset;
    this.dodgeUntil = until;
  }

  /**
   * Heading to make for a point: tack up to it when it is upwind, gybe down
   * to it when it is dead downwind, and reach straight for it otherwise.
   */
  toward(b: Boat, to: Target, windDir: number, t: number): number {
    const k = this.skill;
    const brg = Math.atan2(to.x - b.x, to.y - b.y);
    const off = wrap(brg - windDir);
    const a = Math.abs(off);
    const mode = a < k.up * 1.05 ? 'up' : a > k.down * 0.97 ? 'down' : 'reach';
    if (mode !== this.mode) {
      this.mode = mode;
      this.side = b.tack;
    }
    if (mode === 'reach') return brg;
    const angle = (side: number) => windDir - side * (mode === 'up' ? k.up : k.down);
    if (this.side === 0) this.side = b.tack;
    const here = Math.cos(wrap(angle(this.side) - brg));
    const there = Math.cos(wrap(angle(-this.side) - brg));
    const gain = k.tackGain * (mode === 'down' ? 1.5 : 1);
    if (there > here + gain && t - this.lastTack > 9) {
      this.lastTack = t;
      this.side = -this.side as 1 | -1;
    }
    return angle(this.side);
  }

  /** windDir: local direction the wind comes from. t: race clock. */
  fly(b: Boat, plan: Plan, windDir: number, t: number): Controls {
    const k = this.skill;
    let heading = b.heading;
    let sheet = autoSheet(b, k.attack, k.heel);
    switch (plan.kind) {
      case 'hold': {
        const dx = plan.spot.x - b.x;
        const dy = plan.spot.y - b.y;
        const d = Math.hypot(dx, dy);
        if (plan.launchIn <= 0) {
          // Go: close-hauled on starboard for the spot on the line.
          const brg = Math.atan2(plan.line.x - b.x, plan.line.y - b.y);
          heading = Math.abs(wrap(brg - windDir)) > k.up ? brg : windDir - k.up;
        } else if (d > 14) {
          heading = this.toward(b, plan.spot, windDir, t);
          if (d < 30) sheet *= 0.6;
        } else {
          // Hover on a close reach with the sail let out to spill the wind.
          heading = windDir - 1.15;
          sheet = 0.06;
        }
        break;
      }
      case 'go':
        heading = this.toward(b, plan.to, windDir, t);
        break;
      case 'round': {
        // Circle the mark anticlockwise (leaving it to port) at about 7 m.
        const dx = b.x - plan.mark.x;
        const dy = b.y - plan.mark.y;
        const ang = Math.atan2(dx, dy);
        const r = Math.hypot(dx, dy);
        heading = ang - Math.PI / 2 - clamp((r - 7) * 0.08, -0.6, 0.6);
        // Too close to the wind to follow the circle: stay close-hauled on starboard.
        if (Math.abs(wrap(heading - windDir)) < k.up) heading = windDir - k.up;
        break;
      }
      case 'spin':
        // Keep the bow turning; the irons recovery below gets it moving if it stalls.
        heading = b.heading + plan.dir * 1.0;
        break;
      case 'drift':
        return { helm: 0, sheet: 0 };
    }
    if (t < this.dodgeUntil) heading += this.dodge;
    // Caught near head to wind with no way on: bear away on this tack first.
    const twa = Math.abs(wrap(windDir - b.heading));
    if (!this.recovering && b.u < 0.6 && twa < k.up * (plan.kind === 'spin' ? 0.8 : 1.1) && plan.kind !== 'hold')
      this.recovering = true;
    if (this.recovering) {
      if (b.u > 1.1 || twa > 1.3) this.recovering = false;
      else {
        heading = windDir - b.tack * 1.25;
        sheet = autoSheet(b, k.attack, k.heel);
      }
    }
    return { helm: steer(b, heading), sheet };
  }
}
