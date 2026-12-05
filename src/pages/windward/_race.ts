// The race: course, the three-minute start sequence, the start line, the
// windward mark (left to port), the finish, and the parts of the Racing Rules
// of Sailing the boats can break: being over the line at the start (rule 29),
// touching a mark (rule 31), and failing to keep clear (rules 10, 11, 12).
// Penalties are turns (rule 44): one turn for a mark, two for a boat.

import { Boat, type Controls, HULL_LENGTH, wrap } from './_boat';
import { Pilot, type Plan, type Skill } from './_pilot';
import { type Conditions, Wind, rng } from './_wind';

export interface Point {
  x: number;
  y: number;
}

export interface Entry {
  id: number;
  sail: string;
  hull: string;
  you: boolean;
  boat: Boat;
  pilot: Pilot;
  /** 0 before starting, 1 the beat, 2 the run, 3 finished. */
  leg: 0 | 1 | 2 | 3;
  ocs: boolean;
  wasOcs: boolean;
  sweep: number;
  lastAng: number | null;
  rounding: boolean;
  /** Degrees of penalty turn owed, and turned so far. */
  owed: number;
  /** Which way to turn: bearing away first, so the boat keeps speed. */
  spinDir: 1 | -1;
  /** Seconds spent looking for clear water before turning. */
  spinWait: number;
  turned: number;
  lastHeading: number;
  penalties: number;
  capsizes: number;
  finish: number | null;
  track: Point[];
  progress: number;
  place: number;
}

export type Sound = 'short' | 'long' | 'none';

export interface RaceEvent {
  kind:
    | 'signal'
    | 'start'
    | 'ocs'
    | 'returned'
    | 'recall-down'
    | 'rounded'
    | 'finish'
    | 'penalty'
    | 'cleared'
    | 'contact'
    | 'capsize'
    | 'righted';
  entry?: Entry;
  other?: Entry;
  text: string;
  sound?: Sound;
}

export interface Flags {
  /** The class flag: up from the warning signal to the start. */
  cls: boolean;
  /** The preparatory flag, P. */
  p: boolean;
  /** Individual recall, X. */
  x: boolean;
}

export const COURSE = {
  pin: { x: -40, y: 0 },
  committee: { x: 40, y: 0 },
  mark: { x: 0, y: 200 },
};

const FLEET: { sail: string; hull: string }[] = [
  { sail: '207', hull: '#d9412f' },
  { sail: '1877', hull: '#f0bf2a' },
  { sail: '96', hull: '#24508f' },
  { sail: '2051', hull: '#efeadd' },
  { sail: '733', hull: '#2f8a5b' },
  { sail: '1420', hull: '#24262b' },
];

const BOAT_R = 0.72;
const MARK_R = 0.75;

/** Change a boat's velocity by a world-frame amount. */
function nudge(b: Boat, dvx: number, dvy: number): void {
  const sh = Math.sin(b.heading);
  const ch = Math.cos(b.heading);
  b.u += dvx * sh + dvy * ch;
  b.w += dvx * ch - dvy * sh;
}

export function circles(b: Boat): Point[] {
  const sx = Math.sin(b.heading);
  const cy = Math.cos(b.heading);
  return [-1.25, 0, 1.25].map((a) => ({ x: b.x + sx * a, y: b.y + cy * a }));
}

/** Committee boat hull as circles: 9 m long, bow into the wind. */
export function committeeCircles(): Point[] {
  const c = COURSE.committee;
  return [-3.2, -1.6, 0, 1.6, 3.2].map((a) => ({ x: c.x + 1.6, y: c.y + a }));
}

export class Race {
  readonly wind: Wind;
  readonly entries: Entry[] = [];
  readonly seed: number;
  t = -400;
  phase: 'attract' | 'sequence' | 'racing' = 'attract';
  flags: Flags = { cls: false, p: false, x: false };
  events: RaceEvent[] = [];
  private fouls = new Map<string, number>();
  private touching = new Set<string>();
  private recallUntil = 0;

  constructor(cond: Conditions, seed: number) {
    this.seed = seed;
    this.wind = new Wind(cond, seed);
    const r = rng(seed ^ 0x51ed);
    const up = cond.id === 'fresh' ? 0.74 : 0.78;
    // Spread the fleet's favourite spots along the line, in a shuffled order.
    const spots = FLEET.map((_, i) => (i + 0.5) / FLEET.length);
    for (let i = spots.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [spots[i], spots[j]] = [spots[j], spots[i]];
    }
    FLEET.forEach((f, i) => {
      const skill: Skill = {
        up: up + (r() - 0.5) * 0.06,
        down: 2.96 + (r() - 0.5) * 0.14,
        attack: 0.34 + r() * 0.06,
        tackGain: 0.05 + r() * 0.07,
        margin: -1.5 + r() * 6,
        spot: 0.06 + spots[i] * 0.88 + (r() - 0.5) * 0.06,
        heel: 0.26 + r() * 0.06,
      };
      const boat = new Boat();
      this.entries.push({
        id: i,
        sail: f.sail,
        hull: f.hull,
        you: i === 0,
        boat,
        pilot: new Pilot(skill),
        leg: 0,
        ocs: false,
        wasOcs: false,
        sweep: 0,
        lastAng: null,
        rounding: false,
        owed: 0,
        spinDir: -1,
        spinWait: 0,
        turned: 0,
        lastHeading: 0,
        penalties: 0,
        capsizes: 0,
        finish: null,
        track: [],
        progress: 0,
        place: i + 1,
      });
    });
    this.placeFleet(r);
  }

  get you(): Entry {
    return this.entries[0];
  }

  private placeFleet(r: () => number): void {
    this.entries.forEach((e, i) => {
      const x = -60 + i * 24 + (r() - 0.5) * 8;
      const y = -45 - r() * 30;
      e.boat.place(x, y, wrap(Math.PI / 2 + (r() < 0.5 ? 0 : Math.PI) + (r() - 0.5) * 0.4));
      e.boat.u = 1.2;
      e.boat.boomSide = Math.sin(e.boat.heading) > 0 ? -1 : 1;
      e.boat.boom = e.boat.boomSide * 0.8;
      e.lastHeading = e.boat.heading;
    });
  }

  /** Go to the start: the warning signal comes 5 seconds later. */
  begin(): void {
    this.phase = 'sequence';
    this.t = -185;
    const you = this.you.boat;
    you.place(14, -38, Math.PI / 2 + 0.2);
    you.u = 1.6;
    you.boomSide = -1;
    you.boom = -0.9;
    you.sheet = 0.3;
    this.you.lastHeading = you.heading;
  }

  /** Jump the sequence forward (to one minute, for visitors who want to get on). */
  skipTo(t: number): void {
    if (this.t >= t) return;
    // Let the fleet sail through the gap so nobody is left frozen.
    const dt = 1 / 30;
    while (this.t < t - 0.001) this.step(dt, null, true);
  }

  private emit(ev: RaceEvent): void {
    this.events.push(ev);
  }

  private signals(prev: number, now: number): void {
    const at = (s: number) => prev < s && now >= s;
    if (this.phase === 'attract') return;
    if (at(-180)) {
      this.flags.cls = true;
      this.emit({ kind: 'signal', text: 'Warning signal: class flag up', sound: 'short' });
    }
    if (at(-120)) {
      this.flags.p = true;
      this.emit({ kind: 'signal', text: 'Preparatory signal: P flag up', sound: 'short' });
    }
    if (at(-60)) {
      this.flags.p = false;
      this.emit({ kind: 'signal', text: 'One minute: P flag down', sound: 'long' });
    }
    if (at(0)) {
      this.flags.cls = false;
      this.phase = 'racing';
      // Over the line or its extensions at the signal (rule 29.1).
      const over = this.entries.filter((e) => e.boat.y > 0.2);
      for (const e of over) {
        e.ocs = true;
        e.wasOcs = true;
      }
      if (over.length) {
        this.flags.x = true;
        this.recallUntil = 120;
        this.emit({
          kind: 'ocs',
          text: `Start, individual recall: ${over.map((e) => (e.you ? 'you' : e.sail)).join(', ')} over`,
          sound: 'short',
        });
      } else {
        this.emit({ kind: 'start', text: 'Start: class flag down, all clear', sound: 'short' });
      }
    }
    if (this.flags.x && (now >= this.recallUntil || this.entries.every((e) => !e.ocs))) {
      this.flags.x = false;
      this.emit({ kind: 'recall-down', text: 'X flag down', sound: 'none' });
    }
  }

  private plan(e: Entry): Plan {
    const b = e.boat;
    const { pin, committee, mark } = COURSE;
    if (e.owed > 0 && e.leg > 0 && e.leg < 3) {
      // Turn in clear water; get there by bearing off below the fleet.
      if (e.spinWait > 8 || this.clearOfOthers(e, 14)) return { kind: 'spin', dir: e.spinDir };
      e.spinWait += 1 / 60;
      return { kind: 'go', to: { x: b.x + e.spinDir * -12, y: b.y - 25 } };
    }
    if (e.leg === 3) return { kind: 'drift' };
    if (e.leg === 0) {
      if (this.t < 0) {
        const lx = pin.x + e.pilot.skill.spot * (committee.x - pin.x);
        const spot = { x: lx, y: -24 };
        const line = { x: lx, y: 2 };
        const speed = this.wind.cond.speed * 0.42;
        const eta = Math.hypot(line.x - b.x, line.y - b.y) / speed + 5;
        return { kind: 'hold', spot, line, launchIn: -this.t - eta - e.pilot.skill.margin };
      }
      const x = Math.max(pin.x + 8, Math.min(committee.x - 8, b.x));
      // Over early, or above the line outside its ends: get back below it first.
      if (e.ocs || b.y > 0) return { kind: 'go', to: { x, y: -14 } };
      return { kind: 'go', to: { x, y: 12 } };
    }
    if (e.leg === 1) {
      const d = Math.hypot(b.x - mark.x, b.y - mark.y);
      if (e.rounding || (d < 15 && b.y > mark.y - 14)) {
        e.rounding = true;
        return { kind: 'round', mark };
      }
      return { kind: 'go', to: { x: mark.x + 7, y: mark.y - 1 } };
    }
    const fx = Math.max(pin.x + 10, Math.min(committee.x - 14, b.x));
    // Outside the committee boat end: come round its bow, not through it.
    if (b.x > committee.x - 3 && b.y < 12) return { kind: 'go', to: { x: committee.x + 10, y: 18 } };
    if (b.y > 35) return { kind: 'go', to: { x: Math.max(pin.x + 9, Math.min(committee.x - 9, b.x * 0.6)), y: 0 } };
    // Close to the line: reach straight across it; missed it: come back above it.
    if (b.y > -1) return { kind: 'go', to: { x: fx, y: -12 } };
    return { kind: 'go', to: { x: fx, y: 8 } };
  }

  /** One fixed step. player: the visitor's controls, or null to let a pilot sail. */
  step(dt: number, player: Controls | null, quiet = false): void {
    const prevT = this.t;
    this.wind.update(dt, this.t);
    for (const e of this.entries) {
      const b = e.boat;
      const w = this.wind.at(b.x, b.y, this.t);
      let ctl: Controls;
      if (e.you && player && this.phase !== 'attract') ctl = player;
      else ctl = e.pilot.fly(b, this.plan(e), w.dir, this.t);
      const px = b.x;
      const py = b.y;
      const wasCapsized = b.capsized;
      b.step(dt, ctl, w.vx, w.vy);
      if (!wasCapsized && b.capsized) {
        e.capsizes++;
        this.emit({ kind: 'capsize', entry: e, text: e.you ? 'Capsized' : `${e.sail} capsized` });
      } else if (wasCapsized && !b.capsized && e.you) {
        this.emit({ kind: 'righted', entry: e, text: 'Righted' });
      }
      this.course(e, px, py);
      // Penalty turns, counted in one direction (rule 44.2).
      const dh = wrap(b.heading - e.lastHeading);
      e.lastHeading = b.heading;
      if (e.owed > 0) {
        e.turned += dh;
        if (Math.abs(e.turned) * (180 / Math.PI) >= e.owed) {
          e.owed = 0;
          e.turned = 0;
          this.emit({ kind: 'cleared', entry: e, text: e.you ? 'Penalty taken' : `${e.sail} took a penalty` });
        }
      }
    }
    this.contacts();
    if (!quiet) this.keepClear();
    this.t += dt;
    this.signals(prevT, this.t);
    if (Math.floor(this.t) !== Math.floor(prevT) && this.t > -40) {
      for (const e of this.entries) if (e.leg < 3 || e.track.length < 400) e.track.push({ x: e.boat.x, y: e.boat.y });
    }
    this.rank();
  }

  /** Start, rounding, and finish, from where the boat was to where it is. */
  private course(e: Entry, px: number, py: number): void {
    const b = e.boat;
    const { pin, committee, mark } = COURSE;
    const between = (x: number) => x > pin.x && x < committee.x;
    if (this.phase === 'attract') return;
    if (e.leg === 0 && this.t >= 0) {
      if (e.ocs) {
        if (b.y < -0.5) {
          e.ocs = false;
          this.emit({
            kind: 'returned',
            entry: e,
            text: e.you ? 'Back behind the line: start again' : `${e.sail} has returned`,
          });
        }
      } else if (py <= 0 && b.y > 0) {
        const x = px + ((b.x - px) * (0 - py)) / (b.y - py || 1e-6);
        if (between(x)) {
          e.leg = 1;
          if (e.you) this.emit({ kind: 'start', entry: e, text: e.wasOcs ? 'Restarted' : 'Started' });
        }
      }
    } else if (e.leg === 1) {
      const dx = b.x - mark.x;
      const dy = b.y - mark.y;
      const d = Math.hypot(dx, dy);
      const ang = Math.atan2(dx, dy);
      if (d < 45) {
        // Circling the wrong way (a penalty turn by the mark) can't bank a debt.
        if (e.lastAng !== null) e.sweep = Math.max(-1.6, e.sweep - wrap(ang - e.lastAng));
        e.lastAng = ang;
        if (e.sweep > (200 * Math.PI) / 180) {
          e.leg = 2;
          e.rounding = false;
          this.emit({ kind: 'rounded', entry: e, text: e.you ? 'Rounded the windward mark' : `${e.sail} rounded` });
        }
      } else {
        e.lastAng = null;
        e.sweep = Math.max(0, e.sweep);
        if (d > 60) e.rounding = false;
      }
    } else if (e.leg === 2) {
      if (py > 0 && b.y <= 0) {
        const x = px + ((b.x - px) * (0 - py)) / (b.y - py || 1e-6);
        if (between(x)) {
          e.leg = 3;
          e.finish = this.t;
          const place = this.entries.filter((o) => o.finish !== null).length;
          this.emit({
            kind: 'finish',
            entry: e,
            text: e.you ? 'Finished' : `${e.sail} finished`,
            sound: place === 1 ? 'short' : 'none',
          });
        }
      }
    }
  }

  /** Who must keep clear: true when a must keep clear of b. */
  giveWay(a: Entry, b: Entry): boolean {
    if (a.boat.capsized) return false;
    if (b.boat.capsized) return true;
    // A boat taking a penalty keeps clear of everyone (rule 22.2).
    if (a.owed > 0 && b.owed === 0) return true;
    if (b.owed > 0 && a.owed === 0) return false;
    if (a.boat.tack !== b.boat.tack) return a.boat.tack === -1;
    // Same tack: clear astern keeps clear; overlapped, windward keeps clear.
    const hx = Math.sin(b.boat.heading);
    const hy = Math.cos(b.boat.heading);
    const rel = (a.boat.x - b.boat.x) * hx + (a.boat.y - b.boat.y) * hy;
    if (rel < -HULL_LENGTH) return true;
    const relB = (b.boat.x - a.boat.x) * Math.sin(a.boat.heading) + (b.boat.y - a.boat.y) * Math.cos(a.boat.heading);
    if (relB < -HULL_LENGTH) return false;
    const d = this.wind.dirAt(this.t);
    const ux = Math.sin(d);
    const uy = Math.cos(d);
    return a.boat.x * ux + a.boat.y * uy > b.boat.x * ux + b.boat.y * uy;
  }

  private penalise(e: Entry, deg: number, why: string): void {
    if (e.leg === 0 && this.t < 0) return;
    if (e.leg === 3) return;
    // Still owing turns from the last incident: this one is part of it.
    if (e.owed >= deg) return;
    if (e.owed === 0) {
      e.spinDir = e.boat.tack === 1 ? -1 : 1;
      e.spinWait = 0;
    }
    e.owed = Math.max(e.owed, deg);
    e.turned = 0;
    e.penalties++;
    this.emit({ kind: 'penalty', entry: e, text: why, sound: 'none' });
  }

  private contacts(): void {
    const list = this.entries;
    const cs = list.map((e) => circles(e.boat));
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        let hit = false;
        for (const p of cs[i]) {
          for (const q of cs[j]) {
            const dx = q.x - p.x;
            const dy = q.y - p.y;
            const d = Math.hypot(dx, dy);
            if (d < BOAT_R * 2 && d > 1e-6) {
              hit = true;
              const nx = dx / d;
              const ny = dy / d;
              const push = (BOAT_R * 2 - d) * 0.5;
              list[i].boat.x -= nx * push;
              list[i].boat.y -= ny * push;
              list[j].boat.x += nx * push;
              list[j].boat.y += ny * push;
              // Take out the closing speed along the contact normal, shared equally.
              const closing = (list[i].boat.vx - list[j].boat.vx) * nx + (list[i].boat.vy - list[j].boat.vy) * ny;
              if (closing > 0) {
                nudge(list[i].boat, -nx * closing * 0.5, -ny * closing * 0.5);
                nudge(list[j].boat, nx * closing * 0.5, ny * closing * 0.5);
              }
            }
          }
        }
        const key = `${i}-${j}`;
        if (!hit) {
          this.touching.delete(key);
          continue;
        }
        const a = list[i];
        const b = list[j];
        // Only a fresh contact counts, not boats still rubbing alongside.
        const fresh = !this.touching.has(key);
        this.touching.add(key);
        if (fresh) {
          a.boat.u *= 0.75;
          b.boat.u *= 0.75;
        }
        const last = this.fouls.get(key) ?? -99;
        if (!fresh || this.t - last < 5) continue;
        this.fouls.set(key, this.t);
        this.emit({ kind: 'contact', entry: a, other: b, text: 'Contact' });
        // Rubbing alongside on the same tack between two other boats goes unprotested.
        if (!a.you && !b.you && a.boat.tack === b.boat.tack) continue;
        const fault = this.giveWay(a, b) ? a : this.giveWay(b, a) ? b : null;
        if (fault) {
          const other = fault === a ? b : a;
          this.penalise(
            fault,
            720,
            fault.you
              ? `Foul on ${other.sail}: take a two-turns penalty`
              : `${fault.sail} fouled ${other.you ? 'you' : other.sail}: two-turns penalty`,
          );
        }
      }
    }
    // Marks and the committee boat.
    const marks: { p: Point; r: number; mark: boolean }[] = [
      { p: COURSE.mark, r: MARK_R + 0.1, mark: true },
      { p: COURSE.pin, r: MARK_R, mark: true },
      ...committeeCircles().map((p) => ({ p, r: 1.25, mark: true })),
    ];
    list.forEach((e, i) => {
      for (const m of marks) {
        for (const c of cs[i]) {
          const dx = c.x - m.p.x;
          const dy = c.y - m.p.y;
          const d = Math.hypot(dx, dy);
          const min = m.r + BOAT_R;
          if (d < min && d > 1e-6) {
            const nx = dx / d;
            const ny = dy / d;
            e.boat.x += nx * (min - d);
            e.boat.y += ny * (min - d);
            const closing = -(e.boat.vx * nx + e.boat.vy * ny);
            if (closing > 0) nudge(e.boat, nx * closing, ny * closing);
            const key = `m${i}`;
            const last = this.fouls.get(key) ?? -99;
            if (this.t - last > 8 && m.mark) {
              this.fouls.set(key, this.t);
              this.penalise(e, 360, e.you ? 'Touched a mark: take a one-turn penalty' : `${e.sail} touched a mark`);
            }
          }
        }
      }
    });
  }

  /** Pilots look ahead and bear away for boats they must keep clear of. */
  private keepClear(): void {
    const list = this.entries;
    const obstacles = [
      { p: COURSE.pin, w: 6 },
      { p: { x: COURSE.committee.x + 1.6, y: COURSE.committee.y }, w: 7 },
      { p: COURSE.mark, w: 3.5 },
    ];
    for (const a of list) {
      if (a.you || a.boat.capsized || a.leg === 3) continue;
      // Steer round the pin and the committee boat rather than into them.
      for (const { p: o, w } of obstacles) {
        const dx = o.x - a.boat.x;
        const dy = o.y - a.boat.y;
        const d = Math.hypot(dx, dy);
        if (d > 22) continue;
        const hx = Math.sin(a.boat.heading);
        const hy = Math.cos(a.boat.heading);
        const ahead = dx * hx + dy * hy;
        const side = hx * dy - hy * dx;
        if (ahead > -1 && Math.abs(side) < w) a.pilot.avoid(side > 0 ? 0.6 : -0.6, this.t + 0.8);
      }
      for (const b of list) {
        if (a === b || b.leg === 3) continue;
        const dx = b.boat.x - a.boat.x;
        const dy = b.boat.y - a.boat.y;
        const d = Math.hypot(dx, dy);
        if (d > 25) continue;
        if (d < 7 && (this.giveWay(a, b) || d < 4)) {
          // Already close alongside: steer away from the other boat.
          const side = Math.sin(a.boat.heading) * dy - Math.cos(a.boat.heading) * dx;
          a.pilot.avoid(side > 0 ? 0.35 : -0.35, this.t + 1);
          continue;
        }
        const dvx = b.boat.vx - a.boat.vx;
        const dvy = b.boat.vy - a.boat.vy;
        const v2 = dvx * dvx + dvy * dvy || 1e-6;
        const tca = -(dx * dvx + dy * dvy) / v2;
        if (tca < 0 || tca > 6) continue;
        const cx = dx + dvx * tca;
        const cy = dy + dvy * tca;
        if (Math.hypot(cx, cy) > 9) continue;
        // Duck well behind: bear away hard and hold it until the other boat is past.
        if (this.giveWay(a, b)) a.pilot.avoid(-a.boat.tack * (a.boat.tack !== b.boat.tack ? 0.8 : 0.5), this.t + 2.5);
      }
    }
  }

  private clearOfOthers(e: Entry, r: number): boolean {
    return this.entries.every((o) => o === e || o.owed > 0 || Math.hypot(o.boat.x - e.boat.x, o.boat.y - e.boat.y) > r);
  }

  private rank(): void {
    const { mark } = COURSE;
    const beat = Math.hypot(mark.x, mark.y);
    for (const e of this.entries) {
      const b = e.boat;
      if (e.leg === 3) e.progress = 10000 - (e.finish ?? 0);
      else if (e.leg === 2) e.progress = 2000 + beat - Math.hypot(b.x, b.y);
      else if (e.leg === 1) e.progress = 1000 + beat - Math.hypot(b.x - mark.x, b.y - mark.y);
      else e.progress = b.y - (e.ocs ? 500 : 0);
    }
    const sorted = [...this.entries].sort((a, b) => b.progress - a.progress);
    sorted.forEach((e, i) => (e.place = i + 1));
  }
}
