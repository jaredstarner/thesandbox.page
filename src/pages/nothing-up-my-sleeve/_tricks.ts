// The four tricks as plain arithmetic, with nothing about how they look. Each one works for every choice a visitor can
// make, so the page can write its predictions down before the first card moves and never has to steer.

/** Suits in the order the deck is stacked: clubs, hearts, spades, diamonds. */
export type Suit = 0 | 1 | 2 | 3;

export interface Card {
  id: number;
  /** 1 for the ace up to 13 for the king. */
  rank: number;
  suit: Suit;
}

export const SUITS = ['clubs', 'hearts', 'spades', 'diamonds'] as const;
export const RANKS = [
  '',
  'ace',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'jack',
  'queen',
  'king',
] as const;

export const card = (rank: number, suit: Suit): Card => ({ id: suit * 13 + rank - 1, rank, suit });
export const isRed = (c: Card) => c.suit === 1 || c.suit === 3;
export const nameOf = (c: Card) => `${RANKS[c.rank]} of ${SUITS[c.suit]}`;

export const mod = (n: number, m: number) => ((n % m) + m) % m;

/* ------------------------------------------------------------------------------------------------ one: any word */

/** Letters in a word, punctuation aside: what the visitor counts. */
export const lettersIn = (word: string) => word.replace(/[^a-z]/gi, '').length;

/** The word indexes visited from `start`, stopping at the last move that stays inside the passage. */
export function walk(words: readonly string[], start: number): number[] {
  const path = [start];
  for (let at = start; ;) {
    const next = at + lettersIn(words[at]);
    if (next >= words.length) return path;
    path.push(next);
    at = next;
  }
}

/** Where every walk from the first `opening` words ends, or null if they don't all end together. */
export function commonEnd(words: readonly string[], opening: number): number | null {
  const ends = new Set(Array.from({ length: opening }, (_, i) => walk(words, i).at(-1)));
  return ends.size === 1 ? [...ends][0]! : null;
}

/* --------------------------------------------------------------------------------------- two: shuffle it yourself */

/** The whole deck in Si Stebbins order: each card three higher than the last, suits going round in fours. */
export function stackedDeck(firstRank = 1, firstSuit = 0): Card[] {
  return Array.from({ length: 52 }, (_, i) => card(mod(firstRank - 1 + i * 3, 13) + 1, mod(firstSuit + i, 4) as Suit));
}

/** Cards above `at` go to the bottom. */
export const cut = <T>(pack: readonly T[], at: number): T[] => [...pack.slice(at), ...pack.slice(0, at)];

/** Deal `n` off the top one at a time, which turns their order over. Both piles run top to bottom. */
export function dealOff<T>(pack: readonly T[], n: number): { dealt: T[]; rest: T[] } {
  return { dealt: pack.slice(0, n).reverse(), rest: pack.slice(n) };
}

/** Riffle two piles. `drops` names the side each card falls from, the bottom card first. */
export function riffle<T>(left: readonly T[], right: readonly T[], drops: readonly ('l' | 'r')[]): T[] {
  const l = [...left];
  const r = [...right];
  const out: T[] = [];
  for (const side of drops) {
    const from = side === 'l' ? l : r;
    const c = from.pop();
    if (c === undefined) throw new Error('riffled past the end of a pile');
    out.push(c);
  }
  if (l.length || r.length) throw new Error('cards left over after the riffle');
  return out.reverse();
}

/** A fair riffle: each drop comes from a side with chance in proportion to the cards left there. */
export function fairDrops(left: number, right: number, random: () => number): ('l' | 'r')[] {
  const out: ('l' | 'r')[] = [];
  let l = left;
  let r = right;
  while (l + r > 0) {
    if (random() * (l + r) < l) {
      out.push('l');
      l--;
    } else {
      out.push('r');
      r--;
    }
  }
  return out;
}

export const groups = <T>(pack: readonly T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(pack.length / size) }, (_, i) => pack.slice(i * size, (i + 1) * size));

export const pairsMixed = (pack: readonly Card[]) => groups(pack, 2).every(([a, b]) => isRed(a) !== isRed(b));
export const foursMixed = (pack: readonly Card[]) =>
  groups(pack, 4).every((g) => new Set(g.map((c) => c.suit)).size === 4);
export const thirteensRun = (pack: readonly Card[]) =>
  groups(pack, 13).every((g) => new Set(g.map((c) => c.rank)).size === 13);

/* ------------------------------------------------------------------------------------------------ three: the mess */

export interface Turned {
  card: Card;
  up: boolean;
}

/** Ten cards face down, the five from the royal flush in every other place. */
export function messPacket(royalSuit: Suit, junk: readonly Card[], royalOrder: readonly number[]): Turned[] {
  return Array.from({ length: 10 }, (_, i) => ({
    card: i % 2 ? card([10, 11, 12, 13, 1][royalOrder[i >> 1]], royalSuit) : junk[i >> 1],
    up: false,
  }));
}

/** Turn the top `n` over together, as one block. An even block keeps the trick alive; an odd one would kill it. */
export function turnTop(pack: readonly Turned[], n: number): Turned[] {
  return [
    ...pack
      .slice(0, n)
      .reverse()
      .map((t) => ({ card: t.card, up: !t.up })),
    ...pack.slice(n),
  ];
}

/** Deal into two piles, left first. Dealing turns the order over; both piles come back top to bottom. */
export function twoPiles<T>(pack: readonly T[]): { left: T[]; right: T[] } {
  return {
    left: pack.filter((_, i) => i % 2 === 0).reverse(),
    right: pack.filter((_, i) => i % 2 === 1).reverse(),
  };
}

/** Turn one pile over onto the other, the way a book closes. */
export const closeBook = (turned: readonly Turned[], under: readonly Turned[]): Turned[] => [
  ...turnTop(turned, turned.length),
  ...under,
];

/* ----------------------------------------------------------------------------------------------- four: torn cards */

/** Half of a torn card: `card` is which of the four, `half` which end of it. */
export interface Half {
  card: number;
  half: 0 | 1;
}

/** Four cards torn together and one packet of halves dropped on the other. */
export const tornStack = (): Half[] => Array.from({ length: 8 }, (_, i) => ({ card: i % 4, half: i < 4 ? 0 : 1 }));

/** Lift `n` off the top and push them in with `above` of the remaining cards over them. */
export function bury<T>(pack: readonly T[], n: number, above: number): T[] {
  const rest = pack.slice(n);
  if (above < 1 || above > rest.length - 1) throw new Error('that is not the middle');
  return [...rest.slice(0, above), ...pack.slice(0, n), ...rest.slice(above)];
}

/** One to the bottom, one thrown away, until a single card is left. */
export function lastOneLeft<T>(pack: readonly T[]): { gone: T[]; last: T } {
  const p = [...pack];
  const gone: T[] = [];
  while (p.length > 1) {
    p.push(p.shift()!);
    gone.push(p.shift()!);
  }
  return { gone, last: p[0] };
}

export interface TornChoices {
  /** Cards moved from top to bottom at the start, one for each letter typed. */
  letters: number;
  /** Cards left above the first three when they are buried. */
  slot: number;
  /** How many to bury next, and where. */
  more: number;
  moreSlot: number;
  /** How many to throw away. */
  thrown: number;
}

/** Every route through the torn cards: 576 of them, with letters counted by what they leave over in fours. */
export function tornRoutes(): TornChoices[] {
  const out: TornChoices[] = [];
  for (let letters = 0; letters < 4; letters++)
    for (let slot = 1; slot <= 4; slot++)
      for (let more = 1; more <= 3; more++)
        for (let moreSlot = 1; moreSlot <= 6 - more; moreSlot++)
          for (let thrown = 1; thrown <= 3; thrown++) out.push({ letters, slot, more, moreSlot, thrown });
  return out;
}

export const SPELL = 'NOTHING';

/** Walk one route from start to finish, with the same moves the table makes. */
export function playTorn(c: TornChoices): { aside: Half; last: Half } {
  let p = cut(tornStack(), mod(c.letters, 8));
  p = bury(p, 3, c.slot);
  const aside = p.shift()!;
  p = bury(p, c.more, c.moreSlot);
  p = p.slice(c.thrown);
  p = cut(p, SPELL.length % p.length);
  return { aside, last: lastOneLeft(p).last };
}
