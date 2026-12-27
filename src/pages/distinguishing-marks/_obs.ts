// The observation pages: every reading the passport is built from, typed up
// with a line on what it gives away. Entries marked † went into the number.

import type { Passport } from './_passport';
import type { Probe } from './_probe';

interface Entry {
  label: string;
  value: string | Node;
  gloss?: string;
  hashed?: boolean;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls: string,
  content?: string | Node | (string | Node)[],
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  if (content !== undefined) e.append(...(Array.isArray(content) ? content : [content]));
  return e;
}

function img(src: string, cls: string, alt: string): HTMLImageElement {
  const i = document.createElement('img');
  i.src = src;
  i.alt = alt;
  i.className = cls;
  return i;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const yes = (b: boolean) => (b ? 'yes' : 'no');
const permWord: Record<string, string> = { prompt: 'not asked', granted: 'allowed', denied: 'blocked' };

function gb(bytes: number): string {
  const g = bytes / 1024 ** 3;
  return g >= 10 ? `${Math.round(g)} GB` : g >= 1 ? `${g.toFixed(1)} GB` : `${Math.round(bytes / 1024 ** 2)} MB`;
}

function pages(p: Probe, pp: Passport, hash: string): Record<string, Entry[]> {
  const g = p.generics;
  const physW = Math.round(p.screenW * p.dpr);
  const physH = Math.round(p.screenH * p.dpr);
  const taskbar = p.screenH - p.availH;
  const side = p.screenW - p.availW;
  const hour = p.hourCycle === 'h23' || p.hourCycle === 'h24' ? '24-hour' : p.hourCycle ? '12-hour' : '';

  const emoji = el('span', 'ob-emoji', [
    img(p.emojiImage, 'ob-emoji-img', 'Your system’s neutral face'),
    ` most likely ${p.emoji}`,
  ]);
  const spec = el('span', 'ob-spec', [
    img(p.canvasImage, 'ob-spec-img', 'The text and shapes this page drew'),
    el('span', 'ob-hash', p.canvasHash.slice(0, 24) + '…'),
  ]);

  const families = ['serif', 'sans-serif', 'monospace', 'fantasy', 'system-ui']
    .map((f) => `${f} → ${g[f] ?? '?'}`)
    .join(' · ');

  // Voice names run long ("Microsoft Aria Online (Natural) - English (United States)"); keep the first two, trimmed.
  const short = (v: string) =>
    v.replace(/^(Microsoft|Google|Apple)\s+/, '').replace(/\s*\((Natural|Enhanced|Premium)\)/, '');
  const voices = p.voices.length
    ? `${plural(p.voices.length, 'voice')}, ${p.voices.length > 2 ? 'among them ' : ''}${p.voices.slice(0, 2).map(short).join('; ')}`
    : 'none offered';

  const devices = p.devices
    ? [
        `microphone: ${yes(p.devices.audioinput > 0)}`,
        `camera: ${yes(p.devices.videoinput > 0)}`,
        `speakers: ${p.devices.audiooutput > 0 ? 'yes' : 'not said'}`,
      ].join(' · ')
    : 'not offered';
  const perms = Object.keys(p.permissions).length
    ? Object.entries(p.permissions)
        .map(([k, v]) => `${k === 'geolocation' ? 'location' : k}: ${permWord[v] ?? v}`)
        .join(' · ')
    : 'not offered';

  return {
    face: [
      {
        label: 'Portrait',
        value: emoji,
        gloss:
          'Your system’s neutral face, as its own emoji font draws it. Every platform draws it differently, and a page can tell them apart from the pixels.',
      },
      {
        label: 'Signature',
        value: g.cursive
          ? `font-family: cursive → ${g.cursive}`
          : 'font-family: cursive → a face this page couldn’t name',
        gloss: 'Asked for handwriting, your browser chose this.',
      },
      {
        label: 'Specimen',
        value: spec,
        gloss:
          'Drawn out of sight and read back as pixels. Fonts, smoothing, and graphics hardware all leave marks in the result.',
        hashed: true,
      },
      { label: 'Families', value: families, gloss: 'What the generic font names resolve to on this machine.' },
    ],
    machine: [
      {
        label: 'Browser',
        value: `${p.brand} ${p.fullVersion} · ${p.engine}`,
        gloss: 'From the browser’s own report of itself.',
        hashed: true,
      },
      {
        label: 'System',
        value: [p.os, p.osVersion, p.arch ? `· ${p.arch}` : '', p.mobile ? '· mobile' : ''].filter(Boolean).join(' '),
        hashed: true,
      },
      {
        label: 'Processor',
        value: p.cores ? `${p.cores} logical cores${p.memory ? ` · ${p.memory} GB of memory` : ''}` : 'not offered',
        gloss: p.memory ? 'The browser rounds the memory figure before a page sees it.' : undefined,
        hashed: true,
      },
      {
        label: 'Graphics',
        value: p.gpu ?? 'not offered',
        gloss: 'The graphics hardware by name, as WebGL reports it.',
        hashed: true,
      },
      { label: 'WebGPU', value: p.webgpu ?? 'not offered' },
      { label: 'Touch', value: p.touch ? plural(p.touch, 'touch point') : 'no touch screen', hashed: true },
    ],
    screen: [
      {
        label: 'Display',
        value: `${p.screenW} × ${p.screenH} at ${+p.dpr.toFixed(2)}× · ${physW} × ${physH} device pixels`,
        gloss: 'Your height on the data page.',
      },
      {
        label: 'Taskbar',
        value:
          taskbar > 0 || side > 0
            ? [taskbar > 0 ? `${taskbar} px tall` : '', side > 0 ? `${side} px wide` : ''].filter(Boolean).join(' · ')
            : 'none showing',
        gloss: 'The difference between the screen and the part of it windows may use.',
      },
      {
        label: 'Toolbars',
        value: p.toolbar !== null ? `${p.toolbar} px` : 'not offered',
        gloss: 'How much of the window your browser’s own bars take up.',
      },
      {
        label: 'Colour',
        value: `${p.depth}-bit · ${p.gamut}${p.hdr ? ' · HDR' : ''}`,
        gloss: 'Your eyes on the data page.',
        hashed: true,
      },
      { label: 'Refresh', value: p.refreshHz ? `about ${p.refreshHz} frames a second` : 'not measured' },
      {
        label: 'Settings',
        value: `${p.prefs.scheme} scheme · ${p.prefs.motion} motion · ${p.prefs.contrast} contrast${p.prefs.forced ? ' · forced colours' : ''} · ${p.prefs.pointer} pointer`,
      },
    ],
    place: [
      {
        label: 'Time zone',
        value: `${p.timeZone} · ${p.offset}`,
        gloss: 'Your place of birth on the data page. No permission needed.',
        hashed: true,
      },
      { label: 'Locale', value: `${p.locale} · ${p.sampleDate} · ${p.sampleNumber}` },
      {
        label: 'Languages',
        value: p.languages.join(', '),
        gloss: 'In the order you’d rather read them.',
        hashed: true,
      },
      {
        label: 'Calendar',
        value: [`${p.calendar} calendar`, `${p.numbering} digits`, hour && `${hour} clock`].filter(Boolean).join(' · '),
      },
      {
        label: 'Keyboard',
        value: p.keyboard ?? 'not offered by this browser',
        gloss: p.keyboard ? 'Which letter each key types, read from the layout.' : undefined,
        hashed: true,
      },
      { label: 'Voices', value: voices, gloss: 'The speech voices installed, by name.' },
    ],
    more: [
      {
        label: 'Sound',
        value: p.audio ? p.audio.slice(0, 18) : 'not offered',
        gloss: 'A tone run through a compressor, never played: the sum of what came out.',
        hashed: true,
      },
      { label: 'Arithmetic', value: `tan(−1e300) = ${p.math}`, hashed: true },
      { label: 'Clock', value: `ticks every ${p.timer}` },
      {
        label: 'Battery',
        value: p.battery
          ? `${Math.round(p.battery.level * 100)}% · ${p.battery.charging ? 'charging' : 'not charging'}`
          : 'not offered',
      },
      {
        label: 'Network',
        value: p.connection
          ? [
              p.connection.type,
              p.connection.downlink ? `about ${p.connection.downlink} Mb/s` : '',
              p.connection.rtt ? `${p.connection.rtt} ms round trip` : '',
              p.connection.saveData ? 'data saver on' : '',
            ]
              .filter(Boolean)
              .join(' · ') || 'not said'
          : 'not offered',
      },
      { label: 'Storage', value: p.quota ? `room for ${gb(p.quota)} here` : 'not offered' },
      { label: 'Devices', value: devices },
      { label: 'Permissions', value: perms },
      {
        label: 'Signals',
        value: `Do Not Track ${p.dnt === '1' ? 'on' : p.dnt === '0' ? 'off' : 'unset'} · Privacy Control ${p.gpc === null ? 'unset' : p.gpc ? 'on' : 'off'} · cookies ${p.cookies ? 'on' : 'off'}`,
      },
      {
        label: 'Number',
        value: `${pp.number}, from the SHA-256 of the † readings: ${hash.slice(0, 16)}…`,
        gloss: p.brave
          ? 'Brave adds noise to drawing and sound readings, so this number changes between sessions.'
          : 'It carries your browser’s version, so it changes when the browser updates.',
      },
    ],
  };
}

export function fillObservations(root: HTMLElement, p: Probe, pp: Passport, hash: string): void {
  const all = pages(p, pp, hash);
  let n = 1;
  for (const list of root.querySelectorAll<HTMLOListElement>('[data-obs]')) {
    const id = list.dataset.obs!;
    list.replaceChildren();
    if (id === 'fonts') {
      list.append(
        el(
          'li',
          'ob-intro',
          `${p.fonts.length} of the ${p.fontCandidates} typefaces this page asked about are installed. It found them by measuring a line of text in each and watching for a change in width. Each name is set in its own face. †`,
        ),
      );
      const grid = el('li', 'ob-fonts');
      for (const f of p.fonts) {
        const s = el('span', 'ob-font', f);
        s.style.fontFamily = `"${f}", var(--font-dm-type)`;
        grid.append(s);
      }
      list.append(grid);
      continue;
    }
    for (const e of all[id] ?? []) {
      const body = el('div', 'ob-body', [el('span', 'ob-v', e.value)]);
      if (e.gloss) body.append(el('span', 'ob-g', e.gloss));
      list.append(
        el('li', 'ob', [
          el('span', 'ob-n', String(n++)),
          el('span', 'ob-l', `${e.label}${e.hashed ? ' †' : ''}`),
          body,
        ]),
      );
    }
  }
}
