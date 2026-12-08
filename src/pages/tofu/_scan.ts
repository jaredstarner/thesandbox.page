// The census: draw every visible character with the device's fonts and decide
// which ones came out as tofu. Runs in a worker where OffscreenCanvas can draw
// text, otherwise on the page in short slices.
//
// Each character is drawn alone into a 16 x 16 canvas, so its bitmap is exact
// and doubles as its picture on the map. A character is tofu when:
// - its bitmap matches what the browser draws for a code point nobody has
//   assigned (the probes): the plain empty box most browsers use;
// - it matches the frame of those probes but not their insides: browsers that
//   print the code point's hex digits inside the box draw a different box for
//   every character, but always the same frame;
// - it is drawn identically to many other characters: systems with a last-resort
//   font draw one picture for every missing character in a block;
// - nothing was drawn at all.

export const CELL = 16;
export const SHEET = 2048;
export const PER_ROW = SHEET / CELL;
export const PER_LAYER = PER_ROW * PER_ROW;
/** Glyphs per message: eight atlas rows. */
export const CHUNK = PER_ROW * 8;
/** The family the census and the map's close-up both draw in. */
export const FONT = 'sans-serif';
const FONT_PX = 12;
const BASELINE = 12;
/** Identical bitmaps shared by this many characters are a stand-in, not a shape. */
const SAME_LIMIT = 24;

export interface ScanInput {
  /** Visible code points, in order: a code point's index here is its atlas slot. */
  cps: Int32Array;
  /** 1 where the code point is a combining mark. */
  marks: Uint8Array;
  /** Unassigned code points, to learn what this browser draws for no character. */
  probes: Int32Array;
}

export interface ScanChunk {
  type: 'chunk';
  start: number;
  count: number;
  /** The chunk's atlas rows, SHEET wide and 8 x CELL tall, one byte of coverage per pixel; then each mip level. */
  levels: Uint8Array[];
  /** Average coverage per glyph, 0 to 255. */
  ink: Uint8Array;
  /** 1 where the glyph looks like tofu so far. */
  tofu: Uint8Array;
}

export interface ScanDone {
  type: 'done';
  /** Final verdict for every slot, now that every bitmap has been compared. */
  tofu: Uint8Array;
  ms: number;
}

export type ScanMessage = ScanChunk | ScanDone;

type Ctx = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

interface Frame {
  on: number[];
  off: number[];
}

const fnv = (data: Uint8ClampedArray): number => {
  let h = 0x811c9dc5;
  for (let i = 3; i < data.length; i += 4) {
    h ^= data[i];
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
};

export class Scanner {
  private ctx: Ctx;
  private input: ScanInput;
  private hashes: Uint32Array;
  private flags: Uint8Array;
  private counts = new Map<number, number>();
  private probeHashes = new Set<number>();
  private frames: Frame[] = [];
  private next = 0;
  private started = 0;
  private alpha = new Uint8Array(SHEET * CELL * 8);
  private ink = new Uint8Array(CHUNK);
  done = false;

  constructor(input: ScanInput, canvas: OffscreenCanvas | HTMLCanvasElement) {
    canvas.width = CELL;
    canvas.height = CELL;
    const ctx = canvas.getContext('2d', { willReadFrequently: true }) as Ctx | null;
    if (!ctx) throw new Error('no 2d context');
    ctx.font = `${FONT_PX}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#000';
    this.ctx = ctx;
    this.input = input;
    this.hashes = new Uint32Array(input.cps.length);
    this.flags = new Uint8Array(input.cps.length);
    this.started = performance.now();
    this.learnProbes();
  }

  private draw(text: string): Uint8ClampedArray {
    const { ctx } = this;
    ctx.clearRect(0, 0, CELL, CELL);
    ctx.fillText(text, CELL / 2, BASELINE);
    return ctx.getImageData(0, 0, CELL, CELL).data;
  }

  private learnProbes(): void {
    // Group the probes by how many hex digits their code point has: browsers that
    // print digits draw a wider box for five or six of them.
    const groups = new Map<number, Uint8ClampedArray[]>();
    for (const cp of this.input.probes) {
      const data = this.draw(String.fromCodePoint(cp));
      this.probeHashes.add(fnv(data));
      const digits = cp > 0xffff ? (cp > 0xfffff ? 6 : 5) : 4;
      if (!groups.has(digits)) groups.set(digits, []);
      groups.get(digits)!.push(data);
    }
    for (const list of groups.values()) {
      if (list.length < 2) continue;
      const on: number[] = [];
      const off: number[] = [];
      for (let p = 0; p < CELL * CELL; p++) {
        const i = p * 4 + 3;
        if (list.every((d) => d[i] >= 128)) on.push(i);
        else if (list.every((d) => d[i] === 0)) off.push(i);
      }
      // Only a real frame: enough pixels, and the probes must differ inside it.
      const distinct = new Set(list.map(fnv)).size > 1;
      if (distinct && on.length >= 12) this.frames.push({ on, off });
    }
  }

  private looksLikeFrame(data: Uint8ClampedArray): boolean {
    return this.frames.some((f) => f.on.every((i) => data[i] >= 96) && f.off.every((i) => data[i] <= 24));
  }

  /** Draw characters until the time budget runs out; returns the chunks finished. */
  step(budget: number): ScanMessage[] {
    const out: ScanMessage[] = [];
    const until = performance.now() + budget;
    const { cps, marks } = this.input;
    const total = cps.length;
    while (this.next < total && performance.now() < until) {
      const end = Math.min(total, this.next + 64);
      for (; this.next < end; this.next++) {
        const s = this.next;
        const cp = cps[s];
        const text = marks[s] ? '◌' + String.fromCodePoint(cp) : String.fromCodePoint(cp);
        const data = this.draw(text);
        const h = fnv(data);
        this.hashes[s] = h;
        const n = (this.counts.get(h) ?? 0) + 1;
        this.counts.set(h, n);
        // Copy coverage into the chunk's atlas rows.
        const k = s % CHUNK;
        const gx = (k % PER_ROW) * CELL;
        const gy = Math.floor(k / PER_ROW) * CELL;
        let sum = 0;
        for (let y = 0; y < CELL; y++) {
          const row = (gy + y) * SHEET + gx;
          for (let x = 0; x < CELL; x++) {
            const a = data[(y * CELL + x) * 4 + 3];
            this.alpha[row + x] = a;
            sum += a;
          }
        }
        this.ink[k] = Math.round(sum / (CELL * CELL));
        this.flags[s] =
          sum === 0 || this.probeHashes.has(h) || n >= SAME_LIMIT || this.looksLikeFrame(data) ? 1 : 0;
        if (k === CHUNK - 1 || s === total - 1) out.push(this.flush(s - k, k + 1));
      }
    }
    if (this.next >= total && !this.done) {
      this.done = true;
      for (let s = 0; s < total; s++) if ((this.counts.get(this.hashes[s]) ?? 0) >= SAME_LIMIT) this.flags[s] = 1;
      out.push({ type: 'done', tofu: this.flags.slice(), ms: performance.now() - this.started });
    }
    return out;
  }

  private flush(start: number, count: number): ScanChunk {
    const levels: Uint8Array<ArrayBuffer>[] = [this.alpha.slice()];
    for (let l = 1; l <= 4; l++) levels.push(halve(levels[l - 1], SHEET >> (l - 1)));
    const chunk: ScanChunk = {
      type: 'chunk',
      start,
      count,
      levels,
      ink: this.ink.slice(0, count),
      tofu: this.flags.slice(start, start + count),
    };
    this.alpha.fill(0);
    return chunk;
  }
}

/** Halve a band of coverage bytes, for the atlas's smaller mip levels. */
export function halve(src: Uint8Array, w: number): Uint8Array<ArrayBuffer> {
  const h = src.length / w;
  const w2 = w >> 1;
  const h2 = h >> 1;
  const out = new Uint8Array(w2 * h2);
  for (let y = 0; y < h2; y++)
    for (let x = 0; x < w2; x++) {
      const i = y * 2 * w + x * 2;
      out[y * w2 + x] = (src[i] + src[i + 1] + src[i + w] + src[i + w + 1] + 2) >> 2;
    }
  return out;
}
