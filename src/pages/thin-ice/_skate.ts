// One skater. Push, glide, lean; and what the ice does about it.
import { SHORE, SNOW, THICK, inward, sample, type Lake } from './_lake';

export interface Input {
  push: boolean;
  brake: boolean;
  /** -1 left to 1 right. */
  steer: number;
}

export interface Skater {
  x: number;
  z: number;
  /** Radians; 0 looks along +x, and turning right increases it. */
  heading: number;
  speed: number;
  lean: number;
  /** Stride phase; each half turn is one push. */
  stride: number;
  /** Ice under the blades, cm. */
  ice: number;
  snow: number;
  /** 0 sound, 1 through. */
  strain: number;
  travelled: number;
  safe: { x: number; z: number };
}

/** Below this the sheet gives way under one person, given a moment. */
export const BREAKS = 3.3;
/** Cracks run ahead and behind below this. */
export const ZIPPER = 5;
/** Cracks run out sideways below this. */
export const SIDEWAYS = 3.9;
const OPEN = 0.9;
const TOP_SPEED = 8;

export function makeSkater(lake: Lake): Skater {
  const { start, end } = lake;
  const x = start.x + start.dx * 2.5;
  const z = start.z + start.dz * 2.5;
  return {
    x,
    z,
    heading: Math.atan2(end.z - z, end.x - x),
    speed: 0,
    lean: 0,
    stride: 0,
    ice: sample(lake.field, x, z, THICK),
    snow: 0,
    strain: 0,
    travelled: 0,
    safe: { x, z },
  };
}

export type Step = 'glide' | 'stroke' | 'through';

/** Advance by `dt` seconds (keep it under about 1/60). */
export function step(s: Skater, input: Input, lake: Lake, dt: number): Step {
  let event: Step = 'glide';
  s.lean += (input.steer - s.lean) * Math.min(dt * 6, 1);
  const pace = Math.min(s.speed / TOP_SPEED, 1);
  s.heading += s.lean * (1.35 - 0.65 * pace) * dt;

  if (input.push) {
    s.speed += 2.9 * (1 - s.speed / TOP_SPEED) * dt;
    const before = Math.floor(s.stride / Math.PI);
    s.stride += dt * (3.4 + 1.5 * pace);
    if (Math.floor(s.stride / Math.PI) !== before) event = 'stroke';
  }
  const drag = 0.05 + 0.014 * s.speed + 1.25 * s.snow * pace + (input.brake ? 4.2 : 0);
  s.speed = Math.max(s.speed - drag * dt, 0);

  const dx = Math.cos(s.heading) * s.speed * dt;
  const dz = Math.sin(s.heading) * s.speed * dt;
  s.x += dx;
  s.z += dz;
  s.travelled += Math.hypot(dx, dz);

  const shore = sample(lake.field, s.x, s.z, SHORE);
  if (shore < 1.6) {
    const n = inward(lake.field, s.x, s.z);
    s.x += n.dx * (1.6 - shore);
    s.z += n.dz * (1.6 - shore);
    const into = Math.cos(s.heading) * n.dx + Math.sin(s.heading) * n.dz;
    if (into < 0) s.speed *= Math.max(1 + into * dt * 7, 0);
  }

  s.ice = sample(lake.field, s.x, s.z, THICK);
  s.snow = sample(lake.field, s.x, s.z, SNOW);
  if (s.ice > 5.6) s.safe = { x: s.x, z: s.z };
  if (s.ice < BREAKS) s.strain += ((BREAKS - s.ice) / 0.36) * dt;
  else s.strain = Math.max(s.strain - dt * 0.6, 0);
  if (s.ice < OPEN || s.strain >= 1) event = 'through';
  return event;
}

/** Put the skater back on ice that held, facing the way they came. */
export function recover(s: Skater, lake: Lake) {
  const back = Math.atan2(s.safe.z - s.z, s.safe.x - s.x);
  s.x = s.safe.x;
  s.z = s.safe.z;
  s.heading = back;
  s.speed = 0;
  s.lean = 0;
  s.strain = 0;
  s.ice = sample(lake.field, s.x, s.z, THICK);
  s.snow = sample(lake.field, s.x, s.z, SNOW);
}

export interface Skip {
  x: number;
  z: number;
  /** Metres from the thrower. */
  r: number;
  /** Seconds after the throw. */
  t: number;
  ice: number;
  /** False when it lands in open water or the woods and stops. */
  sounds: boolean;
}

/** A stone thrown low along `heading`: where it bounces, and on what. */
export function throwStone(x: number, z: number, heading: number, lake: Lake): Skip[] {
  const out: Skip[] = [];
  let r = 7;
  let hop = 13;
  let t = 0.32;
  let speed = 27;
  while (r < 96 && hop > 1) {
    const px = x + Math.cos(heading) * r;
    const pz = z + Math.sin(heading) * r;
    const ice = sample(lake.field, px, pz, THICK);
    const ashore = sample(lake.field, px, pz, SHORE) < 0;
    const sounds = !ashore && ice >= OPEN;
    out.push({ x: px, z: pz, r, t, ice, sounds });
    if (!sounds) break;
    r += hop;
    t += hop / speed;
    hop *= 0.87;
    speed *= 0.93;
  }
  return out;
}
