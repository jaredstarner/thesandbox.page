// /balloon-animals/: one twisting balloon, as material points along its latex.
//
// Every particle has a fixed latex coordinate s (cm from the nozzle, measured
// as if the whole balloon were inflated) and a position in the studio. Where
// the balloon is inflated, neighbouring particles sit s apart; where it isn't,
// the latex lies at SLACK of that. A twist is a particle shared by the bubbles
// either side, so it bends freely; a lock twist ties two twists together; and
// the only thing that gives the sculpture its shape is the air in each bubble
// pushing its neighbours away (soft capsule contacts between bubbles).

export const INCH = 2.54;
/** Inflated radius: a 2-inch balloon. */
export const R = 2.5;
/** Latex length when fully inflated: 60 inches. */
export const LATEX = 152.4;
/** The nozzle, which never inflates and is tied into the knot. */
export const NECK = 3.2;
/** Uninflated latex lies at this fraction of its inflated length: the last few limp inches hold a lot of balloon. */
export const SLACK = 0.15;
export const TAIL_R = 0.42;
/** How far the inflated front moves along the latex for every twist: the air the rounded ends no longer hold. */
export const LOSS = 2.5;
export const MIN_BUBBLE = 1.6;
const STEP = 2.5;
const NECK_R = 0.32;

export type SpanKind = 'nozzle' | 'bubble' | 'open';

export interface Point {
  /** 0 is the knot; twists count up from 1. */
  id: number;
  s: number;
  born: number;
}

export interface Span {
  /** The id of the point it starts at (the knot is 0, the nozzle is -1). */
  key: number;
  a: number;
  b: number;
  kind: SpanKind;
}

export interface Shred {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  ax: number;
  ay: number;
  az: number;
  spin: number;
  angle: number;
  size: number;
  curl: number;
  rest: boolean;
}

export type BalloonEvent =
  | { type: 'twist'; s: number; x: number[] }
  | { type: 'join'; a: number; b: number }
  | { type: 'pop'; whole: boolean; x: number[] }
  | { type: 'bump'; speed: number; size: number }
  | { type: 'floor'; speed: number }
  | { type: 'rub'; speed: number };

/** A light hand on one bubble, from point a to point b (-1: the inflated end; -2: latex coordinate `to`). */
export interface Hold {
  a: number;
  b: number;
  to?: number;
  dir?: [number, number, number];
  side?: [number, number, number];
}

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

/** Radius of a bubble at distance u from its nearer end, for a bubble of latex length len. */
function capRadius(u: number, len: number): number {
  const half = len / 2;
  const uu = Math.min(u, half, R);
  const k = 1 - uu / R;
  return Math.max(NECK_R, R * Math.sqrt(Math.max(0, 1 - k * k)));
}

export class Balloon {
  /** Air pumped in, as cm of fully inflated 2-inch tube. */
  air = 0;
  /** Latex coordinate of the inflated front. */
  front = NECK;
  tied = false;
  points: Point[] = [];
  joins: [number, number][] = [];
  popped = new Set<number>();
  gone = false;
  standing = false;
  shreds: Shred[] = [];
  holds: Hold[] = [];
  /** How the untwisted rest of the balloon is held: pointing where the next bubble goes. */
  lead: Hold | null = null;
  events: BalloonEvent[] = [];
  time = 0;
  private nextId = 1;

  // Particles
  n = 0;
  s = new Float64Array(0);
  x = new Float64Array(0);
  p = new Float64Array(0);
  w = new Float64Array(0);
  /** Point id at a particle, or -1. */
  pid = new Int32Array(0);
  /** Index of the span a link (i, i + 1) belongs to, or -1 when they are not linked. */
  link = new Int32Array(0);
  spans: Span[] = [];
  /** Per particle radius and inflation, refreshed every step. */
  r = new Float64Array(0);
  fill = new Float64Array(0);

  drag: { i: number; x: number; y: number; z: number } | null = null;
  private rest: Float64Array | null = null;
  private restMask: Uint8Array | null = null;
  private group = new Map<number, number>();
  private joinRamp = new Map<string, number>();

  constructor(
    public origin: [number, number, number] = [0, 42, 0],
    public pinNozzle = true,
  ) {
    this.rebuild(true);
  }

  // ---- topology --------------------------------------------------------

  /** Points in latex order, knot first. */
  sortedPoints(): Point[] {
    return [{ id: 0, s: NECK, born: -1 }, ...this.points].sort((a, b) => a.s - b.s);
  }

  private makeSpans(): Span[] {
    const pts = this.sortedPoints();
    const spans: Span[] = [{ key: -1, a: 0, b: NECK, kind: 'nozzle' }];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i].s;
      if (i + 1 < pts.length) spans.push({ key: pts[i].id, a, b: pts[i + 1].s, kind: 'bubble' });
      else spans.push({ key: pts[i].id, a, b: LATEX, kind: 'open' });
    }
    return spans;
  }

  isPopped(span: Span): boolean {
    return this.gone || this.popped.has(span.key);
  }

  private rebuild(initial = false): void {
    const old = initial ? null : { n: this.n, s: this.s, x: this.x, p: this.p };
    this.spans = this.makeSpans();
    const ss: number[] = [];
    const ids: number[] = [];
    const links: number[] = [];
    const pointAt = new Map<number, number>();
    for (const pt of this.sortedPoints()) pointAt.set(Math.round(pt.s * 1e4), pt.id);

    this.spans.forEach((span, si) => {
      if (this.isPopped(span)) return;
      const len = span.b - span.a;
      let samples: number[];
      if (span.kind === 'nozzle') samples = [0, NECK];
      else if (span.kind === 'bubble') {
        const segs = Math.max(2, Math.round(len / STEP));
        samples = Array.from({ length: segs + 1 }, (_, k) => span.a + (len * k) / segs);
      } else {
        samples = [];
        for (let t = span.a; t < LATEX - 0.5; t += STEP) samples.push(t);
        samples.push(LATEX);
      }
      samples.forEach((sv, k) => {
        // A span starts on the particle the previous one ended on (a twist).
        if (k === 0 && ss.length > 0 && Math.abs(ss[ss.length - 1] - sv) < 1e-6) return;
        ss.push(sv);
        const id = pointAt.get(Math.round(sv * 1e4));
        ids.push(id === undefined ? -1 : id);
        // links[i] is the span of the link from particle i - 1 to i; none after a popped span.
        links.push(k > 0 ? si : -1);
      });
    });

    const n = ss.length;
    this.n = n;
    this.s = Float64Array.from(ss);
    this.pid = Int32Array.from(ids);
    this.link = Int32Array.from(links);
    this.x = new Float64Array(n * 3);
    this.p = new Float64Array(n * 3);
    this.w = new Float64Array(n).fill(1);
    this.r = new Float64Array(n);
    this.fill = new Float64Array(n);

    if (!old) {
      for (let i = 0; i < n; i++) {
        const along = this.s[i] * SLACK - (LATEX * SLACK) / 2;
        // A slight wave, so nothing starts out perfectly flat.
        this.x[i * 3] = this.origin[0] + along;
        this.x[i * 3 + 1] = this.origin[1] + 0.3 * Math.sin(this.s[i] * 0.21);
        this.x[i * 3 + 2] = this.origin[2] + 0.6 * Math.sin(this.s[i] * 0.37 + 1);
      }
      this.p.set(this.x);
    } else {
      for (let i = 0; i < n; i++) {
        this.sampleOld(old, this.s[i], this.x, i);
        this.sampleOld({ ...old, x: old.p }, this.s[i], this.p, i);
      }
    }
    this.group.clear();
    this.refreshGroups();
    this.dropped = new Uint8Array(n);
    this.rest = null;
    if (this.standing) this.captureRest();
    this.updateRadii();
  }

  private sampleOld(old: { n: number; s: Float64Array; x: Float64Array }, sv: number, out: Float64Array, i: number) {
    let j = 0;
    while (j < old.n - 2 && old.s[j + 1] < sv) j++;
    const s0 = old.s[j];
    const s1 = old.s[Math.min(j + 1, old.n - 1)];
    const t = s1 > s0 ? clamp((sv - s0) / (s1 - s0), 0, 1) : 0;
    const k = Math.min(j + 1, old.n - 1);
    for (let c = 0; c < 3; c++) out[i * 3 + c] = old.x[j * 3 + c] * (1 - t) + old.x[k * 3 + c] * t;
  }

  private refreshGroups(): void {
    const parent = new Map<number, number>();
    const find = (a: number): number => {
      while (parent.has(a) && parent.get(a) !== a) a = parent.get(a)!;
      return a;
    };
    for (const pt of this.sortedPoints()) parent.set(pt.id, pt.id);
    for (const [a, b] of this.joins) {
      const ra = find(a);
      const rb = find(b);
      if (ra !== rb) parent.set(ra, rb);
    }
    this.group.clear();
    for (const pt of this.sortedPoints()) this.group.set(pt.id, find(pt.id));
    // A bubble whose two ends are locked together is a loop.
    const endKey = (si: number) => (si + 1 < this.spans.length ? this.spans[si + 1].key : -99);
    this.loopSpan = this.spans.map(
      (sp, si) => sp.kind === 'bubble' && this.groupOf(sp.key) === this.groupOf(endKey(si)),
    );
    // Two neighbouring bubbles locked at their far ends lie side by side as a pair (ears, legs).
    this.pairSpan = this.spans.map((sp, si) => {
      if (sp.kind !== 'bubble') return false;
      const next = this.spans[si + 1];
      const prev = this.spans[si - 1];
      const first = next?.kind === 'bubble' && this.groupOf(sp.key) === this.groupOf(endKey(si + 1));
      const second = prev?.kind === 'bubble' && this.groupOf(prev.key) === this.groupOf(endKey(si));
      return first || second;
    });
  }

  private loopSpan: boolean[] = [];
  private pairSpan: boolean[] = [];

  groupOf(id: number): number {
    return this.group.get(id) ?? id;
  }

  particleOf(id: number): number {
    for (let i = 0; i < this.n; i++) if (this.pid[i] === id) return i;
    return -1;
  }

  pointById(id: number): Point | undefined {
    if (id === 0) return { id: 0, s: NECK, born: -1 };
    return this.points.find((p) => p.id === id);
  }

  // ---- radius and inflation -------------------------------------------

  spanAt(sv: number): Span | undefined {
    for (const span of this.spans) if (sv >= span.a - 1e-6 && sv <= span.b + 1e-6) return span;
    return undefined;
  }

  /** Radius and inflated fraction at latex coordinate sv. */
  radiusAt(sv: number, span = this.spanAt(sv)): [number, number] {
    if (!span || span.kind === 'nozzle') return [TAIL_R * 1.05, 0];
    if (span.kind === 'bubble') return [capRadius(Math.min(sv - span.a, span.b - sv), span.b - span.a), 1];
    // Open span: rounded at its start, tapering into the tail at the front.
    if (this.front <= span.a + 0.2) return [TAIL_R, 0];
    const fromStart = sv - span.a;
    const toFront = this.front - sv;
    if (toFront <= 0) return [TAIL_R, 0];
    const len = this.front - span.a;
    const start = capRadius(fromStart, Math.max(len, 2 * R + 1));
    const k = clamp(toFront / (R * 1.7), 0, 1);
    const taper = TAIL_R + (R - TAIL_R) * Math.sqrt(1 - (1 - k) * (1 - k));
    const r = Math.min(start, taper, len < 2 * R ? capRadius(Math.min(fromStart, toFront), len) + 0.0 : R);
    return [Math.max(TAIL_R, r), clamp((r - TAIL_R) / (R * 0.7 - TAIL_R), 0, 1)];
  }

  private updateRadii(): void {
    for (let i = 0; i < this.n; i++) {
      const [r, f] = this.radiusAt(this.s[i]);
      this.r[i] = r;
      this.fill[i] = f;
      // Limp latex is light for its length: it hangs off a standing animal without tipping it.
      this.w[i] = 1 / (0.12 + 0.88 * f);
    }
  }

  /** Rest length of link (i, i + 1). */
  private restLength(i: number): number {
    const ds = this.s[i + 1] - this.s[i];
    const f = (this.fill[i] + this.fill[i + 1]) / 2;
    return ds * (SLACK + (1 - SLACK) * f);
  }

  /** Remaining uninflated latex, as its physical length in cm. */
  tailLeft(): number {
    return Math.max(0, (LATEX - this.front) * SLACK);
  }

  lastPointS(): number {
    const pts = this.sortedPoints();
    return pts[pts.length - 1].s;
  }

  // ---- actions ---------------------------------------------------------

  /** Pump air in (cm of tube). Returns false if the balloon burst. */
  pump(amount: number): boolean {
    if (this.tied || this.gone) return true;
    this.air += amount;
    this.front = NECK + this.air;
    if (this.front > LATEX + 0.5) {
      this.popAll();
      return false;
    }
    return true;
  }

  tie(): void {
    if (this.tied || this.gone) return;
    this.tied = true;
    this.pinNozzle = false;
  }

  /** Why a twist at sv would be refused, or null when it is fine. */
  twistProblem(sv: number): string | null {
    if (this.gone) return 'gone';
    if (this.air < 6) return 'empty';
    const span = this.spanAt(sv);
    if (!span || span.kind === 'nozzle') return 'nozzle';
    if (this.isPopped(span)) return 'popped';
    const end = span.kind === 'open' ? this.front - R * 0.9 : span.b;
    if (sv < span.a + MIN_BUBBLE || sv > end - (span.kind === 'open' ? 0 : MIN_BUBBLE)) return 'close';
    if (span.kind === 'open' && sv > this.front - R * 0.9) return 'tail';
    return null;
  }

  twist(sv: number): 'ok' | 'pop' | string {
    const problem = this.twistProblem(sv);
    if (problem) return problem;
    if (!this.tied) this.tie();
    const id = this.nextId++;
    this.points.push({ id, s: sv, born: this.time });
    this.front += LOSS;
    this.rebuild();
    const i = this.particleOf(id);
    // Twisting turns the bubbles either side: a small kick out of plane,
    // alternating, so the same twists always come out the same way.
    const side = this.points.length % 2 ? 1 : -1;
    this.p[i * 3 + 2] -= side * 0.25;
    this.events.push({ type: 'twist', s: sv, x: [this.x[i * 3], this.x[i * 3 + 1], this.x[i * 3 + 2]] });
    if (this.front > LATEX - 0.2) {
      this.popAll();
      return 'pop';
    }
    return 'ok';
  }

  canJoin(a: number, b: number): boolean {
    if (a === b || this.gone) return false;
    if (!this.pointById(a) || !this.pointById(b)) return false;
    if (this.particleOf(a) < 0 || this.particleOf(b) < 0) return false;
    if (!this.tied) return false;
    return this.groupOf(a) !== this.groupOf(b);
  }

  join(a: number, b: number): boolean {
    if (!this.canJoin(a, b)) return false;
    this.joins.push([a, b]);
    this.joinRamp.set(`${a}:${b}`, 0.04);
    this.refreshGroups();
    this.events.push({ type: 'join', a, b });
    if (this.standing) this.captureRest();
    return true;
  }

  /** Pop the span containing latex coordinate sv. */
  popAt(sv: number): void {
    const span = this.spanAt(sv);
    if (!span || this.gone) return;
    if (span.kind === 'nozzle' || (span.kind === 'open' && sv > this.front)) {
      // A pin through limp latex does nothing.
      return;
    }
    if (!this.tied) {
      this.popAll();
      return;
    }
    this.shredSpan(span, span.kind === 'open' ? this.front : span.b);
    this.popped.add(span.key);
    this.events.push({ type: 'pop', whole: false, x: this.spanCentre(span) });
    // Nothing left inflated: the whole balloon is gone.
    if (this.spans.every((sp) => sp.kind === 'nozzle' || this.isPopped(sp))) this.gone = true;
    this.rebuild();
    this.markDropped();
  }

  /** Particles of pieces no longer joined to the one in hand: they fall. */
  dropped = new Uint8Array(0);

  /** After a pop splits the sculpture, keep the biggest piece in hand and let the rest drop. */
  private markDropped(): void {
    const n = this.n;
    const parent = Int32Array.from({ length: n }, (_, i) => i);
    const find = (a: number): number => {
      while (parent[a] !== a) a = parent[a] = parent[parent[a]];
      return a;
    };
    const unite = (a: number, b: number) => {
      const ra = find(a);
      const rb = find(b);
      if (ra !== rb) parent[ra] = rb;
    };
    for (let i = 0; i + 1 < n; i++) if (this.link[i + 1] >= 0) unite(i, i + 1);
    for (const [a, b] of this.joins) {
      const i = this.particleOf(a);
      const j = this.particleOf(b);
      if (i >= 0 && j >= 0) unite(i, j);
    }
    const size = new Map<number, number>();
    for (let i = 0; i < n; i++) if (this.fill[i] > 0.5) size.set(find(i), (size.get(find(i)) ?? 0) + 1);
    let keep = -1;
    let most = -1;
    for (const [root, count] of size) if (count > most) [keep, most] = [root, count];
    this.dropped = new Uint8Array(n);
    for (let i = 0; i < n; i++) this.dropped[i] = find(i) === keep ? 0 : 1;
  }

  popAll(): void {
    if (this.gone) return;
    for (const span of this.spans) {
      if (span.kind === 'nozzle' || this.isPopped(span)) continue;
      this.shredSpan(span, span.kind === 'open' ? Math.max(span.a + 1, this.front) : span.b);
    }
    const c = this.centre();
    this.gone = true;
    this.events.push({ type: 'pop', whole: true, x: c });
    this.drag = null;
  }

  private spanCentre(span: Span): number[] {
    let cx = 0;
    let cy = 0;
    let cz = 0;
    let k = 0;
    for (let i = 0; i < this.n; i++) {
      if (this.s[i] < span.a || this.s[i] > Math.min(span.b, this.front)) continue;
      cx += this.x[i * 3];
      cy += this.x[i * 3 + 1];
      cz += this.x[i * 3 + 2];
      k++;
    }
    return k ? [cx / k, cy / k, cz / k] : this.centre();
  }

  private shredSpan(span: Span, end: number): void {
    const len = end - span.a;
    // A popped bubble tears into a few strips that drop close by.
    const count = clamp(Math.round(len / 4.5), 2, 14);
    const rand = Math.random;
    for (let k = 0; k < count; k++) {
      const sv = span.a + ((k + 0.5) / count) * len;
      const at = this.positionAt(sv);
      const theta = rand() * Math.PI * 2;
      const dirY = rand() * 2 - 1;
      const dh = Math.sqrt(1 - dirY * dirY);
      const speed = 30 + rand() * 110;
      this.shreds.push({
        x: at[0] + Math.cos(theta) * dh * R,
        y: at[1] + dirY * R,
        z: at[2] + Math.sin(theta) * dh * R,
        vx: Math.cos(theta) * dh * speed,
        vy: dirY * speed + 40,
        vz: Math.sin(theta) * dh * speed,
        ax: rand() - 0.5,
        ay: rand() - 0.5,
        az: rand() - 0.5,
        spin: (rand() - 0.5) * 24,
        angle: rand() * 6.28,
        size: 1.6 + rand() * 2.6,
        curl: 0.4 + rand() * 0.9,
        rest: false,
      });
    }
    if (this.shreds.length > 600) this.shreds.splice(0, this.shreds.length - 600);
  }

  /** Position on the centreline at latex coordinate sv (piecewise linear). */
  positionAt(sv: number): [number, number, number] {
    let j = 0;
    while (j < this.n - 2 && this.s[j + 1] < sv) j++;
    const k = Math.min(j + 1, this.n - 1);
    const s0 = this.s[j];
    const s1 = this.s[k];
    const t = s1 > s0 ? clamp((sv - s0) / (s1 - s0), 0, 1) : 0;
    return [
      this.x[j * 3] * (1 - t) + this.x[k * 3] * t,
      this.x[j * 3 + 1] * (1 - t) + this.x[k * 3 + 1] * t,
      this.x[j * 3 + 2] * (1 - t) + this.x[k * 3 + 2] * t,
    ];
  }

  centre(): number[] {
    let cx = 0;
    let cy = 0;
    let cz = 0;
    let wsum = 0;
    for (let i = 0; i < this.n; i++) {
      const m = this.fill[i] > 0.2 ? 1 : 0.15;
      cx += this.x[i * 3] * m;
      cy += this.x[i * 3 + 1] * m;
      cz += this.x[i * 3 + 2] * m;
      wsum += m;
    }
    return wsum ? [cx / wsum, cy / wsum, cz / wsum] : [...this.origin];
  }

  /** Bounding sphere of the inflated part (or everything, if nothing is), up to latex coordinate `upTo`. */
  bounds(upTo = Infinity): { c: number[]; r: number } {
    let lo = [Infinity, Infinity, Infinity];
    let hi = [-Infinity, -Infinity, -Infinity];
    let any = false;
    for (let pass = 0; pass < 2 && !any; pass++) {
      for (let i = 0; i < this.n; i++) {
        if (pass === 0 && (this.fill[i] < 0.3 || this.s[i] > upTo)) continue;
        any = true;
        for (let c = 0; c < 3; c++) {
          const v = this.x[i * 3 + c];
          lo[c] = Math.min(lo[c], v - this.r[i]);
          hi[c] = Math.max(hi[c], v + this.r[i]);
        }
      }
    }
    if (!any) {
      lo = [...this.origin];
      hi = [...this.origin];
    }
    const c = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
    const r = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2;
    return { c, r: Math.max(r, 12) };
  }

  setStanding(on: boolean, down: number[] = [0, -1, 0]): void {
    if (on === this.standing) return;
    this.standing = on;
    if (on) {
      // Set it down the way a twister would: on whatever it can rest on
      // nearest the way it is held, rather than dropping it to tip over.
      this.settleOrientation(down);
      let low = Infinity;
      for (let i = 0; i < this.n; i++) if (this.fill[i] > 0.5) low = Math.min(low, this.x[i * 3 + 1] - this.r[i]);
      if (Number.isFinite(low)) this.lift = 0.2 - low;
      this.p.set(this.x);
      this.captureRest();
    } else {
      this.rest = null;
      this.lift = this.origin[1] - this.centre()[1];
    }
  }

  /**
   * Tilt the sculpture onto the nearest stable rest: try down directions in
   * widening rings around straight down, and take the first whose lowest
   * points surround the centre of mass (projected along it) with a margin.
   */
  private settleOrientation(down: number[]): void {
    const pts: number[] = [];
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (let i = 0; i < this.n; i++) {
      if (this.fill[i] < 0.5) continue;
      pts.push(i);
      cx += this.x[i * 3];
      cy += this.x[i * 3 + 1];
      cz += this.x[i * 3 + 2];
    }
    if (pts.length < 3) return;
    cx /= pts.length;
    cy /= pts.length;
    cz /= pts.length;
    let best: { d: number[]; margin: number } | null = null;
    for (let ring = 0; ring <= 30 && !best; ring++) {
      const th = ring * 0.045;
      const steps = ring === 0 ? 1 : Math.max(8, Math.round(ring * 6));
      // Rings of directions around the preferred down.
      const dl = Math.hypot(down[0], down[1], down[2]) || 1;
      const w = [down[0] / dl, down[1] / dl, down[2] / dl];
      const a = Math.abs(w[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      const e1 = norm3([w[1] * a[2] - w[2] * a[1], w[2] * a[0] - w[0] * a[2], w[0] * a[1] - w[1] * a[0]]);
      const e2 = [w[1] * e1[2] - w[2] * e1[1], w[2] * e1[0] - w[0] * e1[2], w[0] * e1[1] - w[1] * e1[0]];
      for (let k = 0; k < steps; k++) {
        const ph = (k / steps) * Math.PI * 2;
        const st = Math.sin(th);
        const ct = Math.cos(th);
        const d = [0, 1, 2].map((c) => w[c] * ct + (e1[c] * Math.cos(ph) + e2[c] * Math.sin(ph)) * st);
        const margin = this.restMargin(pts, d, [cx, cy, cz]);
        if (margin > 0.6 && (!best || margin > best.margin)) best = { d, margin };
      }
    }
    this.lastSettle = best ? { d: best.d, margin: best.margin } : null;
    if (!best) return;
    // Rotate best.d onto straight down, about the centre of mass.
    const d = best.d;
    const ax = [d[1] * 0 - d[2] * -1, d[2] * 0 - d[0] * 0, d[0] * -1 - d[1] * 0];
    const sinA = Math.hypot(ax[0], ax[1], ax[2]);
    if (sinA < 1e-6) return;
    const cosA = -d[1];
    const ux = ax[0] / sinA;
    const uy = ax[1] / sinA;
    const uz = ax[2] / sinA;
    const rot = (arr: Float64Array) => {
      for (let i = 0; i < this.n; i++) {
        const px = arr[i * 3] - cx;
        const py = arr[i * 3 + 1] - cy;
        const pz = arr[i * 3 + 2] - cz;
        const dt = ux * px + uy * py + uz * pz;
        const crx = uy * pz - uz * py;
        const cry = uz * px - ux * pz;
        const crz = ux * py - uy * px;
        arr[i * 3] = cx + px * cosA + crx * sinA + ux * dt * (1 - cosA);
        arr[i * 3 + 1] = cy + py * cosA + cry * sinA + uy * dt * (1 - cosA);
        arr[i * 3 + 2] = cz + pz * cosA + crz * sinA + uz * dt * (1 - cosA);
      }
    };
    rot(this.x);
    this.p.set(this.x);
  }

  /** How far inside its resting contacts the centre of mass falls, resting along d (negative: it tips). */
  private restMargin(pts: number[], d: number[], com: number[]): number {
    let top = -Infinity;
    const sv = pts.map((i) => {
      const v = this.x[i * 3] * d[0] + this.x[i * 3 + 1] * d[1] + this.x[i * 3 + 2] * d[2] + this.r[i];
      top = Math.max(top, v);
      return v;
    });
    // Two axes across the resting plane.
    const u = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const e1 = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
    const l1 = Math.hypot(e1[0], e1[1], e1[2]);
    e1[0] /= l1;
    e1[1] /= l1;
    e1[2] /= l1;
    const e2 = [d[1] * e1[2] - d[2] * e1[1], d[2] * e1[0] - d[0] * e1[2], d[0] * e1[1] - d[1] * e1[0]];
    const contacts: [number, number][] = [];
    pts.forEach((i, k) => {
      if (sv[k] < top - 0.6) return;
      // The contact sits on the surface, a radius out along d.
      const px = this.x[i * 3] + d[0] * this.r[i];
      const py = this.x[i * 3 + 1] + d[1] * this.r[i];
      const pz = this.x[i * 3 + 2] + d[2] * this.r[i];
      contacts.push([px * e1[0] + py * e1[1] + pz * e1[2], px * e2[0] + py * e2[1] + pz * e2[2]]);
    });
    if (contacts.length < 3) return -1;
    const c: [number, number] = [
      com[0] * e1[0] + com[1] * e1[1] + com[2] * e1[2],
      com[0] * e2[0] + com[1] * e2[1] + com[2] * e2[2],
    ];
    const hull = convexHull(contacts);
    if (hull.length < 3) return -1;
    let margin = Infinity;
    for (let k = 0; k < hull.length; k++) {
      const a = hull[k];
      const b = hull[(k + 1) % hull.length];
      const ex = b[0] - a[0];
      const ey = b[1] - a[1];
      const len = Math.hypot(ex, ey) || 1e-9;
      // Counter-clockwise hull: inside is to the left of each edge.
      margin = Math.min(margin, (ex * (c[1] - a[1]) - ey * (c[0] - a[0])) / len);
    }
    return margin;
  }

  /** The last rest found by settleOrientation, for checks. */
  lastSettle: { d: number[]; margin: number } | null = null;

  /** Height still to move the whole sculpture by, eased in over a few frames. */
  private lift = 0;

  private captureRest(): void {
    const n = this.n;
    const mask = new Uint8Array(n);
    let cx = 0;
    let cy = 0;
    let cz = 0;
    let k = 0;
    for (let i = 0; i < n; i++) {
      if (this.fill[i] < 0.3 && this.pid[i] < 0) continue;
      mask[i] = 1;
      cx += this.x[i * 3];
      cy += this.x[i * 3 + 1];
      cz += this.x[i * 3 + 2];
      k++;
    }
    if (!k) return;
    cx /= k;
    cy /= k;
    cz /= k;
    const rest = new Float64Array(n * 3);
    for (let i = 0; i < n; i++) {
      rest[i * 3] = this.x[i * 3] - cx;
      rest[i * 3 + 1] = this.x[i * 3 + 1] - cy;
      rest[i * 3 + 2] = this.x[i * 3 + 2] - cz;
    }
    this.rest = rest;
    this.restMask = mask;
    this.quat = [0, 0, 0, 1];
  }

  private quat: [number, number, number, number] = [0, 0, 0, 1];

  // ---- simulation ------------------------------------------------------

  step(dt: number): void {
    this.time += dt;
    this.stepShreds(dt);
    if (this.gone || this.n === 0) return;
    this.updateRadii();
    if (!this.tied) {
      this.holdOnPump(dt);
      return;
    }
    if (Math.abs(this.lift) > 0.01) {
      const d = this.lift * (1 - Math.exp(-dt * 9));
      this.lift -= d;
      for (let i = 0; i < this.n; i++) {
        this.x[i * 3 + 1] += d;
        this.p[i * 3 + 1] += d;
      }
    }
    const subs = 3;
    const h = dt / subs;
    for (let k = 0; k < subs; k++) this.substep(h);
    // Ramp lock twists in, so the bubbles swing together instead of snapping.
    for (const [key, v] of this.joinRamp) this.joinRamp.set(key, Math.min(1, v + dt * 2.2));
  }

  private substep(h: number): void {
    const n = this.n;
    const { x, p } = this;
    // While it is being set down, a hand holds it: no falling until it touches.
    const settingDown = this.standing && Math.abs(this.lift) > 0.05;
    const gravity = this.standing && !settingDown ? 620 : 0;
    const drag = this.standing ? 1 - 2.2 * h : 1 - 7 * h;
    for (let i = 0; i < n; i++) {
      const tail = this.fill[i] < 0.3;
      const fall = this.dropped.length === n && this.dropped[i];
      // Limp latex droops even in the hand; it is too light to tip the work.
      const gy = this.standing ? (tail ? 620 : gravity) : fall ? 620 : tail ? 260 : 0;
      let d = tail && !this.standing ? 1 - 4 * h : drag;
      // Bubbles pressing on each other settle rather than shiver: slow drift is damped hard.
      const sp = Math.hypot(x[i * 3] - p[i * 3], x[i * 3 + 1] - p[i * 3 + 1], x[i * 3 + 2] - p[i * 3 + 2]) / h;
      if (sp < 8) d *= 0.35 + 0.65 * (sp / 8);
      for (let c = 0; c < 3; c++) {
        const v = (x[i * 3 + c] - p[i * 3 + c]) * d;
        p[i * 3 + c] = x[i * 3 + c];
        x[i * 3 + c] += v;
      }
      x[i * 3 + 1] -= gy * h * h;
    }
    if (!this.standing && !this.drag) this.holdInHand();
    const iters = 8;
    if (this.standing) {
      // Set down, the sculpture is one stiff body: the shape it was stood up
      // in, the floor, and the limp end still hanging off it.
      // Links inside the stiff body are left alone: pulling them to length
      // against the shape it was stood in would twist it round and round.
      for (let it = 0; it < iters; it++) {
        this.solveLinks(this.restMask);
        this.solvePins();
        this.solveShape(1);
        this.solveFloor();
      }
      return;
    }
    for (let it = 0; it < iters; it++) {
      this.solveLinks();
      this.solveBends();
      this.solveJoins();
      this.solveHolds(0.08);
      this.solveCollisions(it === iters - 1);
      this.solvePins();
      this.solveFloor();
    }
  }

  /** In the hand: the work drifts gently back to where the twister holds it, without turning. */
  private holdInHand(): void {
    if (this.dropped.some((v) => v)) {
      // Only the piece still in hand is held.
      let cx = 0;
      let cy = 0;
      let cz = 0;
      let k = 0;
      for (let i = 0; i < this.n; i++) {
        if (this.dropped[i] || this.fill[i] < 0.5) continue;
        cx += this.x[i * 3];
        cy += this.x[i * 3 + 1];
        cz += this.x[i * 3 + 2];
        k++;
      }
      if (!k) return;
      const kk = 0.004;
      const dx = (this.origin[0] - cx / k) * kk;
      const dy = (this.origin[1] - cy / k) * kk;
      const dz = (this.origin[2] - cz / k) * kk;
      for (let i = 0; i < this.n; i++) {
        if (this.dropped[i]) continue;
        this.x[i * 3] += dx;
        this.x[i * 3 + 1] += dy;
        this.x[i * 3 + 2] += dz;
      }
      return;
    }
    const c = this.centre();
    const k = 0.004;
    const dx = (this.origin[0] - c[0]) * k;
    const dy = (this.origin[1] - c[1]) * k;
    const dz = (this.origin[2] - c[2]) * k;
    for (let i = 0; i < this.n; i++) {
      this.x[i * 3] += dx;
      this.x[i * 3 + 1] += dy;
      this.x[i * 3 + 2] += dz;
    }
  }

  /** On the pump the balloon is held straight out from the nozzle; only the limp end droops. */
  private holdOnPump(dt: number): void {
    const { x, p } = this;
    const nx = this.origin[0] - (LATEX * SLACK) / 2;
    let along = 0;
    let limp = 0;
    const ease = 1 - Math.exp(-dt * 18);
    for (let i = 0; i < this.n; i++) {
      if (i > 0) {
        const seg = this.restLength(i - 1);
        along += seg;
        if (this.fill[i] < 0.5 && this.s[i] > NECK) limp += seg;
      }
      // Only the limp end droops and wanders; the inflated part sticks straight out.
      const limpHere = this.fill[i] < 0.5 && this.s[i] > NECK ? limp : 0;
      const droop = 0.006 * limpHere * limpHere;
      const tx = nx + along - droop * 0.15;
      const ty = this.origin[1] - droop;
      const tz = this.origin[2] + 0.25 * Math.sin(this.s[i] * 0.16 + 1) * Math.min(1, limpHere / 8);
      x[i * 3] += (tx - x[i * 3]) * ease;
      x[i * 3 + 1] += (ty - x[i * 3 + 1]) * ease;
      x[i * 3 + 2] += (tz - x[i * 3 + 2]) * ease;
    }
    p.set(x);
  }

  private solvePins(): void {
    const { x } = this;
    if (this.pinNozzle && !this.standing) {
      const ax = this.origin[0] - (LATEX * SLACK) / 2;
      x[0] = ax;
      x[1] = this.origin[1];
      x[2] = this.origin[2];
    }
    if (this.drag && this.drag.i < this.n) {
      const i = this.drag.i;
      const k = 0.55;
      x[i * 3] += (this.drag.x - x[i * 3]) * k;
      x[i * 3 + 1] += (this.drag.y - x[i * 3 + 1]) * k;
      x[i * 3 + 2] += (this.drag.z - x[i * 3 + 2]) * k;
    }
  }

  private solveLinks(rigid: Uint8Array | null = null): void {
    const { x, w } = this;
    for (let i = 0; i < this.n - 1; i++) {
      if (this.link[i + 1] < 0) continue;
      if (rigid && rigid[i] && rigid[i + 1]) continue;
      const j = i + 1;
      const dx = x[j * 3] - x[i * 3];
      const dy = x[j * 3 + 1] - x[i * 3 + 1];
      const dz = x[j * 3 + 2] - x[i * 3 + 2];
      const d = Math.hypot(dx, dy, dz) || 1e-9;
      const rest = this.restLength(i);
      const wi = w[i];
      const wj = w[j];
      const ws = wi + wj;
      if (ws === 0) continue;
      const c = (d - rest) / d / ws;
      x[i * 3] += dx * c * wi;
      x[i * 3 + 1] += dy * c * wi;
      x[i * 3 + 2] += dz * c * wi;
      x[j * 3] -= dx * c * wj;
      x[j * 3 + 1] -= dy * c * wj;
      x[j * 3 + 2] -= dz * c * wj;
    }
  }

  /** Inflated bubbles stay nearly straight; twists bend freely; limp latex hardly resists. */
  private solveBends(): void {
    const { x } = this;
    for (let i = 1; i < this.n - 1; i++) {
      if (this.link[i] < 0 || this.link[i + 1] < 0) continue;
      if (this.pid[i] >= 0) continue;
      const f = Math.min(this.fill[i - 1], this.fill[i], this.fill[i + 1]);
      // Particles next to a twist bend more, so pairs can lie side by side;
      // a bubble folded into a loop has to bend all the way round.
      const nearEnd = this.pid[i - 1] >= 0 || this.pid[i + 1] >= 0;
      const loop = this.loopSpan[this.link[i]];
      const pair = this.pairSpan[this.link[i]];
      // Limp latex just out of the tip is still taut and stands out straight before it droops.
      const pastFront = this.s[i] - this.front;
      const limpK = pastFront > 0 && pastFront < 12 ? 0.35 * (1 - pastFront / 12) + 0.015 : 0.015;
      const k = f > 0.5 ? (loop ? 0.08 : nearEnd && pair ? 0.16 : 0.5) : limpK;
      const a = i - 1;
      const b = i + 1;
      const rest = this.restLength(a) + this.restLength(i);
      const dx = x[b * 3] - x[a * 3];
      const dy = x[b * 3 + 1] - x[a * 3 + 1];
      const dz = x[b * 3 + 2] - x[a * 3 + 2];
      const d = Math.hypot(dx, dy, dz) || 1e-9;
      if (d >= rest) continue;
      const c = ((d - rest) / d) * 0.5 * k;
      x[a * 3] += dx * c;
      x[a * 3 + 1] += dy * c;
      x[a * 3 + 2] += dz * c;
      x[b * 3] -= dx * c;
      x[b * 3 + 1] -= dy * c;
      x[b * 3 + 2] -= dz * c;
      // Pull the middle particle back towards the line between its neighbours,
      // and the neighbours the other way, so the bubble doesn't drift.
      for (let c = 0; c < 3; c++) {
        const m = (x[a * 3 + c] + x[b * 3 + c]) / 2;
        const d = (m - x[i * 3 + c]) * k * 0.4;
        x[i * 3 + c] += d;
        x[a * 3 + c] -= d / 2;
        x[b * 3 + c] -= d / 2;
      }
    }
    // Long bubbles stay straight end to end: unilateral struts across three
    // links and up, between particles inside one bubble (not its twists).
    for (const o of [3, 4, 6, 9, 14, 20]) {
      for (let i = 1; i + o < this.n; i++) {
        const si = this.link[i + 1];
        if (si < 0 || this.loopSpan[si]) continue;
        // A pair's bubbles have to angle in to meet at their twists; anything else stays straight to its ends.
        if (this.pairSpan[si] && (this.pid[i] >= 0 || this.pid[i + o] >= 0)) continue;
        let same = true;
        for (let q = i + 1; q <= i + o; q++) if (this.link[q] !== si) same = false;
        if (!same || this.fill[i] < 0.6 || this.fill[i + o] < 0.6) continue;
        let rest = 0;
        for (let q = i; q < i + o; q++) rest += this.restLength(q);
        rest *= 0.995;
        const j = i + o;
        const dx = x[j * 3] - x[i * 3];
        const dy = x[j * 3 + 1] - x[i * 3 + 1];
        const dz = x[j * 3 + 2] - x[i * 3 + 2];
        const d = Math.hypot(dx, dy, dz) || 1e-9;
        if (d >= rest) continue;
        const c = ((d - rest) / d) * 0.5 * 0.4;
        x[i * 3] += dx * c;
        x[i * 3 + 1] += dy * c;
        x[i * 3 + 2] += dz * c;
        x[j * 3] -= dx * c;
        x[j * 3 + 1] -= dy * c;
        x[j * 3 + 2] -= dz * c;
      }
    }
  }

  private solveJoins(): void {
    const { x } = this;
    for (const [a, b] of this.joins) {
      const i = this.particleOf(a);
      const j = this.particleOf(b);
      if (i < 0 || j < 0) continue;
      const k = (this.joinRamp.get(`${a}:${b}`) ?? 1) * 0.9;
      for (let c = 0; c < 3; c++) {
        const d = (x[j * 3 + c] - x[i * 3 + c]) * 0.5 * k;
        x[i * 3 + c] += d;
        x[j * 3 + c] -= d;
      }
    }
  }

  private nearestParticle(sv: number): number {
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < this.n; i++) {
      const d = Math.abs(this.s[i] - sv);
      if (d < bestD && this.fill[i] > 0.6) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }

  /** The last particle that is properly inflated. */
  private frontParticle(): number {
    for (let i = this.n - 1; i >= 0; i--) if (this.fill[i] > 0.6) return i;
    return -1;
  }

  /** Hold bubbles the way the card says a twister would: point them, and lean loops and pairs to a side. */
  private solveHolds(k: number): void {
    const { x } = this;
    for (const hold of this.lead ? [...this.holds, this.lead] : this.holds) {
      const i = this.particleOf(hold.a);
      const j =
        hold.b >= 0
          ? this.particleOf(hold.b)
          : hold.b === -2
            ? this.nearestParticle(hold.to ?? 0)
            : this.frontParticle();
      if (i < 0 || j < 0 || i === j) continue;
      const lo = Math.min(i, j);
      const hi = Math.max(i, j);
      // Not a bubble any more (popped through).
      let linked = true;
      for (let q = lo + 1; q <= hi; q++) if (this.link[q] < 0) linked = false;
      if (!linked) continue;
      if (hold.dir) {
        const d = hold.dir;
        const dl = Math.hypot(d[0], d[1], d[2]) || 1;
        const vx = x[j * 3] - x[i * 3];
        const vy = x[j * 3 + 1] - x[i * 3 + 1];
        const vz = x[j * 3 + 2] - x[i * 3 + 2];
        const len = Math.hypot(vx, vy, vz);
        for (let c = 0; c < 3; c++) {
          const v = c === 0 ? vx : c === 1 ? vy : vz;
          const corr = ((d[c] / dl) * len - v) * k * 0.5;
          x[j * 3 + c] += corr;
          x[i * 3 + c] -= corr;
        }
        // And every inner segment along it, so a long bubble can't sag between its ends.
        for (let q = lo + 1; q < hi - 1; q++) {
          const sx = x[(q + 1) * 3] - x[q * 3];
          const sy = x[(q + 1) * 3 + 1] - x[q * 3 + 1];
          const sz = x[(q + 1) * 3 + 2] - x[q * 3 + 2];
          const sl = Math.hypot(sx, sy, sz);
          const sgn = j > i ? 1 : -1;
          for (let c = 0; c < 3; c++) {
            const v = c === 0 ? sx : c === 1 ? sy : sz;
            const corr = (((sgn * d[c]) / dl) * sl - v) * k * 0.25;
            x[(q + 1) * 3 + c] += corr;
            x[q * 3 + c] -= corr;
          }
        }
      }
      if (hold.side && hi - lo > 1) {
        const sd = hold.side;
        const sl = Math.hypot(sd[0], sd[1], sd[2]) || 1;
        const inner = hi - lo - 1;
        for (let q = lo + 1; q < hi; q++) for (let c = 0; c < 3; c++) x[q * 3 + c] += (sd[c] / sl) * k * 1.6;
        for (let c = 0; c < 3; c++) {
          const back = (sd[c] / sl) * k * 0.8 * inner;
          x[lo * 3 + c] -= back;
          x[hi * 3 + c] -= back;
        }
      }
    }
  }

  /** Air pressure between bubbles: soft contacts between tapered capsules. */
  private solveCollisions(report: boolean): void {
    const { x } = this;
    const n = this.n;
    // Segments: links between linked particles.
    const segs: number[] = [];
    for (let i = 0; i < n - 1; i++) if (this.link[i + 1] >= 0) segs.push(i);
    const m = segs.length;
    const rad = new Float64Array(m);
    const lo = new Float64Array(m * 3);
    const hi = new Float64Array(m * 3);
    const grp = new Int32Array(m * 2);
    for (let k = 0; k < m; k++) {
      const i = segs[k];
      const [rm] = this.radiusAt((this.s[i] + this.s[i + 1]) / 2);
      rad[k] = rm;
      for (let c = 0; c < 3; c++) {
        const a = x[i * 3 + c];
        const b = x[(i + 1) * 3 + c];
        lo[k * 3 + c] = Math.min(a, b) - rm;
        hi[k * 3 + c] = Math.max(a, b) + rm;
      }
      // Endpoint keys: a twist's lock-twist group, or the particle itself.
      grp[k * 2] = this.pid[i] >= 0 ? this.groupOf(this.pid[i]) : -1 - i;
      grp[k * 2 + 1] = this.pid[i + 1] >= 0 ? this.groupOf(this.pid[i + 1]) : -2 - i;
    }
    const stiff = 0.45;
    for (let a = 0; a < m; a++) {
      const i = segs[a];
      for (let b = a + 1; b < m; b++) {
        const j = segs[b];
        // Close neighbours along one span bend through each other's ends: skip.
        if (this.link[i + 1] === this.link[j + 1] && j - i <= 2) continue;
        // Segments meeting at one particle, one twist, or one lock twist never push apart.
        if (
          grp[a * 2] === grp[b * 2] ||
          grp[a * 2] === grp[b * 2 + 1] ||
          grp[a * 2 + 1] === grp[b * 2] ||
          grp[a * 2 + 1] === grp[b * 2 + 1]
        )
          continue;
        const ra = rad[a];
        const rb = rad[b];
        if (ra < 0.8 && rb < 0.8) continue;
        // Parts of one bubble close together along the latex only ever touch end
        // to end, and pushing there buckles a long bubble; only a fold meets itself.
        const si = this.link[i + 1];
        if (si === this.link[j + 1]) {
          const gap = this.s[j] - this.s[i + 1];
          if (gap < (this.loopSpan[si] ? 1 : 2.2) * (ra + rb)) continue;
        }
        if (
          lo[a * 3] > hi[b * 3] ||
          lo[b * 3] > hi[a * 3] ||
          lo[a * 3 + 1] > hi[b * 3 + 1] ||
          lo[b * 3 + 1] > hi[a * 3 + 1] ||
          lo[a * 3 + 2] > hi[b * 3 + 2] ||
          lo[b * 3 + 2] > hi[a * 3 + 2]
        )
          continue;
        this.pushApart(i, j, ra, rb, stiff, report);
      }
    }
  }

  private pushApart(i: number, j: number, ra: number, rb: number, k: number, report: boolean): void {
    const { x, w } = this;
    const p1 = i * 3;
    const q1 = (i + 1) * 3;
    const p2 = j * 3;
    const q2 = (j + 1) * 3;
    const d1x = x[q1] - x[p1];
    const d1y = x[q1 + 1] - x[p1 + 1];
    const d1z = x[q1 + 2] - x[p1 + 2];
    const d2x = x[q2] - x[p2];
    const d2y = x[q2 + 1] - x[p2 + 1];
    const d2z = x[q2 + 2] - x[p2 + 2];
    const rx = x[p1] - x[p2];
    const ry = x[p1 + 1] - x[p2 + 1];
    const rz = x[p1 + 2] - x[p2 + 2];
    const aa = d1x * d1x + d1y * d1y + d1z * d1z;
    const ee = d2x * d2x + d2y * d2y + d2z * d2z;
    const ff = d2x * rx + d2y * ry + d2z * rz;
    let s = 0;
    let t = 0;
    const cc = d1x * rx + d1y * ry + d1z * rz;
    const bb = d1x * d2x + d1y * d2y + d1z * d2z;
    const denom = aa * ee - bb * bb;
    s = denom > 1e-9 ? clamp((bb * ff - cc * ee) / denom, 0, 1) : 0;
    t = ee > 1e-9 ? (bb * s + ff) / ee : 0;
    if (t < 0) {
      t = 0;
      s = aa > 1e-9 ? clamp(-cc / aa, 0, 1) : 0;
    } else if (t > 1) {
      t = 1;
      s = aa > 1e-9 ? clamp((bb - cc) / aa, 0, 1) : 0;
    }
    const cx = x[p1] + d1x * s - (x[p2] + d2x * t);
    const cy = x[p1 + 1] + d1y * s - (x[p2 + 1] + d2y * t);
    const cz = x[p1 + 2] + d1z * s - (x[p2 + 2] + d2z * t);
    const d = Math.hypot(cx, cy, cz);
    const want = ra + rb;
    if (d >= want) return;
    let nx: number;
    let ny: number;
    let nz: number;
    if (d > 1e-6) {
      nx = cx / d;
      ny = cy / d;
      nz = cz / d;
    } else {
      nx = 0;
      ny = 1;
      nz = 0;
    }
    const pen = (want - d) * k;
    const wa0 = w[i] * (1 - s);
    const wa1 = w[i + 1] * s;
    const wb0 = w[j] * (1 - t);
    const wb1 = w[j + 1] * t;
    const wsum = wa0 * (1 - s) + wa1 * s + wb0 * (1 - t) + wb1 * t;
    if (wsum <= 0) return;
    const lam = pen / wsum;
    x[p1] += nx * lam * wa0;
    x[p1 + 1] += ny * lam * wa0;
    x[p1 + 2] += nz * lam * wa0;
    x[q1] += nx * lam * wa1;
    x[q1 + 1] += ny * lam * wa1;
    x[q1 + 2] += nz * lam * wa1;
    x[p2] -= nx * lam * wb0;
    x[p2 + 1] -= ny * lam * wb0;
    x[p2 + 2] -= nz * lam * wb0;
    x[q2] -= nx * lam * wb1;
    x[q2 + 1] -= ny * lam * wb1;
    x[q2 + 2] -= nz * lam * wb1;
    if (report && pen > 0.25 && ra > 1 && rb > 1) {
      // Relative speed of the two contact points, for bumps and squeaks.
      const { p } = this;
      const va = [0, 1, 2].map((c) => x[p1 + c] - p[p1 + c] + (x[q1 + c] - p[q1 + c] - (x[p1 + c] - p[p1 + c])) * s);
      const vb = [0, 1, 2].map((c) => x[p2 + c] - p[p2 + c] + (x[q2 + c] - p[q2 + c] - (x[p2 + c] - p[p2 + c])) * t);
      const rel = Math.hypot(va[0] - vb[0], va[1] - vb[1], va[2] - vb[2]) * 180;
      const normal = Math.abs((va[0] - vb[0]) * nx + (va[1] - vb[1]) * ny + (va[2] - vb[2]) * nz) * 180;
      if (normal > 40) this.events.push({ type: 'bump', speed: normal, size: (ra + rb) / 2 });
      else if (rel > 25 && this.drag) this.events.push({ type: 'rub', speed: rel });
    }
  }

  private solveFloor(): void {
    const { x, p } = this;
    for (let i = 0; i < this.n; i++) {
      const r = Math.max(this.r[i], TAIL_R);
      if (x[i * 3 + 1] >= r) continue;
      const vy = (x[i * 3 + 1] - p[i * 3 + 1]) * 180;
      x[i * 3 + 1] = r;
      // Friction: latex grips the floor.
      const mu = this.standing ? 0.6 : 0.3;
      x[i * 3] = x[i * 3] - (x[i * 3] - p[i * 3]) * mu;
      x[i * 3 + 2] = x[i * 3 + 2] - (x[i * 3 + 2] - p[i * 3 + 2]) * mu;
      if (vy < -50 && this.fill[i] > 0.5) this.events.push({ type: 'floor', speed: -vy });
    }
  }

  /** Shape matching: the standing sculpture moves as one stiff body. */
  private solveShape(k: number): void {
    const rest = this.rest;
    const mask = this.restMask;
    if (!rest || !mask || rest.length !== this.n * 3) return;
    const { x } = this;
    let cx = 0;
    let cy = 0;
    let cz = 0;
    let cnt = 0;
    for (let i = 0; i < this.n; i++) {
      if (!mask[i]) continue;
      cx += x[i * 3];
      cy += x[i * 3 + 1];
      cz += x[i * 3 + 2];
      cnt++;
    }
    if (!cnt) return;
    cx /= cnt;
    cy /= cnt;
    cz /= cnt;
    // A = sum (x - c) q^T, column major A[col * 3 + row]
    const A = new Float64Array(9);
    for (let i = 0; i < this.n; i++) {
      if (!mask[i]) continue;
      const px = x[i * 3] - cx;
      const py = x[i * 3 + 1] - cy;
      const pz = x[i * 3 + 2] - cz;
      const qx = rest[i * 3];
      const qy = rest[i * 3 + 1];
      const qz = rest[i * 3 + 2];
      A[0] += px * qx;
      A[1] += py * qx;
      A[2] += pz * qx;
      A[3] += px * qy;
      A[4] += py * qy;
      A[5] += pz * qy;
      A[6] += px * qz;
      A[7] += py * qz;
      A[8] += pz * qz;
    }
    const q = this.quat;
    for (let iter = 0; iter < 6; iter++) {
      const Rm = quatMat(q);
      let ox = 0;
      let oy = 0;
      let oz = 0;
      let dot = 0;
      for (let c = 0; c < 3; c++) {
        const r0 = Rm[c * 3];
        const r1 = Rm[c * 3 + 1];
        const r2 = Rm[c * 3 + 2];
        const a0 = A[c * 3];
        const a1 = A[c * 3 + 1];
        const a2 = A[c * 3 + 2];
        ox += r1 * a2 - r2 * a1;
        oy += r2 * a0 - r0 * a2;
        oz += r0 * a1 - r1 * a0;
        dot += r0 * a0 + r1 * a1 + r2 * a2;
      }
      const inv = 1 / (Math.abs(dot) + 1e-9);
      ox *= inv;
      oy *= inv;
      oz *= inv;
      const angle = Math.hypot(ox, oy, oz);
      if (angle < 1e-9) break;
      const sa = Math.sin(angle / 2) / angle;
      const dq: [number, number, number, number] = [ox * sa, oy * sa, oz * sa, Math.cos(angle / 2)];
      const nq = quatMul(dq, q);
      const len = Math.hypot(nq[0], nq[1], nq[2], nq[3]);
      q[0] = nq[0] / len;
      q[1] = nq[1] / len;
      q[2] = nq[2] / len;
      q[3] = nq[3] / len;
    }
    const Rm = quatMat(q);
    for (let i = 0; i < this.n; i++) {
      if (!mask[i]) continue;
      const qx = rest[i * 3];
      const qy = rest[i * 3 + 1];
      const qz = rest[i * 3 + 2];
      const gx = cx + Rm[0] * qx + Rm[3] * qy + Rm[6] * qz;
      const gy = cy + Rm[1] * qx + Rm[4] * qy + Rm[7] * qz;
      const gz = cz + Rm[2] * qx + Rm[5] * qy + Rm[8] * qz;
      x[i * 3] += (gx - x[i * 3]) * k;
      x[i * 3 + 1] += (gy - x[i * 3 + 1]) * k;
      x[i * 3 + 2] += (gz - x[i * 3 + 2]) * k;
    }
  }

  private stepShreds(dt: number): void {
    for (const sh of this.shreds) {
      if (sh.rest) continue;
      sh.vy -= 520 * dt;
      // Latex scraps are all drag.
      const d = Math.exp(-3.2 * dt);
      sh.vx *= d;
      sh.vy *= d;
      sh.vz *= d;
      sh.x += sh.vx * dt;
      sh.y += sh.vy * dt;
      sh.z += sh.vz * dt;
      sh.angle += sh.spin * dt;
      sh.spin *= d;
      if (sh.y < 0.08) {
        sh.y = 0.08;
        sh.rest = true;
      }
    }
  }
}

function norm3(v: number[]): number[] {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

/** Monotone-chain convex hull, counter-clockwise. */
function convexHull(points: [number, number][]): [number, number][] {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: number[], a: number[], b: number[]) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: [number, number][] = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  upper.pop();
  lower.pop();
  return lower.concat(upper);
}

function quatMat(q: [number, number, number, number]): number[] {
  const [x, y, z, w] = q;
  return [
    1 - 2 * (y * y + z * z),
    2 * (x * y + z * w),
    2 * (x * z - y * w),
    2 * (x * y - z * w),
    1 - 2 * (x * x + z * z),
    2 * (y * z + x * w),
    2 * (x * z + y * w),
    2 * (y * z - x * w),
    1 - 2 * (x * x + y * y),
  ];
}

function quatMul(a: number[], b: number[]): [number, number, number, number] {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}
