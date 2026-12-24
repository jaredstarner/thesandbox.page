// /fire-flowers/: the bench and the river wired together. The bench edits one
// shell; Fire sends it up from a barge, and the programme fires a list of them
// from all three. The shell and the programme travel in the page's link.

import { COLOURS, DEFAULT_CODE, EFFECTS, PATTERNS, PRESETS, RING_NAMES, SIZES } from './_shell';
import {
  type Colour,
  type Effect,
  type Pattern,
  type Rise,
  type Shell,
  type Size,
  burnTime,
  clone,
  decode,
  encode,
  fitRing,
  flight,
  geometry,
} from './_shell';
import { BARGES, EYE, Sim } from './_sim';
import { View } from './_view';
import { Sound } from './_sound';
import { drawPlate, drawStar } from './_plate';

const STORE = 'fire-flowers';
const GAP = 2.6;

interface Saved {
  shell: string;
  programme: string[];
}

function load(): { shell: Shell; programme: Shell[] } {
  const hash = new URLSearchParams(location.hash.slice(1));
  const fromHash = hash.get('s');
  const progHash = hash.get('p');
  let saved: Saved | null = null;
  try {
    saved = JSON.parse(localStorage.getItem(STORE) ?? 'null') as Saved | null;
  } catch {
    saved = null;
  }
  const shell = (fromHash && decode(fromHash)) || (saved && decode(saved.shell)) || decode(DEFAULT_CODE)!;
  const list = progHash ? progHash.split('~') : (saved?.programme ?? []);
  const programme = list
    .map((c) => decode(c))
    .filter((s): s is Shell => s !== null)
    .slice(0, 12);
  return { shell, programme };
}

export function start(root: HTMLElement): void {
  const q = <T extends Element>(sel: string) => root.querySelector<T>(sel)!;
  const qa = <T extends Element>(sel: string) => [...root.querySelectorAll<T>(sel)];
  const canvas = q<HTMLCanvasElement>('[data-view]');
  const sky = q<HTMLElement>('[data-sky]');
  const bench = q<HTMLElement>('.bench');
  const caption = q<HTMLElement>('[data-caption]');
  const plate = q<SVGSVGElement>('[data-plate]');
  const starSvg = q<SVGSVGElement>('[data-star]');
  const spec = q<HTMLElement>('[data-spec]');
  const tabs = q<HTMLElement>('[data-ring-tabs]');
  const blurb = q<HTMLElement>('[data-blurb]');
  const layersEl = q<HTMLOListElement>('[data-layers]');
  const palette = q<HTMLElement>('[data-palette]');
  const charge = q<HTMLInputElement>('[data-charge]');
  const progEl = q<HTMLOListElement>('[data-programme]');
  const progEmpty = q<HTMLElement>('[data-programme-empty]');
  const said = q<HTMLElement>('[data-said]');
  const muteBtn = q<HTMLButtonElement>('[data-mute]');
  const params = new URLSearchParams(location.search);
  const debug = params.has('debug');

  let view: View | null = null;
  try {
    view = new View(canvas);
  } catch {
    root.dataset.stage = 'nogl';
  }
  const sim = new Sim(debug ? 1 : undefined);
  const sound = new Sound(EYE);

  const state = load();
  let shell = state.shell;
  let programme = state.programme;
  let ring = 0;
  let layer = 0;
  let nowPlaying = -1;
  let playTimer = 0;
  let captionTimer = 0;

  // Layout ------------------------------------------------------------------

  const layout = () => {
    if (!view) return;
    const wide = matchMedia('(min-width: 900px)').matches;
    const r = sky.getBoundingClientRect();
    const cover = wide ? bench.getBoundingClientRect().width : 0;
    root.style.setProperty('--free-left', `${cover}px`);
    view.resize(r.width, r.height, Math.min(2, devicePixelRatio || 1), cover);
  };
  new ResizeObserver(layout).observe(sky);
  layout();

  // Saving ------------------------------------------------------------------

  const save = () => {
    const codes = programme.map(encode);
    try {
      localStorage.setItem(STORE, JSON.stringify({ shell: encode(shell), programme: codes } satisfies Saved));
    } catch {
      /* private mode */
    }
    const h = new URLSearchParams();
    h.set('s', encode(shell));
    if (codes.length) h.set('p', codes.join('~'));
    history.replaceState(null, '', `${location.pathname}${location.search}#${h.toString().replace(/%7E/gi, '~')}`);
  };

  // The bench ---------------------------------------------------------------

  const setPressed = (els: Element[], pred: (e: HTMLElement) => boolean) => {
    for (const e of els) e.setAttribute('aria-pressed', String(pred(e as HTMLElement)));
  };

  const fmt = (n: number, d = 1) => n.toFixed(d);

  const renderSpec = () => {
    const s = SIZES[shell.size];
    const f = flight(shell.size);
    const stars = shell.rings.reduce((n, _r, i) => n + geometry(shell.size, i).count, 0);
    const dist = Math.hypot(EYE[2], s.height - EYE[1]);
    const rows: [string, string][] = [
      ['Shell', `${s.cm} cm, ${s.mass >= 1 ? `${fmt(s.mass)} kg` : `${Math.round(s.mass * 1000)} g`}`],
      ['Stars', `about ${stars.toLocaleString('en-GB')}`],
      ['Fuse', `${fmt(f.fuse)} s to ${s.height} m`],
      ['Opens', `${s.burst} m across`],
      ['The boom', `${fmt(dist / 343)} s after the light`],
    ];
    spec.replaceChildren(
      ...rows.map(([k, v]) => {
        const d = document.createElement('div');
        const dt = document.createElement('dt');
        dt.textContent = k;
        const dd = document.createElement('dd');
        dd.textContent = v;
        d.append(dt, dd);
        return d;
      }),
    );
  };

  const renderPlate = () => {
    const groups = drawPlate(plate, shell, ring);
    groups.forEach((g, i) => {
      g.addEventListener('click', () => {
        ring = i;
        layer = 0;
        renderRing();
        renderPlate();
      });
    });
  };

  const renderTabs = () => {
    const buttons: HTMLButtonElement[] = [];
    RING_NAMES.forEach((name, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      if (i < shell.rings.length) {
        b.textContent = name;
        b.setAttribute('aria-pressed', String(i === ring));
        b.addEventListener('click', () => {
          ring = i;
          layer = 0;
          renderAll();
        });
      } else if (i === shell.rings.length) {
        b.textContent = `+ ${name}`;
        b.classList.add('add');
        b.setAttribute('aria-pressed', 'false');
        b.addEventListener('click', () => {
          const prev = shell.rings[i - 1];
          shell.rings.push(
            fitRing({ effect: 'peony', colours: [prev.colours.includes('white') ? 'yellow' : 'white'] }),
          );
          ring = i;
          layer = 0;
          changed();
        });
      } else return;
      buttons.push(b);
    });
    tabs.replaceChildren(...buttons);
  };

  const renderRing = () => {
    const r = shell.rings[ring];
    const info = EFFECTS[r.effect];
    blurb.textContent = info.blurb;
    drawStar(starSvg, shell, ring);
    setPressed(qa('[data-effect]'), (e) => e.dataset.effect === r.effect);
    const T = burnTime(shell.size, ring, r.effect);
    const per = r.effect === 'crossette' && r.colours.length === 1 ? T : T / r.colours.length;
    const items: HTMLLIElement[] = r.colours.map((c, j) => {
      const li = document.createElement('li');
      const pick = document.createElement('button');
      pick.type = 'button';
      pick.className = 'pick';
      pick.setAttribute('aria-pressed', String(j === layer));
      const chip = document.createElement('i');
      chip.className = 'chip';
      chip.style.background = COLOURS[c].flame;
      chip.style.color = COLOURS[c].flame;
      const name = document.createElement('span');
      name.textContent = c === 'dark' ? 'Dark' : `${COLOURS[c].name}, ${COLOURS[c].source}`;
      const secs = document.createElement('span');
      secs.className = 'secs';
      let label = `${fmt(per)} s`;
      if (r.effect === 'crossette' && j === 0) label += ', then splits';
      if (r.effect === 'crackle' && j === r.colours.length - 1) label += ', then crackles';
      secs.textContent = label;
      pick.append(chip, name, secs);
      pick.addEventListener('click', () => {
        layer = j;
        renderRing();
      });
      li.append(pick);
      if (r.colours.length > 1) {
        const x = document.createElement('button');
        x.type = 'button';
        x.className = 'x';
        x.setAttribute('aria-label', `Take out the ${COLOURS[c].name.toLowerCase()} layer`);
        x.textContent = '×';
        x.addEventListener('click', () => {
          r.colours.splice(j, 1);
          layer = Math.min(layer, r.colours.length - 1);
          changed();
        });
        li.append(x);
      }
      return li;
    });
    if (r.colours.length < info.layers) {
      const li = document.createElement('li');
      const add = document.createElement('button');
      add.type = 'button';
      add.className = 'addlayer';
      add.textContent = 'Add a layer inside';
      add.addEventListener('click', () => {
        const next = info.palette.find((c) => !r.colours.includes(c) && c !== 'dark') ?? info.palette[0];
        r.colours.push(next);
        layer = r.colours.length - 1;
        changed();
      });
      li.append(add);
      items.push(li);
    }
    layersEl.replaceChildren(...items);
    const chips = info.palette.map((c) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('aria-pressed', String(r.colours[layer] === c));
      const i = document.createElement('i');
      i.style.background = COLOURS[c].flame;
      i.style.color = c === 'dark' ? 'transparent' : COLOURS[c].flame;
      const t = document.createElement('span');
      t.textContent = COLOURS[c].name;
      b.append(i, t);
      b.addEventListener('click', () => {
        r.colours[layer] = c;
        changed();
      });
      return b;
    });
    palette.replaceChildren(...chips);
    if (shell.rings.length > 1 && ring > 0) {
      const li = document.createElement('li');
      const drop = document.createElement('button');
      drop.type = 'button';
      drop.className = 'addlayer';
      drop.textContent = `Leave out the ${RING_NAMES[ring].toLowerCase()}`;
      drop.addEventListener('click', () => {
        shell.rings.splice(ring);
        ring = Math.max(0, ring - 1);
        layer = 0;
        changed();
      });
      li.append(drop);
      layersEl.append(li);
    }
  };

  const renderShellControls = () => {
    setPressed(qa('[data-size]'), (e) => Number(e.dataset.size) === shell.size);
    setPressed(qa('[data-pattern]'), (e) => e.dataset.pattern === shell.pattern);
    setPressed(qa('[data-rise]'), (e) => e.dataset.rise === shell.rise);
    charge.value = String(shell.charge);
    const code = encode(shell);
    setPressed(qa('[data-preset]'), (e) => e.dataset.code === code);
  };

  const renderProgramme = () => {
    progEmpty.hidden = programme.length > 0;
    progEl.replaceChildren(
      ...programme.map((s, i) => {
        const li = document.createElement('li');
        if (i === nowPlaying) li.dataset.now = '';
        const t = document.createElement('span');
        t.textContent = `${i + 1}. ${shortName(s)}`;
        const x = document.createElement('button');
        x.type = 'button';
        x.textContent = '×';
        x.setAttribute('aria-label', `Take shell ${i + 1} off the programme`);
        x.addEventListener('click', () => {
          programme.splice(i, 1);
          save();
          renderProgramme();
        });
        li.append(t, x);
        return li;
      }),
    );
  };

  const renderAll = () => {
    renderShellControls();
    renderSpec();
    renderPlate();
    renderTabs();
    renderRing();
    renderProgramme();
  };

  const changed = () => {
    shell.rings = shell.rings.map(fitRing);
    ring = Math.min(ring, shell.rings.length - 1);
    layer = Math.min(layer, shell.rings[ring].colours.length - 1);
    save();
    renderAll();
  };

  // Controls ----------------------------------------------------------------

  for (const b of qa<HTMLButtonElement>('[data-size]'))
    b.addEventListener('click', () => {
      shell.size = Number(b.dataset.size) as Size;
      changed();
    });
  for (const b of qa<HTMLButtonElement>('[data-pattern]'))
    b.addEventListener('click', () => {
      shell.pattern = b.dataset.pattern as Pattern;
      changed();
    });
  for (const b of qa<HTMLButtonElement>('[data-rise]'))
    b.addEventListener('click', () => {
      shell.rise = b.dataset.rise as Rise;
      changed();
    });
  for (const b of qa<HTMLButtonElement>('[data-effect]'))
    b.addEventListener('click', () => {
      const r = shell.rings[ring];
      r.effect = b.dataset.effect as Effect;
      shell.rings[ring] = fitRing(r);
      changed();
    });
  for (const b of qa<HTMLButtonElement>('[data-preset]'))
    b.addEventListener('click', () => {
      const s = decode(b.dataset.code ?? '');
      if (!s) return;
      shell = s;
      ring = 0;
      layer = 0;
      changed();
    });
  charge.addEventListener('input', () => {
    shell.charge = Number(charge.value);
    changed();
  });

  // Firing ------------------------------------------------------------------

  let nextBarge = 1;
  const say = (text: string, ms = 9000) => {
    caption.textContent = text;
    clearTimeout(captionTimer);
    captionTimer = window.setTimeout(() => (caption.textContent = ''), ms);
  };

  const describe = (s: Shell): string => {
    const z = SIZES[s.size];
    const f = flight(s.size);
    const dist = Math.hypot(EYE[2], z.height - EYE[1]);
    return `${z.name}, ${z.cm} cm · ${fmt(f.fuse)} s up to ${z.height} m · opens ${z.burst} m across · the boom takes ${fmt(dist / 343)} s to reach you`;
  };

  const fire = (s: Shell, barge = nextBarge, quiet = false) => {
    sound.unlock();
    sim.fire(clone(s), barge);
    nextBarge = (barge + 1) % BARGES.length;
    if (!quiet) say(describe(s));
  };

  q<HTMLButtonElement>('[data-fire]').addEventListener('click', () => fire(shell, 1));

  canvas.addEventListener('pointerdown', (e) => {
    if (!view || e.button !== 0) return;
    const r = canvas.getBoundingClientRect();
    const x = e.clientX - r.left;
    let best = 1;
    let bd = Infinity;
    BARGES.forEach((bx, i) => {
      const p = view!.project(bx, 0, 0);
      if (!p) return;
      const d = Math.abs(p[0] - x);
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    fire(shell, best);
  });

  const stopProgramme = () => {
    clearTimeout(playTimer);
    nowPlaying = -1;
    q<HTMLButtonElement>('[data-play]').textContent = 'Fire the programme';
    renderProgramme();
  };

  const playFrom = (i: number) => {
    if (i >= programme.length) {
      stopProgramme();
      return;
    }
    nowPlaying = i;
    renderProgramme();
    const order = [1, 0, 2];
    fire(programme[i], order[i % 3], true);
    say(`Shell ${i + 1} of ${programme.length}: ${shortName(programme[i])}`, 4000);
    playTimer = window.setTimeout(() => playFrom(i + 1), GAP * 1000);
  };

  q<HTMLButtonElement>('[data-play]').addEventListener('click', (e) => {
    if (nowPlaying >= 0) {
      stopProgramme();
      return;
    }
    if (programme.length === 0) {
      said.textContent = 'The programme is empty: add a shell first.';
      return;
    }
    (e.currentTarget as HTMLButtonElement).textContent = 'Stop the programme';
    playFrom(0);
  });

  q<HTMLButtonElement>('[data-add]').addEventListener('click', () => {
    if (programme.length >= 12) {
      said.textContent = 'Twelve shells is a full programme.';
      return;
    }
    programme.push(clone(shell));
    said.textContent = `Added: ${shortName(shell)}.`;
    save();
    renderProgramme();
  });

  q<HTMLButtonElement>('[data-share]').addEventListener('click', async () => {
    save();
    try {
      await navigator.clipboard.writeText(location.href);
      said.textContent = 'Link copied: it carries this shell and the programme.';
    } catch {
      said.textContent = location.href;
    }
  });

  muteBtn.addEventListener('click', () => {
    const m = muteBtn.getAttribute('aria-pressed') !== 'true';
    muteBtn.setAttribute('aria-pressed', String(m));
    muteBtn.textContent = m ? 'Sound off' : 'Sound on';
    sound.setMuted(m);
  });

  // A link pasted into this tab changes only the hash, so the page stays loaded.
  window.addEventListener('hashchange', () => {
    const next = load();
    stopProgramme();
    shell = next.shell;
    programme = next.programme;
    ring = 0;
    layer = 0;
    changed();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) sound.pause();
    else sound.resume();
  });

  // The loop ----------------------------------------------------------------

  let last = performance.now();
  let frozen = false;
  const frame = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!frozen) {
      let left = dt;
      while (left > 1e-6) {
        const h = Math.min(1 / 90, left);
        sim.step(h);
        left -= h;
      }
      sound.play(sim.drain());
    }
    draw(now / 1000);
    requestAnimationFrame(frame);
  };

  const draw = (time: number) => {
    if (!view) return;
    const n = sim.pack(view.partData);
    const puffs = sim.packPuffs(view.puffData);
    view.render(n, puffs, sim.lights(8), time);
  };

  renderAll();
  root.dataset.stage = view ? 'ready' : 'nogl';
  if (view) requestAnimationFrame(frame);

  // Open on a shell already on its way up, so the river isn't empty.
  if (view && !debug) {
    window.setTimeout(() => fire(shell, 1, true), 700);
    const touch = matchMedia('(pointer: coarse)').matches;
    say(`Press Fire, or ${touch ? 'tap' : 'click'} the sky to fire from the nearest of the three barges.`, 12000);
  }

  if (debug) {
    (window as unknown as Record<string, unknown>).fire = {
      sim,
      view,
      sound,
      shell: () => encode(shell),
      set: (code: string) => {
        const s = decode(code);
        if (s) {
          shell = s;
          changed();
        }
      },
      launch: (code?: string, barge = 1) => {
        const s = code ? decode(code) : shell;
        if (s) sim.fire(clone(s), barge);
      },
      /** Run the night forward by `secs` without waiting, then draw once. */
      advance: (secs: number) => {
        const steps = Math.round(secs * 90);
        for (let i = 0; i < steps; i++) sim.step(1 / 90);
        sim.drain();
        draw(sim.t);
      },
      freeze: (f: boolean) => {
        frozen = f;
      },
      ring: (i: number) => {
        ring = i;
        layer = 0;
        renderAll();
      },
    };
  }
}

function shortName(s: Shell): string {
  const code = encode(s);
  const preset = PRESETS.find((p) => p.code === code);
  if (preset) return preset.name;
  const r = s.rings[0];
  const cols = r.colours.filter((c: Colour) => c !== 'dark').map((c) => COLOURS[c].name.toLowerCase());
  const eff = s.pattern === 'sphere' ? EFFECTS[r.effect].name.toLowerCase() : PATTERNS[s.pattern].name.toLowerCase();
  const colourWords = r.effect === 'willow' ? '' : `${cols.join(' to ')} `;
  return `${SIZES[s.size].name} ${colourWords}${eff}`.replace(/\s+/g, ' ');
}
