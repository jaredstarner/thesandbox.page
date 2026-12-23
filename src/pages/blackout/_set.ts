// Sets an edition as a broadsheet. Every printed word becomes its own span, so
// the marker and the pencil can find it; the spaces stay plain text, so the
// browser still justifies, hyphenates, and wraps the columns itself.

import type { Edition, Picture } from './_edition';

export interface Word {
  i: number;
  el: HTMLSpanElement;
  text: string;
  /** Index into SetPaper.blocks. */
  block: number;
  /** The box that sets this word's lines: a grid cell, a set of columns, or the story. */
  group: HTMLElement;
}

export interface SetPaper {
  words: Word[];
  /** The stories, each the positioning box for its own layer of ink. */
  blocks: HTMLElement[];
  /** Photo boxes waiting for their halftone. */
  photos: { box: HTMLElement; picture: Picture }[];
  /** A fingerprint of the words in order, so a shared poem knows its page. */
  checksum: number;
}

const DAY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const FULL = new Intl.DateTimeFormat('en-GB', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const COUNT = new Intl.NumberFormat('en-GB');

const asDate = (iso: string) => new Date(`${iso}T12:00:00Z`);
export const dayMonth = (iso: string) => DAY.format(asDate(iso));
export const longDate = (iso: string) => FULL.format(asDate(iso));

export function fnv1a(parts: string[]): number {
  let h = 0x811c9dc5;
  for (const part of parts) {
    for (let k = 0; k < part.length; k++) {
      h ^= part.charCodeAt(k);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    h ^= 1;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, parent?: HTMLElement) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (parent) parent.append(node);
  return node;
}

/** Links only to Wikipedia and Commons. */
function link(parent: HTMLElement, href: string, text: string) {
  if (/^https:\/\/(en\.wikipedia|commons\.wikimedia)\.org\/wiki\//.test(href)) {
    const a = el('a', '', parent);
    a.href = href;
    a.textContent = text;
    a.rel = 'noopener';
    a.target = '_blank';
  } else {
    parent.append(text);
  }
}

export function setPaper(sheet: HTMLElement, ed: Edition, credits: HTMLElement): SetPaper {
  const words: Word[] = [];
  const blocks: HTMLElement[] = [];
  const photos: SetPaper['photos'] = [];
  sheet.replaceChildren();
  credits.replaceChildren();

  const block = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string) => {
    const b = el(tag, `story ${cls}`, sheet);
    b.dataset.block = String(blocks.length);
    blocks.push(b);
    return b;
  };

  /** Print text into a node as one span per word. */
  const print = (into: HTMLElement, text: string) => {
    const b = blocks.length - 1;
    const group = into.closest<HTMLElement>('[data-group]') ?? blocks[b];
    const tokens = text.split(/\s+/).filter((t) => t.length > 0);
    tokens.forEach((t, k) => {
      if (k > 0) into.append(' ');
      const span = el('span', 'w', into);
      span.textContent = t;
      span.dataset.i = String(words.length);
      words.push({ i: words.length, el: span, text: t, block: b, group });
    });
    return into;
  };

  const kicker = (parent: HTMLElement, text: string) => print(el('p', 'kicker', parent), text);

  // The lead: today's featured article.
  const lead = block('article', 'lead');
  kicker(lead, "Today's featured article");
  print(el('h2', 'headline', lead), ed.lead.title);
  if (ed.lead.description) print(el('p', 'deck', lead), ed.lead.description);
  const body = el('div', ed.lead.image ? 'lead-body has-portrait' : 'lead-body', lead);
  const cols = el('div', 'cols', body);
  cols.dataset.group = 'columns';
  ed.lead.paras.forEach((p, k) => print(el('p', k === 0 ? 'first' : '', cols), p));
  if (ed.lead.image) {
    const fig = el('figure', 'portrait', body);
    const box = el('div', 'photo', fig);
    box.style.aspectRatio = `${ed.lead.image.width} / ${ed.lead.image.height}`;
    photos.push({ box, picture: ed.lead.image });
    const cap = el('figcaption', 'credit', fig);
    link(cap, ed.lead.image.href, ed.lead.image.credit);
  }

  if (ed.dyk.length) {
    const dyk = block('aside', 'dyk');
    kicker(dyk, 'Did you know');
    const list = el('ol', 'hooks', dyk);
    for (const hook of ed.dyk) print(el('p', '', el('li', '', list)), hook);
  }

  if (ed.picture) {
    const pic = block('figure', 'picture');
    kicker(pic, 'Picture of the day');
    const box = el('div', 'photo', pic);
    box.style.aspectRatio = `${ed.picture.width} / ${ed.picture.height}`;
    photos.push({ box, picture: ed.picture });
    const cap = el('figcaption', '', pic);
    if (ed.picture.caption) print(el('p', 'caption', cap), ed.picture.caption);
    const credit = el('p', 'credit', cap);
    link(credit, ed.picture.href, ed.picture.credit || 'Wikimedia Commons');
  }

  if (ed.otd.length) {
    const otd = block('section', 'almanac');
    kicker(otd, 'On this day');
    print(el('h2', 'headline', otd), dayMonth(ed.date));
    const list = el('ol', 'years', otd);
    list.dataset.group = 'columns';
    for (const o of ed.otd) {
      const p = el('p', '', el('li', '', list));
      print(el('b', 'year', p), String(o.year));
      p.append(' ');
      print(p, o.text);
    }
  }

  if (ed.mostread?.articles.length) {
    const mr = block('section', 'mostread');
    kicker(mr, `Most read on ${dayMonth(ed.mostread.date)}`);
    const list = el('ol', 'ranks', mr);
    ed.mostread.articles.forEach((a, k) => {
      const li = el('li', '', list);
      li.dataset.group = 'cell';
      el('span', 'rank', li).textContent = String(k + 1);
      print(el('h3', '', li), a.title);
      el('p', 'views', li).textContent = `${COUNT.format(a.views)} views`;
      if (a.extract) print(el('p', '', li), a.extract);
    });
  }

  sheet.dataset.dyk = String(ed.dyk.length > 0);
  sheet.dataset.picture = String(Boolean(ed.picture));
  sheet.dataset.mostread = String(Boolean(ed.mostread?.articles.length));

  // Credits, which the marker leaves alone.
  const line = el('p', '', credits);
  line.append(`Text from the front page of the English Wikipedia for ${longDate(ed.date)}, under CC BY-SA 4.0: `);
  link(line, ed.lead.href, ed.lead.title);
  line.append(', Did you know, On this day');
  if (ed.mostread) line.append(', and the most-read list');
  line.append('. Picture of the day: ');
  if (ed.picture) link(line, ed.picture.href, ed.picture.credit || 'Wikimedia Commons');
  else line.append('none today');
  line.append('.');

  return { words, blocks, photos, checksum: fnv1a(words.map((w) => w.text)) };
}
