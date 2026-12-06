// The paper roll in the console's window. It runs right to left past a reading
// line: ahead of the line, the score for the phrase, printed in orange where each
// key goes down; behind it, what the machine actually sounded like, burned in as
// a spectrogram on the same ten bands, with the keys that were down traced under it.

import { BANDS, EDGES, KEY_LABELS, formatHz, pedalFromPitch, type StopKind } from './_bands';
import { DOWN, sample, type Score } from './_score';

export interface Live {
  keys: number[];
  bar: number;
  pitch: number;
  stops: StopKind[];
  voiced: boolean;
}

interface Layout {
  w: number;
  h: number;
  dpr: number;
  lw: number;
  nowX: number;
  pedal: [number, number];
  bands: [number, number];
  bar: [number, number];
  stop: [number, number];
  text: [number, number];
  laneH: number;
  pps: number;
}

const PAPER = '#efe5cd';
const INK = '26, 32, 52';
const BLUE = '37, 82, 184';
const ORANGE = '239, 106, 35';

/** Where a band lane sits: band 1 at the bottom, band 10 at the top. */
const laneTop = (L: Layout, b: number) => L.bands[0] + (BANDS - 1 - b) * L.laneH;

export class Roll {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private L!: Layout;
  private bg!: HTMLCanvasElement;
  private past!: HTMLCanvasElement;
  private pastB!: HTMLCanvasElement;
  private strip: HTMLCanvasElement | null = null;
  private stripScore: Score | null = null;
  private stripSpeed = 1;
  private rowBins: Int32Array = new Int32Array(0);
  private rowBinsKey = '';
  private carry = 0;
  private column: ImageData | null = null;
  private font = 'sans-serif';
  private paperClock = 0;

  constructor(canvas: HTMLCanvasElement, root: HTMLElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('voder: no 2D context');
    this.ctx = ctx;
    const fam = getComputedStyle(root).getPropertyValue('--font-voder').trim();
    if (fam) this.font = fam;
    this.resize();
  }

  get layout(): Layout {
    return this.L;
  }

  resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(240, Math.round(rect.width));
    const h = Math.max(180, Math.round(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    const narrow = w < 560;
    const lw = narrow ? 34 : 86;
    const top = 8;
    const pedalH = Math.round(h * 0.13);
    const textH = Math.round(h * (narrow ? 0.15 : 0.13));
    const smallH = Math.round(h * 0.065);
    const bandsH = h - top - pedalH - smallH * 2 - textH - 6;
    const laneH = bandsH / BANDS;
    let y = top;
    const pedal: [number, number] = [y, y + pedalH];
    y += pedalH;
    const bands: [number, number] = [y, y + laneH * BANDS];
    y += laneH * BANDS;
    const bar: [number, number] = [y, y + smallH];
    y += smallH;
    const stop: [number, number] = [y, y + smallH];
    y += smallH;
    const text: [number, number] = [y, h - 4];
    const nowX = Math.round(lw + (w - lw) * (narrow ? 0.34 : 0.4));
    const pps = Math.max(150, Math.min(330, w * 0.27));
    this.L = { w, h, dpr, lw, nowX, pedal, bands, bar, stop, text, laneH, pps };

    this.bg = this.paintBackground();
    const make = () => {
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round((nowX - lw) * dpr));
      c.height = Math.round(h * dpr);
      return c;
    };
    const old = this.past;
    this.past = make();
    this.pastB = make();
    if (old) {
      const g = this.past.getContext('2d');
      g?.drawImage(old, this.past.width - old.width, 0);
    }
    this.column = null;
    this.rowBinsKey = '';
    if (this.stripScore) this.setScore(this.stripScore, this.stripSpeed);
  }

  setFont(): void {
    this.bg = this.paintBackground();
    if (this.stripScore) this.setScore(this.stripScore, this.stripSpeed);
  }

  private paintBackground(): HTMLCanvasElement {
    const { w, h, dpr, lw, pedal, bands, bar, stop, text, laneH } = this.L;
    const c = document.createElement('canvas');
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
    const g = c.getContext('2d');
    if (!g) return c;
    g.scale(dpr, dpr);
    g.fillStyle = PAPER;
    g.fillRect(0, 0, w, h);
    // Paper grain: a fixed scatter of faint fibres.
    let seed = 4242;
    const rnd = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    for (let i = 0; i < (w * h) / 90; i++) {
      const x = rnd() * w;
      const y = rnd() * h;
      g.fillStyle = `rgba(120, 96, 60, ${0.025 + rnd() * 0.04})`;
      g.fillRect(x, y, 0.6 + rnd() * 1.8, 0.6);
    }
    // Lanes.
    for (let b = 0; b < BANDS; b++) {
      const y = laneTop(this.L, b);
      if (b % 2 === 1) {
        g.fillStyle = `rgba(${BLUE}, 0.045)`;
        g.fillRect(lw, y, w - lw, laneH);
      }
      g.fillStyle = `rgba(${BLUE}, 0.2)`;
      g.fillRect(lw, Math.round(y) + 0.5, w - lw, 0.6);
    }
    g.fillStyle = `rgba(${BLUE}, 0.45)`;
    g.fillRect(lw, Math.round(bands[0]), w - lw, 1);
    g.fillRect(lw, Math.round(bands[1]), w - lw, 1);
    g.fillStyle = `rgba(${BLUE}, 0.2)`;
    g.fillRect(lw, Math.round(bar[1]), w - lw, 0.6);
    g.fillRect(lw, Math.round(stop[1]), w - lw, 0.6);
    // Pedal lane guide lines at 100 and 150 Hz.
    for (const hz of [100, 150, 200]) {
      const y = this.pitchY(hz);
      g.setLineDash([2, 4]);
      g.strokeStyle = `rgba(${BLUE}, 0.22)`;
      g.lineWidth = 0.7;
      g.beginPath();
      g.moveTo(lw, y);
      g.lineTo(w, y);
      g.stroke();
      g.setLineDash([]);
    }
    // Label column.
    g.fillStyle = 'rgba(214, 200, 168, 0.55)';
    g.fillRect(0, 0, lw, h);
    g.fillStyle = `rgba(${INK}, 0.35)`;
    g.fillRect(lw - 1, 0, 1, h);
    const narrow = lw < 50;
    g.textBaseline = 'middle';
    for (let b = 0; b < BANDS; b++) {
      const cy = laneTop(this.L, b) + laneH / 2;
      g.fillStyle = `rgb(${ORANGE})`;
      g.font = `600 ${narrow ? 10 : 12}px ${this.font}`;
      g.textAlign = narrow ? 'center' : 'left';
      g.fillText(narrow ? KEY_LABELS[b] : String(b + 1), narrow ? lw / 2 : 8, cy);
      if (!narrow) {
        g.fillStyle = `rgba(${INK}, 0.62)`;
        g.font = `500 9.5px ${this.font}`;
        g.textAlign = 'right';
        g.fillText(`${formatHz(EDGES[b])}–${formatHz(EDGES[b + 1])}`, lw - 6, cy);
      }
    }
    g.textAlign = narrow ? 'center' : 'left';
    g.fillStyle = `rgba(${INK}, 0.7)`;
    g.font = `700 ${narrow ? 7.5 : 9}px ${this.font}`;
    const lab = (t: string, y0: number, y1: number) => g.fillText(t, narrow ? lw / 2 : 8, (y0 + y1) / 2);
    lab(narrow ? 'PED' : 'PEDAL', pedal[0], pedal[1]);
    lab('BAR', bar[0], bar[1]);
    lab(narrow ? 'STOP' : 'STOPS', stop[0], stop[1]);
    lab(narrow ? '' : 'SOUND', text[0], text[1]);
    return c;
  }

  private pitchY(hz: number): number {
    const { pedal } = this.L;
    const p = pedalFromPitch(hz);
    return pedal[1] - 4 - p * (pedal[1] - pedal[0] - 8);
  }

  /** Print a score onto its own strip, at the tempo it will be played. */
  setScore(score: Score | null, speed: number): void {
    this.stripScore = score;
    this.stripSpeed = speed;
    if (!score) {
      this.strip = null;
      return;
    }
    const { h, dpr, laneH, pps, bar, stop, text } = this.L;
    const pxs = pps / speed;
    const wide = Math.ceil(score.duration * pxs + 40);
    const c = document.createElement('canvas');
    c.width = Math.round(wide * dpr);
    c.height = Math.round(h * dpr);
    const g = c.getContext('2d');
    if (!g) return;
    g.scale(dpr, dpr);
    const X = (t: number) => t * pxs;
    // One device pixel per column, edge to edge, so the shading has no seams.
    const step = 1 / dpr;

    // Key pressures, column by column.
    for (let b = 0; b < BANDS; b++) {
      const y = laneTop(this.L, b);
      for (let x = 0; x < score.duration * pxs + 6; x += step) {
        const v = sample(score.bands[b], x / pxs);
        if (v < 0.04) continue;
        g.fillStyle = `rgba(${ORANGE}, ${Math.min(1, 0.12 + v * 0.95).toFixed(3)})`;
        g.fillRect(x, y + 2, step, laneH - 3);
      }
    }
    // Outline each stretch where a key is down, so the chord shapes read as blocks to press.
    g.strokeStyle = `rgba(160, 60, 10, 0.75)`;
    g.lineWidth = 1;
    for (let b = 0; b < BANDS; b++) {
      const y = laneTop(this.L, b);
      let start = -1;
      const end = score.duration * pxs + 6;
      for (let x = 0; x <= end; x += step) {
        const down = sample(score.bands[b], x / pxs) >= DOWN;
        if (down && start < 0) start = x;
        if ((!down || x + step > end) && start >= 0) {
          g.strokeRect(start + 0.5, y + 2.5, Math.max(2, x - start - 1), laneH - 4);
          start = -1;
        }
      }
    }
    // Wrist bar: hatched where it is held.
    g.save();
    g.beginPath();
    for (let x = 0; x < score.duration * pxs; x += step) {
      if (sample(score.bar, x / pxs) > 0.5) g.rect(x, bar[0] + 3, step, bar[1] - bar[0] - 6);
    }
    g.clip();
    g.fillStyle = `rgba(${BLUE}, 0.18)`;
    g.fillRect(0, bar[0], wide, bar[1] - bar[0]);
    g.strokeStyle = `rgba(${BLUE}, 0.7)`;
    g.lineWidth = 1.2;
    for (let x = -40; x < wide; x += 6) {
      g.beginPath();
      g.moveTo(x, bar[1]);
      g.lineTo(x + (bar[1] - bar[0]), bar[0]);
      g.stroke();
    }
    g.restore();
    // Stop keys.
    const sy = (stop[0] + stop[1]) / 2;
    const sr = Math.min(7, (stop[1] - stop[0]) * 0.36);
    g.font = `700 ${Math.round(sr * 1.25)}px ${this.font}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (const s of score.stops) {
      const x = X(s.at);
      g.fillStyle = `rgb(${INK})`;
      g.beginPath();
      g.moveTo(x, sy - sr);
      g.lineTo(x + sr, sy);
      g.lineTo(x, sy + sr);
      g.lineTo(x - sr, sy);
      g.closePath();
      g.fill();
      g.fillStyle = PAPER;
      g.fillText(s.kind, x, sy + 0.5);
    }
    // Pitch.
    g.strokeStyle = `rgba(${BLUE}, 0.9)`;
    g.lineWidth = 1.8;
    g.lineJoin = 'round';
    g.beginPath();
    for (let x = 0; x < score.duration * pxs; x += 2) {
      const y = this.pitchY(sample(score.pitch, x / pxs));
      if (x === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
    // Sounds and words.
    const ty = text[0] + (text[1] - text[0]) * 0.36;
    const wy = text[0] + (text[1] - text[0]) * 0.8;
    g.textBaseline = 'middle';
    for (const seg of score.segments) {
      if (!seg.say) continue;
      const x0 = X(seg.start);
      const x1 = X(seg.end);
      g.fillStyle = `rgba(${INK}, 0.22)`;
      g.fillRect(x0, text[0] + 2, 0.8, (text[1] - text[0]) * 0.55);
      const room = x1 - x0;
      const size = Math.max(9, Math.min(13, room * 0.55));
      g.font = `500 ${size}px ${this.font}`;
      g.fillStyle = `rgb(${INK})`;
      g.textAlign = 'center';
      g.fillText(seg.say, (x0 + x1) / 2, ty);
    }
    g.font = `600 ${Math.round(Math.min(15, Math.max(11, laneH * 0.62)))}px ${this.font}`;
    for (const wd of score.words) {
      const x0 = X(wd.start);
      const x1 = X(wd.end);
      g.strokeStyle = `rgba(${BLUE}, 0.55)`;
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(x0 + 2, wy - 7);
      g.lineTo(x0 + 2, wy - 4);
      g.lineTo(x1 - 2, wy - 4);
      g.lineTo(x1 - 2, wy - 7);
      g.stroke();
      g.fillStyle = `rgb(${BLUE})`;
      g.textAlign = 'center';
      g.fillText(wd.text, (x0 + x1) / 2, wy + 5);
    }
    this.strip = c;
  }

  /** Burn the newest slice of sound into the past side of the roll. */
  private advance(dx: number, live: Live, spectrum: Float32Array | null, binHz: number, minDb: number, maxDb: number) {
    const { dpr, bands, laneH, bar, stop } = this.L;
    const pw = this.past.width;
    const ph = this.past.height;
    const px = Math.round(dx * dpr);
    if (px <= 0) return;
    // Scroll the buffer.
    const gb = this.pastB.getContext('2d');
    if (!gb) return;
    gb.clearRect(0, 0, pw, ph);
    gb.drawImage(this.past, -px, 0);
    [this.past, this.pastB] = [this.pastB, this.past];
    const g = this.past.getContext('2d');
    if (!g) return;

    // Map each device row of the band lanes to a spectrum bin, band edges as lane edges.
    const key = `${ph}:${binHz}`;
    if (this.rowBinsKey !== key) {
      this.rowBins = new Int32Array(ph).fill(-1);
      for (let r = 0; r < ph; r++) {
        const y = r / dpr;
        if (y < bands[0] || y >= bands[1]) continue;
        const fromBottom = bands[1] - y;
        const b = Math.min(BANDS - 1, Math.floor(fromBottom / laneH));
        const frac = (fromBottom - b * laneH) / laneH;
        const f = EDGES[b] + frac * (EDGES[b + 1] - EDGES[b]);
        this.rowBins[r] = Math.max(1, Math.round(f / binHz));
      }
      this.rowBinsKey = key;
    }
    if (!this.column || this.column.width !== px || this.column.height !== ph) {
      this.column = g.createImageData(px, ph);
    }
    const data = this.column.data;
    data.fill(0);
    const put = (r: number, rgb: [number, number, number], a: number) => {
      for (let x = 0; x < px; x++) {
        const o = (r * px + x) * 4;
        data[o] = rgb[0];
        data[o + 1] = rgb[1];
        data[o + 2] = rgb[2];
        data[o + 3] = Math.max(data[o + 3], Math.round(a * 255));
      }
    };
    if (spectrum) {
      const span = maxDb - minDb;
      for (let r = 0; r < ph; r++) {
        const bin = this.rowBins[r];
        if (bin < 0 || bin >= spectrum.length) continue;
        // Average a couple of bins either side, so the narrow low lanes don't stripe.
        let s = 0;
        let n = 0;
        for (let k = Math.max(1, bin - 1); k <= Math.min(spectrum.length - 1, bin + 1); k++) {
          s += Math.pow(10, spectrum[k] / 20);
          n++;
        }
        const db = 20 * Math.log10(s / n + 1e-9);
        const v = Math.max(0, Math.min(1, (db - minDb) / span));
        if (v > 0.1) put(r, [34, 33, 40], Math.pow((v - 0.1) / 0.9, 1.25) * 0.9);
      }
    }
    // Keys that were down: a thin orange rule along the foot of each lane.
    for (let b = 0; b < BANDS; b++) {
      if (live.keys[b] < DOWN) continue;
      const y1 = Math.round((laneTop(this.L, b) + laneH - 2) * dpr);
      for (let r = y1 - Math.round(2 * dpr); r < y1; r++) if (r >= 0 && r < ph) put(r, [239, 106, 35], 0.9);
    }
    if (live.bar > 0.5) {
      for (let r = Math.round((bar[0] + 4) * dpr); r < Math.round((bar[1] - 4) * dpr); r++) put(r, [37, 82, 184], 0.55);
    }
    if (live.stops.length) {
      const c = Math.round(((stop[0] + stop[1]) / 2) * dpr);
      const rr = Math.round(5 * dpr);
      for (let r = c - rr; r <= c + rr; r++) put(r, [26, 32, 52], 0.95);
    }
    if (live.voiced) {
      const y = Math.round(this.pitchY(live.pitch) * dpr);
      for (let r = y - Math.round(1 * dpr); r <= y + Math.round(1 * dpr); r++) put(r, [37, 82, 184], 0.9);
    }
    g.putImageData(this.column, pw - px, 0);
  }

  /**
   * Draw a frame. `stripX` is where the score's time zero sits, in CSS pixels, or null for no score.
   */
  frame(
    dt: number,
    moving: boolean,
    stripX: number | null,
    live: Live,
    spectrum: Float32Array | null,
    binHz: number,
    minDb: number,
    maxDb: number,
    countIn: string | null = null,
  ): void {
    const L = this.L;
    const g = this.ctx;
    if (moving) {
      this.carry += dt * L.pps;
      const whole = Math.floor(this.carry * L.dpr) / L.dpr;
      if (whole > 0) {
        this.advance(whole, live, spectrum, binHz, minDb, maxDb);
        this.carry -= whole;
        this.paperClock += whole;
      }
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(this.bg, 0, 0);
    g.setTransform(L.dpr, 0, 0, L.dpr, 0, 0);

    // Time ticks along the top edge, moving with the paper.
    g.fillStyle = `rgba(${INK}, 0.3)`;
    const tick = L.pps / 4;
    const off = this.paperClock % tick;
    for (let x = L.w - off; x > L.lw; x -= tick) g.fillRect(x, 0, 0.8, 5);

    // The score: faint once it has passed the reading line, full ahead of it.
    if (this.strip && stripX !== null) {
      const sw = this.strip.width / L.dpr;
      g.save();
      g.beginPath();
      g.rect(L.lw, 0, L.nowX - L.lw, L.h);
      g.clip();
      g.globalAlpha = 0.32;
      g.drawImage(this.strip, stripX, 0, sw, L.h);
      g.restore();
      g.save();
      g.beginPath();
      g.rect(L.nowX, 0, L.w - L.nowX, L.h);
      g.clip();
      g.drawImage(this.strip, stripX, 0, sw, L.h);
      g.restore();
    }

    // What was played, burned in behind the line.
    g.drawImage(this.past, L.lw, 0, L.nowX - L.lw, L.h);

    // Fade the paper into the label column and the far edge.
    const fade = g.createLinearGradient(L.lw, 0, L.lw + 26, 0);
    fade.addColorStop(0, 'rgba(239, 229, 205, 1)');
    fade.addColorStop(1, 'rgba(239, 229, 205, 0)');
    g.fillStyle = fade;
    g.fillRect(L.lw, 0, 26, L.h);

    // The reading line.
    g.fillStyle = `rgba(${ORANGE}, 0.12)`;
    g.fillRect(L.nowX - 9, 0, 9, L.h);
    g.fillStyle = `rgb(${ORANGE})`;
    g.fillRect(L.nowX - 1, 0, 2, L.h);
    g.beginPath();
    g.moveTo(L.nowX - 6, 0);
    g.lineTo(L.nowX + 6, 0);
    g.lineTo(L.nowX, 8);
    g.closePath();
    g.fill();
    g.beginPath();
    g.moveTo(L.nowX - 6, L.h);
    g.lineTo(L.nowX + 6, L.h);
    g.lineTo(L.nowX, L.h - 8);
    g.closePath();
    g.fill();

    // Keys down right now, lit on the line.
    for (let b = 0; b < BANDS; b++) {
      const v = live.keys[b];
      if (v < 0.04) continue;
      const y = laneTop(L, b);
      g.fillStyle = `rgba(${ORANGE}, ${Math.min(1, 0.25 + v * 0.75).toFixed(3)})`;
      g.fillRect(L.nowX - 5, y + 2, 10, L.laneH - 3);
    }
    if (live.bar > 0.5) {
      g.fillStyle = `rgb(${BLUE})`;
      g.fillRect(L.nowX - 5, L.bar[0] + 3, 10, L.bar[1] - L.bar[0] - 6);
    }
    if (live.voiced) {
      g.fillStyle = `rgb(${BLUE})`;
      g.beginPath();
      g.arc(L.nowX, this.pitchY(live.pitch), 3.4, 0, Math.PI * 2);
      g.fill();
    }
    // The count-in before a take.
    if (countIn) {
      const size = Math.round(Math.min(40, (L.pedal[1] - L.pedal[0]) * 0.9));
      g.font = `600 ${size}px ${this.font}`;
      g.textAlign = 'right';
      g.textBaseline = 'middle';
      g.fillStyle = `rgb(${BLUE})`;
      g.fillText(countIn, L.nowX - 16, (L.pedal[0] + L.pedal[1]) / 2 + 2);
    }
  }

  /** Clear the past side, for a fresh take. */
  wipe(): void {
    for (const c of [this.past, this.pastB]) c.getContext('2d')?.clearRect(0, 0, c.width, c.height);
  }

  /** Width in CSS pixels the score strip takes at its tempo. */
  stripWidth(): number {
    return this.strip ? this.strip.width / this.L.dpr : 0;
  }
}
