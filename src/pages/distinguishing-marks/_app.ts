import { Book } from './_book';
import { fillObservations } from './_obs';
import { grainMask, paintPapers } from './_paper';
import { issue, viz, type Passport } from './_passport';
import { engrave } from './_portrait';
import { fingerprint, probe, type Probe } from './_probe';

function spreadLabel(spread: number, leaves: number): string {
  if (spread === 0) return 'Closed';
  if (spread === 1) return 'Inside cover · 1';
  if (spread === leaves) return `${2 * leaves - 2} · Back cover`;
  return `${2 * spread - 2} · ${2 * spread - 1}`;
}

function fillData(root: HTMLElement, pp: Passport): void {
  const set = (key: string, text: string) => {
    for (const el of root.querySelectorAll<HTMLElement>(`[data-f="${key}"]`)) el.textContent = text;
  };
  set('number', pp.number);
  set('surname', pp.surname);
  set('given', pp.given);
  set('nationality', pp.nationality);
  set('born', viz(pp.born));
  set('sex', 'X');
  set('place', pp.place);
  set('issued', viz(pp.issued));
  set('authority', pp.authority);
  set('expires', viz(pp.expires));
  set('height', pp.height);
  set('eyes', pp.eyes);
  set('signature', pp.signature);

  const lines = root.querySelectorAll<HTMLElement>('[data-mrz] .mrz-line');
  pp.mrz.forEach((text, i) => {
    const line = lines[i];
    if (!line) return;
    line.replaceChildren(
      ...[...text].map((ch) => {
        const span = document.createElement('span');
        span.textContent = ch;
        return span;
      }),
    );
  });
  root.querySelector('[data-mrz]')?.setAttribute('aria-label', `Machine-readable zone: ${pp.mrz.join(' ')}`);
}

function drawPortraits(root: HTMLElement): void {
  const portrait = root.querySelector<HTMLCanvasElement>('[data-portrait]');
  const ghost = root.querySelector<HTMLCanvasElement>('[data-ghost]');
  if (portrait) engrave(portrait, { lines: 74, ink: '#26232a', ground: '#e6e4de' });
  if (ghost) engrave(ghost, { lines: 44, ink: '#5c7096', ground: 'rgba(0,0,0,0)', cutoff: 0.8 });
}

export function start(root: HTMLElement): void {
  const bookEl = root.querySelector<HTMLElement>('[data-book]')!;
  const prev = root.querySelector<HTMLButtonElement>('[data-prev]')!;
  const next = root.querySelector<HTMLButtonElement>('[data-next]')!;
  const where = root.querySelector<HTMLElement>('[data-where]')!;
  const uv = root.querySelector<HTMLButtonElement>('[data-uv]')!;

  const grain = grainMask();
  if (grain) root.style.setProperty('--dm-grain', `url(${grain})`);

  const book = new Book(root, bookEl, (spread) => {
    where.textContent = spreadLabel(spread, book.n);
    prev.disabled = spread <= 0;
    next.disabled = spread >= book.n;
    root.dataset.spread = String(spread);
  });
  prev.addEventListener('click', () => book.prev());
  next.addEventListener('click', () => book.next());
  uv.addEventListener('click', () => {
    const on = root.dataset.lamp !== 'on';
    root.dataset.lamp = on ? 'on' : 'off';
    uv.setAttribute('aria-pressed', String(on));
  });

  // The cover's foil and the data page's hologram follow the pointer.
  let sheenFrame = 0;
  let px = 0.5;
  let py = 0.5;
  root.addEventListener('pointermove', (e) => {
    px = e.clientX / innerWidth;
    py = e.clientY / innerHeight;
    if (sheenFrame) return;
    sheenFrame = requestAnimationFrame(() => {
      sheenFrame = 0;
      root.style.setProperty('--sheen', `${(15 + px * 70).toFixed(1)}%`);
      root.style.setProperty('--hx', (px * 2 - 1).toFixed(3));
      root.style.setProperty('--hy', (py * 2 - 1).toFixed(3));
    });
  });

  const state: { probe?: Probe; passport?: Passport; hash?: string } = {};
  const pageWidth = () => bookEl.offsetWidth;
  let paintedAt = 0;
  const repaint = () => {
    const w = pageWidth();
    if (Math.abs(w - paintedAt) > 24) {
      paintedAt = w;
      paintPapers(root, w);
    }
    drawPortraits(root);
  };

  void (async () => {
    await document.fonts?.ready;
    paintedAt = pageWidth();
    paintPapers(root, paintedAt);
    const p = await probe();
    const hash = await fingerprint(p);
    const pp = issue(p, hash);
    Object.assign(state, { probe: p, passport: pp, hash });
    fillData(root, pp);
    fillObservations(root, p, pp, hash);
    drawPortraits(root);
    root.dataset.ready = 'true';
  })();

  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(repaint, 180);
  });

  (window as unknown as { __dm: unknown }).__dm = { book, state };
}
