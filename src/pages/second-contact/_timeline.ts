// The light curve: how much sunlight reaches the site, on a log scale from full
// day down to the corona alone, with time stretched around the deepest part so
// the last minutes can be scrubbed second by second.

import { covered, local, type Contacts, type Site } from './_eclipse';

const FLOOR = 1e-6;
const SAMPLES = 1200;

export class Timeline {
  readonly a: number;
  readonly b: number;
  private warp = new Float64Array(SAMPLES + 1);
  private curve = new Float64Array(SAMPLES + 1);
  private alt = new Float64Array(SAMPLES + 1);

  constructor(
    readonly site: Site,
    readonly c: Contacts,
    bounds: [number, number],
  ) {
    const pad = 6 / 60;
    if (c.c1 !== null && c.c4 !== null) {
      this.a = Math.max(bounds[0], c.c1 - pad);
      this.b = Math.min(bounds[1], c.c4 + pad);
    } else {
      this.a = Math.max(bounds[0], c.max - 1.5);
      this.b = Math.min(bounds[1], c.max + 1.5);
    }
    // A focus round the maximum: totality and its approach get a third of the width.
    const focus = c.duration > 0 ? Math.max(c.duration / 3600 / 2 + 1.6 / 60, 3 / 60) : 5 / 60;
    const span = this.b - this.a;
    const K = (span / (2 * focus)) * 0.55;
    let acc = 0;
    for (let i = 0; i <= SAMPLES; i++) {
      const t = this.a + (span * i) / SAMPLES;
      const z = (t - c.max) / focus;
      acc += i ? 1 + K * Math.exp(-z * z * z * z) : 0;
      this.warp[i] = acc;
      const l = local(t, site);
      this.curve[i] = Math.max(FLOOR, Math.pow(Math.max(0, 1 - covered(l.sep, l.k)), 1.12));
      this.alt[i] = l.alt;
    }
    const top = this.warp[SAMPLES];
    for (let i = 0; i <= SAMPLES; i++) this.warp[i] /= top;
  }

  /** Time (hours from t0) to a 0-1 position along the strip. */
  x(t: number) {
    const f = ((t - this.a) / (this.b - this.a)) * SAMPLES;
    if (f <= 0) return 0;
    if (f >= SAMPLES) return 1;
    const i = Math.floor(f);
    return this.warp[i] + (this.warp[i + 1] - this.warp[i]) * (f - i);
  }

  /** A 0-1 position back to time. */
  t(x: number) {
    x = Math.min(1, Math.max(0, x));
    let lo = 0;
    let hi = SAMPLES;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (this.warp[mid] < x) lo = mid;
      else hi = mid;
    }
    const w0 = this.warp[lo];
    const w1 = this.warp[hi];
    const f = w1 > w0 ? (x - w0) / (w1 - w0) : 0;
    return this.a + ((lo + f) / SAMPLES) * (this.b - this.a);
  }

  draw(cv: HTMLCanvasElement, now: number) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(cv.clientWidth * dpr);
    const h = Math.round(cv.clientHeight * dpr);
    if (cv.width !== w || cv.height !== h) {
      cv.width = w;
      cv.height = h;
    }
    const g = cv.getContext('2d')!;
    g.clearRect(0, 0, w, h);
    const top = 6 * dpr;
    const bot = h - 2 * dpr;
    const y = (v: number) => top + ((0 - Math.log10(v)) / 6) * (bot - top);
    // Decade rules: full day, 1%, 1 in 10,000, the corona.
    g.strokeStyle = 'rgba(236, 230, 216, 0.08)';
    g.lineWidth = 1;
    for (const v of [1, 1e-2, 1e-4, 1e-6]) {
      g.beginPath();
      g.moveTo(0, Math.round(y(v)) + 0.5);
      g.lineTo(w, Math.round(y(v)) + 0.5);
      g.stroke();
    }
    // Night: where the Sun is below the horizon.
    g.fillStyle = 'rgba(0, 0, 0, 0.35)';
    for (let i = 0; i < SAMPLES; i++) {
      if (this.alt[i] < 0) {
        const xa = this.warp[i] * w;
        const xb = this.warp[i + 1] * w;
        g.fillRect(xa, 0, xb - xa + 1, h);
      }
    }
    // The curve, filled like a light meter's trace.
    const grad = g.createLinearGradient(0, top, 0, bot);
    grad.addColorStop(0, 'rgba(233, 196, 126, 0.34)');
    grad.addColorStop(1, 'rgba(233, 196, 126, 0.02)');
    g.beginPath();
    g.moveTo(0, bot);
    for (let i = 0; i <= SAMPLES; i++) g.lineTo(this.warp[i] * w, y(this.curve[i]));
    g.lineTo(w, bot);
    g.closePath();
    g.fillStyle = grad;
    g.fill();
    g.beginPath();
    for (let i = 0; i <= SAMPLES; i++) {
      const X = this.warp[i] * w;
      const Y = y(this.curve[i]);
      if (i) g.lineTo(X, Y);
      else g.moveTo(X, Y);
    }
    g.strokeStyle = 'rgba(233, 196, 126, 0.95)';
    g.lineWidth = 1.5 * dpr;
    g.stroke();
    // Contacts.
    const c = this.c;
    g.strokeStyle = 'rgba(236, 230, 216, 0.35)';
    g.lineWidth = 1;
    g.setLineDash([2 * dpr, 3 * dpr]);
    for (const t of [c.c1, c.c2, c.c3, c.c4]) {
      if (t === null) continue;
      const X = Math.round(this.x(t) * w) + 0.5;
      g.beginPath();
      g.moveTo(X, 0);
      g.lineTo(X, h);
      g.stroke();
    }
    g.setLineDash([]);
    // Now.
    const X = this.x(now) * w;
    g.fillStyle = '#ece6d8';
    g.fillRect(Math.round(X - dpr), 0, 2 * dpr, h);
    const l = local(now, this.site);
    const v = Math.max(FLOOR, Math.pow(Math.max(0, 1 - covered(l.sep, l.k)), 1.12));
    g.beginPath();
    g.arc(X, y(v), 4 * dpr, 0, Math.PI * 2);
    g.fillStyle = '#ece6d8';
    g.fill();
    g.strokeStyle = 'rgba(5, 7, 12, 0.8)';
    g.lineWidth = 1.5 * dpr;
    g.stroke();
  }
}
