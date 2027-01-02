// The ring's MIDI files. Public-domain tunes the way people put them on their
// pages in 1999 (Auld Lang Syne, Jingle Bells, Für Elise, The Entertainer),
// and three originals: a punk song, a space theme, and a polka.
//
// Tracks are in the MML dialect _midi.ts reads. Where a melody jumps around,
// it is written as absolute notes instead ("c5:8 a4:8"), turned into MML here.

import type { Song } from './_midi';

/** Absolute notes to MML: "c5:8 a4:8. r:4 b-4:16" (note, accidental, octave, length). */
function abs(s: string): string {
  return s
    .trim()
    .split(/\s+/)
    .map((tok) => {
      if (tok === '|') return '';
      const [n, len] = tok.split(':');
      if (n === 'r') return `r${len}`;
      const m = /^([a-g])([+#-]*)(\d)$/.exec(n);
      if (!m) throw new Error(`Bad note token: ${tok}`);
      return `o${m[3]}${m[1]}${m[2]}${len}`;
    })
    .join(' ');
}

interface Chord {
  /** The chord, in brackets, written from octave 4. */
  pad: string;
  /** Bass root and fifth, absolute ("c2", "g2"). */
  root: string;
  fifth: string;
}

const CHORDS: Record<string, Chord> = {
  C: { pad: '[ceg]', root: 'c2', fifth: 'g2' },
  F: { pad: '[cfa]', root: 'f2', fifth: 'c3' },
  G: { pad: '[<b>dg]', root: 'g2', fifth: 'd3' },
  G7: { pad: '[<b>df]', root: 'g2', fifth: 'd3' },
  C7: { pad: '[<b->ce]', root: 'c2', fifth: 'g2' },
  D7: { pad: '[<a>cf+]', root: 'd2', fifth: 'a2' },
  Bb: { pad: '[dfb-]', root: 'b-2', fifth: 'f3' },
  Am: { pad: '[ace]', root: 'a2', fifth: 'e3' },
  Dm: { pad: '[dfa]', root: 'd2', fifth: 'a2' },
  Gm: { pad: '[dgb-]', root: 'g2', fifth: 'd3' },
  A: { pad: '[c+ea]', root: 'a2', fifth: 'e3' },
  E: { pad: '[<g+b>e]', root: 'e2', fifth: 'b2' },
};

const bassNote = (n: string, len: string) => abs(`${n}:${len}`);

/** Oom-pah: bass on the beat, chord off the beat, one chord per bar. */
function oompah(bars: string[], beats: 2 | 4): { bass: string; chords: string } {
  let bass = '';
  let chords = '';
  for (const name of bars) {
    const c = CHORDS[name];
    if (beats === 2) {
      bass += `${bassNote(c.root, '4')} ${bassNote(c.fifth, '4')} `;
      chords += `o4 r8 ${c.pad}8 r8 ${c.pad}8 `;
    } else {
      bass += `${bassNote(c.root, '2')} ${bassNote(c.fifth, '2')} `;
      chords += `o4 r4 ${c.pad}4 r4 ${c.pad}4 `;
    }
  }
  return { bass, chords };
}

/** Held chords, one per bar (or half bar when written "Bb/C"). */
function pads(bars: string[], octave = 3): string {
  return bars
    .map((b) => {
      const parts = b.split('/');
      const len = parts.length === 2 ? '2' : '1';
      return parts.map((p) => `o${octave} ${CHORDS[p].pad}${len}`).join(' ');
    })
    .join(' ');
}

/** Broken chords in eighths: tones up and back, twice a bar. */
function arps(bars: string[], octave = 5): string {
  return bars
    .map((b) => {
      const pad = CHORDS[b].pad;
      // Read the chord's tones back out of its bracket, keeping octave shifts.
      const tones: string[] = [];
      let o = octave;
      for (const ch of pad.replace(/[[\]]/g, '').match(/[<>]|[a-g][+-]?/g) ?? []) {
        if (ch === '<') o--;
        else if (ch === '>') o++;
        else tones.push(`o${o}${ch}8`);
      }
      const [x, y, z] = tones;
      return `${x} ${y} ${z} ${y} ${x} ${y} ${z} ${y}`;
    })
    .join(' ');
}

const rep = (s: string, n: number) => Array.from({ length: n }, () => s).join(' ');

// ---------------------------------------------------------------------------
// Auld Lang Syne (traditional), for the ring's home page on New Year's Eve.

const auldBars = ['F', 'C', 'F', 'Bb', 'F', 'C', 'Bb/C', 'F'];
const auldBass = [...auldBars, ...auldBars]
  .map((b) => {
    if (b === 'Bb/C') return abs('b-2:2 c3:2');
    const c = CHORDS[b];
    return abs(`${c.root}:2 ${c.fifth}:2`);
  })
  .join(' ');

const auld: Song = {
  tempo: 80,
  tracks: [
    {
      inst: 'piano',
      mml: `o4 l4 c | f. f8 f a | g. f8 g a | f. f8 a >c | d2. d | c. <a8 a f | g. f8 g a | f. d8 d c | f2. >d |
            c. <a8 a f | g. f8 g >d | c. <a8 a >c | d2. f | c. <a8 a f | g. f8 g a | f. d8 d c | f2. r`,
    },
    { inst: 'strings', vol: 0.9, mml: `r4 ${pads([...auldBars, ...auldBars])}` },
    { inst: 'bass', vol: 0.7, mml: `r4 ${auldBass}` },
  ],
};

// ---------------------------------------------------------------------------
// Jingle Bells (James Lord Pierpont, 1857), for Dot's kitchen.

const jingleVerse = ['C', 'C', 'C', 'F', 'F', 'G', 'G7', 'C', 'C', 'C', 'C', 'F', 'F', 'G', 'G7', 'C'];
const jingleChorus = ['C', 'C', 'C', 'C', 'F', 'C', 'D7', 'G7', 'C', 'C', 'C', 'C', 'F', 'C', 'G7', 'C'];
const jingleAcc = oompah([...jingleVerse, ...jingleChorus], 4);
const jingleTune = `o4 l4 g >e d c | <g2. g8 g8 | g >e d c | <a1 | a >f e d | <b1 | >g g f d | e1 |
  <g >e d c | <g1 | g >e d c | <a2. a | a >f e d | g g g g | a g f d | c2 r2 |
  e e e2 | e e e2 | e g c. d8 | e1 | f f f. f8 | f e e e8 e8 | e d d e | d2 g2 |
  e e e2 | e e e2 | e g c. d8 | e1 | f f f f | f e e e8 e8 | g g f d | c1`;

const jingle: Song = {
  tempo: 132,
  tracks: [
    { inst: 'bells', mml: jingleTune },
    { inst: 'piano', vol: 0.55, mml: jingleTune },
    { inst: 'piano', vol: 0.45, mml: jingleAcc.chords },
    { inst: 'bass', vol: 0.6, mml: jingleAcc.bass },
    { inst: 'drums', drums: true, vol: 0.5, mml: rep('l8 h h h h h h h h', 32) },
  ],
};

// ---------------------------------------------------------------------------
// Für Elise (Beethoven), the opening, for Marlene.

const elise: Song = {
  tempo: 72,
  tracks: [
    {
      inst: 'piano',
      mml: `o5 l16 e d+ | e d+ e <b >d c | <a8 r c e a | b8 r e g+ b | >c8 r <e >e d+ |
            e d+ e <b >d c | <a8 r c e a | b8 r e >c <b | a8 r8`,
    },
    {
      inst: 'piano',
      vol: 0.7,
      mml: `r8 | r4. | o2 a16 >e16 a16 r16 r8 | o2 e16 >e16 g+16 r16 r8 | o2 a16 >e16 a16 r16 r8 |
            r4. | o2 a16 >e16 a16 r16 r8 | o2 e16 >e16 g+16 r16 r8 | o2 a16 >e16 a16 r16`,
    },
  ],
};

// ---------------------------------------------------------------------------
// The Entertainer (Scott Joplin, 1902), the famous strain, for Hank.

const entBars = ['C', 'C', 'G7', 'C', 'C', 'D7', 'D7'];
const entAcc = oompah(entBars, 2);
const entertainer: Song = {
  tempo: 76,
  tracks: [
    {
      inst: 'piano',
      mml: `o4 l16 d d+ e >c8 <e >c8 <e >c4. | c d d+ e c d e8 <b >d8 c4. |
            <d d+ e >c8 <e >c8 <e >c4. | <a g f+ a >c e8 d c <a >d4. r16`,
    },
    { inst: 'bass', vol: 0.75, mml: `r8 ${entAcc.bass} ${abs('g2:4 r:8')}` },
    { inst: 'piano', vol: 0.5, mml: `r8 ${entAcc.chords} o4 r8 ${CHORDS.G.pad}8 r8` },
  ],
};

// ---------------------------------------------------------------------------
// "Frozen Over" by Dead Batteries (original). E minor, fast.

const E5 = '[eb]8';
const G5 = '[g>d]8';
const A5 = '[a>e]8';
const C5 = '[>cg]8';
const D5 = '[>da]8';
const verseRiff = `o2 ${rep(E5, 8)} ${rep(E5, 4)} ${rep(G5, 2)} ${rep(A5, 2)} ${rep(E5, 8)} ${rep(C5, 4)} ${rep(D5, 4)}`;
const chorusRiff = `o2 ${rep(C5, 8)} ${rep(D5, 8)} ${rep(E5, 8)} ${rep(E5, 4)} ${rep(G5, 2)} ${rep(A5, 2)}`;
const rootsOf = (riff: string) =>
  riff
    .replace(/\[eb\]8/g, 'o2e8')
    .replace(/\[g>d\]8/g, 'o2g8')
    .replace(/\[a>e\]8/g, 'o2a8')
    .replace(/\[>cg\]8/g, 'o3c8')
    .replace(/\[>da\]8/g, 'o3d8')
    .replace(/^o2 /, '');
const frozen: Song = {
  tempo: 176,
  tracks: [
    { inst: 'guitar', drive: true, vol: 0.45, mml: `${verseRiff} ${verseRiff} ${chorusRiff} ${chorusRiff}` },
    {
      inst: 'bass',
      vol: 0.5,
      mml: `${rootsOf(verseRiff)} ${rootsOf(verseRiff)} ${rootsOf(chorusRiff)} ${rootsOf(chorusRiff)}`,
    },
    {
      inst: 'lead',
      vol: 0.6,
      mml: abs(`e4:4 e4:8 g4:8 a4:4 g4:4 | e4:2 r:4 d4:8 e4:8 | g4:4 g4:8 a4:8 b4:4 a4:8 g4:8 | e4:2. r:4 |
                e4:4 e4:8 g4:8 a4:4 b4:4 | d5:2 r:4 b4:8 a4:8 | g4:4 a4:8 g4:8 e4:4 d4:4 | e4:2. r:4 |
                g4:2 a4:2 | b4:2. r:4 | d5:4 b4:4 a4:4 g4:4 | e4:2 r:2 |
                g4:2 a4:2 | b4:2. a4:8 g4:8 | a4:4 g4:4 e4:4 d4:4 | e4:1`),
    },
    { inst: 'drums', drums: true, vol: 0.35, mml: rep('l8 h h h h h h h h', 16) },
    { inst: 'drums', drums: true, vol: 0.5, mml: rep('k4 r8 k8 k4 r4', 16) },
    { inst: 'drums', drums: true, vol: 0.45, mml: rep('r4 s4 r4 s4', 16) },
    { inst: 'drums', drums: true, vol: 0.35, mml: `x4 r4 r2 ${rep('r1', 7)} x4 r4 r2 ${rep('r1', 7)}` },
  ],
};

// ---------------------------------------------------------------------------
// "Theme from My Space Page" (original), for Tommy. A minor.

const spaceBars = ['Am', 'F', 'C', 'G', 'Am', 'F', 'Dm', 'E'];
const space: Song = {
  tempo: 92,
  tracks: [
    { inst: 'pad', mml: pads(spaceBars, 3) },
    { inst: 'glock', vol: 0.55, mml: arps(spaceBars, 5) },
    {
      inst: 'flute',
      vol: 0.85,
      mml: abs(`e5:4. a5:8 a5:2 | g5:4 f5:4 e5:4 c5:4 | d5:4. e5:8 g5:2 | g5:2 d5:2 |
                e5:4. a5:8 c6:4 b5:4 | a5:4 g5:4 f5:4 e5:4 | d5:4 f5:4 a5:4 d6:4 | b5:1`),
    },
    {
      inst: 'bass',
      vol: 0.6,
      mml: spaceBars.map((b) => abs(`${CHORDS[b].root}:2 ${CHORDS[b].root}:4 ${CHORDS[b].fifth}:4`)).join(' '),
    },
  ],
};

// ---------------------------------------------------------------------------
// "Minnow Polka" (original), for Sven's shop. F major, oom-pah.

const polkaBars = ['F', 'C7', 'C7', 'F', 'F', 'C7', 'C7', 'F', 'F', 'Bb', 'C7', 'C7', 'F', 'Bb', 'C7', 'F'];
const polkaAcc = oompah(polkaBars, 2);
const polka: Song = {
  tempo: 116,
  tracks: [
    {
      inst: 'accordion',
      mml: abs(`c5:8 a4:8 c5:8 a4:8 | b-4:8 g4:8 e4:8 c4:8 | g4:8 e4:8 g4:8 e4:8 | a4:8 f4:8 c5:4 |
                c5:8 a4:8 c5:8 f5:8 | e5:8 d5:8 c5:8 b-4:8 | a4:8 g4:8 f4:8 e4:8 | f4:4 r:4 |
                a4:16 b-4:16 c5:8 c5:8 c5:8 | d5:8 c5:8 b-4:8 a4:8 | g4:16 a4:16 b-4:8 b-4:8 b-4:8 | c5:8 b-4:8 a4:8 g4:8 |
                a4:16 b-4:16 c5:8 c5:8 f5:8 | e5:8 d5:8 c5:8 b-4:8 | a4:8 c5:8 g4:8 e4:8 | f4:4 r:4`),
    },
    { inst: 'tuba', vol: 0.8, mml: polkaAcc.bass },
    { inst: 'accordion', vol: 0.5, mml: polkaAcc.chords },
    { inst: 'drums', drums: true, vol: 0.45, mml: rep('r8 s8 r8 s8', 16) },
  ],
};

// ---------------------------------------------------------------------------
// "apocalypse.mid" (original), for Earl. D minor, ominous.

const apoBars = ['Dm', 'Bb/A', 'Dm', 'Gm/A', 'Dm', 'Bb/C', 'Gm', 'A'];
const apoBass = apoBars
  .map((b) => {
    const parts = b.split('/');
    if (parts.length === 1) return abs(rep(`${CHORDS[b].root}:8`, 8));
    return abs(`${rep(`${CHORDS[parts[0]].root}:8`, 4)} ${rep(`${CHORDS[parts[1]].root}:8`, 4)}`);
  })
  .join(' ');
const apocalypse: Song = {
  tempo: 100,
  tracks: [
    { inst: 'bass', vol: 0.65, mml: apoBass },
    { inst: 'brass', vol: 0.6, mml: pads(apoBars, 4) },
    {
      inst: 'strings',
      vol: 0.8,
      mml: abs(`d5:1 | f5:2 e5:2 | d5:1 | b-4:2 c+5:2 | d5:1 | f5:2 g5:2 | f5:2 d5:2 | e5:1`),
    },
    { inst: 'drums', drums: true, vol: 0.6, mml: rep('k4 r4 k4 r4', 8) },
    { inst: 'drums', drums: true, vol: 0.35, mml: `x1 ${rep('r1', 3)} x1 ${rep('r1', 3)}` },
  ],
};

// ---------------------------------------------------------------------------
// "yay.mid" (original), the fanfare on Maya's page when Biscuit comes home.

const yayBars = ['C', 'F', 'G7', 'C', 'C', 'F', 'G7', 'C'];
const yay: Song = {
  tempo: 132,
  tracks: [
    {
      inst: 'brass',
      mml: abs(`g4:8 g4:8 g4:8 c5:4. g4:8 c5:8 | a4:8 a4:8 a4:8 c5:4. a4:8 c5:8 | b4:8 d5:8 g5:8 f5:4 d5:8 b4:8 g4:8 | c5:2 e5:4 g5:4 |
                g4:8 g4:8 g4:8 c5:4. g4:8 c5:8 | a4:8 a4:8 a4:8 f5:4. e5:8 d5:8 | c5:8 e5:8 d5:8 b4:8 g4:4 b4:4 | c5:2. r:4`),
    },
    { inst: 'glock', vol: 0.5, mml: arps(yayBars, 5) },
    { inst: 'bass', vol: 0.7, mml: oompah(yayBars, 4).bass },
    { inst: 'drums', drums: true, vol: 0.7, mml: rep('l8 s s s s s16 s16 s8 s s', 8) },
    { inst: 'drums', drums: true, vol: 0.8, mml: rep('k4 k4 k4 k4', 8) },
  ],
};

export const SONGS: Record<string, Song> = { auld, jingle, elise, entertainer, frozen, space, polka, apocalypse, yay };
