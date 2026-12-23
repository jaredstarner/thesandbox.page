// One day's paper: the English Wikipedia's front page, as its featured feed
// gives it, gathered into the stories a broadsheet prints. Text only; the
// page sets it (_set.ts).

export interface Picture {
  src: string;
  width: number;
  height: number;
  caption: string;
  credit: string;
  href: string;
}

export interface Edition {
  /** The front page's date, YYYY-MM-DD. Wikipedia turns its front page over at midnight UTC. */
  date: string;
  lead: { title: string; description: string; paras: string[]; href: string; image?: Picture };
  /** "Did you know" hooks, each starting "… that". Only the current day's feed carries them. */
  dyk: string[];
  otd: { year: number; text: string }[];
  mostread?: { date: string; articles: { title: string; views: number; extract: string; href: string }[] };
  picture?: Picture;
}

const FEED = 'https://en.wikipedia.org/api/rest_v1/feed/featured/';
const ACTION = 'https://en.wikipedia.org/w/api.php';

/** Wikipedia's current front-page date: today in UTC. */
export function frontPageDate(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function shiftDate(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

async function getJson(url: string, ms = 9000): Promise<unknown> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctl.signal });
    if (!res.ok) throw new Error(`${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

const tidy = (s: string) =>
  s
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const bareUrl = (u: string) => u.split('?')[0];

/** Text of a fragment of feed HTML, parsed inertly. */
function textOf(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return tidy(doc.body.textContent ?? '');
}

/** Cut to about n words, at a sentence end when one falls in the back half. */
export function trimWords(s: string, n: number): string {
  const words = s.split(' ');
  if (words.length <= n) return s;
  const cut = words.slice(0, n).join(' ');
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '));
  if (end > cut.length * 0.5) return cut.slice(0, end + 1);
  return `${cut.replace(/[,;:]$/, '')}…`;
}

interface FeedImage {
  source: string;
  width: number;
  height: number;
}
interface FeedArticle {
  titles?: { normalized?: string; canonical?: string };
  description?: string;
  extract?: string;
  views?: number;
  thumbnail?: FeedImage;
  content_urls?: { desktop?: { page?: string } };
}
interface Feed {
  tfa?: FeedArticle;
  dyk?: { html: string }[];
  onthisday?: { year: number; text: string }[];
  mostread?: { date: string; articles: FeedArticle[] };
  image?: {
    title?: string;
    thumbnail?: FeedImage;
    description?: { text?: string };
    artist?: { text?: string };
    license?: { type?: string };
  };
}

const feedUrl = (date: string) => FEED + date.replace(/-/g, '/');
/** Links are built here from titles, never taken whole from the feed. */
const pageUrl = (a: FeedArticle) =>
  `https://en.wikipedia.org/wiki/${encodeURIComponent((a.titles?.canonical ?? '').replace(/ /g, '_'))}`;
const filePage = (file: string) =>
  `https://commons.wikimedia.org/wiki/${encodeURIComponent(file.replace(/ /g, '_')).replace(/%3A/i, ':')}`;
/** Only pictures served from Wikimedia's own image hosts. */
const imageUrl = (u: string) => {
  const src = bareUrl(u);
  return /^https:\/\/(upload|thumb)\.wikimedia\.org\/wikipedia\/commons\//.test(src) ? src : '';
};

/** The lead section of an article as plain paragraphs. */
async function leadSection(canonical: string): Promise<string[]> {
  const q = new URLSearchParams({
    action: 'query',
    format: 'json',
    formatversion: '2',
    origin: '*',
    prop: 'extracts',
    exintro: '1',
    explaintext: '1',
    redirects: '1',
    titles: canonical.replace(/_/g, ' '),
  });
  const data = (await getJson(`${ACTION}?${q}`)) as { query?: { pages?: { extract?: string }[] } };
  const text = data.query?.pages?.[0]?.extract ?? '';
  return text
    .split('\n')
    .map(tidy)
    .filter((p) => p.length > 0);
}

/** Keep the lead to about 520 words, whole paragraphs, at least one. */
function fitLead(paras: string[]): string[] {
  const out: string[] = [];
  let count = 0;
  for (const p of paras) {
    const n = p.split(' ').length;
    if (out.length > 0 && count + n > 520) break;
    out.push(out.length === 0 ? trimWords(p, 520) : p);
    count += n;
  }
  return out;
}

function picture(img: Feed['image']): Picture | undefined {
  const t = img?.thumbnail;
  const src = t?.source ? imageUrl(t.source) : '';
  if (!t || !src) return undefined;
  const artist = tidy(img?.artist?.text ?? '');
  const licence = img?.license?.type ?? '';
  return {
    src,
    width: t.width,
    height: t.height,
    caption: trimWords(tidy(img?.description?.text ?? ''), 40),
    credit: [artist.length > 60 ? `${artist.slice(0, 58)}…` : artist, licence].filter(Boolean).join(', '),
    href: img?.title ? filePage(img.title) : '',
  };
}

function mostRead(feed: Feed): Edition['mostread'] {
  const mr = feed.mostread;
  if (!mr?.articles?.length) return undefined;
  const articles = mr.articles
    .filter((a) => {
      const t = a.titles?.normalized ?? '';
      return t && !/^(Special|Wikipedia|Portal|File|Help):/.test(t) && t !== 'Main Page';
    })
    .slice(0, 8)
    .map((a) => ({
      title: a.titles?.normalized ?? '',
      views: a.views ?? 0,
      extract: trimWords(tidy(a.extract ?? ''), 48),
      href: pageUrl(a),
    }));
  return articles.length ? { date: mr.date.replace(/Z$/, ''), articles } : undefined;
}

/**
 * Gather the paper for a date. Today's feed has no "most read" until the day's
 * page views are counted, so that comes from the day before's feed.
 */
export async function loadEdition(date: string, mostreadDate?: string): Promise<Edition> {
  // A shared poem names the most-read list it was made from, which comes in
  // the feed for the day after it.
  const mrFeed = mostreadDate ? shiftDate(mostreadDate, 1) : shiftDate(date, -1);
  const [feed, prev] = await Promise.all([
    getJson(feedUrl(date)) as Promise<Feed>,
    (getJson(feedUrl(mrFeed)) as Promise<Feed>).catch(() => null),
  ]);
  const tfa = feed.tfa;
  if (!tfa?.titles?.canonical) throw new Error('no featured article');
  let paras: string[] = [];
  try {
    paras = await leadSection(tfa.titles.canonical);
  } catch {
    paras = [];
  }
  if (paras.length === 0 && tfa.extract) paras = [tidy(tfa.extract)];
  const title = tfa.titles.normalized ?? tfa.titles.canonical.replace(/_/g, ' ');
  const lead: Edition['lead'] = {
    title,
    description: tidy(tfa.description ?? ''),
    paras: fitLead(paras),
    href: pageUrl(tfa),
  };
  const th = tfa.thumbnail;
  // Only pictures from Commons, which are all freely licensed.
  const thumb = th?.source ? imageUrl(th.source) : '';
  if (th && thumb) {
    const file = decodeURIComponent(thumb.split('/').pop() ?? '');
    lead.image = {
      src: thumb,
      width: th.width,
      height: th.height,
      caption: title,
      credit: 'Wikimedia Commons',
      href: filePage(`File:${file}`),
    };
  }
  return {
    date,
    lead,
    dyk: (feed.dyk ?? []).map((d) => textOf(d.html).replace(/^\.\.\./, '…')).filter((d) => d.length > 0),
    otd: (feed.onthisday ?? []).slice(0, 12).map((o) => ({ year: o.year, text: tidy(o.text) })),
    mostread: mostreadDate
      ? prev
        ? mostRead(prev)
        : undefined
      : (mostRead(feed) ?? (prev ? mostRead(prev) : undefined)),
    picture: picture(feed.image),
  };
}
