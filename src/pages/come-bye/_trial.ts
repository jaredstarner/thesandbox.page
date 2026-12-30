// The run and its judging on /come-bye/. A national-style course out of a hundred: outrun 20, lift 10,
// fetch 20, drive 30, shed 10, pen 10. Each element starts full and the judge takes points off as it goes:
// commands on the outrun, a tight or crossed outrun, sheep off the line, missed gates, wide turns, running
// sheep, failed sheds, sheep slipping the pen. Elements run in order; when time runs out, the element in
// hand and everything after it scores nothing.

import { Dog, DOGS, type Command, type DogKind } from './_dog';
import { Flock, type Threat } from './_flock';
import { clamp, wrap } from './_math';
import {
  DRIVE_1,
  DRIVE_2,
  FETCH_GATE,
  HANDLER_AT_POST,
  LIFT,
  POST,
  RING,
  alongLine,
  fixedSegments,
  offsetFromLine,
  penBox,
  type Gate,
  type Segment,
} from './_world';

export const ELEMENTS = ['outrun', 'lift', 'fetch', 'drive', 'shed', 'pen'] as const;
export type Element = (typeof ELEMENTS)[number];
export const MAX: Record<Element, number> = { outrun: 20, lift: 10, fetch: 20, drive: 30, shed: 10, pen: 10 };

export type Phase = 'post' | Element | 'done';

export type TrialEvent =
  | { kind: 'say'; text: string }
  | { kind: 'score'; element: Element; points: number }
  | { kind: 'phase'; phase: Phase }
  | { kind: 'end'; reason: 'complete' | 'time' | 'retired' };

const LIMIT = 720;
/** Where the handler stands on the end of the pen rope. */
export const PEN_HANDLER = { x: penBox().x0 - 2.7, y: penBox().y1 + 2.3 };
/** Off-line metres beyond this cost nothing. */
const TOLERANCE = 3.5;
/** Square metres of off-line area per point. */
const AREA_PER_POINT = 120;

interface Leg {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  gate: Gate | null;
  area: number;
  best: number;
  passed: boolean;
  /** Furthest past the gate before turning, for judging the turn. */
  over: number;
  points: number;
}

function leg(ax: number, ay: number, bx: number, by: number, gate: Gate | null, points: number): Leg {
  return { ax, ay, bx, by, gate, area: 0, best: 0, passed: false, over: 0, points };
}

export class Trial {
  flock: Flock;
  dog: Dog;
  kind: DogKind;
  handler = {
    x: HANDLER_AT_POST.x,
    y: HANDLER_AT_POST.y,
    tx: HANDLER_AT_POST.x,
    ty: HANDLER_AT_POST.y,
    heading: Math.PI / 2,
    walking: 0,
  };
  phase: Phase = 'post';
  clock = 0;
  limit = LIMIT;
  events: TrialEvent[] = [];
  scores: Partial<Record<Element, number>> = {};
  notes: Record<Element, string[]> = { outrun: [], lift: [], fetch: [], drive: [], shed: [], pen: [] };
  /** Points taken off so far in each element. */
  off: Record<Element, number> = { outrun: 0, lift: 0, fetch: 0, drive: 0, shed: 0, pen: 0 };
  /** 0 shut to 1 open. */
  penGate = 0;
  segments: Segment[];
  private fixed: Segment[];
  private said = new Map<string, number>();
  private retireAsk = -99;
  private outrunCommands = 0;
  private outrunMin = Infinity;
  private liftStart = { x: LIFT.x, y: LIFT.y };
  private liftFastest = 0;
  private liftSpread = 0;
  private fetchLegs: Leg[] = [];
  private driveLegs: Leg[] = [];
  private legIndex = 0;
  private runTime = 0;
  private runCost: Partial<Record<Element, number>> = {};
  private prevCentre = { x: LIFT.x, y: LIFT.y };
  private crossedPrev = new Map<Gate, number>();
  private phaseStart = 0;
  private shedTries = 0;
  private shedHeld = 0;
  private holdStart = 0;
  private held: number[] = [];
  private nearPen = new Set<number>();
  private broke = 0;
  private endReason: 'complete' | 'time' | 'retired' | null = null;
  private moveBeforeLift = 0;

  constructor(dogId: string, seed: number) {
    this.kind = DOGS.find((d) => d.id === dogId) ?? DOGS[0];
    this.flock = new Flock(seed, 5, LIFT.x, LIFT.y);
    this.dog = new Dog(this.kind, HANDLER_AT_POST.x - 1.1, HANDLER_AT_POST.y + 0.6);
    this.fixed = fixedSegments();
    this.segments = this.fixed.slice();
    this.prevCentre = this.flock.centre();
  }

  get she(): string {
    return this.kind.she ? 'she' : 'he';
  }

  get her(): string {
    return this.kind.she ? 'her' : 'his';
  }

  private say(text: string, key = text, every = 0): void {
    const last = this.said.get(key) ?? -999;
    if (this.clock - last < every) return;
    this.said.set(key, this.clock);
    this.events.push({ kind: 'say', text });
  }

  private take(el: Element, pts: number, note?: string): void {
    if (pts <= 0) return;
    this.off[el] = Math.min(MAX[el], this.off[el] + pts);
    if (note && !this.notes[el].includes(note)) this.notes[el].push(note);
  }

  private finish(el: Element): void {
    if (this.scores[el] !== undefined) return;
    const pts = Math.max(0, Math.round(MAX[el] - this.off[el]));
    this.scores[el] = pts;
    this.events.push({ kind: 'score', element: el, points: pts });
  }

  private enter(p: Phase): void {
    this.phase = p;
    this.phaseStart = this.clock;
    this.runTime = 0;
    this.events.push({ kind: 'phase', phase: p });
  }

  /** Remaining sheep in play (not penned). */
  get active() {
    return this.flock.sheep.filter((s) => !s.penned);
  }

  total(): number {
    let t = 0;
    for (const e of ELEMENTS) t += this.scores[e] ?? 0;
    return t;
  }

  get over(): boolean {
    return this.phase === 'done';
  }

  get reason() {
    return this.endReason;
  }

  command(cmd: Command): boolean {
    if (this.phase === 'done') return false;
    if (cmd === 'thatlldo') {
      if (this.phase === 'post') return false;
      if (this.clock - this.retireAsk < 4) {
        this.say(`That’ll do. The handler retires.`);
        this.dog.hear('thatlldo');
        this.end('retired');
        return true;
      }
      this.retireAsk = this.clock;
      this.say('Whistle That’ll do again to retire.', 'retire-ask');
      return true;
    }
    if (this.phase === 'post') {
      if (cmd !== 'comebye' && cmd !== 'away') return false;
      this.dog.hear(cmd);
      this.enter('outrun');
      const side = cmd === 'comebye' ? 'left' : 'right';
      this.say(`${this.kind.name} goes out on the ${side}.`);
      return true;
    }
    if (cmd === 'shed') return this.tryShed();
    if (this.phase === 'outrun' && this.dog.mode === 'outrun') {
      this.outrunCommands++;
      this.take('outrun', 2, 'redirected on the outrun');
      this.say('A whistle on the outrun costs points.', 'outrun-cmd', 6);
    }
    return this.dog.hear(cmd);
  }

  private tryShed(): boolean {
    if (this.phase !== 'shed') {
      this.say('Nothing to shed yet.', 'shed-early', 5);
      return false;
    }
    const list = this.active;
    const c = this.flock.centre(list);
    if (Math.hypot(c.x - RING.x, c.y - RING.y) > RING.r + 3) {
      this.say('Bring them back into the ring first.', 'ring', 5);
      return false;
    }
    if (this.dog.mode === 'shed' || this.dog.mode === 'hold') return false;
    // Order the ewes across the line between dog and handler and look for the widest gap.
    const ax = this.handler.x - this.dog.x;
    const ay = this.handler.y - this.dog.y;
    const al = Math.hypot(ax, ay) || 1;
    const px = -ay / al;
    const py = ax / al;
    const sorted = list.map((s) => ({ s, t: (s.x - c.x) * px + (s.y - c.y) * py })).sort((a, b) => a.t - b.t);
    let best = -1;
    let bestGap = 0;
    for (let i = 0; i < sorted.length - 1; i++) {
      const gap = sorted[i + 1].t - sorted[i].t;
      const left = i + 1;
      const right = sorted.length - left;
      const pref = left === 2 || right === 2 ? 1.25 : 1;
      if (gap * pref > bestGap) {
        bestGap = gap * pref;
        best = i;
      }
    }
    this.shedTries++;
    const realGap = best >= 0 ? sorted[best + 1].t - sorted[best].t : 0;
    if (realGap < 1.9) {
      this.take('shed', 2, 'came in with no gap');
      this.say('Not enough of a gap. They close up on the dog.', 'shed-fail', 2);
      // Coming in without a gap just squeezes them together and the dog has to stop.
      for (const s of list) s.fear = Math.min(1, s.fear + 0.3);
      this.dog.hear('liedown');
      return true;
    }
    const a = sorted.slice(0, best + 1).map((o) => o.s);
    const b = sorted.slice(best + 1).map((o) => o.s);
    const take = a.length <= b.length ? a : b;
    const keep = take === a ? b : a;
    for (const s of take) s.group = 1;
    for (const s of keep) s.group = 0;
    this.held = take.map((s) => s.id);
    const mid = (sorted[best].t + sorted[best + 1].t) / 2;
    this.dog.gapX = c.x + px * mid;
    this.dog.gapY = c.y + py * mid;
    this.dog.force('shed');
    this.holdStart = this.clock;
    this.say(`In through the gap…`, 'shed-in', 1);
    return true;
  }

  private end(reason: 'complete' | 'time' | 'retired'): void {
    if (this.phase === 'done') return;
    for (const e of ELEMENTS) {
      if (this.scores[e] === undefined) {
        if (reason === 'complete') this.finish(e);
        else {
          this.scores[e] = 0;
          this.events.push({ kind: 'score', element: e, points: 0 });
        }
      }
    }
    this.endReason = reason;
    this.enter('done');
    this.events.push({ kind: 'end', reason });
  }

  step(dt: number): void {
    if (this.phase === 'done') {
      this.stepWorld(dt);
      return;
    }
    if (this.phase !== 'post') {
      this.clock += dt;
      if (this.clock >= this.limit) {
        this.say('Time.');
        this.end('time');
        this.dog.hear('thatlldo');
        return;
      }
      if (this.limit - this.clock < 60 && this.limit - this.clock + dt >= 60) this.say('One minute left.');
    }
    this.stepWorld(dt);
    this.judge(dt);
  }

  private stepWorld(dt: number): void {
    const h = this.handler;
    const hx = h.tx - h.x;
    const hy = h.ty - h.y;
    const hd = Math.hypot(hx, hy);
    if (hd > 0.05) {
      const sp = Math.min(1.35, hd * 1.5);
      h.x += (hx / hd) * sp * dt;
      h.y += (hy / hd) * sp * dt;
      h.heading = Math.atan2(hy, hx);
      h.walking += sp * dt * 2.4;
    }
    // The pen gate swings with the phase.
    const openTarget = this.phase === 'pen' ? 1 : 0;
    this.penGate += clamp(openTarget - this.penGate, -dt * 0.8, dt * 0.8);
    this.segments = this.fixed.slice();
    const b = penBox();
    // Hinged at the mouth's south-west corner; shut it lies across the mouth, open it swings out
    // to the south-west and makes one side of a funnel, with the handler on the rope the other.
    const ang = this.penGate * 2.2;
    const gx = b.x0 - Math.sin(ang) * (b.y1 - b.y0);
    const gy = b.y0 + Math.cos(ang) * (b.y1 - b.y0);
    this.segments.push({ ax: b.x0, ay: b.y0, bx: gx, by: gy, hard: true });

    const list = this.active;
    const workList = this.dog.mode === 'hold' ? list.filter((s) => s.group === 1) : list;
    const c = this.flock.centre(workList.length ? workList : list);
    let nearest = Infinity;
    for (const s of list) nearest = Math.min(nearest, Math.hypot(s.x - this.dog.x, s.y - this.dog.y));
    if (this.dog.mode === 'hold') {
      const g = this.flock.centre(workList);
      this.dog.holdX = g.x;
      this.dog.holdY = g.y;
    }
    const heel = { x: h.x - 1.0, y: h.y + 0.5 };
    const fv = this.flock.velocity(workList.length ? workList : list);
    this.dog.step(dt, {
      cx: c.x,
      cy: c.y,
      nearest,
      // At the pen she balances the sheep to the pen, where her handler is standing.
      hx: this.phase === 'pen' ? (b.x0 + b.x1) / 2 : h.x,
      hy: this.phase === 'pen' ? (b.y0 + b.y1) / 2 : h.y,
      heelX: heel.x,
      heelY: heel.y,
      flockHeading: Math.atan2(fv.y, fv.x),
      flockSpeed: Math.hypot(fv.x, fv.y),
      close: this.phase === 'shed' || this.phase === 'pen',
    });
    // Keep the dog off the sheep's backs.
    for (const s of list) {
      const dx = this.dog.x - s.x;
      const dy = this.dog.y - s.y;
      const d = Math.hypot(dx, dy);
      if (d < 1.1 && d > 1e-4) {
        this.dog.x = s.x + (dx / d) * 1.1;
        this.dog.y = s.y + (dy / d) * 1.1;
      }
    }
    const t = this.dog.threat();
    const threats: Threat[] = [
      { x: this.dog.x, y: this.dog.y, reach: t.reach, press: t.press },
      { x: h.x, y: h.y, reach: this.phase === 'pen' ? 3.4 : 6.5, press: 0.7 },
    ];
    const closed = this.phase === 'done' && this.endReason === 'complete';
    this.flock.step(dt, threats, {
      segments: this.segments,
      penBox: closed ? b : null,
      pen: this.phase === 'pen' ? b : null,
      draw: this.phase === 'pen' ? 0.05 : 0.12,
    });
  }

  private judge(dt: number): void {
    const list = this.active;
    const c = this.flock.centre(list);
    const v = this.flock.velocity(list);
    const speed = Math.hypot(v.x, v.y);
    const prev = this.prevCentre;
    this.prevCentre = { x: c.x, y: c.y };
    const dog = this.dog;

    switch (this.phase) {
      case 'outrun': {
        const dd = Math.hypot(dog.x - c.x, dog.y - c.y);
        if (dog.mode === 'outrun' && dog.progress < 2.2) this.outrunMin = Math.min(this.outrunMin, dd);
        this.moveBeforeLift = Math.max(this.moveBeforeLift, Math.hypot(c.x - LIFT.x, c.y - LIFT.y));
        // Crossing over: the dog cuts across the line between handler and sheep, in front of the sheep.
        if (dog.mode === 'flank' || dog.mode === 'walkup') {
          const side = offsetFromLine(dog.x, dog.y, this.handler.x, this.handler.y, c.x, c.y);
          const ahead = alongLine(dog.x, dog.y, this.handler.x, this.handler.y, c.x, c.y);
          const startSide = dog.dir;
          if (
            ahead > 0 &&
            ahead < Math.hypot(c.x - this.handler.x, c.y - this.handler.y) - 10 &&
            Math.sign(side) === startSide &&
            Math.abs(side) < 4
          ) {
            this.take('outrun', 6, 'crossed over');
            this.say(`${this.kind.name}’s crossed over.`, 'crossed', 30);
          }
        }
        if (dog.mode === 'set' || (dog.mode !== 'outrun' && dog.progress > 2.6)) {
          const tight =
            this.outrunMin < this.kind.work + 14 ? Math.min(8, (this.kind.work + 14 - this.outrunMin) * 0.6) : 0;
          if (tight > 0.5) {
            this.take('outrun', tight, 'tight at the top');
            this.say(`${this.she === 'she' ? 'She' : 'He'}’s come in a bit tight at the top.`);
          } else this.say('Nice and wide, and round behind them.');
          if (this.moveBeforeLift > 6) this.take('outrun', 3, 'disturbed the sheep before the lift');
          this.finish('outrun');
          this.liftStart = { x: c.x, y: c.y };
          this.liftFastest = 0;
          this.liftSpread = 0;
          this.enter('lift');
        }
        break;
      }
      case 'lift': {
        this.liftFastest = Math.max(this.liftFastest, speed);
        this.liftSpread = Math.max(this.liftSpread, this.flock.spread(list));
        const moved = Math.hypot(c.x - this.liftStart.x, c.y - this.liftStart.y);
        if (moved > 12) {
          const dirMoved = Math.atan2(c.y - this.liftStart.y, c.x - this.liftStart.x);
          const dirWant = Math.atan2(FETCH_GATE.y - this.liftStart.y, FETCH_GATE.x - this.liftStart.x);
          const off = Math.abs(wrap(dirMoved - dirWant)) * (180 / Math.PI);
          if (off > 15) this.take('lift', Math.min(5, (off - 15) / 6), 'lifted off line');
          if (this.liftFastest > 2.3)
            this.take('lift', Math.min(5, (this.liftFastest - 2.3) * 3), 'came off the top fast');
          if (this.liftSpread > 9) this.take('lift', 2, 'split on the lift');
          if (this.off.lift < 2) this.say('A quiet lift.');
          else if (this.liftFastest > 2.3) this.say('They’ve come off the top quick.');
          else this.say('Lifted a little off line.');
          this.finish('lift');
          const s = this.liftStart;
          this.fetchLegs = [
            leg(s.x, s.y, FETCH_GATE.x, FETCH_GATE.y, FETCH_GATE, 1),
            leg(FETCH_GATE.x, FETCH_GATE.y, POST.x, POST.y, null, 1),
          ];
          this.legIndex = 0;
          this.enter('fetch');
        }
        break;
      }
      case 'fetch': {
        this.followLeg('fetch', this.fetchLegs, c, prev, 12);
        this.running('fetch', speed, dt, 4);
        if (c.y < POST.y - 1.2) {
          if (Math.abs(c.x) > 18) {
            this.take('fetch', 3, 'missed the post');
            this.say('They’ve not come round the post.');
          } else this.say('Round the post, and away on the drive.');
          this.finish('fetch');
          this.driveLegs = [
            leg(POST.x, POST.y - 3, DRIVE_1.x, DRIVE_1.y, DRIVE_1, 10),
            leg(DRIVE_1.x, DRIVE_1.y, DRIVE_2.x, DRIVE_2.y, DRIVE_2, 10),
            leg(DRIVE_2.x, DRIVE_2.y, RING.x, RING.y, null, 10),
          ];
          this.legIndex = 0;
          this.enter('drive');
        }
        break;
      }
      case 'drive': {
        this.followLeg('drive', this.driveLegs, c, prev, 8);
        this.running('drive', speed, dt, 6);
        if (this.legIndex >= 2 && Math.hypot(c.x - RING.x, c.y - RING.y) < RING.r - 2) {
          this.say('Into the ring for the shed. Take off any two.');
          this.finish('drive');
          this.handler.tx = RING.x + 3;
          this.handler.ty = RING.y - RING.r + 5;
          this.enter('shed');
        }
        break;
      }
      case 'shed': {
        const shedTime = this.clock - this.phaseStart;
        if (dog.mode === 'hold') {
          const held = list.filter((s) => s.group === 1);
          const rest = list.filter((s) => s.group === 0);
          const a = this.flock.centre(held);
          const b = this.flock.centre(rest);
          const apart = Math.hypot(a.x - b.x, a.y - b.y);
          if (apart > 11 && this.flock.spread(held) < 7) this.shedHeld += dt;
          else this.shedHeld = Math.max(0, this.shedHeld - dt * 0.5);
          if (this.shedHeld > 1.6) {
            this.take('shed', Math.max(0, (shedTime - 60) / 15), 'slow to shed');
            this.say('A clean shed. Now to the pen.');
            this.finish('shed');
            for (const s of list) s.group = 0;
            this.held = [];
            dog.force('down');
            this.handler.tx = PEN_HANDLER.x;
            this.handler.ty = PEN_HANDLER.y;
            this.enter('pen');
          }
          // If the held ewes slip back to the others the shed has failed.
          const back = held.some((s) => rest.some((o) => Math.hypot(o.x - s.x, o.y - s.y) < 2.2));
          if (back && this.clock - this.holdStart > 2.5) {
            this.take('shed', 1, 'let the shed back');
            this.say('They’ve got back together.', 'shed-back', 4);
            for (const s of list) s.group = 0;
            dog.force('down');
          }
        }
        break;
      }
      case 'pen': {
        const b = penBox();
        let inside = 0;
        for (const s of list) {
          const inBox = s.x > b.x0 - 0.05 && s.x < b.x1 && s.y > b.y0 && s.y < b.y1;
          if (inBox) inside++;
          const dm = Math.hypot(s.x - b.x0, s.y - (b.y0 + b.y1) / 2);
          if (dm < 4) this.nearPen.add(s.id);
          else if (dm > 12 && this.nearPen.has(s.id)) {
            this.nearPen.delete(s.id);
            this.broke++;
            this.take('pen', 1, 'sheep broke from the pen mouth');
            this.say('One’s slipped away round the pen.', 'pen-break', 3);
          }
        }
        if (inside === list.length && list.length > 0 && this.penGate > 0.6) {
          const t = this.clock - this.phaseStart;
          this.take('pen', Math.max(0, (t - 60) / 20), 'slow to pen');
          for (const s of list) s.penned = true;
          this.say('Penned. That’ll do.');
          this.finish('pen');
          this.dog.force('recall');
          this.end('complete');
        }
        break;
      }
    }
  }

  /** Sheep running: a point for every two seconds of it, up to a cap per element. */
  private running(el: Element, speed: number, dt: number, cap: number): void {
    if (speed > 2.3) {
      this.runTime += dt;
      if (this.runTime > 2) {
        this.runTime = 0;
        this.runCost[el] = (this.runCost[el] ?? 0) + 1;
        if (this.runCost[el] <= cap) this.take(el, 1, 'sheep running');
        this.say('They’re running. Steady her.', 'running', 9);
      }
    } else this.runTime = Math.max(0, this.runTime - dt * 0.5);
  }

  private followLeg(
    el: Element,
    legs: Leg[],
    c: { x: number; y: number },
    prev: { x: number; y: number },
    gateCost: number,
  ): void {
    const L = legs[this.legIndex];
    if (!L) return;
    const s = alongLine(c.x, c.y, L.ax, L.ay, L.bx, L.by);
    const o = Math.abs(offsetFromLine(c.x, c.y, L.ax, L.ay, L.bx, L.by));
    if (s > L.best) {
      const ds = s - L.best;
      L.best = s;
      const excess = Math.max(0, o - TOLERANCE);
      if (excess > 0) {
        L.area += excess * ds;
        const pts = (excess * ds) / AREA_PER_POINT;
        this.take(el, pts, el === 'fetch' ? 'off line on the fetch' : 'off line on the drive');
        if (excess > 6) this.say('Off line.', 'offline', 10);
      }
    }
    const len = Math.hypot(L.bx - L.ax, L.by - L.ay);
    if (L.gate) {
      const g = L.gate;
      const before = (prev.x - g.x) * g.nx + (prev.y - g.y) * g.ny;
      const after = (c.x - g.x) * g.nx + (c.y - g.y) * g.ny;
      if (!L.passed && before < 0 && after >= 0) {
        L.passed = true;
        const lat = Math.abs((c.x - g.x) * -g.ny + (c.y - g.y) * g.nx);
        if (lat <= g.half + 0.4) {
          const outside = this.active.filter(
            (sh) => Math.abs((sh.x - g.x) * -g.ny + (sh.y - g.y) * g.nx) > g.half + 0.3,
          ).length;
          if (outside > 0) {
            this.take(el, outside, `sheep outside the ${g.name}`);
            this.say(`Through the ${g.name}, but not all of them.`);
          } else this.say(`Through the ${g.name}.`);
        } else {
          this.take(el, gateCost * 0.5, `missed the ${g.name}`);
          this.say(`They’ve missed the ${g.name}.`);
        }
        // Start the next leg once they're through.
        if (this.legIndex < legs.length - 1) this.legIndex++;
      }
      if (!L.passed && s > len + 12) {
        L.passed = true;
        this.take(el, gateCost * 0.5, `missed the ${g.name}`);
        this.say(`They’ve gone past the ${g.name}.`);
        if (this.legIndex < legs.length - 1) this.legIndex++;
      }
    }
    // On the drive, judge each turn after a gate by how far they carried on along the old line.
    if (el === 'drive' && this.legIndex > 0) {
      const P = legs[this.legIndex - 1];
      if (P.gate) {
        const past = (c.x - P.gate.x) * P.gate.nx + (c.y - P.gate.y) * P.gate.ny;
        P.over = Math.max(P.over, past);
        const note = `wide turn at the ${P.gate.name}`;
        if (P.over > 14 && !this.notes[el].includes(note)) {
          const cur = legs[this.legIndex];
          if (alongLine(c.x, c.y, cur.ax, cur.ay, cur.bx, cur.by) > 15) {
            this.take(el, 2, note);
            this.say('A wide turn.', 'wide-turn', 6);
          }
        }
      }
    }
  }
}
