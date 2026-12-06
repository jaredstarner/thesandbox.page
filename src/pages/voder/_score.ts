// Compiles a phrase into a score: when each key goes down and how far, when the
// wrist bar is pressed, when each stop key strikes, and where the pedal sits.
// Times are score seconds; playback divides them by the tempo.

import { BANDS, type StopKind } from './_bands';
import { PHRASES, SOUNDS, type Kind, type Phrase, type Src } from './_phonemes';

export interface Segment {
  id: string;
  say: string;
  word: number;
  start: number;
  end: number;
  kind: Kind;
  src: Src;
}

export interface StopHit {
  kind: StopKind;
  at: number;
  voiced: boolean;
}

/** A piecewise-linear curve: [time, value] points in time order. */
export type Curve = [number, number][];

export interface Score {
  phrase: Phrase;
  duration: number;
  segments: Segment[];
  words: { text: string; start: number; end: number }[];
  stops: StopHit[];
  bands: Curve[];
  bar: Curve;
  pitch: Curve;
}

/** A key counts as down above this pressure. */
export const DOWN = 0.3;

interface Token {
  id: string;
  ms: number;
  stressed: boolean;
  word: number;
}

const parse = (phrase: Phrase): Token[] => {
  const out: Token[] = [];
  phrase.words.forEach(([, sounds], word) => {
    for (const raw of sounds.trim().split(/\s+/)) {
      const m = /^([A-Z]+)(\d+)(\*?)$/.exec(raw);
      if (!m || !SOUNDS[m[1]]) throw new Error(`voder: bad token ${raw} in ${phrase.id}`);
      out.push({ id: m[1], ms: Number(m[2]), stressed: m[3] === '*', word });
    }
  });
  return out;
};

const scale = (levels: number[], k: number): number[] => levels.map((x) => Math.min(1, x * k));

const VOICED_KINDS: Kind[] = ['vowel', 'approx', 'nasal'];

export function compile(phrase: Phrase, accents: number[] = phrase.accents): Score {
  const tokens = parse(phrase);
  // Voiceless stops before a vowel or glide release into breath: borrow 45 ms from what follows.
  const expanded: (Token & { asp?: boolean })[] = [];
  tokens.forEach((tok, i) => {
    expanded.push(tok);
    const s = SOUNDS[tok.id];
    const next = tokens[i + 1];
    if (s.kind === 'stop' && !s.voiced && next && VOICED_KINDS.includes(SOUNDS[next.id].kind)) {
      const borrow = Math.min(45, next.ms * 0.35);
      next.ms -= borrow;
      expanded.push({ id: 'HH', ms: borrow, stressed: false, word: tok.word, asp: true });
    }
  });

  const segments: Segment[] = [];
  const targets: { levels: number[]; to?: number[]; trans: number }[] = [];
  const stops: StopHit[] = [];
  let t = 0;
  expanded.forEach((tok, i) => {
    const s = SOUNDS[tok.id];
    const dur = tok.ms / 1000;
    const accent = tok.stressed ? (accents[tok.word] ?? 0) : 0;
    let gain = s.gain * (s.kind === 'vowel' ? 0.9 + 0.18 * accent : 1);
    let levels = s.levels;
    if (s.kind === 'aspirate') {
      // Breath takes the shape of whatever voiced sound comes next.
      const next = expanded.slice(i + 1).find((x) => VOICED_KINDS.includes(SOUNDS[x.id].kind));
      levels = next ? SOUNDS[next.id].levels : SOUNDS.AX.levels;
      gain = tok.asp ? 0.42 : s.gain;
    }
    const to = s.glide ? scale(SOUNDS[s.glide].levels, gain) : undefined;
    segments.push({
      id: tok.id,
      say: tok.asp ? '' : s.say,
      word: tok.word,
      start: t,
      end: t + dur,
      kind: s.kind,
      src: s.src,
    });
    targets.push({ levels: scale(levels, gain), to, trans: Math.min(s.trans / 1000, dur * 0.6) });
    if (s.kind === 'stop' && s.stop) stops.push({ kind: s.stop, at: t + dur, voiced: !!s.voiced });
    t += dur;
  });
  const duration = t;

  // Band curves: ramp from the last sound's end state into each target, glide where asked.
  const bands: Curve[] = Array.from({ length: BANDS }, () => [[0, 0]] as Curve);
  let prev = new Array<number>(BANDS).fill(0);
  segments.forEach((seg, i) => {
    const { levels, to, trans } = targets[i];
    const d = seg.end - seg.start;
    for (let b = 0; b < BANDS; b++) {
      const c = bands[b];
      c.push([seg.start, prev[b]], [seg.start + trans, levels[b]]);
      if (to) c.push([seg.start + d * 0.3, levels[b]], [seg.start + d * 0.85, to[b]]);
    }
    prev = to ?? levels;
  });
  for (let b = 0; b < BANDS; b++) bands[b].push([duration, prev[b]], [duration + 0.06, 0]);

  // Wrist bar: pressed for every hissed segment, with an 8 ms change-over.
  const bar: Curve = [[0, 0]];
  let lastSrc: Src = 'buzz';
  for (const seg of segments) {
    if (seg.src !== lastSrc && seg.kind !== 'pause') {
      const v0 = lastSrc === 'hiss' ? 1 : 0;
      bar.push([Math.max(0, seg.start - 0.004), v0], [seg.start + 0.004, 1 - v0]);
      lastSrc = seg.src;
    }
  }
  if (lastSrc === 'hiss') bar.push([duration, 1], [duration + 0.01, 0]);

  // Pitch: a gentle fall across the phrase, a rise on each accented vowel, and a fall or rise to finish.
  const base = (x: number) => 128 * Math.pow(98 / 128, x / Math.max(duration, 0.001));
  const pitch: Curve = [[0, base(0)]];
  segments.forEach((seg, i) => {
    const tok = expanded[i];
    if (!VOICED_KINDS.includes(seg.kind)) return;
    const accent = accents[seg.word] ?? 0;
    const mid = seg.start + (seg.end - seg.start) * 0.4;
    const lift = tok.stressed ? 0.06 + 0.34 * accent : 0.02;
    pitch.push([mid, base(mid) * (1 + lift)]);
  });
  const lastVoiced = [...segments].reverse().find((s) => VOICED_KINDS.includes(s.kind));
  const end = lastVoiced ? lastVoiced.end : duration;
  pitch.push([end, base(end) * (phrase.final === 'rise' ? 1.38 : 0.84)]);
  pitch.sort((a, b) => a[0] - b[0]);

  const words = phrase.words.map(([text], w) => {
    const segs = segments.filter((s) => s.word === w && s.kind !== 'pause');
    return { text, start: segs[0]?.start ?? 0, end: segs[segs.length - 1]?.end ?? 0 };
  });

  return { phrase, duration, segments, words, stops, bands, bar, pitch };
}

/** The value of a curve at time t. */
export function sample(c: Curve, t: number): number {
  if (t <= c[0][0]) return c[0][1];
  const last = c[c.length - 1];
  if (t >= last[0]) return last[1];
  let lo = 0;
  let hi = c.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (c[mid][0] <= t) lo = mid;
    else hi = mid;
  }
  const [t0, v0] = c[lo];
  const [t1, v1] = c[hi];
  return t1 > t0 ? v0 + ((v1 - v0) * (t - t0)) / (t1 - t0) : v1;
}

export const phraseById = (id: string): Phrase => PHRASES.find((p) => p.id === id) ?? PHRASES[0];
