// Packs the Unicode Character Database into the two text files /tofu/ loads.
//
//   node src/pages/tofu/_build-data.mjs <folder holding the UCD .txt files>
//
// Reads UnicodeData.txt, Blocks.txt, Scripts.txt, DerivedAge.txt, and
// DerivedCoreProperties.txt from https://www.unicode.org/Public/<version>/ucd/
// and writes _ucd.txt (properties for every code point, run-length coded) and
// _names.txt (every name UnicodeData.txt spells out). The data is © Unicode, Inc.,
// used under the Unicode License v3.

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ucd = process.argv[2];
if (!ucd) {
  console.error('usage: node _build-data.mjs <ucd folder>');
  process.exit(1);
}
const out = dirname(fileURLToPath(import.meta.url));
const MAX = 0x110000;

const read = (name) => readFileSync(join(ucd, name), 'utf8');
const lines = (text) =>
  text
    .split('\n')
    .map((l) => l.replace(/#.*/, '').trim())
    .filter(Boolean);
const range = (field) => {
  const [a, b] = field.trim().split('..');
  return [parseInt(a, 16), parseInt(b ?? a, 16)];
};

// The region each script is drawn in on the Scripts view.
const REGIONS = {
  europe:
    'Latin Greek Cyrillic Armenian Georgian Glagolitic Gothic Old_Italic Runic Ogham Old_Hungarian Old_Permic Elbasan Vithkuqi Todhri Shavian Caucasian_Albanian',
  westasia:
    'Arabic Hebrew Syriac Samaritan Mandaic Yezidi Old_North_Arabian Old_South_Arabian Nabataean Palmyrene Hatran Imperial_Aramaic Avestan Inscriptional_Pahlavi Inscriptional_Parthian Psalter_Pahlavi Elymaic',
  southasia:
    'Devanagari Bengali Gurmukhi Gujarati Oriya Tamil Telugu Kannada Malayalam Sinhala Thaana Ol_Chiki Ol_Onal Brahmi Kharoshthi Sharada Takri Siddham Grantha Tirhuta Modi Mahajani Khojki Khudawadi Multani Kaithi Dogra Nandinagari Newa Bhaiksuki Dives_Akuru Gunjala_Gondi Masaram_Gondi Warang_Citi Sora_Sompeng Syloti_Nagri Lepcha Limbu Chakma Meetei_Mayek Wancho Tangsa Nag_Mundari Toto Tulu_Tigalari Kirat_Rai Sunuwar Gurung_Khema Saurashtra Tolong_Siki Mro Ahom',
  seasia:
    'Thai Lao Myanmar Khmer Tai_Le New_Tai_Lue Tai_Tham Tai_Viet Tai_Yo Balinese Javanese Sundanese Buginese Makasar Batak Rejang Kawi Cham Kayah_Li Hanunoo Buhid Tagbanwa Tagalog Pau_Cin_Hau Hanifi_Rohingya Pahawh_Hmong Nyiakeng_Puachue_Hmong',
  eastasia: 'Han Hiragana Katakana Hangul Bopomofo Yi Tangut Khitan_Small_Script Jurchen Nushu Seal Miao Lisu',
  centralasia:
    'Mongolian Tibetan Phags_Pa Marchen Zanabazar_Square Soyombo Old_Turkic Old_Uyghur Sogdian Old_Sogdian Manichaean Chorasmian',
  africa: 'Ethiopic Tifinagh Nko Vai Bamum Bassa_Vah Mende_Kikakui Adlam Medefaidrin Osmanya Garay Beria_Erfe Coptic',
  americas: 'Cherokee Canadian_Aboriginal Osage Deseret',
  ancient:
    'Cuneiform Proto_Cuneiform Egyptian_Hieroglyphs Anatolian_Hieroglyphs Linear_A Linear_B Cypriot Cypro_Minoan Ugaritic Old_Persian Phoenician Carian Lycian Lydian Sidetic Meroitic_Cursive Meroitic_Hieroglyphs',
  notation: 'Braille SignWriting Duployan',
  symbols: 'Common',
  marks: 'Inherited',
};
const regionOf = new Map();
for (const [region, names] of Object.entries(REGIONS)) for (const n of names.split(' ')) regionOf.set(n, region);

// General category, name, and the ranges UnicodeData.txt gives as First/Last pairs.
const CATS = ['Cn'];
const cat = new Uint8Array(MAX);
const names = [];
let first = null;
for (const line of read('UnicodeData.txt').split('\n')) {
  if (!line) continue;
  const f = line.split(';');
  const cp = parseInt(f[0], 16);
  if (!CATS.includes(f[2])) CATS.push(f[2]);
  const c = CATS.indexOf(f[2]);
  if (f[1].endsWith(', First>')) {
    first = cp;
    continue;
  }
  if (f[1].endsWith(', Last>')) {
    cat.fill(c, first, cp + 1);
    first = null;
    continue;
  }
  cat[cp] = c;
  // Controls have no name; their Unicode 1.0 name is the useful one.
  const name = f[1] === '<control>' ? f[10] || 'CONTROL' : f[1];
  names.push([cp, name]);
}

const SCRIPTS = ['Unknown'];
const script = new Uint8Array(MAX);
for (const line of lines(read('Scripts.txt'))) {
  const [r, s] = line.split(';').map((x) => x.trim());
  if (!SCRIPTS.includes(s)) SCRIPTS.push(s);
  const [a, b] = range(r);
  script.fill(SCRIPTS.indexOf(s), a, b + 1);
}
const missing = SCRIPTS.filter((s) => s !== 'Unknown' && !regionOf.has(s));
if (missing.length) console.warn('scripts with no region:', missing.join(' '));

const AGES = [''];
const age = new Uint8Array(MAX);
for (const line of lines(read('DerivedAge.txt'))) {
  const [r, v] = line.split(';').map((x) => x.trim());
  if (!AGES.includes(v)) AGES.push(v);
  const [a, b] = range(r);
  age.fill(AGES.indexOf(v), a, b + 1);
}
// Sort versions numerically and remap.
const sorted = AGES.slice(1).sort((x, y) => {
  const [a1, a2] = x.split('.').map(Number);
  const [b1, b2] = y.split('.').map(Number);
  return a1 - b1 || a2 - b2;
});
const remap = AGES.map((v) => (v ? sorted.indexOf(v) + 1 : 0));
for (let i = 0; i < MAX; i++) age[i] = remap[age[i]];

// Default_Ignorable_Code_Point: characters meant to draw nothing.
const ignorable = new Uint8Array(MAX);
for (const line of lines(read('DerivedCoreProperties.txt'))) {
  const [r, p] = line.split(';').map((x) => x.trim());
  if (p !== 'Default_Ignorable_Code_Point') continue;
  const [a, b] = range(r);
  ignorable.fill(1, a, b + 1);
}

const blocks = lines(read('Blocks.txt')).map((line) => {
  const [r, name] = line.split(';').map((x) => x.trim());
  const [a, b] = range(r);
  return `${a.toString(16)} ${b.toString(16)} ${name}`;
});

// Run-length code the four properties together.
const combos = new Map();
const runs = [];
let prev = -1;
let len = 0;
const flush = () => {
  if (len) runs.push(len === 1 ? prev.toString(36) : `${prev.toString(36)}*${len.toString(36)}`);
};
for (let cp = 0; cp < MAX; cp++) {
  const key = `${cat[cp]},${script[cp]},${age[cp]},${ignorable[cp]}`;
  let id = combos.get(key);
  if (id === undefined) {
    id = combos.size;
    combos.set(key, id);
  }
  if (id === prev) len++;
  else {
    flush();
    prev = id;
    len = 1;
  }
}
flush();

const version = read('Blocks.txt').match(/Blocks-([\d.]+)\.txt/)[1];
const ucdText = [
  `tofu-ucd ${version}`,
  `ages ${sorted.join(' ')}`,
  `cats ${CATS.join(' ')}`,
  `scripts ${SCRIPTS.map((s) => `${s}:${regionOf.get(s) ?? 'other'}`).join(' ')}`,
  `combos ${[...combos.keys()]
    .map((k) =>
      k
        .split(',')
        .map(Number)
        .map((n) => n.toString(36))
        .join('.'),
    )
    .join(' ')}`,
  `blocks ${blocks.length}`,
  ...blocks,
  'runs',
  // Wrap the run stream so no line is absurdly long.
  ...runs.reduce((acc, token, i) => {
    if (i % 400 === 0) acc.push(token);
    else acc[acc.length - 1] += ` ${token}`;
    return acc;
  }, []),
  '',
].join('\n');
writeFileSync(join(out, '_ucd.txt'), ucdText);

// Names: delta-coded code points; words that repeat go through a dictionary.
const counts = new Map();
for (const [, n] of names) for (const w of n.split(' ')) counts.set(w, (counts.get(w) ?? 0) + 1);
const dict = [...counts.entries()]
  .filter(([w, c]) => c > 2 && w.length > 2)
  .sort((a, b) => b[1] * b[0].length - a[1] * a[0].length)
  .map(([w]) => w);
const index = new Map(dict.map((w, i) => [w, i]));
let last = -1;
const nameLines = names.map(([cp, n]) => {
  const delta = cp - last;
  last = cp;
  const words = n
    .split(' ')
    .map((w) => (index.has(w) ? `~${index.get(w).toString(36)}` : w))
    .join(' ');
  return `${delta === 1 ? '' : delta.toString(36)};${words}`;
});
const namesText = [`tofu-names ${version}`, `dict ${dict.join(' ')}`, ...nameLines, ''].join('\n');
writeFileSync(join(out, '_names.txt'), namesText);

console.log(
  `version ${version}: ${combos.size} combos, ${runs.length} runs, ${blocks.length} blocks, ${names.length} names`,
);
console.log(`_ucd.txt ${ucdText.length} bytes, _names.txt ${namesText.length} bytes`);
