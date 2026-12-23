// What's left on the page, read as a poem, and the link that carries it: the
// paper's date, which words were kept, and the words themselves, so a poem
// survives even if Wikipedia's text has changed by the time it is opened.

import type { SetPaper } from './_set';

export interface Poem {
  /** Phrases: runs of kept words with nothing blacked out between them. */
  lines: { words: string[]; gap: boolean }[];
  kept: number[];
}

export function poemOf(paper: SetPaper, inked: Set<number>): Poem {
  const lines: Poem['lines'] = [];
  const kept: number[] = [];
  let prev = -2;
  let prevBlock = -1;
  for (const w of paper.words) {
    if (inked.has(w.i)) continue;
    kept.push(w.i);
    if (w.i === prev + 1 && w.block === prevBlock && lines.length) lines[lines.length - 1].words.push(w.text);
    else lines.push({ words: [w.text], gap: lines.length > 0 && w.block !== prevBlock });
    prev = w.i;
    prevBlock = w.block;
  }
  return { lines, kept };
}

// The link's payload: version, word count, page fingerprint, kept indices as
// gaps, then the kept words, all deflated and written in URL-safe base64.

function varint(out: number[], n: number) {
  let v = n >>> 0;
  while (v >= 0x80) {
    out.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  out.push(v);
}

function readVarint(b: Uint8Array, at: { i: number }) {
  let v = 0;
  let shift = 0;
  for (;;) {
    if (at.i >= b.length) throw new Error('short');
    const x = b[at.i++];
    v |= (x & 0x7f) << shift;
    if (x < 0x80) break;
    shift += 7;
    if (shift > 28) throw new Error('long');
  }
  return v >>> 0;
}

const b64 = (bytes: Uint8Array) => {
  let s = '';
  for (const x of bytes) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const unb64 = (s: string): Uint8Array<ArrayBuffer> => {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(bin.length);
  for (let k = 0; k < bin.length; k++) out[k] = bin.charCodeAt(k);
  return out;
};

async function pipe(
  bytes: Uint8Array<ArrayBuffer>,
  stream: CompressionStream | DecompressionStream,
): Promise<Uint8Array<ArrayBuffer>> {
  const buf = await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer();
  return new Uint8Array(buf);
}

export interface Shared {
  total: number;
  checksum: number;
  kept: number[];
  words: string[];
}

export async function encodePoem(paper: SetPaper, kept: number[]): Promise<string> {
  const out: number[] = [1];
  varint(out, paper.words.length);
  out.push(paper.checksum & 255, (paper.checksum >>> 8) & 255, (paper.checksum >>> 16) & 255, paper.checksum >>> 24);
  varint(out, kept.length);
  let last = -1;
  for (const k of kept) {
    varint(out, k - last - 1);
    last = k;
  }
  const text = new TextEncoder().encode(kept.map((k) => paper.words[k].text).join('\u0001'));
  const raw = new Uint8Array(out.length + text.length);
  raw.set(out);
  raw.set(text, out.length);
  if (typeof CompressionStream === 'function') {
    try {
      const z = await pipe(raw, new CompressionStream('deflate-raw'));
      return `z${b64(z)}`;
    } catch {
      /* fall through to plain */
    }
  }
  return `r${b64(raw)}`;
}

export async function decodePoem(code: string): Promise<Shared> {
  const kind = code[0];
  let raw = unb64(code.slice(1));
  if (kind === 'z') raw = await pipe(raw, new DecompressionStream('deflate-raw'));
  else if (kind !== 'r') throw new Error('unknown');
  const at = { i: 0 };
  if (raw[at.i++] !== 1) throw new Error('version');
  const total = readVarint(raw, at);
  const checksum = (raw[at.i] | (raw[at.i + 1] << 8) | (raw[at.i + 2] << 16) | (raw[at.i + 3] << 24)) >>> 0;
  at.i += 4;
  const n = readVarint(raw, at);
  if (n > 5000) throw new Error('too many');
  const kept: number[] = [];
  let last = -1;
  for (let k = 0; k < n; k++) {
    last += readVarint(raw, at) + 1;
    kept.push(last);
  }
  const words = n ? new TextDecoder().decode(raw.subarray(at.i)).split('\u0001') : [];
  if (words.length !== n) throw new Error('words');
  return { total, checksum, kept, words };
}

/** Find a shared poem's words on this page: the same page outright, or the same words in order. */
export function placePoem(paper: SetPaper, shared: Shared): number[] | null {
  if (shared.total === paper.words.length && shared.checksum === paper.checksum) {
    return shared.kept.every((k) => k < paper.words.length) ? shared.kept : null;
  }
  const out: number[] = [];
  let from = 0;
  for (const word of shared.words) {
    let found = -1;
    for (let k = from; k < paper.words.length; k++) {
      if (paper.words[k].text === word) {
        found = k;
        break;
      }
    }
    if (found < 0) return null;
    out.push(found);
    from = found + 1;
  }
  return out;
}
