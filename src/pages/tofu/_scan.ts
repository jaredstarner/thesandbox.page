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
//   font draw one picture for every missing character in a block (the page
//   counts these once every worker has reported, from the hashes sent back);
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
export const SAME_LIMIT = 24;

export interface ScanInput {
  /** Visible code points, in order: a code point's index here is its atlas slot. */
  cps: Int32Array;
  /** 1 where the code point is a combining mark. */
  marks: Uint8Array;
  /** Unassigned code points, to learn what this browser draws for no character. */
  probes: Int32Array;
  /** The chunks this scanner draws, by index: the census is split between several workers. */
  chunks: Int32Array;
}

export interface ScanChunk {
  type: 'chunk';
  start: number;
  count: number;
  /** The chunk's atlas rows, SHEET wide and 8 x CELL tall, one byte of coverage per pixel; then each mip level. */
  levels: Uint8Array[];
  /** Average coverage per glyph, 0 to 255. */
  ink: Uint8Array;
  /** 1 where the glyph matched a probe or a probe's frame, or drew nothing. */
  tofu: Uint8Array;
  /** Each bitmap's hash, so the page can find pictures shared by many characters. */
  hashes: Uint32Array;
}

export interface ScanDone {
  type: 'done';
  ms: number;
}

export type ScanMessage = ScanChunk | ScanDone;

type Ctx = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

interface Frame {
  on: number[];
  off: number[];
  /** The most ink any probe in the run used. */
  ink: number;
}

// Hash colour as well as coverage: square emoji tiles share a silhouette.
const fnv = (data: Uint8ClampedArray): number => {
  let h = 0x811c9dc5;
  for (let i = 0; i < data.length; i++) {
    h ^= data[i];
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
};

export class Scanner {
  private ctx: Ctx;
  private input: ScanInput;
  private probeHashes = new Set<number>();
  private frames: Frame[] = [];
  /** Position in the chunk list, and the next slot inside that chunk. */
  private chunk = 0;
  private next = -1;
  private started = 0;
  private alpha = new Uint8Array(SHEET * CELL * 8);
  private ink = new Uint8Array(CHUNK);
  private hashes = new Uint32Array(CHUNK);
  private flags = new Uint8Array(CHUNK);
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
    // Probes come in runs of neighbours from one block. Most browsers draw one
    // empty box for all of a run (though which box can change from block to
    // block, with the font the browser falls back to there). A browser that
    // prints hex digits draws every probe in a run differently, inside one frame.
    const groups = new Map<number, Uint8ClampedArray[]>();
    for (const cp of this.input.probes) {
      const data = this.draw(String.fromCodePoint(cp));
      this.probeHashes.add(fnv(data));
      const key = cp >> 12;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(data);
    }
    for (const list of groups.values()) {
      if (list.length < 3 || new Set(list.map(fnv)).size !== list.length) continue;
      const on: number[] = [];
      const off: number[] = [];
      let ink = 0;
      for (const d of list) {
        let sum = 0;
        for (let i = 3; i < d.length; i += 4) sum += d[i];
        ink = Math.max(ink, sum);
      }
      for (let p = 0; p < CELL * CELL; p++) {
        const i = p * 4 + 3;
        if (list.every((d) => d[i] >= 128)) on.push(i);
        else if (list.every((d) => d[i] === 0)) off.push(i);
      }
      if (on.length >= 20) this.frames.push({ on, off, ink });
    }
  }

  /** The hex-box frame, with about as much ink as a hex box: a filled square doesn't count. */
  private looksLikeFrame(data: Uint8ClampedArray, sum: number): boolean {
    return this.frames.some(
      (f) => sum <= f.ink * 1.4 && f.on.every((i) => data[i] >= 96) && f.off.every((i) => data[i] <= 24),
    );
  }

  /** Draw characters until the time budget runs out; returns the chunks finished. */
  step(budget: number): ScanMessage[] {
    const out: ScanMessage[] = [];
    const until = performance.now() + budget;
    const { cps, marks, chunks } = this.input;
    const total = cps.length;
    while (this.chunk < chunks.length && performance.now() < until) {
      const first = chunks[this.chunk] * CHUNK;
      const last = Math.min(total, first + CHUNK) - 1;
      if (this.next < first) this.next = first;
      const end = Math.min(last + 1, this.next + 64);
      for (; this.next < end; this.next++) {
        const s = this.next;
        const cp = cps[s];
        const text = marks[s] ? '\u25CC' + String.fromCodePoint(cp) : String.fromCodePoint(cp);
        const data = this.draw(text);
        const h = fnv(data);
        // Copy coverage into the chunk's atlas rows.
        const k = s - first;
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
        this.hashes[k] = h;
        this.ink[k] = Math.round(sum / (CELL * CELL));
        this.flags[k] = sum === 0 || this.probeHashes.has(h) || this.looksLikeFrame(data, sum) ? 1 : 0;
      }
      if (this.next > last) {
        out.push(this.flush(first, last - first + 1));
        this.chunk++;
      }
    }
    if (this.chunk >= chunks.length && !this.done) {
      this.done = true;
      out.push({ type: 'done', ms: performance.now() - this.started });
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
      tofu: this.flags.slice(0, count),
      hashes: this.hashes.slice(0, count),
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
