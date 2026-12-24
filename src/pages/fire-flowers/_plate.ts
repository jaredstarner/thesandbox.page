// /fire-flowers/: the shell drawn cut in half, as a maker would draw it: the
// pasted paper wall, the stars packed round it, pistils inside, and burst
// charge in every gap. Each star is cut too, so its layers show as rings.

import { COLOURS, SIZES, type Ring, type Shell, geometry } from './_shell';

const NS = 'http://www.w3.org/2000/svg';

function el<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number>,
  parent?: Element,
): SVGElementTagNameMap[K] {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  if (parent) parent.appendChild(e);
  return e;
}

/** A small seeded generator, so a redraw keeps its grains where they were. */
function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

const R = 100;

function defs(svg: SVGSVGElement, charge: number): void {
  const d = el('defs', {}, svg);
  // Burst charge: rice hulls coated in black powder.
  const pat = el('pattern', { id: 'ff-grain', width: 9, height: 9, patternUnits: 'userSpaceOnUse' }, d);
  const r = rng(11);
  const coat = charge >= 6 ? '#141210' : charge >= 3 ? '#211d19' : '#2d2722';
  el('rect', { width: 9, height: 9, fill: '#0b0a09' }, pat);
  for (let i = 0; i < 7; i++) {
    const g = el(
      'ellipse',
      {
        cx: (r() * 9).toFixed(2),
        cy: (r() * 9).toFixed(2),
        rx: 1.5,
        ry: 0.62,
        fill: coat,
        stroke: '#3a332c',
        'stroke-width': 0.18,
      },
      pat,
    );
    g.setAttribute('transform', `rotate(${Math.round(r() * 180)} ${g.getAttribute('cx')} ${g.getAttribute('cy')})`);
  }
  // Charcoal speckle for tailed and spark stars.
  const sp = el('pattern', { id: 'ff-speck', width: 3, height: 3, patternUnits: 'userSpaceOnUse' }, d);
  el('circle', { cx: 0.7, cy: 0.9, r: 0.35, fill: '#120f0c', opacity: 0.7 }, sp);
  el('circle', { cx: 2.2, cy: 2.1, r: 0.28, fill: '#120f0c', opacity: 0.6 }, sp);
  const mt = el('pattern', { id: 'ff-metal', width: 3.4, height: 3.4, patternUnits: 'userSpaceOnUse' }, d);
  el('circle', { cx: 0.8, cy: 1.2, r: 0.3, fill: '#e9dcc0', opacity: 0.8 }, mt);
  el('circle', { cx: 2.5, cy: 2.6, r: 0.22, fill: '#e9dcc0', opacity: 0.6 }, mt);
  const pw = el('linearGradient', { id: 'ff-paper', x1: 0, y1: 0, x2: 1, y2: 1 }, d);
  el('stop', { offset: 0, 'stop-color': '#a9845a' }, pw);
  el('stop', { offset: 1, 'stop-color': '#6d5236' }, pw);
}

/** One star cut through its middle, at (cx, cy) with radius r. */
export function starCut(parent: Element, ring: Ring, cx: number, cy: number, r: number, detail = false): void {
  const n = ring.colours.length;
  const effect = ring.effect;
  const g = el('g', {}, parent);
  const core = effect === 'crackle' ? 0.34 : effect === 'crossette' ? 0.22 : 0.12;
  for (let j = 0; j < n; j++) {
    const rr = r * (1 - (j / n) * (1 - core));
    el(
      'circle',
      {
        cx,
        cy,
        r: rr.toFixed(2),
        fill: COLOURS[ring.colours[j]].swatch,
        stroke: '#100e0c',
        'stroke-width': (r * 0.05).toFixed(2),
      },
      g,
    );
  }
  if (effect === 'chrysanthemum' || effect === 'willow')
    el('circle', { cx, cy, r: r.toFixed(2), fill: 'url(#ff-speck)' }, g);
  if (effect === 'kamuro' || effect === 'glitter')
    el('circle', { cx, cy, r: r.toFixed(2), fill: 'url(#ff-metal)', opacity: 0.8 }, g);
  if (effect === 'strobe')
    el(
      'circle',
      {
        cx,
        cy,
        r: (r * 0.94).toFixed(2),
        fill: 'none',
        stroke: '#f4efe3',
        'stroke-width': r * 0.08,
        'stroke-dasharray': `${r * 0.16} ${r * 0.16}`,
        opacity: 0.6,
      },
      g,
    );
  const cr = r * core;
  if (effect === 'crackle') {
    // A core of tiny crackling pellets.
    el('circle', { cx, cy, r: cr.toFixed(2), fill: '#cfc7b2' }, g);
    const k = detail ? 9 : 5;
    for (let i = 0; i < k; i++) {
      const a = (i / k) * Math.PI * 2;
      el(
        'circle',
        {
          cx: cx + Math.cos(a) * cr * 0.55,
          cy: cy + Math.sin(a) * cr * 0.55,
          r: (cr * 0.22).toFixed(2),
          fill: '#4b4237',
        },
        g,
      );
    }
  } else if (effect === 'crossette') {
    // The split charge, in a cross-shaped cavity.
    const w = r * 0.12;
    const l = r * 0.42;
    el('rect', { x: cx - l, y: cy - w, width: l * 2, height: w * 2, fill: '#0b0a09' }, g);
    el('rect', { x: cx - w, y: cy - l, width: w * 2, height: l * 2, fill: '#0b0a09' }, g);
  } else {
    // The seed the star was rolled on.
    el('circle', { cx, cy, r: Math.max(0.35, cr * 0.6).toFixed(2), fill: '#d9caa4' }, g);
  }
}

/** Points of a pattern on the insert, outline radius 1, upright. */
function insertPoints(pattern: Shell['pattern'], n: number): [number, number][] {
  const pts: [number, number][] = [];
  if (pattern === 'heart') {
    const raw: [number, number][] = [];
    for (let i = 0; i < n; i++) {
      const t = (i / n) * Math.PI * 2;
      raw.push([
        16 * Math.sin(t) ** 3,
        13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t) + 3,
      ]);
    }
    let m = 0;
    for (const [x, y] of raw) m = Math.max(m, Math.hypot(x, y));
    for (const [x, y] of raw) pts.push([x / m, -y / m]);
    return pts;
  }
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    pts.push([Math.cos(a), Math.sin(a)]);
  }
  if (pattern === 'smile') {
    pts.push([-0.36, -0.34], [0.36, -0.34]);
    const m = Math.max(5, Math.round(n * 0.4));
    for (let i = 0; i <= m; i++) {
      const a = Math.PI * (0.15 + (0.7 * i) / m);
      pts.push([0.56 * Math.cos(a), 0.56 * Math.sin(a) - 0.02]);
    }
  }
  return pts;
}

/** Draw the shell into `svg`; `selected` rings are outlined. Returns the ring groups. */
export function drawPlate(svg: SVGSVGElement, shell: Shell, selected: number): SVGGElement[] {
  svg.replaceChildren();
  defs(svg, shell.charge);
  const s = SIZES[shell.size];
  const mm = R / ((s.cm * 10) / 2);
  const wall = s.wall * mm;

  // The time fuse, through the wall at the top, and its leader.
  el(
    'rect',
    {
      x: -4.5,
      y: -R - 16,
      width: 9,
      height: 16 + wall + 6,
      rx: 1.5,
      fill: '#3b3027',
      stroke: '#18130f',
      'stroke-width': 0.8,
    },
    svg,
  );
  el(
    'path',
    {
      d: `M0 ${-R - 16} C 3 ${-R - 24}, -6 ${-R - 26}, -2 ${-R - 33}`,
      fill: 'none',
      stroke: '#6b5a47',
      'stroke-width': 2.2,
      'stroke-linecap': 'round',
    },
    svg,
  );
  el('circle', { cx: -2, cy: -R - 33, r: 2, fill: '#d8642b' }, svg);

  // Paper wall, pasted in layers.
  el('circle', { cx: 0, cy: 0, r: R, fill: 'url(#ff-paper)' }, svg);
  const layers = Math.max(4, Math.round(s.wall / 1.4));
  for (let i = 1; i < layers; i++) {
    el(
      'circle',
      {
        cx: 0,
        cy: 0,
        r: (R - (wall * i) / layers).toFixed(2),
        fill: 'none',
        stroke: i % 2 ? '#5b432c' : '#b99467',
        'stroke-width': 0.45,
        opacity: 0.7,
      },
      svg,
    );
  }
  // Burst charge everywhere inside.
  el(
    'circle',
    { cx: 0, cy: 0, r: (R - wall).toFixed(2), fill: 'url(#ff-grain)', stroke: '#2a2018', 'stroke-width': 0.8 },
    svg,
  );

  const groups: SVGGElement[] = [];
  shell.rings.forEach((ring, ri) => {
    const geo = geometry(shell.size, ri);
    const sr = (geo.star / 2) * mm;
    const rc = geo.radius * mm;
    const g = el('g', { class: 'ring', 'data-ring': ri, tabindex: -1 }, svg);
    if (ri === selected) g.classList.add('on');
    if (ri > 0) {
      // The pistil's own paper hemisphere.
      el(
        'circle',
        {
          cx: 0,
          cy: 0,
          r: (rc + sr + 1.4).toFixed(2),
          fill: 'none',
          stroke: '#9a7a54',
          'stroke-width': 0.7,
          opacity: 0.85,
        },
        g,
      );
    }
    if (ri === 0 && shell.pattern !== 'sphere') {
      // A pattern shell: its stars lie on a paper insert, seen face on.
      const ir = rc + sr * 0.2;
      el('circle', { cx: 0, cy: 0, r: (ir + sr * 1.3).toFixed(2), fill: '#3a2f25', opacity: 0.55 }, g);
      const n = shell.pattern === 'heart' ? Math.round(geo.cut * 1.25) : geo.cut;
      const sc = shell.pattern === 'heart' ? 0.9 : 1;
      for (const [x, y] of insertPoints(shell.pattern, n)) starCut(g, ring, x * ir * sc, y * ir * sc, sr * 0.85);
      if (shell.pattern === 'saturn') {
        const m = Math.round(geo.cut * 0.5);
        for (let i = 0; i < m; i++) {
          const a = (i / m) * Math.PI * 2;
          starCut(g, ring, Math.cos(a) * ir * 0.5, Math.sin(a) * ir * 0.5, sr * 0.8);
        }
      }
    } else {
      for (let i = 0; i < geo.cut; i++) {
        const a = (i / geo.cut) * Math.PI * 2 - Math.PI / 2 + (ri * 0.37) / geo.cut;
        starCut(g, ring, Math.cos(a) * rc, Math.sin(a) * rc, sr);
      }
    }
    // A hit ring, so the whole band can be picked.
    el(
      'circle',
      {
        class: 'hit',
        cx: 0,
        cy: 0,
        r: rc.toFixed(2),
        fill: 'none',
        stroke: 'transparent',
        'stroke-width': (sr * 2.4).toFixed(2),
      },
      g,
    );
    el(
      'circle',
      { class: 'halo', cx: 0, cy: 0, r: rc.toFixed(2), fill: 'none', 'stroke-width': (sr * 2.3).toFixed(2) },
      g,
    );
    groups.push(g);
  });

  // The cut face's edge.
  el('circle', { cx: 0, cy: 0, r: R, fill: 'none', stroke: '#1a140f', 'stroke-width': 1.2 }, svg);

  // A scale bar, since every shell is drawn the same size.
  const bar = 50 * mm;
  const by = R + 18;
  el('line', { x1: -R, y1: by, x2: -R + bar, y2: by, stroke: '#cdbf9f', 'stroke-width': 1 }, svg);
  el('line', { x1: -R, y1: by - 3, x2: -R, y2: by + 3, stroke: '#cdbf9f', 'stroke-width': 1 }, svg);
  el('line', { x1: -R + bar, y1: by - 3, x2: -R + bar, y2: by + 3, stroke: '#cdbf9f', 'stroke-width': 1 }, svg);
  const t = el('text', { x: -R + bar + 5, y: by + 3.2, class: 'scale' }, svg);
  t.textContent = '5 cm';
  return groups;
}

/** The selected ring's star, large, with its layers and what each burns as. */
export function drawStar(svg: SVGSVGElement, shell: Shell, ri: number): void {
  svg.replaceChildren();
  defs(svg, shell.charge);
  const ring = shell.rings[ri];
  starCut(svg, ring, 0, 0, 40, true);
}
