// Everything on the beach that isn't a person: umbrellas, towels, buckets, dogs, gulls, and the fixtures
// along the promenade. Each item has a shadow painter (solid black, composited later) and a body painter.

import type {
  Boat,
  Castle,
  Deckchair,
  Dog,
  Gull,
  Kite,
  Message,
  Prop,
  Towel,
  Umbrella,
  Windbreak,
  World,
} from './_world';
import { KV, PALETTE, PROM_Y, SAND_Y, SUN_DX, SUN_DY, WORLD_W } from './_world';
import { alpha, mix, shade } from './_paint';
import { beachBall, bucket, flamingoFloat, swimRing } from './_figures';

type Ctx = CanvasRenderingContext2D;

function ellipse(ctx: Ctx, x: number, y: number, rx: number, ry: number, rot: number, color: string): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(x, y, Math.max(rx, 1e-4), Math.max(ry, 1e-4), rot, 0, Math.PI * 2);
  ctx.fill();
}

function circle(ctx: Ctx, x: number, y: number, r: number, color: string): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

function stripeInk(c: string): string {
  return c === PALETTE.white || c === PALETTE.yellow ? PALETTE.navy : '#f7f4ee';
}

// ----- Umbrellas ---------------------------------------------------------------------------------------

const POLE = 1.95;

export function umbrellaShadow(ctx: Ctx, u: Umbrella): void {
  const cx = u.x + SUN_DX * POLE;
  const cy = u.y + SUN_DY * POLE;
  ctx.strokeStyle = '#000';
  ctx.lineWidth = 0.05;
  ctx.beginPath();
  ctx.moveTo(u.x, u.y);
  ctx.lineTo(cx, cy);
  ctx.stroke();
  ellipse(ctx, cx, cy, u.r * 1.02, u.r * 0.96, u.tilt, '#000');
}

export function drawUmbrella(ctx: Ctx, u: Umbrella, lod: number): void {
  const top = -POLE * KV;
  ctx.strokeStyle = '#d9d6cf';
  ctx.lineWidth = 0.045;
  ctx.beginPath();
  ctx.moveTo(u.x, u.y);
  ctx.lineTo(u.x, u.y + top);
  ctx.stroke();
  ctx.save();
  ctx.translate(u.x, u.y + top);
  ctx.rotate(u.tilt * 0.3);
  ctx.scale(1, 0.86);
  const panels = 8;
  const a = PALETTE[u.colors[0]];
  const b = PALETTE[u.colors[1]];
  for (let i = 0; i < panels; i++) {
    const a0 = (i / panels) * Math.PI * 2;
    const a1 = ((i + 1) / panels) * Math.PI * 2;
    let c = a;
    if (u.style === 'alternate') c = i % 2 ? b : a;
    // Light comes from the top of the screen: the far panels catch it, the near ones fall into shade.
    const lit = -Math.sin((a0 + a1) / 2) * 0.12 + Math.cos((a0 + a1) / 2) * -0.04;
    ctx.fillStyle = shade(c, lit);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a0) * u.r, Math.sin(a0) * u.r);
    // Scalloped edge between ribs.
    const am = (a0 + a1) / 2;
    ctx.quadraticCurveTo(Math.cos(am) * u.r * 0.9, Math.sin(am) * u.r * 0.9, Math.cos(a1) * u.r, Math.sin(a1) * u.r);
    ctx.closePath();
    ctx.fill();
  }
  if (u.style === 'rings') {
    ctx.strokeStyle = b;
    ctx.lineWidth = u.r * 0.16;
    ctx.beginPath();
    ctx.arc(0, 0, u.r * 0.62, 0, Math.PI * 2);
    ctx.stroke();
  }
  if (lod > 14) {
    ctx.strokeStyle = 'rgba(0,0,0,0.12)';
    ctx.lineWidth = 0.02;
    ctx.beginPath();
    for (let i = 0; i < panels; i++) {
      const ang = (i / panels) * Math.PI * 2;
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(ang) * u.r, Math.sin(ang) * u.r);
    }
    ctx.stroke();
  }
  circle(ctx, 0, 0, 0.07, shade(a, -0.25));
  ctx.restore();
}

// ----- Towels, windbreaks, deckchairs --------------------------------------------------------------------

export function drawTowel(ctx: Ctx, t: Towel, lod: number): void {
  ctx.save();
  ctx.translate(t.x, t.y);
  ctx.rotate(t.heading);
  const c = PALETTE[t.color];
  ctx.fillStyle = c;
  ctx.beginPath();
  ctx.roundRect(-t.l / 2 - 0.15, -t.w / 2, t.l, t.w, 0.06);
  ctx.fill();
  if (t.pattern !== 'plain' && lod > 9) {
    ctx.save();
    ctx.clip();
    ctx.fillStyle = PALETTE[t.color2] === c ? stripeInk(c) : PALETTE[t.color2];
    if (t.pattern === 'striped') {
      for (let x = -t.l / 2; x < t.l / 2; x += 0.3) ctx.fillRect(x - 0.15, -1, 0.13, 2);
    } else {
      for (let x = -t.l / 2; x < t.l / 2; x += 0.22) {
        for (let y = -t.w / 2; y < t.w / 2; y += 0.22) {
          ctx.beginPath();
          ctx.arc(x + 0.02, y + 0.1, 0.04, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    ctx.restore();
  }
  if (lod > 20) {
    // Fringe at each end, and a few creases.
    ctx.strokeStyle = shade(c, 0.25);
    ctx.lineWidth = 0.015;
    ctx.beginPath();
    for (let y = -t.w / 2 + 0.04; y < t.w / 2; y += 0.06) {
      ctx.moveTo(-t.l / 2 - 0.15, y);
      ctx.lineTo(-t.l / 2 - 0.22, y);
      ctx.moveTo(t.l / 2 - 0.15, y);
      ctx.lineTo(t.l / 2 - 0.08, y);
    }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(0,0,0,0.08)';
    ctx.lineWidth = 0.025;
    ctx.beginPath();
    ctx.moveTo(-0.4, -t.w / 2 + 0.1);
    ctx.quadraticCurveTo(-0.2, 0, -0.45, t.w / 2 - 0.12);
    ctx.stroke();
  }
  ctx.restore();
}

const WB_H = 1.15;

export function windbreakShadow(ctx: Ctx, w: Windbreak): void {
  ctx.fillStyle = '#000';
  for (let i = 0; i < w.pts.length - 1; i++) {
    const a = w.pts[i];
    const b = w.pts[i + 1];
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(b.x + SUN_DX * WB_H, b.y + SUN_DY * WB_H);
    ctx.lineTo(a.x + SUN_DX * WB_H, a.y + SUN_DY * WB_H);
    ctx.closePath();
    ctx.fill();
  }
}

export function drawWindbreak(ctx: Ctx, w: Windbreak, lod: number): void {
  const top = -WB_H * KV;
  const a = PALETTE[w.colors[0]];
  const b = PALETTE[w.colors[1]];
  for (let i = 0; i < w.pts.length - 1; i++) {
    const p = w.pts[i];
    const q = w.pts[i + 1];
    // Vertical stripes across each panel.
    const n = 4;
    for (let s = 0; s < n; s++) {
      const t0 = s / n;
      const t1 = (s + 1) / n;
      const x0 = p.x + (q.x - p.x) * t0;
      const y0 = p.y + (q.y - p.y) * t0;
      const x1 = p.x + (q.x - p.x) * t1;
      const y1 = p.y + (q.y - p.y) * t1;
      const facing = q.x - p.x > 0 ? 0 : -0.12;
      ctx.fillStyle = shade(s % 2 ? b : a, facing);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.lineTo(x1, y1 + top);
      ctx.lineTo(x0, y0 + top);
      ctx.closePath();
      ctx.fill();
    }
  }
  if (lod > 10) {
    ctx.strokeStyle = '#8b6a45';
    ctx.lineWidth = 0.05;
    ctx.beginPath();
    for (const p of w.pts) {
      ctx.moveTo(p.x, p.y + 0.05);
      ctx.lineTo(p.x, p.y + top - 0.06);
    }
    ctx.stroke();
  }
}

export function deckchairShadow(ctx: Ctx, d: Deckchair): void {
  const dx = Math.cos(d.heading);
  const dy = Math.sin(d.heading);
  ctx.fillStyle = '#000';
  ctx.beginPath();
  ctx.moveTo(d.x - dx * 0.35 - dy * 0.28, d.y - dy * 0.35 + dx * 0.28);
  ctx.lineTo(d.x - dx * 0.35 + dy * 0.28, d.y - dy * 0.35 - dx * 0.28);
  ctx.lineTo(d.x - dx * 0.35 + dy * 0.28 + SUN_DX * 0.95, d.y - dy * 0.35 - dx * 0.28 + SUN_DY * 0.95);
  ctx.lineTo(d.x - dx * 0.35 - dy * 0.28 + SUN_DX * 0.95, d.y - dy * 0.35 + dx * 0.28 + SUN_DY * 0.95);
  ctx.closePath();
  ctx.fill();
}

export function drawDeckchair(ctx: Ctx, d: Deckchair, lod: number): void {
  const dx = Math.cos(d.heading);
  const dy = Math.sin(d.heading);
  const px = -dy;
  const py = dx;
  const w = 0.3;
  // The sling runs from the front bar (low) to the top of the back (high, behind the sitter).
  const front = { x: d.x + dx * 0.4, y: d.y + dy * 0.4 - 0.35 * KV };
  const back = { x: d.x - dx * 0.38, y: d.y - dy * 0.38 - 0.95 * KV };
  ctx.strokeStyle = '#a07a4d';
  ctx.lineWidth = 0.05;
  ctx.beginPath();
  for (const s of [-1, 1]) {
    ctx.moveTo(d.x + dx * 0.45 + px * w * s, d.y + dy * 0.45 + py * w * s);
    ctx.lineTo(back.x + px * w * s, back.y + py * w * s);
    ctx.moveTo(d.x - dx * 0.2 + px * w * s, d.y - dy * 0.2 + py * w * s);
    ctx.lineTo(front.x + px * w * s, front.y + py * w * s);
  }
  ctx.stroke();
  const n = lod > 12 ? 6 : 1;
  for (let i = 0; i < n; i++) {
    const s0 = -1 + (2 * i) / n;
    const s1 = -1 + (2 * (i + 1)) / n;
    ctx.fillStyle = i % 2 ? PALETTE[d.colors[1]] : PALETTE[d.colors[0]];
    ctx.beginPath();
    ctx.moveTo(front.x + px * w * s0, front.y + py * w * s0);
    ctx.quadraticCurveTo(d.x + px * w * s0, d.y - 0.15 * KV + py * w * s0, back.x + px * w * s0, back.y + py * w * s0);
    ctx.lineTo(back.x + px * w * s1, back.y + py * w * s1);
    ctx.quadraticCurveTo(
      d.x + px * w * s1,
      d.y - 0.15 * KV + py * w * s1,
      front.x + px * w * s1,
      front.y + py * w * s1,
    );
    ctx.closePath();
    ctx.fill();
  }
}

// ----- Props --------------------------------------------------------------------------------------------

/** An axis-aligned box: its top face, then the face looking down the beach at us. */
function box(ctx: Ctx, x: number, y: number, w: number, d: number, h: number, top: string, front: string): void {
  const hz = h * KV;
  ctx.fillStyle = front;
  ctx.fillRect(x - w / 2, y + d / 2 - hz, w, hz);
  ctx.fillStyle = top;
  ctx.fillRect(x - w / 2, y - d / 2 - hz, w, d);
}

export function propShadow(ctx: Ctx, p: Prop): void {
  const h =
    p.type === 'cooler'
      ? 0.38
      : p.type === 'bag'
        ? 0.3
        : p.type === 'speaker'
          ? 0.2
          : p.type === 'bucket'
            ? 0.2
            : p.type === 'ball'
              ? 0.3
              : 0.05;
  if (h < 0.1) return;
  ctx.fillStyle = '#000';
  ctx.beginPath();
  ctx.ellipse(p.x + SUN_DX * h * 0.6, p.y + SUN_DY * h * 0.6, 0.28, 0.2, Math.atan2(SUN_DY, SUN_DX), 0, Math.PI * 2);
  ctx.fill();
}

export function drawProp(ctx: Ctx, p: Prop, lod: number): void {
  const c = PALETTE[p.color];
  switch (p.type) {
    case 'cooler':
      box(ctx, p.x, p.y, 0.6, 0.38, 0.38, '#f5f3ee', p.color === 'white' ? PALETTE.blue : c);
      if (lod > 18) {
        ctx.fillStyle = 'rgba(0,0,0,0.15)';
        ctx.fillRect(p.x - 0.2, p.y - 0.19 - 0.38 * KV + 0.14, 0.4, 0.04);
      }
      break;
    case 'speaker':
      box(ctx, p.x, p.y, 0.3, 0.14, 0.18, '#2a2a2e', '#1a1a1e');
      break;
    case 'bag': {
      ellipse(ctx, p.x, p.y - 0.08, 0.3, 0.2, 0, c);
      if (p.color2 && lod > 12) {
        ctx.strokeStyle = PALETTE[p.color2];
        ctx.lineWidth = 0.03;
        ctx.beginPath();
        ctx.arc(p.x, p.y - 0.18, 0.12, Math.PI, Math.PI * 2);
        ctx.stroke();
      }
      break;
    }
    case 'surfboard':
    case 'bodyboard': {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.heading);
      if (p.type === 'surfboard') {
        ellipse(ctx, 0, 0, 1.0, 0.27, 0, c);
        ctx.strokeStyle = shade(c, -0.25);
        ctx.lineWidth = 0.02;
        ctx.beginPath();
        ctx.moveTo(-0.92, 0);
        ctx.lineTo(0.95, 0);
        ctx.stroke();
      } else {
        ctx.fillStyle = c;
        ctx.beginPath();
        ctx.roundRect(-0.48, -0.25, 0.96, 0.5, 0.1);
        ctx.fill();
        ctx.fillStyle = PALETTE[p.color2];
        ctx.fillRect(-0.48, -0.05, 0.96, 0.1);
      }
      ctx.restore();
      break;
    }
    case 'bucket':
      bucket(ctx, p.x, p.y, 0.1, c);
      break;
    case 'spade':
      ctx.strokeStyle = '#c9a46a';
      ctx.lineWidth = 0.03;
      ctx.beginPath();
      ctx.moveTo(p.x - 0.2, p.y);
      ctx.lineTo(p.x + 0.1, p.y);
      ctx.stroke();
      ellipse(ctx, p.x + 0.16, p.y, 0.08, 0.06, 0, c);
      break;
    case 'ball':
      beachBall(ctx, p.x, p.y - 0.12, 0.15);
      break;
    case 'flipflops':
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.heading);
      ellipse(ctx, -0.06, 0, 0.13, 0.05, 0, c);
      ellipse(ctx, 0.08, 0.1, 0.13, 0.05, 0.2, c);
      ctx.restore();
      break;
    case 'bottle':
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.heading);
      ctx.fillStyle = p.color === 'green' ? '#4f8f5a' : '#9fd0e8';
      ctx.beginPath();
      ctx.roundRect(-0.13, -0.035, 0.26, 0.07, 0.03);
      ctx.fill();
      ctx.restore();
      break;
    case 'ring':
      swimRing(ctx, p.x, p.y, 0.32, c);
      break;
    case 'flamingo':
      flamingoFloat(ctx, p.x, p.y, PALETTE.pink, 0.95);
      break;
    case 'book':
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.heading);
      ctx.fillStyle = c;
      ctx.fillRect(-0.1, -0.07, 0.2, 0.14);
      ctx.restore();
      break;
    case 'hat':
      ellipse(ctx, p.x, p.y, 0.22, 0.2, 0, shade(PALETTE.white, -0.12));
      ellipse(ctx, p.x, p.y - 0.02, 0.11, 0.1, 0, PALETTE.white);
      break;
    case 'picnic': {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.heading * 0.2);
      ctx.fillStyle = '#f2eee6';
      ctx.fillRect(-0.55, -0.4, 1.1, 0.8);
      if (lod > 8) {
        ctx.fillStyle = alpha(PALETTE.red, 0.75);
        for (let i = -0.55; i < 0.55; i += 0.2) ctx.fillRect(i, -0.4, 0.1, 0.8);
        for (let j = -0.4; j < 0.4; j += 0.2) ctx.fillRect(-0.55, j, 1.1, 0.1);
      }
      // Lunch: sandwiches, a bag of crisps, an apple.
      ctx.fillStyle = '#f0d9a6';
      ctx.beginPath();
      ctx.moveTo(-0.3, -0.15);
      ctx.lineTo(-0.05, -0.15);
      ctx.lineTo(-0.3, 0.1);
      ctx.fill();
      ctx.fillStyle = '#e9c36b';
      ctx.beginPath();
      ctx.moveTo(-0.15, 0.05);
      ctx.lineTo(0.08, 0.05);
      ctx.lineTo(-0.15, 0.28);
      ctx.fill();
      ctx.fillStyle = PALETTE.blue;
      ctx.fillRect(0.12, -0.25, 0.18, 0.24);
      circle(ctx, 0.3, 0.2, 0.06, '#c93a2e');
      ctx.restore();
      break;
    }
  }
}

// ----- Sandcastles and writing in the sand ---------------------------------------------------------------

export function castleShadow(ctx: Ctx, c: Castle): void {
  ctx.fillStyle = '#000';
  for (const t of c.towers) {
    ctx.beginPath();
    ctx.ellipse(c.x + t.dx + SUN_DX * t.h * 0.7, c.y + t.dy + SUN_DY * t.h * 0.7, t.r * 1.1, t.r, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function drawCastle(ctx: Ctx, c: Castle, sand: string): void {
  const wet = shade(sand, -0.16);
  if (c.moat > 0) {
    ctx.strokeStyle = shade(sand, -0.3);
    ctx.lineWidth = 0.18;
    ctx.beginPath();
    ctx.ellipse(c.x, c.y, c.moat, c.moat * 0.72, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(118,182,190,0.7)';
    ctx.lineWidth = 0.09;
    ctx.stroke();
  }
  // A low heap of packed wet sand, then the bucket-moulded towers on it.
  const span = 0.25 + c.towers.length * 0.21;
  ellipse(ctx, c.x + 0.05, c.y + 0.05, span, 0.26, 0, shade(wet, -0.1));
  ellipse(ctx, c.x, c.y - 0.03, span * 0.94, 0.22, 0, wet);
  const sorted = [...c.towers].sort((a, b) => a.dy - b.dy);
  for (const t of sorted) {
    const x = c.x + t.dx;
    const y = c.y + t.dy;
    const hz = (t.h + 0.12) * KV * 1.4;
    // The face looking down the beach, slightly tapered like a bucket mould.
    ctx.fillStyle = shade(wet, -0.08);
    ctx.beginPath();
    ctx.moveTo(x - t.r, y);
    ctx.lineTo(x - t.r * 0.86, y - hz);
    ctx.lineTo(x + t.r * 0.86, y - hz);
    ctx.lineTo(x + t.r, y);
    ctx.closePath();
    ctx.fill();
    ellipse(ctx, x, y, t.r, t.r * 0.5, 0, shade(wet, -0.08));
    // The top, lit, with its crenellations.
    ellipse(ctx, x, y - hz, t.r * 0.86, t.r * 0.43, 0, shade(sand, 0.04));
    ctx.fillStyle = shade(wet, -0.02);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      ctx.beginPath();
      ctx.ellipse(
        x + Math.cos(a) * t.r * 0.72,
        y - hz + Math.sin(a) * t.r * 0.36 - 0.03,
        t.r * 0.2,
        t.r * 0.13,
        0,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
    ellipse(ctx, x, y - hz, t.r * 0.42, t.r * 0.2, 0, shade(wet, -0.14));
  }
  if (c.flag) {
    const t = sorted[sorted.length - 1];
    const x = c.x + t.dx;
    const y = c.y + t.dy - (t.h + 0.12) * KV * 1.4;
    ctx.strokeStyle = '#7a6448';
    ctx.lineWidth = 0.015;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, y - 0.25);
    ctx.stroke();
    ctx.fillStyle = PALETTE[c.flag];
    ctx.beginPath();
    ctx.moveTo(x, y - 0.25);
    ctx.lineTo(x + 0.13, y - 0.21);
    ctx.lineTo(x, y - 0.17);
    ctx.fill();
  }
}

export function drawMessage(ctx: Ctx, m: Message, sand: string, family: string): void {
  ctx.save();
  ctx.translate(m.x, m.y);
  ctx.rotate(m.heading);
  ctx.font = `${m.size}px ${family}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  // A groove: the far wall in shadow, the near wall catching the light.
  ctx.lineWidth = m.size * 0.11;
  ctx.strokeStyle = shade(sand, -0.3);
  ctx.strokeText(m.text, 0, 0);
  ctx.lineWidth = m.size * 0.05;
  ctx.strokeStyle = shade(sand, 0.22);
  ctx.strokeText(m.text, m.size * 0.025, m.size * 0.035);
  if (m.heart) {
    const w = ctx.measureText(m.text).width;
    ctx.translate(0, 0);
    ctx.lineWidth = m.size * 0.08;
    ctx.strokeStyle = shade(sand, -0.28);
    const r = Math.max(w * 0.62, m.size * 1.1);
    ctx.beginPath();
    ctx.moveTo(0, r * 0.55);
    ctx.bezierCurveTo(-r * 1.15, -r * 0.1, -r * 0.55, -r * 0.85, 0, -r * 0.35);
    ctx.bezierCurveTo(r * 0.55, -r * 0.85, r * 1.15, -r * 0.1, 0, r * 0.55);
    ctx.stroke();
  }
  ctx.restore();
}

// ----- Dogs and gulls ---------------------------------------------------------------------------------------

export function dogShadow(ctx: Ctx, d: Dog): void {
  const s = d.size;
  ctx.fillStyle = '#000';
  ctx.beginPath();
  ctx.ellipse(d.x + SUN_DX * 0.3 * s, d.y + SUN_DY * 0.3 * s, 0.36 * s, 0.16 * s, d.heading, 0, Math.PI * 2);
  ctx.fill();
}

export function drawDog(ctx: Ctx, d: Dog, t: number, lod: number): void {
  const s = d.size;
  ctx.save();
  ctx.translate(d.x, d.y);
  const moving = d.speed > 0.05;
  if (d.lying) {
    ctx.rotate(d.heading);
    ellipse(ctx, 0, 0, 0.34 * s, 0.2 * s, 0, d.coat);
    circle(ctx, 0.28 * s, 0.08 * s, 0.12 * s, d.coat);
    if (d.patch) ellipse(ctx, -0.05 * s, -0.05 * s, 0.12 * s, 0.08 * s, 0.3, d.patch);
    ellipse(ctx, 0.3 * s, -0.04 * s, 0.05 * s, 0.07 * s, 0.4, shade(d.coat, -0.25));
    ctx.restore();
    return;
  }
  const lift = -0.3 * s * KV;
  const gaitRate = moving ? 10 : 0;
  const leg = Math.sin(t * gaitRate + d.phase) * 0.08 * s;
  const fx = Math.cos(d.heading);
  const fy = Math.sin(d.heading);
  ctx.strokeStyle = shade(d.coat, -0.15);
  ctx.lineWidth = 0.05 * s;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (const [ox, sign] of [
    [0.2, 1],
    [-0.2, -1],
  ] as const) {
    const bx = fx * ox * s;
    const by = fy * ox * s * 0.6;
    ctx.moveTo(bx - 0.06 * s, by + lift);
    ctx.lineTo(bx - 0.06 * s + leg * sign, by);
    ctx.moveTo(bx + 0.06 * s, by + lift);
    ctx.lineTo(bx + 0.06 * s - leg * sign, by);
  }
  ctx.stroke();
  ctx.translate(0, lift);
  ctx.rotate(Math.atan2(fy * 0.8, fx));
  ellipse(ctx, 0, 0, 0.32 * s, 0.13 * s, 0, d.coat);
  if (d.patch) ellipse(ctx, -0.05 * s, 0, 0.12 * s, 0.09 * s, 0, d.patch);
  circle(ctx, 0.34 * s, 0, 0.11 * s, d.coat);
  ellipse(ctx, 0.43 * s, 0, 0.06 * s, 0.045 * s, 0, shade(d.coat, -0.1));
  if (lod > 16) circle(ctx, 0.48 * s, 0, 0.018 * s, '#111');
  ellipse(ctx, 0.3 * s, -0.09 * s, 0.05 * s, 0.03 * s, 0.6, shade(d.coat, -0.3));
  ellipse(ctx, 0.3 * s, 0.09 * s, 0.05 * s, 0.03 * s, -0.6, shade(d.coat, -0.3));
  // Tail, wagging.
  const wag = Math.sin(t * 12 + d.phase) * 0.5;
  ctx.strokeStyle = d.coat;
  ctx.lineWidth = 0.045 * s;
  ctx.beginPath();
  ctx.moveTo(-0.3 * s, 0);
  ctx.quadraticCurveTo(-0.42 * s, wag * 0.05, -0.5 * s, wag * 0.15 * s);
  ctx.stroke();
  ctx.restore();
}

export function gullShadow(ctx: Ctx, g: Gull, t: number): void {
  const ox = SUN_DX * (g.alt + 0.25);
  const oy = SUN_DY * (g.alt + 0.25);
  ctx.save();
  ctx.translate(g.x + ox, g.y + oy);
  ctx.rotate(g.heading);
  ctx.fillStyle = '#000';
  if (g.flying) {
    const flap = Math.sin(t * 6 + g.phase) * 0.3;
    ctx.beginPath();
    ctx.moveTo(0.2, 0);
    ctx.lineTo(-0.05, -0.65 + flap * 0.2);
    ctx.lineTo(-0.15, 0);
    ctx.lineTo(-0.05, 0.65 - flap * 0.2);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.ellipse(0, 0, 0.2, 0.08, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

export function drawGull(ctx: Ctx, g: Gull, t: number, lod: number): void {
  ctx.save();
  ctx.translate(g.x, g.y - g.alt * KV);
  if (g.flying) {
    ctx.rotate(g.heading);
    const flap = Math.sin(t * 6 + g.phase);
    const span = 0.62 * (0.75 + 0.25 * Math.abs(flap));
    ctx.fillStyle = '#c9cdd2';
    ctx.beginPath();
    ctx.moveTo(0.05, -0.04);
    ctx.quadraticCurveTo(0.02, -span * 0.6, -0.12, -span);
    ctx.lineTo(-0.12, -0.04);
    ctx.moveTo(0.05, 0.04);
    ctx.quadraticCurveTo(0.02, span * 0.6, -0.12, span);
    ctx.lineTo(-0.12, 0.04);
    ctx.fill();
    ctx.fillStyle = '#222';
    ctx.beginPath();
    ctx.moveTo(-0.08, -span * 0.85);
    ctx.lineTo(-0.12, -span);
    ctx.lineTo(-0.02, -span * 0.82);
    ctx.moveTo(-0.08, span * 0.85);
    ctx.lineTo(-0.12, span);
    ctx.lineTo(-0.02, span * 0.82);
    ctx.fill();
    ellipse(ctx, 0, 0, 0.2, 0.06, 0, '#f7f7f4');
    circle(ctx, 0.18, 0, 0.045, '#f7f7f4');
  } else {
    const hop = g.thief ? Math.abs(Math.sin(t * 7 + g.phase)) * 0.04 : 0;
    ctx.translate(0, -0.12 * KV - hop);
    const face = Math.cos(g.heading) >= 0 ? 1 : -1;
    ctx.scale(face, 1);
    ellipse(ctx, 0, 0, 0.17, 0.08, 0, '#f6f6f3');
    ellipse(ctx, -0.04, -0.015, 0.13, 0.055, 0, '#b9bec5');
    ctx.fillStyle = '#222';
    ctx.beginPath();
    ctx.moveTo(-0.13, -0.02);
    ctx.lineTo(-0.24, 0.0);
    ctx.lineTo(-0.12, 0.03);
    ctx.fill();
    const peck = g.thief ? Math.max(0, Math.sin(t * 5 + g.phase)) * 0.05 : 0;
    circle(ctx, 0.14, -0.05 + peck, 0.055, '#f6f6f3');
    ctx.fillStyle = '#f2b21c';
    ctx.beginPath();
    ctx.moveTo(0.19, -0.055 + peck);
    ctx.lineTo(0.27, -0.04 + peck);
    ctx.lineTo(0.19, -0.03 + peck);
    ctx.fill();
    if (lod > 20) circle(ctx, 0.155, -0.065 + peck, 0.01, '#111');
    ctx.strokeStyle = '#e0a06a';
    ctx.lineWidth = 0.015;
    ctx.beginPath();
    ctx.moveTo(-0.02, 0.06);
    ctx.lineTo(-0.02, 0.12 * KV + 0.06);
    ctx.moveTo(0.04, 0.06);
    ctx.lineTo(0.04, 0.12 * KV + 0.06);
    ctx.stroke();
    if (g.thief) {
      // The prize: a sandwich in its beak.
      ctx.fillStyle = '#f0d9a6';
      ctx.beginPath();
      ctx.moveTo(0.24, -0.05 + peck);
      ctx.lineTo(0.36, -0.08 + peck);
      ctx.lineTo(0.33, 0.02 + peck);
      ctx.fill();
    }
  }
  ctx.restore();
}

// ----- Kites and boats ------------------------------------------------------------------------------------

export function kitePos(k: Kite, t: number): { x: number; y: number; alt: number } {
  const sway = Math.sin(t * 0.7 + k.phase) * 1.6;
  const dip = Math.sin(t * 1.3 + k.phase * 2) * 1.2;
  return { x: k.x + k.dx + sway, y: k.y + k.dy, alt: k.alt + dip };
}

export function kiteShadow(ctx: Ctx, k: Kite, t: number): void {
  const p = kitePos(k, t);
  ctx.fillStyle = '#000';
  ctx.save();
  ctx.translate(p.x + SUN_DX * p.alt, p.y + SUN_DY * p.alt);
  ctx.beginPath();
  ctx.moveTo(0, -0.55);
  ctx.lineTo(0.4, 0);
  ctx.lineTo(0, 0.7);
  ctx.lineTo(-0.4, 0);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export function drawKite(ctx: Ctx, k: Kite, t: number, hand: { x: number; y: number }): void {
  const p = kitePos(k, t);
  const kx = p.x;
  const ky = p.y - p.alt * KV;
  ctx.strokeStyle = 'rgba(40,40,40,0.55)';
  ctx.lineWidth = 0.02;
  ctx.beginPath();
  ctx.moveTo(hand.x, hand.y);
  ctx.quadraticCurveTo((hand.x + kx) / 2, (hand.y + ky) / 2 + 1.2, kx, ky + 0.5);
  ctx.stroke();
  ctx.save();
  ctx.translate(kx, ky);
  ctx.rotate(Math.sin(t * 1.1 + k.phase) * 0.15);
  const a = PALETTE[k.color];
  const b = PALETTE[k.color2];
  ctx.fillStyle = a;
  ctx.beginPath();
  ctx.moveTo(0, -0.55);
  ctx.lineTo(0.42, 0);
  ctx.lineTo(0, 0.75);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = shade(a, -0.15);
  ctx.beginPath();
  ctx.moveTo(0, -0.55);
  ctx.lineTo(-0.42, 0);
  ctx.lineTo(0, 0.75);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = b;
  ctx.beginPath();
  ctx.moveTo(0, -0.55);
  ctx.lineTo(0.42, 0);
  ctx.lineTo(0, 0);
  ctx.closePath();
  ctx.fill();
  // Tail ribbons.
  ctx.strokeStyle = b;
  ctx.lineWidth = 0.05;
  ctx.beginPath();
  ctx.moveTo(0, 0.75);
  for (let i = 1; i <= 6; i++) {
    ctx.lineTo(Math.sin(t * 3 + i + k.phase) * 0.18, 0.75 + i * 0.28);
  }
  ctx.stroke();
  ctx.restore();
}

export function drawBoat(ctx: Ctx, b: Boat, t: number, water: string): void {
  ctx.save();
  ctx.translate(b.x, b.y);
  const dir = Math.cos(b.heading) >= 0 ? 1 : -1;
  // Wake.
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 0.08;
  ctx.beginPath();
  const len = b.type === 'sail' ? 6 : 3;
  ctx.moveTo(-dir * 1.6, -0.2);
  ctx.quadraticCurveTo(-dir * len * 0.6, -0.6, -dir * len, -1);
  ctx.moveTo(-dir * 1.6, 0.25);
  ctx.quadraticCurveTo(-dir * len * 0.6, 0.65, -dir * len, 1.05);
  ctx.stroke();
  ctx.scale(dir, 1);
  const bob = Math.sin(t * 1.4 + b.phase) * 0.04;
  ctx.translate(0, bob);
  if (b.type === 'sail') {
    ctx.fillStyle = '#f5f3ee';
    ctx.beginPath();
    ctx.moveTo(-1.9, -0.45);
    ctx.lineTo(1.6, -0.45);
    ctx.quadraticCurveTo(2.6, 0, 1.6, 0.45);
    ctx.lineTo(-1.9, 0.45);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = PALETTE[b.color];
    ctx.fillRect(-1.9, 0.25, 3.5, 0.2);
    // Mast and sail rising up the screen.
    ctx.strokeStyle = '#555';
    ctx.lineWidth = 0.05;
    ctx.beginPath();
    ctx.moveTo(0.4, 0);
    ctx.lineTo(0.4, -6.5 * KV);
    ctx.stroke();
    ctx.fillStyle = 'rgba(250,250,246,0.95)';
    ctx.beginPath();
    ctx.moveTo(0.35, -6.3 * KV);
    ctx.quadraticCurveTo(-0.6, -3 * KV, -1.6, -0.3);
    ctx.lineTo(0.35, -0.25);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.08)';
    ctx.beginPath();
    ctx.moveTo(0.35, -6.3 * KV);
    ctx.lineTo(0.35, -0.25);
    ctx.lineTo(-0.2, -0.3);
    ctx.closePath();
    ctx.fill();
  } else if (b.type === 'kayak') {
    ellipse(ctx, 0, 0, 1.6, 0.28, 0, PALETTE[b.color]);
    ellipse(ctx, 0.1, 0, 0.35, 0.16, 0, '#262626');
    const s = Math.sin(t * 2.4 + b.phase);
    ctx.strokeStyle = '#333';
    ctx.lineWidth = 0.04;
    ctx.beginPath();
    ctx.moveTo(0.1 - s * 0.3, -0.9);
    ctx.lineTo(0.1 + s * 0.3, 0.9);
    ctx.stroke();
    ellipse(ctx, 0.1, -0.22, 0.16, 0.12, 0, PALETTE.navy);
    circle(ctx, 0.1, -0.33, 0.1, '#3a271c');
  } else if (b.type === 'sup') {
    ellipse(ctx, 0, 0, 1.5, 0.35, 0, PALETTE[b.color]);
    ctx.strokeStyle = 'rgba(0,0,0,0.25)';
    ctx.lineWidth = 0.02;
    ctx.beginPath();
    ctx.moveTo(-1.3, 0);
    ctx.lineTo(1.3, 0);
    ctx.stroke();
    // The paddler stands up the screen.
    ctx.strokeStyle = '#d39a72';
    ctx.lineWidth = 0.1;
    ctx.beginPath();
    ctx.moveTo(-0.08, 0);
    ctx.lineTo(-0.06, -0.38);
    ctx.moveTo(0.08, 0);
    ctx.lineTo(0.06, -0.38);
    ctx.stroke();
    ctx.fillStyle = PALETTE.black;
    ctx.fillRect(-0.17, -0.7, 0.34, 0.32);
    circle(ctx, 0, -0.78, 0.11, '#4a3020');
    const s = Math.sin(t * 1.6 + b.phase);
    ctx.strokeStyle = '#333';
    ctx.lineWidth = 0.035;
    ctx.beginPath();
    ctx.moveTo(0.2, -0.75);
    ctx.lineTo(0.5 + s * 0.4, 0.3);
    ctx.stroke();
  } else {
    ellipse(ctx, 0, 0, 1.9, 0.6, 0, PALETTE.orange);
    ellipse(ctx, 0.1, 0, 1.4, 0.35, 0, '#3c3c40');
    circle(ctx, -0.6, -0.15, 0.12, '#f5c51c');
    circle(ctx, 0.3, -0.15, 0.12, '#f5c51c');
  }
  void water;
  ctx.restore();
}

// ----- Fixtures --------------------------------------------------------------------------------------------

export function drawPromenade(ctx: Ctx, w: World, x0: number, x1: number, lod: number): void {
  // Paving.
  ctx.fillStyle = '#d8d2c6';
  ctx.fillRect(x0, -2, x1 - x0, PROM_Y + 2);
  ctx.fillStyle = '#cfc8bb';
  ctx.fillRect(x0, 4.6, x1 - x0, 5.2);
  if (lod > 9) {
    ctx.strokeStyle = 'rgba(120,110,95,0.18)';
    ctx.lineWidth = 0.03;
    ctx.beginPath();
    for (let x = Math.floor(x0 / 1.2) * 1.2; x < x1; x += 1.2) {
      ctx.moveTo(x, 4.6);
      ctx.lineTo(x, 9.8);
    }
    for (let y = 4.6; y < 9.8; y += 0.6) {
      ctx.moveTo(x0, y);
      ctx.lineTo(x1, y);
    }
    ctx.stroke();
  }
  // Kerb and the coping stone along the top of the wall.
  ctx.fillStyle = '#bdb5a6';
  ctx.fillRect(x0, 9.8, x1 - x0, PROM_Y - 9.8);
  // Hut shadows fall on the paving.
  ctx.fillStyle = 'rgba(40,50,90,0.22)';
  for (const h of w.huts) {
    if (h.x > x1 || h.x + h.w < x0) continue;
    ctx.beginPath();
    ctx.moveTo(h.x, 3.6);
    ctx.lineTo(h.x + h.w, 3.6);
    ctx.lineTo(h.x + h.w + SUN_DX * 2.6, 3.6 + SUN_DY * 2.6);
    ctx.lineTo(h.x + SUN_DX * 2.6, 3.6 + SUN_DY * 2.6);
    ctx.closePath();
    ctx.fill();
  }
}

export function drawSeaWall(ctx: Ctx, w: World, x0: number, x1: number, lod: number): void {
  const g = ctx.createLinearGradient(0, PROM_Y, 0, SAND_Y);
  g.addColorStop(0, '#a79f91');
  g.addColorStop(1, '#857d70');
  ctx.fillStyle = g;
  ctx.fillRect(x0, PROM_Y, x1 - x0, SAND_Y - PROM_Y);
  if (lod > 10) {
    ctx.strokeStyle = 'rgba(60,55,45,0.22)';
    ctx.lineWidth = 0.025;
    ctx.beginPath();
    for (let row = 0; row < 3; row++) {
      const y = PROM_Y + ((SAND_Y - PROM_Y) * (row + 1)) / 3.2;
      ctx.moveTo(x0, y);
      ctx.lineTo(x1, y);
      for (let x = Math.floor(x0 / 1.4) * 1.4 + (row % 2) * 0.7; x < x1; x += 1.4) {
        ctx.moveTo(x, y - (SAND_Y - PROM_Y) / 3.2);
        ctx.lineTo(x, y);
      }
    }
    ctx.stroke();
  }
  // Steps down to the sand.
  for (const s of w.steps) {
    if (s < x0 - 3 || s > x1 + 3) continue;
    const n = 6;
    for (let i = 0; i < n; i++) {
      const y = PROM_Y + ((SAND_Y - PROM_Y) * i) / n;
      ctx.fillStyle = i % 2 ? '#c9c1b2' : '#d6cfc1';
      ctx.fillRect(s - 1.6, y, 3.2, (SAND_Y - PROM_Y) / n + 0.01);
    }
    ctx.fillStyle = '#8e8676';
    ctx.fillRect(s - 1.75, PROM_Y - 0.1, 0.15, SAND_Y - PROM_Y + 0.1);
    ctx.fillRect(s + 1.6, PROM_Y - 0.1, 0.15, SAND_Y - PROM_Y + 0.1);
  }
}

/** The wall throws its shadow across the top of the sand. */
export function seaWallShadow(ctx: Ctx, x0: number, x1: number): void {
  const h = 2.4;
  ctx.fillStyle = '#000';
  ctx.beginPath();
  ctx.moveTo(x0, SAND_Y - 0.01);
  ctx.lineTo(x1, SAND_Y - 0.01);
  ctx.lineTo(x1, SAND_Y + SUN_DY * h * 0.9);
  ctx.lineTo(x0, SAND_Y + SUN_DY * h * 0.9);
  ctx.closePath();
  ctx.fill();
}

export function drawRailing(ctx: Ctx, x0: number, x1: number, lod: number): void {
  const y = PROM_Y - 0.15;
  const top = -1.05 * KV;
  ctx.strokeStyle = '#2c5e6b';
  ctx.lineWidth = 0.05;
  ctx.beginPath();
  ctx.moveTo(x0, y + top);
  ctx.lineTo(x1, y + top);
  ctx.moveTo(x0, y + top * 0.5);
  ctx.lineTo(x1, y + top * 0.5);
  if (lod > 6) {
    for (let x = Math.floor(x0 / 1.8) * 1.8; x < x1; x += 1.8) {
      ctx.moveTo(x, y);
      ctx.lineTo(x, y + top);
    }
  }
  ctx.stroke();
}

export function drawHuts(ctx: Ctx, w: World, x0: number, x1: number, lod: number): void {
  for (const h of w.huts) {
    if (h.x > x1 || h.x + h.w < x0) continue;
    const base = 3.6;
    const wallH = 2.1 * KV;
    const roofH = 0.75 * KV;
    const c = PALETTE[h.color];
    // Roof seen from above: two pitches of grey felt running back from the gable, the left in sun.
    const back = base - 2.1;
    ctx.fillStyle = '#9fa3a6';
    ctx.fillRect(h.x - 0.1, back - wallH - roofH * 0.5, h.w / 2 + 0.1, 2.1 - roofH * 0.5 + 0.02);
    ctx.fillStyle = '#7f8487';
    ctx.fillRect(h.x + h.w / 2, back - wallH - roofH * 0.5, h.w / 2 + 0.1, 2.1 - roofH * 0.5 + 0.02);
    // Gable end over the door, in the hut's colour with white bargeboards.
    ctx.fillStyle = shade(c, 0.12);
    ctx.beginPath();
    ctx.moveTo(h.x - 0.1, base - wallH);
    ctx.lineTo(h.x + h.w / 2, base - wallH - roofH);
    ctx.lineTo(h.x + h.w + 0.1, base - wallH);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#f6f3ec';
    ctx.lineWidth = 0.08;
    ctx.stroke();
    // The front wall, facing the sea.
    ctx.fillStyle = c;
    ctx.fillRect(h.x, base - wallH, h.w, wallH);
    if (lod > 8) {
      ctx.strokeStyle = 'rgba(0,0,0,0.1)';
      ctx.lineWidth = 0.02;
      ctx.beginPath();
      for (let x = h.x + 0.2; x < h.x + h.w; x += 0.2) {
        ctx.moveTo(x, base - wallH);
        ctx.lineTo(x, base);
      }
      ctx.stroke();
    }
    const dw = h.w * 0.46;
    if (h.open) {
      ctx.fillStyle = '#3a2f2a';
      ctx.fillRect(h.x + (h.w - dw) / 2, base - wallH * 0.82, dw, wallH * 0.82);
      ctx.fillStyle = PALETTE[h.door];
      ctx.fillRect(h.x + (h.w - dw) / 2 - dw * 0.45, base - wallH * 0.82, dw * 0.42, wallH * 0.82);
    } else {
      ctx.fillStyle = PALETTE[h.door];
      ctx.fillRect(h.x + (h.w - dw) / 2, base - wallH * 0.82, dw, wallH * 0.82);
    }
  }
}

export function drawBenches(ctx: Ctx, w: World, x0: number, x1: number): void {
  for (let x = 6; x < WORLD_W; x += 16) {
    if (x < x0 - 2 || x > x1 + 2 || Math.abs(x - w.van.x) < 6) continue;
    ctx.fillStyle = 'rgba(40,50,90,0.2)';
    ctx.fillRect(x - 0.9 + SUN_DX * 0.4, 9.2 + SUN_DY * 0.4, 1.8, 0.4);
    ctx.fillStyle = '#8a6440';
    ctx.fillRect(x - 0.9, 9.0 - 0.45 * KV, 1.8, 0.35);
    ctx.fillStyle = '#6e4f33';
    ctx.fillRect(x - 0.9, 8.8 - 0.8 * KV, 1.8, 0.14);
  }
}

export function vanShadow(ctx: Ctx, w: World): void {
  const { x, y } = w.van;
  ctx.fillStyle = '#000';
  ctx.beginPath();
  ctx.moveTo(x - 2.1, y - 1);
  ctx.lineTo(x + 2.1, y - 1);
  ctx.lineTo(x + 2.1 + SUN_DX * 2.5, y + 1 + SUN_DY * 2.5);
  ctx.lineTo(x - 2.1 + SUN_DX * 2.5, y + 1 + SUN_DY * 2.5);
  ctx.closePath();
  ctx.fill();
}

export function drawVan(ctx: Ctx, w: World, t: number): void {
  const { x, y } = w.van;
  const hz = 2.3 * KV;
  // Roof: white with a pink rim, a vent, and a mint stripe down the middle.
  ctx.fillStyle = '#f39cbd';
  ctx.beginPath();
  ctx.roundRect(x - 2.1, y - 1 - hz, 4.2, 2, 0.35);
  ctx.fill();
  ctx.fillStyle = '#fbfaf6';
  ctx.beginPath();
  ctx.roundRect(x - 1.98, y - 0.9 - hz, 3.96, 1.8, 0.28);
  ctx.fill();
  ctx.fillStyle = '#c9ece4';
  ctx.fillRect(x - 1.9, y - 0.12 - hz, 3.0, 0.24);
  ctx.fillStyle = '#d9d6cf';
  ctx.fillRect(x + 0.1, y - 0.75 - hz, 0.55, 0.4);
  // The side facing the beach, striped in pink and mint, with the serving hatch open.
  ctx.fillStyle = '#f6f3ee';
  ctx.fillRect(x - 2.1, y + 1 - hz, 4.2, hz);
  ctx.fillStyle = '#f39cbd';
  ctx.fillRect(x - 2.1, y + 1 - hz * 0.32, 4.2, hz * 0.18);
  ctx.fillStyle = '#7fd3c3';
  ctx.fillRect(x - 2.1, y + 1 - hz * 0.14, 4.2, hz * 0.14);
  ctx.fillStyle = '#2f2a2a';
  ctx.fillRect(x - 1.2, y + 1 - hz * 0.82, 1.7, hz * 0.42);
  // Somebody serving in the hatch.
  circle(ctx, x - 0.35, y + 1 - hz * 0.62, 0.11, '#e9b998');
  ctx.fillStyle = '#fbfaf6';
  ctx.fillRect(x - 0.5, y + 1 - hz * 0.52, 0.3, hz * 0.12);
  // Wheels.
  ctx.fillStyle = '#222';
  ctx.fillRect(x - 1.6, y + 0.98, 0.55, 0.12);
  ctx.fillRect(x + 1.0, y + 0.98, 0.55, 0.12);
  ctx.fillStyle = '#f39cbd';
  ctx.fillRect(x - 1.35, y + 1 - hz * 0.9, 2.0, hz * 0.1);
  // Cab windscreen.
  ctx.fillStyle = '#8fb6c7';
  ctx.fillRect(x + 1.2, y - 0.85 - hz, 0.7, 1.7);
  // The cone on the roof.
  const cy = y - hz - 0.2;
  ctx.fillStyle = '#d9a25b';
  ctx.beginPath();
  ctx.moveTo(x - 0.6 - 0.2, cy - 0.15);
  ctx.lineTo(x - 0.6 + 0.2, cy - 0.15);
  ctx.lineTo(x - 0.6, cy + 0.35);
  ctx.fill();
  circle(ctx, x - 0.6, cy - 0.25, 0.24, '#fbe9ef');
  circle(ctx, x - 0.66, cy - 0.33, 0.08, '#f39cbd');
  void t;
}

export function towerShadow(ctx: Ctx, w: World): void {
  const { x, y } = w.tower;
  ctx.fillStyle = '#000';
  ctx.strokeStyle = '#000';
  ctx.lineWidth = 0.12;
  ctx.beginPath();
  for (const dx of [-1.1, 1.1]) {
    ctx.moveTo(x + dx, y);
    ctx.lineTo(x + dx + SUN_DX * 2.4, y + SUN_DY * 2.4);
  }
  ctx.stroke();
  ctx.beginPath();
  const a = 2.4;
  const b = 4.9;
  ctx.moveTo(x - 1.3 + SUN_DX * a, y - 1 + SUN_DY * a);
  ctx.lineTo(x + 1.3 + SUN_DX * a, y - 1 + SUN_DY * a);
  ctx.lineTo(x + 1.3 + SUN_DX * b, y + 1 + SUN_DY * b);
  ctx.lineTo(x - 1.3 + SUN_DX * b, y + 1 + SUN_DY * b);
  ctx.closePath();
  ctx.fill();
}

export function drawTowerBack(ctx: Ctx, w: World): void {
  // Stilts and the platform, drawn before the lifeguard standing on it.
  const { x, y } = w.tower;
  const deck = 2.4 * KV;
  ctx.strokeStyle = '#b08a5c';
  ctx.lineWidth = 0.14;
  ctx.beginPath();
  for (const dx of [-1.1, 1.1]) {
    ctx.moveTo(x + dx, y);
    ctx.lineTo(x + dx, y - deck);
  }
  ctx.moveTo(x - 1.1, y - deck * 0.2);
  ctx.lineTo(x + 1.1, y - deck * 0.8);
  ctx.stroke();
  // Hut on the platform, set back so the lifeguard stands at its front rail.
  ctx.fillStyle = '#e8dcc6';
  ctx.fillRect(x - 1.35, y - deck - 0.55, 2.7, 0.55);
  const hutH = 2.1 * KV;
  ctx.fillStyle = PALETTE.red;
  ctx.fillRect(x - 1.15, y - deck - 0.5 - hutH, 2.3, hutH);
  ctx.fillStyle = PALETTE.yellow;
  ctx.fillRect(x - 1.15, y - deck - 0.5 - hutH * 0.5, 2.3, hutH * 0.5);
  ctx.fillStyle = '#2a3b44';
  ctx.fillRect(x - 0.8, y - deck - 0.5 - hutH * 0.88, 1.6, hutH * 0.32);
  // Roof, with the edge facing us in shadow, and a flag on a short mast.
  const roofY = y - deck - 0.5 - hutH;
  ctx.fillStyle = '#f4f1ea';
  ctx.fillRect(x - 1.4, roofY - 1.05, 2.8, 1.05);
  ctx.fillStyle = '#d8d3c8';
  ctx.fillRect(x - 1.4, roofY - 0.08, 2.8, 0.12);
  ctx.strokeStyle = '#cfcac0';
  ctx.lineWidth = 0.05;
  ctx.beginPath();
  ctx.moveTo(x + 1.0, roofY - 0.55);
  ctx.lineTo(x + 1.0, roofY - 0.55 - 1.4 * KV);
  ctx.stroke();
  const fy = roofY - 0.55 - 1.4 * KV;
  ctx.fillStyle = PALETTE.red;
  ctx.fillRect(x + 1.0, fy, 0.7, 0.2);
  ctx.fillStyle = PALETTE.yellow;
  ctx.fillRect(x + 1.0, fy + 0.2, 0.7, 0.2);
}

export function drawTowerFront(ctx: Ctx, w: World): void {
  const { x, y } = w.tower;
  const deck = 2.4 * KV;
  ctx.strokeStyle = '#f4f1ea';
  ctx.lineWidth = 0.05;
  ctx.beginPath();
  ctx.moveTo(x - 1.35, y - deck - 0.55 * KV);
  ctx.lineTo(x + 1.35, y - deck - 0.55 * KV);
  ctx.stroke();
  // Ladder.
  ctx.strokeStyle = '#9c7a50';
  ctx.lineWidth = 0.05;
  ctx.beginPath();
  ctx.moveTo(x + 0.4, y + 0.6);
  ctx.lineTo(x + 0.4, y - deck);
  ctx.moveTo(x + 0.85, y + 0.6);
  ctx.lineTo(x + 0.85, y - deck);
  for (let i = 0; i < 5; i++) {
    const yy = y + 0.6 - ((deck + 0.6) * (i + 0.5)) / 5;
    ctx.moveTo(x + 0.4, yy);
    ctx.lineTo(x + 0.85, yy);
  }
  ctx.stroke();
}

const FLAG_H = 3.6;

export function flagShadow(ctx: Ctx, x: number, y: number): void {
  ctx.strokeStyle = '#000';
  ctx.lineWidth = 0.06;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + SUN_DX * FLAG_H, y + SUN_DY * FLAG_H);
  ctx.stroke();
}

export function drawFlag(ctx: Ctx, x: number, y: number, t: number, windTo: number, windKnots: number): void {
  const top = y - FLAG_H * KV;
  ctx.strokeStyle = '#e9e6df';
  ctx.lineWidth = 0.06;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x, top);
  ctx.stroke();
  // The flag streams downwind, foreshortened when the wind blows towards or away from us.
  const fx = Math.cos(windTo);
  const fy = Math.sin(windTo) * 0.55;
  const len = 1.5;
  const flap = Math.sin(t * (3 + windKnots * 0.25)) * 0.12;
  const px = -fy;
  const py = fx;
  const pts: [number, number][] = [];
  for (let i = 0; i <= 6; i++) {
    const u = i / 6;
    const wv = Math.sin(t * (4 + windKnots * 0.3) - u * 5) * 0.09 * u;
    pts.push([x + fx * len * u + px * wv, top + fy * len * u + py * wv + flap * u * 0.3]);
  }
  const h = 0.85;
  ctx.fillStyle = PALETTE.red;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (const p of pts) ctx.lineTo(p[0], p[1]);
  for (let i = pts.length - 1; i >= 0; i--) ctx.lineTo(pts[i][0], pts[i][1] + h / 2);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = PALETTE.yellow;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1] + h / 2);
  for (const p of pts) ctx.lineTo(p[0], p[1] + h / 2);
  for (let i = pts.length - 1; i >= 0; i--) ctx.lineTo(pts[i][0], pts[i][1] + h);
  ctx.closePath();
  ctx.fill();
}

export function drawNet(ctx: Ctx, n: NonNullable<World['net']>, lod: number): void {
  const h = 2.4 * KV;
  ctx.strokeStyle = 'rgba(40,50,90,0.25)';
  ctx.lineWidth = 0.06;
  ctx.beginPath();
  ctx.moveTo(n.x, n.y - n.w / 2);
  ctx.lineTo(n.x + SUN_DX * 2.4, n.y - n.w / 2 + SUN_DY * 2.4);
  ctx.moveTo(n.x, n.y + n.w / 2);
  ctx.lineTo(n.x + SUN_DX * 2.4, n.y + n.w / 2 + SUN_DY * 2.4);
  ctx.stroke();
  ctx.strokeStyle = '#e8e4da';
  ctx.lineWidth = 0.07;
  ctx.beginPath();
  ctx.moveTo(n.x, n.y - n.w / 2);
  ctx.lineTo(n.x, n.y - n.w / 2 - h);
  ctx.moveTo(n.x, n.y + n.w / 2);
  ctx.lineTo(n.x, n.y + n.w / 2 - h);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(30,30,30,0.55)';
  ctx.lineWidth = 0.025;
  ctx.beginPath();
  ctx.moveTo(n.x, n.y - n.w / 2 - h);
  ctx.lineTo(n.x, n.y + n.w / 2 - h);
  ctx.moveTo(n.x, n.y - n.w / 2 - h * 0.62);
  ctx.lineTo(n.x, n.y + n.w / 2 - h * 0.62);
  ctx.stroke();
  if (lod > 14) {
    ctx.strokeStyle = 'rgba(30,30,30,0.2)';
    ctx.beginPath();
    for (let yy = n.y - n.w / 2; yy < n.y + n.w / 2; yy += 0.25) {
      ctx.moveTo(n.x, yy - h);
      ctx.lineTo(n.x, yy - h * 0.62);
    }
    ctx.stroke();
  }
  // The court, scuffed into the sand.
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 0.06;
  ctx.strokeRect(n.x - 8, n.y - n.w / 2, 16, n.w);
}

export function groyneShadow(ctx: Ctx, g: World['groynes'][number], shoreAt: (x: number) => number): void {
  ctx.fillStyle = '#000';
  ctx.beginPath();
  const steps = 12;
  for (let i = 0; i <= steps; i++) {
    const y = g.y0 + ((g.y1 - g.y0) * i) / steps;
    const x = g.x + (y - g.y0) * g.lean;
    const h = groyneHeight(g, y, shoreAt(x));
    if (i === 0) ctx.moveTo(x + 0.22, y);
    ctx.lineTo(x + 0.22 + SUN_DX * h, y + SUN_DY * h);
  }
  for (let i = steps; i >= 0; i--) {
    const y = g.y0 + ((g.y1 - g.y0) * i) / steps;
    const x = g.x + (y - g.y0) * g.lean;
    ctx.lineTo(x + 0.22, y);
  }
  ctx.closePath();
  ctx.fill();
}

function groyneHeight(g: World['groynes'][number], y: number, shore: number): number {
  // Tall where the beach has dropped away near the sea, buried by sand up by the wall.
  const u = (y - g.y0) / (g.y1 - g.y0);
  return 0.35 + 0.9 * Math.min(1, u * 1.4) - (y > shore ? 0.4 : 0);
}

export function drawGroyne(ctx: Ctx, g: World['groynes'][number], shoreAt: (x: number) => number, lod: number): void {
  const steps = Math.ceil((g.y1 - g.y0) / 1.5);
  // Weathered planking along the top, with a heavy post at every bay; it stands taller the further it
  // runs down the beach, so its top climbs up the screen a little less than the sand beneath it.
  for (let i = 0; i < steps; i++) {
    const y = g.y0 + ((g.y1 - g.y0) * i) / steps;
    const y2 = g.y0 + ((g.y1 - g.y0) * (i + 1)) / steps;
    const x = g.x + (y - g.y0) * g.lean;
    const x2 = g.x + (y2 - g.y0) * g.lean;
    const h = groyneHeight(g, y, shoreAt(x)) * KV;
    const h2 = groyneHeight(g, y2, shoreAt(x2)) * KV;
    ctx.fillStyle = '#8b765c';
    ctx.beginPath();
    ctx.moveTo(x - 0.3, y - h);
    ctx.lineTo(x2 - 0.3, y2 - h2);
    ctx.lineTo(x2 + 0.3, y2 - h2);
    ctx.lineTo(x + 0.3, y - h);
    ctx.closePath();
    ctx.fill();
    if (lod > 10) {
      ctx.strokeStyle = 'rgba(60,45,30,0.35)';
      ctx.lineWidth = 0.025;
      ctx.beginPath();
      ctx.moveTo(x - 0.1, y - h);
      ctx.lineTo(x2 - 0.1, y2 - h2);
      ctx.moveTo(x + 0.1, y - h);
      ctx.lineTo(x2 + 0.1, y2 - h2);
      ctx.stroke();
    }
    // The east face, in shade, just shows past the planks.
    ctx.fillStyle = '#5a4733';
    ctx.beginPath();
    ctx.moveTo(x + 0.3, y - h);
    ctx.lineTo(x2 + 0.3, y2 - h2);
    ctx.lineTo(x2 + 0.36, y2);
    ctx.lineTo(x + 0.36, y);
    ctx.closePath();
    ctx.fill();
    if (lod > 5) {
      ctx.fillStyle = '#4b3a2a';
      ctx.fillRect(x - 0.36, y - h - 0.14, 0.72, 0.3);
      ctx.fillStyle = '#9a8468';
      ctx.fillRect(x - 0.36, y - h - 0.22, 0.72, 0.1);
    }
  }
}

export function mixWater(c: string, water: string, t: number): string {
  return mix(c, water, t);
}
