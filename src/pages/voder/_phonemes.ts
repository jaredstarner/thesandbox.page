// Every sound the operator knows, as key pressures on the ten bands, and the
// phrases on the programme. Bands: 1 0-225, 2 225-450, 3 450-700, 4 700-1000,
// 5 1000-1400, 6 1400-2000, 7 2000-2700, 8 2700-3800, 9 3800-5400, 10 5400-7500 Hz.
// Vowel levels follow the first three formants of an adult voice (Peterson and
// Barney's averages), so each vowel is the two or three bands its formants
// fall in, with band 1 carrying the fundamental.

import type { StopKind } from './_bands';

export type Src = 'buzz' | 'hiss';
export type Kind = 'vowel' | 'approx' | 'nasal' | 'fric' | 'stop' | 'aspirate' | 'pause';

export interface Sound {
  /** Plain spelling shown under the roll. */
  say: string;
  /** Pressure on each of the ten keys, 0..1. */
  levels: number[];
  src: Src;
  /** Overall loudness of the sound. */
  gain: number;
  kind: Kind;
  stop?: StopKind;
  voiced?: boolean;
  /** For diphthongs: the sound it glides into. */
  glide?: string;
  /** Milliseconds to move into this sound from the last. */
  trans: number;
}

const v = (say: string, levels: number[], extra: Partial<Sound> = {}): Sound => ({
  say,
  levels,
  src: 'buzz',
  gain: 1,
  kind: 'vowel',
  trans: 45,
  ...extra,
});

const SILENT = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
const VOICE_BAR = [0.42, 0.08, 0, 0, 0, 0, 0, 0, 0, 0];

export const SOUNDS: Record<string, Sound> = {
  // Vowels: F1, F2, F3 in Hz noted beside each.
  IY: v('ee', [0.5, 0.95, 0.12, 0, 0, 0.12, 0.8, 0.62, 0.14, 0]), // 270, 2290, 3010
  IH: v('i', [0.46, 0.8, 0.4, 0, 0, 0.6, 0.62, 0.3, 0.08, 0]), // 390, 1990, 2550
  EH: v('e', [0.42, 0.3, 0.88, 0.14, 0, 0.72, 0.46, 0.22, 0.05, 0]), // 530, 1840, 2480
  AE: v('a', [0.38, 0.12, 0.72, 0.66, 0.1, 0.7, 0.42, 0.2, 0.05, 0]), // 660, 1720, 2410
  AA: v('ah', [0.38, 0.1, 0.32, 0.92, 0.78, 0.14, 0.26, 0.14, 0.04, 0]), // 730, 1090, 2440
  AO: v('aw', [0.42, 0.14, 0.86, 0.82, 0.16, 0.04, 0.2, 0.1, 0, 0]), // 570, 840, 2410
  UH: v('oo', [0.46, 0.62, 0.56, 0.46, 0.48, 0.05, 0.12, 0.05, 0, 0]), // 440, 1020, 2240
  UW: v('oo', [0.56, 0.92, 0.2, 0.56, 0.06, 0, 0.08, 0.03, 0, 0]), // 300, 870, 2240
  AH: v('u', [0.4, 0.14, 0.76, 0.52, 0.72, 0.1, 0.2, 0.1, 0.03, 0]), // 640, 1190, 2390
  ER: v('er', [0.46, 0.36, 0.72, 0.1, 0.66, 0.62, 0.05, 0.05, 0, 0]), // 490, 1350, 1690
  AX: v('uh', [0.42, 0.3, 0.66, 0.26, 0.42, 0.46, 0.2, 0.1, 0.03, 0], { gain: 0.8 }), // 500, 1500, 2500
  OW: v('oh', [0.46, 0.4, 0.78, 0.66, 0.1, 0, 0.1, 0.05, 0, 0], { glide: 'UW' }),
  EY: v('ay', [0.44, 0.5, 0.7, 0.05, 0, 0.5, 0.62, 0.3, 0.08, 0], { glide: 'IY' }),
  AY: v('eye', [0.38, 0.1, 0.32, 0.92, 0.78, 0.14, 0.26, 0.14, 0.04, 0], { glide: 'IH' }),
  AW: v('ow', [0.38, 0.1, 0.4, 0.92, 0.7, 0.12, 0.24, 0.12, 0.04, 0], { glide: 'UH' }),
  OY: v('oy', [0.42, 0.14, 0.86, 0.82, 0.16, 0.04, 0.2, 0.1, 0, 0], { glide: 'IY' }),

  // Glides and liquids: vowel-like, quieter, quicker.
  W: v('w', [0.56, 0.86, 0.42, 0.16, 0, 0, 0, 0, 0, 0], { kind: 'approx', gain: 0.72, trans: 35 }),
  Y: v('y', [0.5, 0.86, 0, 0, 0, 0.22, 0.74, 0.52, 0.1, 0], { kind: 'approx', gain: 0.72, trans: 35 }),
  L: v('l', [0.52, 0.76, 0.22, 0.46, 0.3, 0, 0.05, 0.36, 0, 0], { kind: 'approx', gain: 0.72, trans: 35 }),
  R: v('r', [0.5, 0.7, 0.36, 0.2, 0.62, 0.48, 0, 0, 0, 0], { kind: 'approx', gain: 0.75, trans: 40 }),

  // Nasals: a hum through the lowest bands.
  M: v('m', [0.95, 0.55, 0.05, 0, 0, 0, 0, 0, 0, 0], { kind: 'nasal', gain: 0.66, trans: 22 }),
  N: v('n', [0.95, 0.46, 0.05, 0, 0, 0.1, 0.05, 0, 0, 0], { kind: 'nasal', gain: 0.64, trans: 22 }),
  NG: v('ng', [0.95, 0.5, 0.06, 0.06, 0, 0, 0, 0, 0, 0], { kind: 'nasal', gain: 0.62, trans: 22 }),

  // Fricatives: hiss placed high for s, lower for sh, thin and wide for f.
  S: v('s', [0, 0, 0, 0, 0, 0, 0.05, 0.22, 0.86, 0.92], { kind: 'fric', src: 'hiss', gain: 0.78, trans: 14 }),
  SH: v('sh', [0, 0, 0, 0, 0, 0.32, 0.9, 0.86, 0.42, 0.14], { kind: 'fric', src: 'hiss', gain: 0.85, trans: 14 }),
  F: v('f', [0, 0, 0, 0, 0.1, 0.16, 0.22, 0.32, 0.38, 0.36], { kind: 'fric', src: 'hiss', gain: 0.42, trans: 12 }),
  TH: v('th', [0, 0, 0, 0, 0.08, 0.12, 0.2, 0.3, 0.34, 0.3], { kind: 'fric', src: 'hiss', gain: 0.34, trans: 12 }),
  // Voiced fricatives: the buzz through the same places, with the fundamental under it.
  Z: v('z', [0.46, 0.1, 0, 0, 0, 0, 0.05, 0.26, 0.78, 0.74], { kind: 'fric', gain: 0.7, trans: 16 }),
  ZH: v('zh', [0.46, 0.1, 0, 0, 0, 0.26, 0.8, 0.72, 0.3, 0.1], { kind: 'fric', gain: 0.7, trans: 16 }),
  V: v('v', [0.6, 0.22, 0.06, 0, 0, 0.05, 0.12, 0.16, 0.22, 0.16], { kind: 'fric', gain: 0.52, trans: 16 }),
  DH: v('th', [0.58, 0.24, 0.08, 0, 0, 0.05, 0.12, 0.16, 0.2, 0.12], { kind: 'fric', gain: 0.48, trans: 16 }),

  // Breath: hiss through the next vowel's bands, filled in when the phrase is compiled.
  HH: v('h', SILENT, { kind: 'aspirate', src: 'hiss', gain: 0.5, trans: 10 }),

  // Stops: a closure (silent, or a hum on band 1 when voiced), then the stop key at release.
  P: v('p', SILENT, { kind: 'stop', stop: 'p', gain: 0, trans: 10 }),
  B: v('b', VOICE_BAR, { kind: 'stop', stop: 'p', voiced: true, gain: 0.5, trans: 12 }),
  T: v('t', SILENT, { kind: 'stop', stop: 't', gain: 0, trans: 10 }),
  D: v('d', VOICE_BAR, { kind: 'stop', stop: 't', voiced: true, gain: 0.5, trans: 12 }),
  K: v('k', SILENT, { kind: 'stop', stop: 'k', gain: 0, trans: 10 }),
  G: v('g', VOICE_BAR, { kind: 'stop', stop: 'k', voiced: true, gain: 0.5, trans: 12 }),

  SIL: v('', SILENT, { kind: 'pause', gain: 0, trans: 30 }),
};

export interface Variant {
  label: string;
  /** Accent for each word, 0..1. */
  accents: number[];
}

export interface Phrase {
  id: string;
  title: string;
  /** Words and the sounds that make them. Tokens: SOUND + milliseconds, `*` on the word's stressed vowel. */
  words: [string, string][];
  accents: number[];
  /** How the pitch ends: a fall for statements, a rise for yes-no questions. */
  final: 'fall' | 'rise';
  /** A line under the programme entry. */
  note: string;
  variants?: Variant[];
}

export const PHRASES: Phrase[] = [
  {
    id: 'vowels',
    title: 'Ah, ee, oo',
    words: [
      ['ah', 'AA520* SIL240'],
      ['ee', 'IY520* SIL240'],
      ['oo', 'UW560*'],
    ],
    accents: [0.4, 0.4, 0.4],
    final: 'fall',
    note: 'Three vowels, three chords. Start here.',
  },
  {
    id: 'hello',
    title: 'Hello',
    words: [['hello', 'HH70 EH120 L85 OW340*']],
    accents: [0.8],
    final: 'fall',
    note: 'A breath, two vowels, and an l between them.',
  },
  {
    id: 'she-saw-me',
    title: 'She saw me',
    words: [
      ['she', 'SH160 IY170*'],
      ['saw', 'S160 AO240*'],
      ['me', 'M95 IY320*'],
    ],
    accents: [1, 0.15, 0.3],
    final: 'fall',
    note: 'Same keys every time. The pedal decides what it means.',
    variants: [
      { label: 'She', accents: [1, 0.15, 0.3] },
      { label: 'saw', accents: [0.2, 1, 0.25] },
      { label: 'me', accents: [0.2, 0.15, 1] },
    ],
  },
  {
    id: 'how-are-you',
    title: 'How are you?',
    words: [
      ['how', 'HH70 AW300*'],
      ['are', 'AA110* R95'],
      ['you', 'Y75 UW360*'],
    ],
    accents: [0.9, 0.1, 0.45],
    final: 'fall',
    note: 'Nothing but vowels and glides: keep the chords moving.',
  },
  {
    id: 'greetings',
    title: 'Greetings, everybody',
    words: [
      ['greetings,', 'G60 R70 IY180* T60 IH80 NG75 Z120 SIL170'],
      ['everybody', 'EH140* V65 R60 IY85 B60 AA150 D50 IY260'],
    ],
    accents: [1, 0.75],
    final: 'fall',
    note: 'Stops, a z, a v: the stop keys come in.',
  },
  {
    id: 'radio-audience',
    title: 'Good afternoon, radio audience',
    words: [
      ['good', 'G60 UH110 D50'],
      ['afternoon,', 'AE150 F105 T55 ER85 N60 UW220* N100 SIL190'],
      ['radio', 'R75 EY200* D50 IY85 OW170'],
      ['audience', 'AO180* D50 IY85 AX70 N65 S190'],
    ],
    accents: [0.4, 1, 0.85, 0.55],
    final: 'fall',
    note: 'A greeting the Voder gave in its demonstrations.',
  },
];

/** Sounds for the chord chart, in teaching order. */
export const CHART = ['AA', 'IY', 'UW', 'AO', 'EH', 'ER', 'M', 'N', 'L', 'R', 'S', 'SH', 'F', 'Z'];
