// The character database, unpacked from _ucd.txt and _names.txt (see _build-data.mjs).

export const MAX = 0x110000;

/** How a code point shows up on the map. */
export const Kind = {
  Unassigned: 0,
  /** A character with a shape: letters, marks, digits, symbols, punctuation. */
  Visible: 1,
  /** Assigned but meant to draw nothing: controls, spaces, format characters. */
  Quiet: 2,
  Private: 3,
  Surrogate: 4,
  Noncharacter: 5,
} as const;

export interface Block {
  start: number;
  end: number;
  name: string;
}

export interface Script {
  name: string;
  region: string;
}

export interface Ucd {
  version: string;
  ages: string[];
  cats: string[];
  scripts: Script[];
  blocks: Block[];
  /** Per code point: index into cats. */
  cat: Uint8Array;
  /** Per code point: index into scripts. */
  script: Uint8Array;
  /** Per code point: 1-based index into ages, 0 when unassigned. */
  age: Uint8Array;
  /** Per code point: index into blocks plus one, 0 outside any block. */
  block: Uint16Array;
  kind: Uint8Array;
  /** Per code point: 1 for combining marks, drawn on a dotted circle. */
  mark: Uint8Array;
}

/** The year each release came out. */
export const YEARS: Record<string, number> = {
  '1.1': 1993,
  '2.0': 1996,
  '2.1': 1998,
  '3.0': 1999,
  '3.1': 2001,
  '3.2': 2002,
  '4.0': 2003,
  '4.1': 2005,
  '5.0': 2006,
  '5.1': 2008,
  '5.2': 2009,
  '6.0': 2010,
  '6.1': 2012,
  '6.2': 2012,
  '6.3': 2013,
  '7.0': 2014,
  '8.0': 2015,
  '9.0': 2016,
  '10.0': 2017,
  '11.0': 2018,
  '12.0': 2019,
  '12.1': 2019,
  '13.0': 2020,
  '14.0': 2021,
  '15.0': 2022,
  '15.1': 2023,
  '16.0': 2024,
  '17.0': 2025,
  '18.0': 2026,
};

const QUIET_CATS = new Set(['Cc', 'Cf', 'Zs', 'Zl', 'Zp']);

export function parseUcd(text: string): Ucd {
  const lines = text.split('\n');
  const field = (prefix: string) => {
    const line = lines.find((l) => l.startsWith(prefix + ' '));
    if (!line) throw new Error(`_ucd.txt has no ${prefix} line`);
    return line.slice(prefix.length + 1).split(' ');
  };
  const version = lines[0].split(' ')[1];
  const ages = field('ages');
  const cats = field('cats');
  const scripts = field('scripts').map((s) => {
    const [name, region] = s.split(':');
    return { name: name.replace(/_/g, ' '), region };
  });
  const combos = field('combos').map((c) => c.split('.').map((x) => parseInt(x, 36)));

  const blockAt = lines.findIndex((l) => l.startsWith('blocks '));
  const blockCount = Number(lines[blockAt].split(' ')[1]);
  const blocks: Block[] = [];
  for (let i = 0; i < blockCount; i++) {
    const [a, b, ...name] = lines[blockAt + 1 + i].split(' ');
    blocks.push({ start: parseInt(a, 16), end: parseInt(b, 16), name: name.join(' ') });
  }

  const cat = new Uint8Array(MAX);
  const script = new Uint8Array(MAX);
  const age = new Uint8Array(MAX);
  const ignorable = new Uint8Array(MAX);
  let cp = 0;
  const runsAt = lines.indexOf('runs');
  for (let i = runsAt + 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    for (const token of line.split(' ')) {
      const star = token.indexOf('*');
      const id = parseInt(star < 0 ? token : token.slice(0, star), 36);
      const n = star < 0 ? 1 : parseInt(token.slice(star + 1), 36);
      const [c, s, a, ig] = combos[id];
      cat.fill(c, cp, cp + n);
      script.fill(s, cp, cp + n);
      age.fill(a, cp, cp + n);
      if (ig) ignorable.fill(1, cp, cp + n);
      cp += n;
    }
  }
  if (cp !== MAX) throw new Error(`_ucd.txt runs cover ${cp} code points`);

  const block = new Uint16Array(MAX);
  blocks.forEach((b, i) => block.fill(i + 1, b.start, b.end + 1));

  const catKind = cats.map((c): number => {
    if (c === 'Cn') return Kind.Unassigned;
    if (c === 'Co') return Kind.Private;
    if (c === 'Cs') return Kind.Surrogate;
    if (QUIET_CATS.has(c)) return Kind.Quiet;
    return Kind.Visible;
  });
  const markCat = cats.map((c) => (c === 'Mn' || c === 'Mc' || c === 'Me' ? 1 : 0));
  const kind = new Uint8Array(MAX);
  const mark = new Uint8Array(MAX);
  for (let i = 0; i < MAX; i++) {
    let k = catKind[cat[i]];
    if (k === Kind.Visible && ignorable[i]) k = Kind.Quiet;
    if (k === Kind.Unassigned && ((i & 0xfffe) === 0xfffe || (i >= 0xfdd0 && i <= 0xfdef))) k = Kind.Noncharacter;
    kind[i] = k;
    mark[i] = markCat[cat[i]];
  }
  // A blank pattern by design; there is nothing to test it with.
  kind[0x2800] = Kind.Quiet;

  return { version, ages, cats, scripts, blocks, cat, script, age, block, kind, mark };
}

const CAT_NAMES: Record<string, string> = {
  Lu: 'Uppercase letter',
  Ll: 'Lowercase letter',
  Lt: 'Titlecase letter',
  Lm: 'Modifier letter',
  Lo: 'Letter',
  Mn: 'Combining mark',
  Mc: 'Spacing mark',
  Me: 'Enclosing mark',
  Nd: 'Digit',
  Nl: 'Letter number',
  No: 'Number',
  Pc: 'Connector punctuation',
  Pd: 'Dash',
  Ps: 'Opening punctuation',
  Pe: 'Closing punctuation',
  Pi: 'Opening quotation mark',
  Pf: 'Closing quotation mark',
  Po: 'Punctuation',
  Sm: 'Math symbol',
  Sc: 'Currency symbol',
  Sk: 'Modifier symbol',
  So: 'Symbol',
  Zs: 'Space',
  Zl: 'Line separator',
  Zp: 'Paragraph separator',
  Cc: 'Control',
  Cf: 'Format character',
  Cs: 'Surrogate',
  Co: 'Private use',
  Cn: 'Unassigned',
};

export const catName = (code: string): string => CAT_NAMES[code] ?? code;

export const hex = (cp: number): string => cp.toString(16).toUpperCase().padStart(4, '0');

export const uplus = (cp: number): string => `U+${hex(cp)}`;

/** The characters UnicodeData.txt spells out, keyed by code point. */
export interface Names {
  cps: Int32Array;
  names: string[];
}

export function parseNames(text: string): Names {
  const lines = text.split('\n');
  const dict = lines[1].slice(5).split(' ');
  const cps: number[] = [];
  const names: string[] = [];
  let cp = -1;
  for (let i = 2; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const semi = line.indexOf(';');
    cp += semi === 0 ? 1 : parseInt(line.slice(0, semi), 36);
    const words = line
      .slice(semi + 1)
      .split(' ')
      .map((w) => (w.startsWith('~') ? dict[parseInt(w.slice(1), 36)] : w));
    cps.push(cp);
    names.push(words.join(' '));
  }
  return { cps: Int32Array.from(cps), names };
}

const JAMO_L = ['G', 'GG', 'N', 'D', 'DD', 'R', 'M', 'B', 'BB', 'S', 'SS', '', 'J', 'JJ', 'C', 'K', 'T', 'P', 'H'];
const JAMO_V = [
  'A',
  'AE',
  'YA',
  'YAE',
  'EO',
  'E',
  'YEO',
  'YE',
  'O',
  'WA',
  'WAE',
  'OE',
  'YO',
  'U',
  'WEO',
  'WE',
  'WI',
  'YU',
  'EU',
  'YI',
  'I',
];
const JAMO_T = [
  '',
  'G',
  'GG',
  'GS',
  'N',
  'NJ',
  'NH',
  'D',
  'L',
  'LG',
  'LM',
  'LB',
  'LS',
  'LT',
  'LP',
  'LH',
  'M',
  'B',
  'BS',
  'S',
  'SS',
  'NG',
  'J',
  'C',
  'K',
  'T',
  'P',
  'H',
];

/** A character's name, including the ones Unicode derives by rule rather than lists. */
export function nameOf(cp: number, ucd: Ucd, names: Names | null): string | null {
  const kind = ucd.kind[cp];
  if (kind === Kind.Unassigned || kind === Kind.Noncharacter) return null;
  if (kind === Kind.Surrogate) return cp < 0xdc00 ? 'HIGH SURROGATE' : 'LOW SURROGATE';
  if (kind === Kind.Private) return 'PRIVATE USE CHARACTER';
  if (cp >= 0xac00 && cp <= 0xd7a3) {
    const s = cp - 0xac00;
    return `HANGUL SYLLABLE ${JAMO_L[Math.floor(s / 588)]}${JAMO_V[Math.floor((s % 588) / 28)]}${JAMO_T[s % 28]}`;
  }
  const scriptName = ucd.scripts[ucd.script[cp]].name;
  if (scriptName === 'Han' && ucd.cats[ucd.cat[cp]] === 'Lo') {
    const listed = names && lookup(cp, names);
    if (listed) return listed;
    return `CJK UNIFIED IDEOGRAPH-${hex(cp)}`;
  }
  const listed = names ? lookup(cp, names) : null;
  if (listed) return listed;
  const prefix: Record<string, string> = {
    Tangut: 'TANGUT IDEOGRAPH-',
    Jurchen: 'JURCHEN CHARACTER-',
    Seal: 'SEAL CHARACTER-',
    'Khitan Small Script': 'KHITAN SMALL SCRIPT CHARACTER-',
    Nushu: 'NUSHU CHARACTER-',
    'Egyptian Hieroglyphs': 'EGYPTIAN HIEROGLYPH-',
  };
  if (prefix[scriptName] && names) return prefix[scriptName] + hex(cp);
  return null;
}

function lookup(cp: number, names: Names): string | null {
  let lo = 0;
  let hi = names.cps.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const v = names.cps[mid];
    if (v === cp) return names.names[mid];
    if (v < cp) lo = mid + 1;
    else hi = mid - 1;
  }
  return null;
}

/** The string to draw for a code point: combining marks sit on a dotted circle, as code charts show them. */
export const drawString = (cp: number, ucd: Ucd): string =>
  ucd.mark[cp] ? '◌' + String.fromCodePoint(cp) : String.fromCodePoint(cp);
