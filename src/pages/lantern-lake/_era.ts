// The ring's shared page script: images arriving over the modem, hit counters,
// the ring's Random link, guestbooks, and whether Biscuit has been found yet.
// Everything it remembers stays in this browser's localStorage.

import { img } from './_pix';
import { MEMBERS, siteUrl } from './_ring';
import { counterDigit, type CounterStyle } from './_sprites';

export const store = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string): void {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* storage blocked: nothing is remembered */
    }
  },
};

// ---------------------------------------------------------------------------
// Images arrive one after another, top to bottom, at roughly modem speed.
// A page seen before this session comes out of the "cache" almost at once.

function dialUp(): void {
  const imgs = [...document.querySelectorAll<HTMLImageElement>('.ll img.dl')];
  if (!imgs.length) return;
  const key = `ll.seen.${location.pathname}`;
  let cached = false;
  try {
    cached = sessionStorage.getItem(key) === '1';
    sessionStorage.setItem(key, '1');
  } catch {
    /* no session storage: always the slow way */
  }
  let t = cached ? 40 : 300;
  for (const im of imgs) {
    const w = im.width || 32;
    const h = im.height || 32;
    const area = w * h;
    const dur = cached ? 0.12 : Math.min(1.8, 0.2 + area / 70000);
    const steps = cached ? 2 : Math.max(3, Math.min(24, Math.round(h / 10)));
    window.setTimeout(() => {
      im.style.setProperty('--dl-dur', `${dur}s`);
      im.style.setProperty('--dl-steps', String(steps));
      im.classList.add('in');
    }, t);
    t = Math.min(t + dur * (cached ? 100 : 650), 4200);
  }
}

// ---------------------------------------------------------------------------
// Hit counters count this browser's visits on top of the number they had.

function counters(): void {
  for (const c of document.querySelectorAll<HTMLElement>('.ll-counter')) {
    const site = c.dataset.site ?? 'x';
    const key = `ll.hits.${site}`;
    const visits = (Number(store.get(key)) || 0) + 1;
    store.set(key, String(visits));
    const value = Number(c.dataset.base) + visits;
    const digits = Number(c.dataset.digits) || 6;
    const scale = Number(c.dataset.scale) || 1;
    const look = (c.dataset.look ?? 'odometer') as CounterStyle;
    const text = String(value).padStart(digits, '0');
    c.replaceChildren(
      ...[...text].map((d) => {
        const i = img(counterDigit(d, look), scale);
        const el = document.createElement('img');
        el.src = i.src;
        el.width = i.width;
        el.height = i.height;
        el.alt = '';
        return el;
      }),
    );
    c.setAttribute('aria-label', `${value} visitors`);
    const you = document.querySelector<HTMLElement>(`[data-you="${site}"]`);
    if (you) you.textContent = value.toLocaleString('en-US');
  }
}

// ---------------------------------------------------------------------------
// The ring's Random link picks any other member.

function randomLinks(): void {
  for (const a of document.querySelectorAll<HTMLAnchorElement>('a[data-random]')) {
    a.addEventListener('click', () => {
      const others = MEMBERS.filter((m) => m.id !== a.dataset.random);
      const m = others[Math.floor(Math.random() * others.length)];
      a.href = siteUrl(m.id);
    });
  }
}

// ---------------------------------------------------------------------------
// Found or not. The class is set before first paint by the inline script in
// _Era.astro; here the finder's name goes wherever a page asks for it.

export function finderName(): string {
  return store.get('ll.name')?.trim() || 'a visitor to our page';
}

function found(): void {
  if (!store.get('ll.found')) return;
  document.documentElement.classList.add('ll-found');
  for (const el of document.querySelectorAll<HTMLElement>('[data-finder]')) el.textContent = finderName();
}

// ---------------------------------------------------------------------------
// Guestbooks: the entries the owner's friends left are in the page; what you
// sign is kept here, in this browser, and shown first.

interface Signed {
  name: string;
  from: string;
  url: string;
  msg: string;
  rating: string;
  at: number;
}

const stamp = (t: number) => {
  // The guestbook CGI's own date line: "Sat Jan 02 06:40:12 2027".
  const d = new Date(t);
  const day = d.toLocaleString('en-US', { weekday: 'short' });
  const mon = d.toLocaleString('en-US', { month: 'short' });
  const two = (n: number) => String(n).padStart(2, '0');
  return `${day} ${mon} ${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())} ${d.getFullYear()}`;
};

function entryNode(e: Signed, template: HTMLTemplateElement): DocumentFragment {
  const node = template.content.cloneNode(true) as DocumentFragment;
  const set = (sel: string, text: string) => {
    const el = node.querySelector<HTMLElement>(sel);
    if (el) el.textContent = text;
  };
  set('[data-f=name]', e.name || 'Anonymous');
  set('[data-f=from]', e.from || 'the Internet');
  set('[data-f=msg]', e.msg);
  set('[data-f=date]', stamp(e.at));
  set('[data-f=rating]', e.rating ? `${e.rating}/10` : '');
  const link = node.querySelector<HTMLAnchorElement>('[data-f=url]');
  if (link) {
    const url = e.url.trim();
    if (/^https?:\/\/[^\s"'<>]+$/i.test(url)) {
      link.href = url;
      link.textContent = url;
      link.rel = 'nofollow noopener';
    } else link.closest('[data-f=urlrow]')?.remove();
  }
  if (!e.rating) node.querySelector('[data-f=ratingrow]')?.remove();
  return node;
}

function guestbooks(): void {
  for (const gb of document.querySelectorAll<HTMLElement>('[data-guestbook]')) {
    const site = gb.dataset.guestbook ?? 'x';
    const key = `ll.gb.${site}`;
    const list = gb.querySelector<HTMLElement>('[data-signed]');
    const template = gb.querySelector<HTMLTemplateElement>('template[data-entry]');
    const form = gb.querySelector<HTMLFormElement>('form');
    const count = gb.querySelector<HTMLElement>('[data-count]');
    if (!list || !template || !form) continue;
    const read = (): Signed[] => {
      try {
        const v = JSON.parse(store.get(key) ?? '[]');
        return Array.isArray(v) ? (v as Signed[]) : [];
      } catch {
        return [];
      }
    };
    const draw = () => {
      const all = read();
      list.replaceChildren(...all.map((e) => entryNode(e, template)).reverse());
      if (count) count.textContent = String(Number(count.dataset.count) + all.length);
    };
    draw();
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const data = new FormData(form);
      const field = (n: string, max: number) => String(data.get(n) ?? '').slice(0, max);
      const e: Signed = {
        name: field('name', 60),
        from: field('from', 60),
        url: field('url', 120),
        msg: field('msg', 1200),
        rating: field('rating', 2),
        at: Date.now(),
      };
      if (!e.msg.trim()) {
        window.alert('Please write something in the comments box!');
        return;
      }
      if (e.name.trim()) store.set('ll.name', e.name.trim());
      const all = read();
      all.push(e);
      store.set(key, JSON.stringify(all.slice(-40)));
      form.reset();
      draw();
      const thanks = gb.querySelector<HTMLElement>('[data-thanks]');
      if (thanks) {
        thanks.hidden = false;
        thanks.scrollIntoView({ block: 'nearest' });
      }
      list.scrollIntoView({ block: 'start' });
    });
  }
}

found();
counters();
randomLinks();
guestbooks();
dialUp();
