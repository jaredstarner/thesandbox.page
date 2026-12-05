// A single-handed racing dinghy: 4.2 m hull, 7.06 m^2 una rig, about 140 kg
// with its sailor. Headings are radians clockwise from north (+y); the boat
// frame is (forward, starboard). Positive heel puts the starboard rail down.

export interface Controls {
  /** Tiller, -1..1: positive turns the bow to starboard (clockwise). */
  helm: number;
  /** Mainsheet, 0 (all out) to 1 (block to block). */
  sheet: number;
}

export type Trim = 'luffing' | 'drawing' | 'stalled' | 'running';

const RHO_AIR = 1.225;
const SAIL_AREA = 7.06;
const MASS_SURGE = 150;
const MASS_SWAY = 230;
const CE_HEIGHT = 2.45;
const ROLL_INERTIA = 240;
const ROLL_DAMPING = 420;
const SAILOR_WEIGHT = 80 * 9.81;
const HIKE_REACH = 1.05;
const LATERAL_K = 850;
const STALL = 0.42;
const CAPSIZE_HEEL = 0.82;

export const HULL_LENGTH = 4.2;
export const BOOM_LENGTH = 2.75;
export const MAST_X = 0.72;
export const MAST_HEIGHT = 6.3;
export const GOOSENECK = 0.95;

/** Boom limit for a mainsheet setting, radians off the centreline. */
export function sheetLimit(sheet: number): number {
  return 0.07 + (1 - sheet) * 1.48;
}
/** The mainsheet setting that limits the boom to b. */
export function sheetFor(b: number): number {
  return Math.max(0, Math.min(1, 1 - (b - 0.07) / 1.48));
}

export function wrap(a: number): number {
  a = (a + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const smooth = (e0: number, e1: number, x: number) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Sail lift coefficient for angle of attack a (radians, signed). */
export function liftCoeff(a: number): number {
  const s = Math.sign(a);
  const m = Math.abs(a);
  const pre = 1.55 * Math.sin((Math.PI / 2) * Math.min(1, m / STALL));
  const post = 1.15 * Math.sin(2 * m);
  return s * (pre + (post - pre) * smooth(STALL, STALL + 0.2, m));
}
/** Sail drag coefficient: induced drag before the stall, a flat plate after. */
export function dragCoeff(a: number): number {
  const m = Math.abs(a);
  const cl = liftCoeff(m);
  const pre = 0.05 + 0.14 * cl * cl;
  const post = 0.06 + 1.3 * Math.sin(m) ** 2;
  return pre + (post - pre) * smooth(STALL, STALL + 0.2, m);
}

/** Hull resistance in newtons at forward speed u (m/s), with the hump before planing. */
export function resistance(u: number): number {
  if (u < 0) return -45 * u * u;
  const k = u / 2.6;
  return 14 * u * u + (60 * k ** 6) / (1 + k ** 4);
}

export class Boat {
  x = 0;
  y = 0;
  heading = 0;
  /** Forward and starboard speed through the water, m/s. */
  u = 0;
  w = 0;
  yawRate = 0;
  heel = 0;
  heelRate = 0;
  rudder = 0;
  /** Signed boom angle, + to starboard. */
  boom = -0.3;
  boomSide: 1 | -1 = -1;
  sheet = 0.3;
  /** Sailor's lateral position, metres from the centreline, + starboard. */
  sailor = 0.4;
  capsized = false;
  capsizeT = 0;
  capsizeSide = 1;

  // Read-outs for drawing, sound, and the instruments.
  awa = 0;
  aws = 0;
  twa = 0;
  tws = 0;
  attack = 0;
  trim: Trim = 'drawing';
  /** 0..1 how hard the sail is flogging. */
  flog = 0;
  /** Sail loading 0..1, for its camber. */
  load = 0;
  /** Set for one step when the boom crashes across in a gybe; its strength. */
  gybeKick = 0;
  /** Set for one step when the boom swings across in a tack. */
  tacked = false;
  /** Seconds left before the boat answers again after a capsize. */
  righting = 0;

  get speed(): number {
    return Math.hypot(this.u, this.w);
  }
  get vx(): number {
    return this.u * Math.sin(this.heading) + this.w * Math.cos(this.heading);
  }
  get vy(): number {
    return this.u * Math.cos(this.heading) - this.w * Math.sin(this.heading);
  }
  /** Tack by the wind on the sail: 1 starboard (boom to port), -1 port. */
  get tack(): 1 | -1 {
    return this.boomSide === -1 ? 1 : -1;
  }

  place(x: number, y: number, heading: number): void {
    this.x = x;
    this.y = y;
    this.heading = heading;
    this.u = 0;
    this.w = 0;
    this.yawRate = 0;
    this.heel = 0;
    this.heelRate = 0;
    this.capsized = false;
  }

  step(dt: number, ctl: Controls, windVx: number, windVy: number): void {
    this.gybeKick = 0;
    this.tacked = false;
    const sh = Math.sin(this.heading);
    const ch = Math.cos(this.heading);
    // Apparent wind: the air's velocity relative to the boat, in the boat frame.
    const ax = windVx - this.vx;
    const ay = windVy - this.vy;
    const af = ax * sh + ay * ch;
    const ar = ax * ch - ay * sh;
    const aws = Math.hypot(af, ar) || 1e-6;
    this.aws = aws;
    this.awa = Math.atan2(-ar, -af);
    const tws = Math.hypot(windVx, windVy);
    this.tws = tws;
    this.twa = wrap(Math.atan2(-windVx, -windVy) - this.heading);

    if (this.capsized) {
      this.stepCapsized(dt, windVx, windVy);
      return;
    }

    // Mainsheet and boom. The boom swings free to leeward up to the sheet's limit.
    const target = clamp(ctl.sheet, 0, 1);
    const sheetRate = target > this.sheet ? 0.9 : 1.7;
    this.sheet += clamp(target - this.sheet, -sheetRate * dt, sheetRate * dt);
    const limit = sheetLimit(this.sheet);
    const expected: 1 | -1 = this.awa > 0 ? -1 : 1;
    const absAwa = Math.abs(this.awa);
    if (expected !== this.boomSide) {
      if (absAwa < Math.PI / 2) {
        this.boomSide = expected;
        this.tacked = true;
      } else if (absAwa < Math.PI - 0.26) {
        // Wind more than 15 degrees by the lee: the boom crashes across.
        const q = 0.5 * RHO_AIR * aws * aws;
        this.gybeKick = Math.min(1, (q * SAIL_AREA * Math.abs(this.boom)) / 900);
        this.boomSide = expected;
        this.heelRate += expected * 0.0055 * q * SAIL_AREA * Math.abs(this.boom) * 0.2;
        this.yawRate += -expected * 0.25 * this.gybeKick;
      }
    }
    const byTheLee = expected !== this.boomSide;
    const free = byTheLee ? limit : Math.min(absAwa, 1.55);
    const boomTarget = this.boomSide * Math.min(free, limit);
    const boomRate = 1.2 + 0.55 * aws;
    this.boom += clamp(boomTarget - this.boom, -boomRate * dt, boomRate * dt);

    // Sail forces. Chord from the mast to the clew; flow is the apparent air velocity.
    const b = Math.abs(this.boom);
    const cf = -Math.cos(b);
    const cr = this.boomSide * Math.sin(b);
    const fa = af / aws;
    const ra = ar / aws;
    const signed = wrap(Math.atan2(ra, fa) - Math.atan2(cr, cf));
    const attack = signed * -this.boomSide;
    this.attack = attack;
    const q = 0.5 * RHO_AIR * aws * aws;
    const area = SAIL_AREA * Math.cos(this.heel) ** 1.2;
    // Lift is square to the flow, on the side the chord is turned away from it.
    const cl = liftCoeff(signed);
    const cd = dragCoeff(attack);
    const lf = -ra;
    const lr = fa;
    const sailF = q * area * (cl * lf + cd * fa);
    const sailR = q * area * (cl * lr + cd * ra);
    this.load = clamp((q * area * Math.abs(cl)) / 520, 0, 1);
    const luff = 1 - smooth(0.03, 0.16, attack);
    this.flog += ((luff * clamp(aws / 3, 0, 1)) - this.flog) * Math.min(1, dt * 6);
    if (absAwa > 2.25) this.trim = 'running';
    else if (attack < 0.09) this.trim = 'luffing';
    else if (attack > 0.5) this.trim = 'stalled';
    else this.trim = 'drawing';

    // Hull and foils.
    this.rudder += clamp(clamp(ctl.helm, -1, 1) * 0.55 - this.rudder, -2.6 * dt, 2.6 * dt);
    const slow = Math.max(Math.abs(this.u), 0.5);
    const lateral = -LATERAL_K * this.w * slow - 90 * this.w * Math.abs(this.w);
    const rudderDrag = 45 * this.rudder * this.rudder * this.u * Math.abs(this.u);
    const du = (sailF - resistance(this.u) - rudderDrag) / MASS_SURGE + this.yawRate * this.w;
    const dw = (sailR + lateral) / MASS_SWAY - this.yawRate * this.u;
    this.u += du * dt;
    this.w += dw * dt;

    // Yaw: the rudder works with speed through the water; heel makes weather helm.
    let yawTarget = (this.u * Math.tan(this.rudder)) / 2.4;
    const helmUp = Math.sin(this.heel) * (Math.abs(this.heel) > 0.38 ? 0.7 : 0.25);
    yawTarget += -helmUp * clamp(this.speed / 2.5, 0.2, 1.2);
    if (this.u < 0.6 && absAwa < 0.7) {
      // In irons the wind blows the bow off.
      yawTarget += -Math.sign(this.awa || 1) * 0.16 * (1 - Math.max(0, this.u) / 0.6);
    }
    this.yawRate += (yawTarget - this.yawRate) * Math.min(1, dt / 0.3);
    this.heading = wrap(this.heading + this.yawRate * dt);

    // Heel: sail side force against the sailor's weight and the hull's form.
    const heelM = sailR * CE_HEIGHT * Math.cos(this.heel);
    // Form stability fades once the leeward rail goes under.
    const formM = -380 * Math.sin(this.heel) * clamp((0.95 - Math.abs(this.heel)) / 0.45, 0, 1);
    const cos = Math.max(0.2, Math.cos(this.heel));
    const want = -(heelM + formM) - 320 * this.heel - 140 * this.heelRate;
    const pWant = clamp(want / (SAILOR_WEIGHT * cos), -HIKE_REACH, HIKE_REACH);
    this.sailor += clamp(pWant - this.sailor, -1.6 * dt, 1.6 * dt);
    const sailorM = this.sailor * SAILOR_WEIGHT * cos;
    const acc = (heelM + formM + sailorM - ROLL_DAMPING * this.heelRate) / ROLL_INERTIA;
    this.heelRate += acc * dt;
    this.heel += this.heelRate * dt;
    if (Math.abs(this.heel) > CAPSIZE_HEEL) {
      this.capsized = true;
      this.capsizeT = 0;
      this.capsizeSide = Math.sign(this.heel) || 1;
    }

    this.x += this.vx * dt;
    this.y += this.vy * dt;
  }

  private stepCapsized(dt: number, windVx: number, windVy: number): void {
    this.capsizeT += dt;
    const t = this.capsizeT;
    const k = Math.min(1, dt / 0.9);
    this.u -= this.u * k;
    this.w -= this.w * k;
    this.yawRate = 0;
    this.flog = 0;
    this.load = 0;
    this.trim = 'luffing';
    // Lying on its side the hull swings until its bow points into the wind.
    const toWind = wrap(Math.atan2(-windVx, -windVy) - this.heading);
    this.heading = wrap(this.heading + clamp(toWind, -1, 1) * 0.35 * dt);
    if (t < 1.4) {
      this.heel += (this.capsizeSide * 1.5 - this.heel) * Math.min(1, dt * 3);
    } else if (t < 6) {
      this.heel = this.capsizeSide * (1.5 + 0.03 * Math.sin(t * 2.1));
    } else if (t < 8.2) {
      // The sailor stands on the centreboard and pulls her up.
      const f = (t - 6) / 2.2;
      this.heel = this.capsizeSide * 1.5 * (1 - f * f * (3 - 2 * f));
    } else {
      this.capsized = false;
      this.heel = 0;
      this.heelRate = 0;
      this.sheet = 0;
      this.boom = this.boomSide * 0.9;
      this.righting = 1.5;
    }
    this.x += this.vx * dt + windVx * 0.03 * dt;
    this.y += this.vy * dt + windVy * 0.03 * dt;
    this.heelRate = 0;
  }
}
