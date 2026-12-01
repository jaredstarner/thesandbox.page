// Painting the cell. The cell is lit from behind through frosted glass, so each piece is drawn
// as the light it lets through: coloured glass multiplies the light behind it (two pieces
// overlapping multiply twice), edges go dark where they bend light away, and a thin bright
// line runs just inside each edge where the glass pipes light along. Each piece is drawn once
// into sprites, then stamped every frame at its body's position and angle.

import { RC, mulberry, type Cell, type PieceSpec, type RGB } from './_cell';

interface Sprite {
  tint: HTMLCanvasElement | null;
  glint: HTMLCanvasElement | null;
  solid: HTMLCanvasElement | null;
  /** Sprite centre, in sprite pixels. */
  cx: number;
  cy: number;
}

const css = (c: RGB, a = 1) => `rgba(${c[0] | 0}, ${c[1] | 0}, ${c[2] | 0}, ${a})`;
const scale = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];
const mix = (c: RGB, d: RGB, t: number): RGB => [
  c[0] + (d[0] - c[0]) * t,
  c[1] + (d[1] - c[1]) * t,
  c[2] + (d[2] - c[2]) * t,
];
const WHITE: RGB = [255, 255, 255];

function canvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  return c;
}

function pathPoly(g: CanvasRenderingContext2D, pts: [number, number][]) {
  g.beginPath();
  pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
  g.closePath();
}

/** Shrink a convex outline toward its centre by d pixels (approximately). */
function inset(pts: [number, number][], d: number): [number, number][] {
  const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  return pts.map((p) => {
    const dx = p[0] - cx;
    const dy = p[1] - cy;
    const l = Math.hypot(dx, dy) || 1;
    const k = Math.max(0, (l - d) / l);
    return [cx + dx * k, cy + dy * k];
  });
}

function makeSprite(spec: PieceSpec, ppm: number): Sprite {
  const rnd = mulberry(spec.seed);
  const pad = 3;
  const R = spec.r * ppm;
  const size = R * 2 + pad * 2;
  const cx = size / 2;
  const cy = size / 2;
  const px = (v: [number, number]): [number, number] => [cx + v[0] * ppm, cy - v[1] * ppm];
  const c = spec.colour;
  const edgeW = Math.max(1.6, ppm * 0.075);

  if (spec.kind === 'seed') {
    const solid = canvas(size, size);
    const g = solid.getContext('2d')!;
    const grad = g.createRadialGradient(cx - R * 0.25, cy - R * 0.3, R * 0.1, cx, cy, R);
    const white = c[0] > 100;
    grad.addColorStop(0, white ? '#f4f0e8' : '#3d362f');
    grad.addColorStop(0.7, css(c));
    grad.addColorStop(1, white ? '#9a9286' : '#050404');
    g.fillStyle = grad;
    g.beginPath();
    g.arc(cx, cy, R, 0, Math.PI * 2);
    g.fill();
    // The hole through a seed bead, end on.
    g.fillStyle = white ? 'rgba(80, 72, 62, 0.8)' : 'rgba(0, 0, 0, 0.9)';
    g.beginPath();
    g.arc(cx, cy, R * 0.28, 0, Math.PI * 2);
    g.fill();
    return { tint: null, glint: null, solid, cx, cy };
  }

  if (spec.kind === 'bead' || spec.kind === 'bubble') {
    const tint = canvas(size, size);
    const g = tint.getContext('2d')!;
    const grad = g.createRadialGradient(cx, cy, 0, cx, cy, R);
    if (spec.kind === 'bead') {
      // A glass ball lit from behind gathers light to its centre and goes dark at the rim.
      grad.addColorStop(0, css(mix(c, WHITE, 0.6)));
      grad.addColorStop(0.45, css(mix(c, WHITE, 0.15)));
      grad.addColorStop(0.78, css(scale(c, 0.55)));
      grad.addColorStop(0.94, css(scale(c, 0.2)));
      grad.addColorStop(1, css(scale(c, 0.35)));
    } else {
      // An air bubble in oil: clear in the middle, a dark ring where the light bends away.
      grad.addColorStop(0, 'rgb(255, 255, 255)');
      grad.addColorStop(0.68, 'rgb(250, 250, 250)');
      grad.addColorStop(0.86, 'rgb(150, 146, 140)');
      grad.addColorStop(0.95, 'rgb(46, 44, 42)');
      grad.addColorStop(1, 'rgb(120, 116, 110)');
    }
    g.fillStyle = grad;
    g.beginPath();
    g.arc(cx, cy, R, 0, Math.PI * 2);
    g.fill();
    const glint = canvas(size, size);
    const h = glint.getContext('2d')!;
    const gg = h.createRadialGradient(cx, cy, 0, cx, cy, R * 0.42);
    gg.addColorStop(0, `rgba(255, 255, 255, ${spec.kind === 'bead' ? 0.55 : 0.35})`);
    gg.addColorStop(1, 'rgba(255, 255, 255, 0)');
    h.fillStyle = gg;
    h.beginPath();
    h.arc(cx, cy, R * 0.42, 0, Math.PI * 2);
    h.fill();
    if (spec.kind === 'bubble') {
      h.strokeStyle = 'rgba(255, 255, 255, 0.5)';
      h.lineWidth = Math.max(1.2, R * 0.05);
      h.beginPath();
      h.arc(cx, cy, R * 0.8, Math.PI * 1.05, Math.PI * 1.55);
      h.stroke();
    }
    return { tint, glint, solid: null, cx, cy };
  }

  if (spec.kind === 'flower') {
    // A millefiori slice: a rod of patterned glass cut across.
    const tint = canvas(size, size);
    const g = tint.getContext('2d')!;
    const c2 = spec.colour2 ?? WHITE;
    const c3 = spec.colour3 ?? WHITE;
    g.save();
    g.beginPath();
    g.arc(cx, cy, R, 0, Math.PI * 2);
    g.clip();
    g.fillStyle = css(c);
    g.fillRect(0, 0, size, size);
    const petals = spec.variant;
    // Opal white around the petals, as the cane was built up in layers.
    g.fillStyle = 'rgb(236, 230, 218)';
    g.beginPath();
    g.arc(cx, cy, R * 0.74, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = css(mix(c, WHITE, 0.15));
    g.beginPath();
    g.arc(cx, cy, R * 0.66, 0, Math.PI * 2);
    g.fill();
    for (let i = 0; i < petals; i++) {
      const a = (i / petals) * Math.PI * 2;
      g.save();
      g.translate(cx + Math.cos(a) * R * 0.38, cy + Math.sin(a) * R * 0.38);
      g.rotate(a);
      g.fillStyle = css(c2);
      g.beginPath();
      g.ellipse(0, 0, R * 0.26, (R * 0.62) / petals + R * 0.03, 0, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
    // A ring of fine dots: the outer layer of little rods.
    const dots = petals * 2;
    g.fillStyle = css(c3);
    for (let i = 0; i < dots; i++) {
      const a = ((i + 0.5) / dots) * Math.PI * 2;
      g.beginPath();
      g.arc(cx + Math.cos(a) * R * 0.82, cy + Math.sin(a) * R * 0.82, R * 0.055, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = 'rgb(240, 236, 226)';
    g.beginPath();
    g.arc(cx, cy, R * 0.15, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = css(c3);
    g.beginPath();
    g.arc(cx, cy, R * 0.08, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = css(scale(c, 0.3));
    g.lineWidth = R * 0.12;
    g.beginPath();
    g.arc(cx, cy, R * 0.97, 0, Math.PI * 2);
    g.stroke();
    g.strokeStyle = css(mix(c2, WHITE, 0.3));
    g.lineWidth = R * 0.06;
    g.beginPath();
    g.arc(cx, cy, R * 0.86, 0, Math.PI * 2);
    g.stroke();
    g.restore();
    return { tint, glint: null, solid: null, cx, cy };
  }

  const verts = (spec.verts ?? []).map(px);

  if (spec.kind === 'cane') {
    // A drawn rod: round in section, so dark along both edges and bright down the middle.
    const tint = canvas(size, size);
    const g = tint.getContext('2d')!;
    const hl = ((spec.len ?? 2) / 2) * ppm;
    const hw = ((spec.width ?? 0.5) / 2) * ppm;
    g.save();
    g.translate(cx, cy);
    g.beginPath();
    g.roundRect(-hl, -hw, hl * 2, hw * 2, hw * 0.9);
    g.clip();
    const grad = g.createLinearGradient(0, -hw, 0, hw);
    grad.addColorStop(0, css(scale(c, 0.22)));
    grad.addColorStop(0.28, css(c));
    grad.addColorStop(0.5, css(mix(c, WHITE, 0.45)));
    grad.addColorStop(0.72, css(c));
    grad.addColorStop(1, css(scale(c, 0.22)));
    g.fillStyle = grad;
    g.fillRect(-hl, -hw, hl * 2, hw * 2);
    g.restore();
    let solid: HTMLCanvasElement | null = null;
    if (spec.variant < 2) {
      // Latticino: threads of opal white twisted through the rod.
      solid = canvas(size, size);
      const s = solid.getContext('2d')!;
      s.translate(cx, cy);
      s.beginPath();
      s.roundRect(-hl, -hw, hl * 2, hw * 2, hw * 0.9);
      s.clip();
      s.strokeStyle = 'rgba(246, 242, 234, 0.82)';
      s.lineWidth = Math.max(1, hw * 0.28);
      const pitch = hw * 1.15;
      for (let x = -hl - hw * 2; x < hl + hw * 2; x += pitch) {
        s.beginPath();
        s.moveTo(x, -hw);
        s.lineTo(x + hw * 1.2, hw);
        s.stroke();
      }
    }
    const glint = canvas(size, size);
    const h = glint.getContext('2d')!;
    h.translate(cx, cy);
    h.strokeStyle = 'rgba(255, 255, 255, 0.4)';
    h.lineWidth = Math.max(1, hw * 0.18);
    h.beginPath();
    h.moveTo(-hl + hw, -hw * 0.12);
    h.lineTo(hl - hw, -hw * 0.12);
    h.stroke();
    return { tint, glint, solid, cx, cy };
  }

  // Shards and crystals: flat glass with a broken edge.
  const tint = canvas(size, size);
  const g = tint.getContext('2d')!;
  g.save();
  pathPoly(g, verts);
  g.clip();
  if (spec.kind === 'crystal') {
    // Clear, cut glass: nearly no colour, but each facet bends the light a different way.
    g.fillStyle = css(c);
    g.fillRect(0, 0, size, size);
    const n = verts.length;
    for (let i = 0; i < n; i++) {
      const a = verts[i];
      const b = verts[(i + 1) % n];
      const shade = 0.82 + rnd() * 0.16;
      g.fillStyle = css(scale(c, shade));
      g.beginPath();
      g.moveTo(cx, cy);
      g.lineTo(a[0], a[1]);
      g.lineTo(b[0], b[1]);
      g.closePath();
      g.fill();
    }
    g.strokeStyle = 'rgba(120, 124, 132, 0.85)';
    g.lineWidth = Math.max(1, ppm * 0.03);
    for (const v of verts) {
      g.beginPath();
      g.moveTo(cx, cy);
      g.lineTo(v[0], v[1]);
      g.stroke();
    }
  } else {
    // Cathedral glass is never quite even: a gentle change of depth across the piece.
    const a = rnd() * Math.PI * 2;
    const grad = g.createLinearGradient(
      cx - Math.cos(a) * R,
      cy - Math.sin(a) * R,
      cx + Math.cos(a) * R,
      cy + Math.sin(a) * R,
    );
    grad.addColorStop(0, css(mix(c, WHITE, 0.22)));
    grad.addColorStop(0.55, css(c));
    grad.addColorStop(1, css(scale(c, 0.78)));
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    // Streaks in the sheet, along its draw.
    g.globalAlpha = 0.12;
    g.strokeStyle = css(mix(c, WHITE, 0.6));
    for (let i = 0; i < 4; i++) {
      g.lineWidth = 1 + rnd() * R * 0.18;
      g.beginPath();
      const o = (rnd() - 0.5) * R * 1.6;
      g.moveTo(cx - Math.sin(a) * o - Math.cos(a) * R, cy + Math.cos(a) * o - Math.sin(a) * R);
      g.quadraticCurveTo(
        cx + (rnd() - 0.5) * R,
        cy + (rnd() - 0.5) * R,
        cx - Math.sin(a) * o + Math.cos(a) * R,
        cy + Math.cos(a) * o + Math.sin(a) * R,
      );
      g.stroke();
    }
    g.globalAlpha = 1;
    // Seeds: small air bubbles caught in the sheet.
    const seeds = spec.variant === 0 ? 1 + Math.floor(rnd() * 3) : 0;
    for (let i = 0; i < seeds; i++) {
      const sx = cx + (rnd() - 0.5) * R;
      const sy = cy + (rnd() - 0.5) * R;
      const sr = 0.6 + rnd() * ppm * 0.022;
      g.fillStyle = css(mix(c, WHITE, 0.4));
      g.beginPath();
      g.arc(sx, sy, sr, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = css(scale(c, 0.7));
      g.lineWidth = 0.6;
      g.stroke();
    }
  }
  // The broken edge: dark where it bends the light out of the eye's way.
  pathPoly(g, verts);
  g.strokeStyle = css(scale(c, spec.kind === 'crystal' ? 0.4 : 0.42));
  g.lineWidth = edgeW * 1.25;
  g.stroke();
  pathPoly(g, verts);
  g.strokeStyle = css(scale(c, 0.16));
  g.lineWidth = Math.max(1, edgeW * 0.42);
  g.stroke();
  g.restore();

  const glint = canvas(size, size);
  const h = glint.getContext('2d')!;
  h.save();
  pathPoly(h, verts);
  h.clip();
  const inner = inset(verts, edgeW * 1.15);
  h.lineJoin = 'round';
  // Light piped along the inside of the edge, brighter on some sides than others.
  for (let i = 0; i < inner.length; i++) {
    const a = inner[i];
    const b = inner[(i + 1) % inner.length];
    const k = rnd();
    if (k < 0.35) continue;
    h.strokeStyle = `rgba(255, 255, 255, ${0.12 + k * 0.28})`;
    h.lineWidth = Math.max(0.9, edgeW * 0.42);
    h.beginPath();
    h.moveTo(a[0], a[1]);
    h.lineTo(b[0], b[1]);
    h.stroke();
  }
  if (spec.kind === 'crystal') {
    // Cut edges split white light a little: a warm fringe and a cool one.
    const n = inner.length;
    const i = Math.floor(rnd() * n);
    const a = inner[i];
    const b = inner[(i + 1) % n];
    const ox = (cx - (a[0] + b[0]) / 2) * 0.08;
    const oy = (cy - (a[1] + b[1]) / 2) * 0.08;
    h.lineWidth = Math.max(1, edgeW * 0.6);
    h.strokeStyle = 'rgba(255, 120, 60, 0.4)';
    h.beginPath();
    h.moveTo(a[0], a[1]);
    h.lineTo(b[0], b[1]);
    h.stroke();
    h.strokeStyle = 'rgba(70, 140, 255, 0.4)';
    h.beginPath();
    h.moveTo(a[0] + ox, a[1] + oy);
    h.lineTo(b[0] + ox, b[1] + oy);
    h.stroke();
  }
  h.restore();
  return { tint, glint, solid: null, cx, cy };
}

export interface Painter {
  canvas: HTMLCanvasElement;
  setCell(cell: Cell): void;
  paint(cell: Cell, time: number): void;
}

/** The frosted glass behind the cell, lit from outside: nearly white, with a grain. */
function backlight(size: number, oil: boolean): HTMLCanvasElement {
  const c = canvas(size, size);
  const g = c.getContext('2d')!;
  g.fillStyle = '#1c1916';
  g.fillRect(0, 0, size, size);
  const h = size / 2;
  const grad = g.createRadialGradient(h * 0.92, h * 0.86, 0, h, h, h);
  grad.addColorStop(0, oil ? '#fff9ec' : '#fffdf8');
  grad.addColorStop(0.7, oil ? '#f6ecd8' : '#f6f2ea');
  grad.addColorStop(0.97, oil ? '#e4d6bd' : '#e6dfd2');
  grad.addColorStop(1, '#5a524a');
  g.fillStyle = grad;
  g.beginPath();
  g.arc(h, h, h, 0, Math.PI * 2);
  g.fill();
  // Frosting.
  const img = g.getImageData(0, 0, size, size);
  const d = img.data;
  const rnd = mulberry(7);
  for (let i = 0; i < d.length; i += 4) {
    const n = (rnd() - 0.5) * 7;
    d[i] += n;
    d[i + 1] += n;
    d[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
  return c;
}

export function createPainter(size: number): Painter {
  const out = canvas(size, size);
  const g = out.getContext('2d')!;
  const ppm = size / (RC * 2);
  let sprites = new Map<PieceSpec, Sprite>();
  let back = backlight(size, false);
  let backOil = false;

  return {
    canvas: out,
    setCell(cell) {
      sprites = new Map();
      for (const p of cell.pieces) sprites.set(p.spec, makeSprite(p.spec, ppm));
      if ((cell.fill === 'oil') !== backOil) {
        backOil = cell.fill === 'oil';
        back = backlight(size, backOil);
      }
    },
    paint(cell, time) {
      g.globalCompositeOperation = 'source-over';
      g.drawImage(back, 0, 0);
      const h = size / 2;
      const stamp = (layer: number, which: 'tint' | 'solid' | 'glint') => {
        for (const p of cell.pieces) {
          if (layer >= 0 && p.spec.layer !== layer) continue;
          const s = sprites.get(p.spec);
          const img = s?.[which];
          if (!s || !img) continue;
          const pos = p.body.getPosition();
          g.save();
          g.translate(h + pos.x * ppm, h - pos.y * ppm);
          g.rotate(-p.body.getAngle());
          g.drawImage(img, -s.cx, -s.cy);
          g.restore();
        }
      };
      g.globalCompositeOperation = 'multiply';
      stamp(1, 'tint');
      g.globalCompositeOperation = 'source-over';
      stamp(1, 'solid');
      g.globalCompositeOperation = 'multiply';
      stamp(0, 'tint');
      g.globalCompositeOperation = 'source-over';
      stamp(0, 'solid');
      g.globalCompositeOperation = 'screen';
      stamp(-1, 'glint');

      if (cell.flakes.length) {
        // Glitter catches the light only when a flake tilts the right way.
        for (const f of cell.flakes) {
          const x = h + f.x * ppm;
          const y = h - f.y * ppm;
          const w = f.size * ppm;
          const flash = Math.pow(Math.abs(Math.sin(f.a * 2.0 + time * 0.0007 + f.tone * 6)), 24);
          g.save();
          g.translate(x, y);
          g.rotate(f.a);
          // Seen edge on, a flake of foil is a dark sliver; face on, it flashes.
          g.globalCompositeOperation = 'multiply';
          g.globalAlpha = 0.7;
          g.fillStyle = f.tone < 0.55 ? 'rgb(150, 116, 52)' : f.tone < 0.85 ? 'rgb(132, 138, 150)' : 'rgb(160, 92, 70)';
          g.fillRect(-w / 2, -w * 0.16, w, w * 0.32);
          g.globalAlpha = 1;
          if (flash > 0.05) {
            g.globalCompositeOperation = 'screen';
            g.fillStyle = `rgba(255, 244, 214, ${Math.min(1, flash * 1.3)})`;
            g.fillRect(-w / 2, -w * 0.3, w, w * 0.6);
            if (flash > 0.55) {
              const k = (flash - 0.55) * 0.9;
              g.rotate(-f.a);
              g.fillStyle = `rgba(255, 250, 236, ${k})`;
              g.fillRect(-w * 1.6, -0.5, w * 3.2, 1);
              g.fillRect(-0.5, -w * 1.6, 1, w * 3.2);
            }
          }
          g.restore();
        }
      }
      g.globalCompositeOperation = 'source-over';
    },
  };
}
