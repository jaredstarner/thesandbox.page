// The Lantern Lake Ring: who is in it, in ring order, and where each site lives.
// Every member page links to the one before and after it, the way a webring's
// navigation snippet did; the hub at /lantern-lake/ lists them all.

export const BASE = '/lantern-lake/';

export interface Member {
  /** The user directory, served at /lantern-lake/~<id>/. */
  id: string;
  /** The site's own title, as its owner wrote it. */
  title: string;
  owner: string;
  /** The ringmaster's one-line description on the hub's member list. */
  blurb: string;
  /** What the hit counter said before you arrived. */
  hits: number;
  updated: string;
}

export const MEMBERS: Member[] = [
  {
    id: 'library',
    title: 'Lantern Lake Public Library',
    owner: 'the library staff',
    blurb: 'Hours, the new books shelf, story hour, and the Internet terminals (30 minutes, please).',
    hits: 8113,
    updated: 'December 29, 1999',
  },
  {
    id: 'dot',
    title: "Dot's Kitchen",
    owner: 'Dorothy Engstrom',
    blurb: 'Seventy years of Lantern Lake cooking: hotdish, lefse, bars, and the famous meat pie.',
    hits: 2944,
    updated: 'December 28, 1999',
  },
  {
    id: 'marlene',
    title: "Marlene's Quilt Corner",
    owner: 'Marlene Haugen',
    blurb: 'Free block patterns, the Quilt of the Month, and pictures from the Christmas quilt show.',
    hits: 5260,
    updated: 'December 29, 1999',
  },
  {
    id: 'hank',
    title: 'The Lantern Lake & Northern',
    owner: 'Hank Sorensen',
    blurb: 'An HO scale model of the town as it was in 1956, when the trains still stopped here.',
    hits: 12390,
    updated: 'December 30, 1999',
  },
  {
    id: 'biscuit',
    title: 'PLEASE HELP FIND BISCUIT',
    owner: 'Maya Lindgren (age 10)',
    blurb: 'Our newest member. Biscuit has been missing since Sunday. Please read Maya’s page and keep an eye out.',
    hits: 211,
    updated: 'December 31, 1999',
  },
  {
    id: 'deadbatteries',
    title: 'DEAD BATTERIES',
    owner: 'Kyle, Becca, and Josh',
    blurb: 'Lantern Lake’s own rock band. Playing the Midnight Skate tonight!',
    hits: 666,
    updated: 'December 30, 1999',
  },
  {
    id: 'tommy',
    title: "Tommy's Space Page",
    owner: 'Tommy Vang',
    blurb: 'Astronomy, UFOs, and an observing log kept from the end of the public dock.',
    hits: 3141,
    updated: 'December 31, 1999',
  },
  {
    id: 'sven',
    title: "Sven's Bait & Tackle",
    owner: 'Sven Nygaard',
    blurb: 'Ice report, minnows, fish house rentals, and the LakeCam, live from the shop roof.',
    hits: 1877,
    updated: 'December 31, 1999',
  },
  {
    id: 'earl',
    title: 'IS LANTERN LAKE Y2K READY?',
    owner: 'Earl Pruitt',
    blurb: 'Earl’s Y2K preparedness page. Countdown, checklists, and a lot of capital letters.',
    hits: 19999,
    updated: 'December 31, 1999',
  },
];

export const siteUrl = (id: string) => `${BASE}~${id}/`;

export function neighbours(id: string): { prev: Member; next: Member } {
  const i = MEMBERS.findIndex((m) => m.id === id);
  if (i < 0) throw new Error(`Unknown ring member: ${id}`);
  const n = MEMBERS.length;
  return { prev: MEMBERS[(i - 1 + n) % n], next: MEMBERS[(i + 1) % n] };
}

export function member(id: string): Member {
  const m = MEMBERS.find((x) => x.id === id);
  if (!m) throw new Error(`Unknown ring member: ${id}`);
  return m;
}
