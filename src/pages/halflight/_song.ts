// The score: one song in F minor at 120 BPM, and the six parts the picture
// cuts to. Everything the synthesizer plays and everything the picture syncs to
// comes from here, so sound and image can't drift apart.

export const BPM = 120;
export const BEAT = 60 / BPM;
export const BAR = BEAT * 4;
export const STEP = BEAT / 4;
/** Sixty-four bars plus four seconds for the last chord and the reverb to die away. */
export const SONG_BARS = 64;
export const SONG_LENGTH = SONG_BARS * BAR + 4;

export type Program = 'orb' | 'colonnade' | 'engine' | 'monolith';

export interface Part {
  numeral: string;
  name: string;
  start: number;
  end: number;
  program: Program;
  /** A variant within the program (the orb's dawn and dusk, the monolith whole and broken). */
  mode: number;
}

const bars = (b: number) => b * BAR;

export const PARTS: Part[] = [
  { numeral: 'i', name: 'ignition', start: bars(0), end: bars(8), program: 'orb', mode: 0 },
  { numeral: 'ii', name: 'colonnade', start: bars(8), end: bars(16), program: 'colonnade', mode: 0 },
  { numeral: 'iii', name: 'engine', start: bars(16), end: bars(32), program: 'engine', mode: 0 },
  { numeral: 'iv', name: 'dawn', start: bars(32), end: bars(40), program: 'monolith', mode: 0 },
  { numeral: 'v', name: 'monolith', start: bars(40), end: bars(56), program: 'monolith', mode: 1 },
  { numeral: 'vi', name: 'afterglow', start: bars(56), end: SONG_LENGTH, program: 'orb', mode: 1 },
];

export function partAt(t: number): number {
  for (let i = PARTS.length - 1; i >= 0; i--) if (t >= PARTS[i].start) return i;
  return 0;
}

// ---------------------------------------------------------------------------
// Harmony

interface Chord {
  pad: number[];
  bass: number;
}

const CHORDS: Record<string, Chord> = {
  Fm: { pad: [53, 56, 60, 63, 67], bass: 41 },
  Db: { pad: [49, 53, 56, 60, 65], bass: 37 },
  Ab: { pad: [51, 56, 60, 63, 67], bass: 44 },
  Eb: { pad: [51, 55, 58, 63, 65], bass: 39 },
  Csus: { pad: [48, 53, 55, 60, 65], bass: 36 },
  C: { pad: [48, 52, 55, 60, 64], bass: 36 },
};

/** One chord name per bar. */
const CYCLE = ['Fm', 'Fm', 'Db', 'Db', 'Ab', 'Ab', 'Eb', 'Eb'];
const BREAK = ['Db', 'Db', 'Eb', 'Eb', 'Fm', 'Fm', 'Csus', 'C'];
const OUTRO = ['Fm', 'Fm', 'Db', 'Db', 'Fm', 'Fm', 'Fm', 'Fm'];

export const CHORD_BY_BAR: string[] = [
  ...CYCLE, // i
  ...CYCLE, // ii
  ...CYCLE,
  ...CYCLE, // iii
  ...BREAK, // iv
  ...CYCLE,
  ...CYCLE, // v
  ...OUTRO, // vi
];

// ---------------------------------------------------------------------------
// Events

export interface Note {
  t: number;
  dur: number;
  midi: number;
  vel: number;
}

export interface PadChord {
  t: number;
  dur: number;
  notes: number[];
  /** Low-pass cutoff in hertz at the start and end of the chord. */
  cut0: number;
  cut1: number;
  vel: number;
}

export interface Hit {
  t: number;
  vel: number;
}

export interface Hat extends Hit {
  open: boolean;
}

export interface Arrangement {
  pads: PadChord[];
  arp: Note[];
  bass: Note[];
  bell: Note[];
  lead: Note[];
  kicks: Hit[];
  claps: Hit[];
  hats: Hat[];
  crashes: Hit[];
  booms: Hit[];
  riser: { t: number; dur: number };
  drone: { t: number; dur: number };
}

const at = (bar: number, step = 0) => bar * BAR + step * STEP;
const inRange = (bar: number, a: number, b: number) => bar >= a && bar < b;

/** Pad brightness through the song: dark at the start, open for the climax, closing at the end. */
function padCut(bar: number): number {
  if (bar < 8) return 380 + (bar / 8) * 1500;
  if (bar < 16) return 1900;
  if (bar < 32) return 2300;
  if (bar < 40) return 1500;
  if (bar < 56) return 3200;
  return Math.max(420, 2600 - (bar - 56) * 300);
}

function padVel(bar: number): number {
  if (bar < 4) return 0.55 + bar * 0.1;
  if (bar < 40 && bar >= 32) return 1.05;
  if (bar >= 60) return 0.9;
  return 0.9;
}

// The lead line for the climax, sixteenths from bar 40. Sixteen bars, two passes.
const LEAD_A: [number, number, number][] = [
  [0, 6, 77],
  [6, 2, 75],
  [8, 8, 72],
  [16, 4, 68],
  [20, 4, 72],
  [24, 8, 75],
  [32, 12, 77],
  [44, 4, 75],
  [48, 8, 72],
  [56, 8, 68],
  [64, 6, 72],
  [70, 2, 75],
  [72, 8, 79],
  [80, 4, 77],
  [84, 4, 75],
  [88, 8, 72],
  [96, 8, 70],
  [104, 4, 75],
  [108, 4, 79],
  [112, 16, 77],
];
const LEAD_B_END: [number, number, number][] = [
  [96, 8, 79],
  [104, 4, 80],
  [108, 4, 79],
  [112, 16, 77],
];

// The bell over the breakdown, sixteenths from bar 32. It ends on the leading
// tone so the climax lands on its tonic.
const BELL: [number, number, number][] = [
  [0, 8, 68],
  [8, 8, 72],
  [16, 16, 77],
  [32, 8, 67],
  [40, 8, 70],
  [48, 16, 75],
  [64, 8, 68],
  [72, 8, 72],
  [80, 8, 77],
  [88, 8, 75],
  [96, 16, 77],
  [112, 16, 76],
];

let cached: Arrangement | null = null;

export function arrangement(): Arrangement {
  if (cached) return cached;
  const a: Arrangement = {
    pads: [],
    arp: [],
    bass: [],
    bell: [],
    lead: [],
    kicks: [],
    claps: [],
    hats: [],
    crashes: [],
    booms: [],
    riser: { t: at(36), dur: 4 * BAR },
    drone: { t: 0, dur: at(9) },
  };

  // Pads: one event per run of the same chord.
  for (let bar = 0; bar < SONG_BARS; ) {
    const name = CHORD_BY_BAR[bar];
    let len = 1;
    while (bar + len < SONG_BARS && CHORD_BY_BAR[bar + len] === name && !(bar + len === 60)) len++;
    const last = bar + len >= SONG_BARS;
    a.pads.push({
      t: at(bar),
      dur: len * BAR + (last ? 3 : 0),
      notes: CHORDS[name].pad,
      cut0: padCut(bar),
      cut1: padCut(bar + len),
      vel: padVel(bar),
    });
    bar += len;
  }

  for (let bar = 0; bar < SONG_BARS; bar++) {
    const chord = CHORDS[CHORD_BY_BAR[bar]];

    // Arpeggio: up and down the pad's chord an octave higher, in sixteenths.
    const arpOn = inRange(bar, 4, 32) || inRange(bar, 40, 60);
    if (arpOn) {
      const tones = chord.pad.map((n) => n + 12);
      const order = [0, 1, 2, 3, 4, 3, 2, 1];
      let vel = 0.8;
      if (bar < 8) vel = 0.35 + ((bar - 4) / 4) * 0.35;
      if (bar >= 56) vel = 0.8 - ((bar - 56) / 4) * 0.55;
      for (let s = 0; s < 16; s++) {
        const accent = s % 4 === 0 ? 1 : s % 2 === 0 ? 0.8 : 0.62;
        a.arp.push({ t: at(bar, s), dur: STEP * 0.9, midi: tones[order[s % 8]], vel: vel * accent });
      }
    }

    // Bass: offbeat eighths, rolling sixteenths once the engine is running.
    const bassOn = inRange(bar, 12, 32) || inRange(bar, 40, 58);
    if (bassOn) {
      const rolling = inRange(bar, 24, 32) || inRange(bar, 40, 56);
      const steps = rolling ? [2, 3, 6, 7, 10, 11, 14, 15] : [2, 6, 10, 14];
      for (const s of steps) {
        const up = s === 14 && bar % 2 === 1;
        a.bass.push({
          t: at(bar, s),
          dur: STEP * (rolling ? 0.85 : 1.6),
          midi: chord.bass + (up ? 12 : 0),
          vel: s % 4 === 2 ? 1 : 0.72,
        });
      }
    }

    // Kick, four to the floor.
    const kickOn = inRange(bar, 8, 32) || inRange(bar, 40, 60);
    if (kickOn) {
      const vel = bar < 16 ? 0.72 : bar >= 56 ? 0.8 : 1;
      for (const s of [0, 4, 8, 12]) a.kicks.push({ t: at(bar, s), vel });
    }

    // Clap on two and four.
    const clapOn = inRange(bar, 16, 32) || inRange(bar, 40, 56);
    if (clapOn) for (const s of [4, 12]) a.claps.push({ t: at(bar, s), vel: 1 });

    // Hats: quiet closed sixteenths from bar 12, open offbeats once the clap arrives.
    const hatsOn = inRange(bar, 12, 32) || inRange(bar, 40, 56);
    if (hatsOn) {
      const full = bar >= 16;
      for (let s = 0; s < 16; s++) {
        const off = s % 4 === 2;
        if (!full && !off && s % 2 === 1) continue;
        a.hats.push({ t: at(bar, s), vel: off ? (full ? 0.9 : 0.5) : 0.32, open: off && full });
      }
    }
  }

  // A fill at the end of the engine, and a snare roll into the climax.
  for (let s = 8; s < 16; s++) a.claps.push({ t: at(31, s), vel: 0.45 + (s - 8) * 0.06 });
  for (let s = 0; s < 16; s++) a.claps.push({ t: at(39, s), vel: 0.18 + (s / 15) * 0.7 });
  for (let s = 0; s < 8; s += 2) a.claps.push({ t: at(38, 8 + s), vel: 0.16 });

  a.crashes.push({ t: at(16), vel: 0.8 }, { t: at(40), vel: 1 }, { t: at(48), vel: 0.75 });
  a.booms.push({ t: at(40), vel: 1 }, { t: at(16), vel: 0.5 });

  for (const [s, d, m] of BELL) a.bell.push({ t: at(32) + s * STEP, dur: d * STEP, midi: m, vel: 0.9 });
  a.bell.push({ t: at(60), dur: 4 * BAR, midi: 77, vel: 0.55 }, { t: at(62), dur: 2 * BAR, midi: 72, vel: 0.4 });

  const second = [...LEAD_A.filter(([s]) => s < 96), ...LEAD_B_END];
  for (const [s, d, m] of LEAD_A) a.lead.push({ t: at(40) + s * STEP, dur: d * STEP, midi: m, vel: 1 });
  for (const [s, d, m] of second) a.lead.push({ t: at(48) + s * STEP, dur: d * STEP, midi: m, vel: 1 });

  a.kicks.sort((x, y) => x.t - y.t);
  a.claps.sort((x, y) => x.t - y.t);
  a.hats.sort((x, y) => x.t - y.t);
  cached = a;
  return a;
}

// ---------------------------------------------------------------------------
// Sync: envelopes the picture reads from the same events the synthesizer plays.

function lastBefore(list: Hit[], t: number): number {
  let lo = 0;
  let hi = list.length - 1;
  let best = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid].t <= t) {
      best = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return best;
}

export interface Sync {
  kick: number;
  clap: number;
  hat: number;
  /** Claps since the start of the current part, plus an eased fraction toward the next. */
  claps: number;
}

export function sync(t: number, partStart: number): Sync {
  const a = arrangement();
  const env = (list: Hit[], rate: number) => {
    const i = lastBefore(list, t);
    if (i < 0) return 0;
    return list[i].vel * Math.exp(-(t - list[i].t) * rate);
  };
  const i = lastBefore(a.claps, t);
  const j = lastBefore(a.claps, partStart - 1e-4);
  let claps = 0;
  if (i >= 0) {
    const n = i - j;
    const since = t - a.claps[i].t;
    const ease = 1 - Math.pow(1 - Math.min(1, since / 0.32), 3);
    claps = Math.max(0, n - 1 + ease);
  }
  return { kick: env(a.kicks, 7), clap: env(a.claps, 9), hat: env(a.hats, 22), claps };
}
