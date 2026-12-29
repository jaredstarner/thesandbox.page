// People, drawn from the lifeguard tower: lying and sitting figures in plan, standing ones foreshortened
// up the screen, and every one of them throwing a long late-afternoon shadow down the beach.

import type { ColorName, Pattern, Person } from './_world';
import { BURN, HAIR, KV, PALETTE, SKIN, SUN_DX, SUN_DY } from './_world';
import { mix, shade } from './_paint';

type Ctx = CanvasRenderingContext2D;

export interface Dims {
  h: number;
  k: number;
  head: number;
}

export function dims(p: Person): Dims {
  const h =
    p.age === 'child'
      ? 0.92 + (p.years - 3) * 0.062
      : p.age === 'older'
        ? p.sex === 'f'
          ? 1.6
          : 1.71
        : p.sex === 'f'
          ? 1.66
          : 1.78;
  const k = h / 1.75;
  const head = p.age === 'child' ? 0.108 * Math.pow(k, 0.4) : 0.112;
  return { h, k, head };
}

export function skinOf(p: Person): string {
  const base = SKIN[p.skin];
  return p.burn > 0 ? mix(base, BURN, Math.min(0.85, p.burn * 0.85)) : base;
}

function ink(c: ColorName): string {
  return PALETTE[c];
}

function stripeInk(c: ColorName): string {
  return c === 'white' || c === 'yellow' || c === 'pink' ? PALETTE.navy : '#f7f4ee';
}

/** Fill the current path with a garment colour and, close up, its stripes or spots. */
function garment(ctx: Ctx, color: ColorName, pattern: Pattern, lod: number, scale: number, horizontal: boolean): void {
  ctx.fillStyle = ink(color);
  ctx.fill();
  if (pattern === 'plain' || lod < 16) return;
  ctx.save();
  ctx.clip();
  ctx.fillStyle = stripeInk(color);
  const step = 0.07 * scale;
  if (pattern === 'striped') {
    for (let i = -1.2; i < 1.2; i += step) {
      if (horizontal) ctx.fillRect(-2, i, 4, step * 0.45);
      else ctx.fillRect(i, -2, step * 0.45, 4);
    }
  } else {
    const r = 0.012 * scale;
    for (let i = -1.2, row = 0; i < 1.2; i += step, row++) {
      for (let j = -1.2 + (row % 2) * step * 0.5; j < 1.2; j += step) {
        ctx.beginPath();
        ctx.arc(j, i, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.restore();
}

function limb(ctx: Ctx, x1: number, y1: number, x2: number, y2: number, w: number, color: string): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function limb3(ctx: Ctx, x1: number, y1: number, x2: number, y2: number, x3: number, y3: number, w: number, c: string) {
  ctx.strokeStyle = c;
  ctx.lineWidth = w;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.lineTo(x3, y3);
  ctx.stroke();
}

function circle(ctx: Ctx, x: number, y: number, r: number, color: string): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

function ellipse(ctx: Ctx, x: number, y: number, rx: number, ry: number, rot: number, color: string): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(x, y, Math.max(rx, 1e-4), Math.max(ry, 1e-4), rot, 0, Math.PI * 2);
  ctx.fill();
}

// ----- Shadows ----------------------------------------------------------------------------------

const SUN_LEN = Math.hypot(SUN_DX, SUN_DY);
const SUN_ANGLE = Math.atan2(SUN_DY, SUN_DX);

/** A standing silhouette laid down the beach: z along the sun, w across it. */
function shadowStanding(ctx: Ctx, d: Dims, swing: number, arm: number, wave: boolean): void {
  const L = SUN_LEN;
  const { h, k } = d;
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#000';
  // Legs.
  ctx.lineWidth = 0.11 * k;
  ctx.beginPath();
  ctx.moveTo(0.02 * L, -0.07 * k + swing * 0.5);
  ctx.lineTo(0.5 * h * L, -0.07 * k);
  ctx.moveTo(0.02 * L, 0.07 * k - swing * 0.5);
  ctx.lineTo(0.5 * h * L, 0.07 * k);
  ctx.stroke();
  // Torso.
  ctx.fillStyle = '#000';
  ctx.beginPath();
  ctx.moveTo(0.46 * h * L, -0.16 * k);
  ctx.lineTo(0.8 * h * L, -0.21 * k);
  ctx.lineTo(0.85 * h * L, -0.1 * k);
  ctx.lineTo(0.85 * h * L, 0.1 * k);
  ctx.lineTo(0.8 * h * L, 0.21 * k);
  ctx.lineTo(0.46 * h * L, 0.16 * k);
  ctx.closePath();
  ctx.fill();
  // Arms.
  ctx.lineWidth = 0.075 * k;
  ctx.beginPath();
  ctx.moveTo(0.79 * h * L, -0.23 * k);
  ctx.lineTo(0.46 * h * L, -0.26 * k - arm);
  ctx.moveTo(0.79 * h * L, 0.23 * k);
  if (wave) ctx.lineTo(1.12 * h * L, 0.3 * k);
  else ctx.lineTo(0.46 * h * L, 0.26 * k + arm);
  ctx.stroke();
  // Head.
  ctx.beginPath();
  ctx.ellipse(0.93 * h * L, 0, d.head * L, d.head, 0, 0, Math.PI * 2);
  ctx.fill();
}

export function personShadow(ctx: Ctx, p: Person, t: number): void {
  const d = dims(p);
  if (p.pose === 'swimming' || p.pose === 'boarding') return;
  ctx.save();
  ctx.translate(p.x, p.y);
  switch (p.pose) {
    case 'lying':
    case 'prone': {
      ctx.rotate(p.heading);
      ctx.translate(0.1 * SUN_DX, 0.1 * SUN_DY);
      ctx.fillStyle = '#000';
      ctx.beginPath();
      ctx.ellipse(-0.1 * d.k, 0, 0.78 * d.k, 0.2 * d.k, 0, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'sitting':
    case 'kneeling':
    case 'deckchair': {
      const z = p.pose === 'deckchair' ? 0.95 : p.pose === 'kneeling' ? 0.85 : 0.72;
      ctx.rotate(SUN_ANGLE);
      ctx.fillStyle = '#000';
      ctx.beginPath();
      ctx.ellipse((z * d.k * SUN_LEN) / 2, 0, (z * d.k * SUN_LEN) / 2 + 0.1, 0.2 * d.k, 0, 0, Math.PI * 2);
      ctx.fill();
      circle(ctx, z * d.k * SUN_LEN, 0, d.head * 1.05, '#000');
      break;
    }
    case 'wading': {
      const depth = wadeDepth(p, d);
      ctx.rotate(SUN_ANGLE);
      ctx.translate(depth * SUN_LEN, 0);
      ctx.globalAlpha = 0.5;
      const dd = { ...d, h: d.h - depth };
      shadowStanding(ctx, dd, 0, 0, p.waving > 0);
      break;
    }
    default: {
      const g = gait(p, t);
      ctx.rotate(SUN_ANGLE);
      shadowStanding(ctx, d, g.swing * 1.4, g.arm, p.waving > 0 || p.held === 'kite');
    }
  }
  ctx.restore();
}

// ----- Bodies --------------------------------------------------------------------------------------

function gait(p: Person, t: number): { swing: number; arm: number; bob: number } {
  const k = dims(p).k;
  if (p.pose === 'walking') {
    const s = Math.sin(t * 5.2 * p.speed + p.phase);
    return { swing: s * 0.16 * k, arm: s * 0.05 * k, bob: Math.abs(Math.cos(t * 5.2 * p.speed + p.phase)) * 0.025 };
  }
  if (p.pose === 'running') {
    const s = Math.sin(t * 9 + p.phase);
    return { swing: s * 0.26 * k, arm: s * 0.1 * k, bob: Math.abs(Math.cos(t * 9 + p.phase)) * 0.06 };
  }
  return { swing: 0, arm: 0, bob: 0 };
}

function wadeDepth(p: Person, d: Dims): number {
  return Math.min(d.h * 0.72, Math.max(0.25, p.wet));
}

interface HeadOpts {
  front: boolean;
  wet?: boolean;
}

/** A head seen from well above: mostly hair, with the face a crescent at the bottom when it looks our way. */
function headFromAbove(ctx: Ctx, p: Person, x: number, y: number, r: number, lod: number, o: HeadOpts): void {
  const hair = o.wet ? shade(HAIR[p.hairColor], -0.35) : HAIR[p.hairColor];
  const skin = skinOf(p);
  if (p.hairStyle === 'long' || p.hairStyle === 'ponytail') {
    // Hair down the back, seen past the shoulders.
    const fall = p.hairStyle === 'long' ? 0.17 : 0.1;
    ellipse(ctx, x, y + fall * 0.6, r * (p.hairStyle === 'long' ? 1.15 : 0.5), fall, 0, hair);
  }
  if (p.hairStyle === 'bald') {
    circle(ctx, x, y, r, skin);
    if (lod > 22) circle(ctx, x - r * 0.3, y - r * 0.35, r * 0.35, shade(skin, 0.18));
  } else {
    circle(ctx, x, y, r, o.front ? skin : hair);
    if (o.front) {
      // The hair covers the crown and the back; the face shows below it.
      ctx.fillStyle = hair;
      ctx.beginPath();
      ctx.ellipse(x, y - r * 0.18, r * 1.02, r * 0.9, 0, Math.PI, Math.PI * 2);
      ctx.ellipse(x, y - r * 0.18, r * 1.02, r * 0.38, 0, 0, Math.PI);
      ctx.fill();
    }
    if (p.hairStyle === 'curly' && lod > 18) {
      for (let i = 0; i < 6; i++) {
        const a = Math.PI + (i / 5) * Math.PI;
        circle(ctx, x + Math.cos(a) * r * 0.95, y - r * 0.15 + Math.sin(a) * r * 0.85, r * 0.3, hair);
      }
    }
    if (p.hairStyle === 'bun') circle(ctx, x, y - r * 0.95, r * 0.42, hair);
  }
  if (o.front && lod > 26 && p.hat !== 'sunhat') {
    // Sunglasses on about a third of the adults.
    if (p.age !== 'child' && p.id % 3 === 0) {
      ctx.fillStyle = '#1b1b20';
      ctx.fillRect(x - r * 0.62, y + r * 0.18, r * 1.24, r * 0.22);
    }
  }
}

function hatOnHead(ctx: Ctx, p: Person, x: number, y: number, r: number, front: boolean): void {
  if (p.hat === 'none') return;
  const c = PALETTE[p.hatColor];
  if (p.hat === 'sunhat') {
    ellipse(ctx, x, y - r * 0.1, r * 2.25, r * 1.85, 0, shade(c, -0.08));
    ellipse(ctx, x, y - r * 0.25, r * 1.05, r * 0.95, 0, c);
    ctx.strokeStyle = p.hatColor === 'white' || p.hatColor === 'yellow' ? PALETTE.navy : PALETTE.white;
    ctx.lineWidth = r * 0.22;
    ctx.beginPath();
    ctx.ellipse(x, y - r * 0.25, r * 1.05, r * 0.95, 0, 0, Math.PI * 2);
    ctx.stroke();
  } else if (p.hat === 'cap') {
    const by = front ? y + r * 0.55 : y - r * 1.25;
    ellipse(ctx, x, by, r * 0.85, r * 0.5, 0, shade(c, -0.12));
    ellipse(ctx, x, y - r * 0.2, r * 1.04, r * 0.96, 0, c);
    circle(ctx, x, y - r * 0.3, r * 0.14, shade(c, -0.25));
  } else {
    ellipse(ctx, x, y - r * 0.12, r * 1.6, r * 1.35, 0, shade(c, -0.1));
    ellipse(ctx, x, y - r * 0.28, r * 1.02, r * 0.88, 0, c);
  }
}

/** Something carried by a standing figure, at hand height. */
function heldStanding(ctx: Ctx, p: Person, hx: number, hy: number, d: Dims, front: boolean): void {
  const k = d.k;
  const c = PALETTE[p.heldColor];
  switch (p.held) {
    case 'icecream':
      ctx.fillStyle = '#d9a25b';
      ctx.beginPath();
      ctx.moveTo(hx - 0.035, hy - 0.04);
      ctx.lineTo(hx + 0.035, hy - 0.04);
      ctx.lineTo(hx, hy + 0.06);
      ctx.fill();
      circle(
        ctx,
        hx,
        hy - 0.05,
        0.045,
        p.heldColor === 'pink' ? '#f6a9c4' : p.heldColor === 'green' ? '#b6e0a0' : '#fbf1d8',
      );
      break;
    case 'phone':
      ctx.fillStyle = '#18181c';
      ctx.fillRect(hx - 0.03, hy - 0.08, 0.06, 0.1);
      break;
    case 'ball':
      beachBall(ctx, hx + 0.08 * k, hy, 0.13);
      break;
    case 'bucket':
      bucket(ctx, hx + 0.02, hy + 0.04, 0.09, c);
      break;
    case 'spade':
      limb(ctx, hx, hy - 0.02, hx + 0.05, hy + 0.2, 0.025, '#c9a46a');
      ellipse(ctx, hx + 0.06, hy + 0.24, 0.045, 0.06, 0.2, c);
      break;
    case 'surfboard': {
      ellipse(ctx, hx + 0.08, hy - 0.05, 0.95, 0.12, 0.05, c);
      ctx.strokeStyle = shade(c, -0.2);
      ctx.lineWidth = 0.015;
      ctx.beginPath();
      ctx.moveTo(hx - 0.8, hy - 0.06);
      ctx.lineTo(hx + 0.95, hy - 0.04);
      ctx.stroke();
      break;
    }
    case 'bodyboard':
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.roundRect(hx - 0.06, hy - 0.32, 0.18, 0.5, 0.05);
      ctx.fill();
      break;
    case 'tube':
      ctx.lineCap = 'round';
      limb(ctx, hx - 0.34 * k, hy - 0.26 * k, hx + 0.1, hy + 0.05, 0.08, PALETTE.red);
      break;
    case 'book':
    case 'newspaper':
      ctx.fillStyle = p.held === 'book' ? c : '#ebe7dd';
      ctx.fillRect(hx - 0.06, hy - 0.09, 0.12, 0.09);
      break;
    default:
      break;
  }
  void front;
}

export function beachBall(ctx: Ctx, x: number, y: number, r: number): void {
  const cols = [PALETTE.red, '#f7f3ea', PALETTE.yellow, '#f7f3ea', PALETTE.blue, '#f7f3ea'];
  for (let i = 0; i < 6; i++) {
    ctx.fillStyle = cols[i];
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.arc(x, y, r, (i / 6) * Math.PI * 2, ((i + 1) / 6) * Math.PI * 2);
    ctx.fill();
  }
  circle(ctx, x, y, r * 0.18, '#f7f3ea');
}

export function bucket(ctx: Ctx, x: number, y: number, r: number, c: string): void {
  ctx.fillStyle = shade(c, -0.15);
  ctx.beginPath();
  ctx.moveTo(x - r, y - r * 0.9);
  ctx.lineTo(x + r, y - r * 0.9);
  ctx.lineTo(x + r * 0.78, y + r * 0.6);
  ctx.lineTo(x - r * 0.78, y + r * 0.6);
  ctx.fill();
  ellipse(ctx, x, y - r * 0.9, r, r * 0.45, 0, c);
  ellipse(ctx, x, y - r * 0.9, r * 0.8, r * 0.33, 0, shade(c, -0.35));
}

/** The torso as a trapezoid path, hips at y0 and shoulders at y1 (screen coordinates). */
function torsoPath(ctx: Ctx, k: number, y0: number, y1: number, hip: number, shoulder: number): void {
  ctx.beginPath();
  ctx.moveTo(-hip * k, y0);
  ctx.lineTo(-shoulder * k, y1 + 0.03);
  ctx.quadraticCurveTo(-shoulder * k, y1 - 0.01, -shoulder * k * 0.7, y1 - 0.02);
  ctx.lineTo(shoulder * k * 0.7, y1 - 0.02);
  ctx.quadraticCurveTo(shoulder * k, y1 - 0.01, shoulder * k, y1 + 0.03);
  ctx.lineTo(hip * k, y0);
  ctx.closePath();
}

/** A figure on its feet, foreshortened: z metres up becomes z * KV up the screen. */
function standingBody(ctx: Ctx, p: Person, t: number, lod: number, cutZ = 0): void {
  const d = dims(p);
  const { h, k } = d;
  const g = gait(p, t);
  const Y = (z: number) => -z * KV - g.bob;
  const skin = skinOf(p);
  const front = p.role === 'lifeguard' || p.pose !== 'walking' ? true : p.facing > 0;
  ctx.lineCap = 'round';
  const legTop = Y(0.5 * h);
  const legC = p.top === 'sundress' ? skin : skin;
  const swing = g.swing;
  const showLegs = cutZ < 0.48 * h;
  if (showLegs) {
    limb(ctx, -0.075 * k, legTop, -0.07 * k + swing, Y(Math.max(cutZ, 0.02)), 0.105 * k, legC);
    limb(ctx, 0.075 * k, legTop, 0.07 * k - swing, Y(Math.max(cutZ, 0.02)), 0.105 * k, shade(legC, -0.06));
  }
  // Shorts or swimming bottoms.
  const bottomTop = Y(0.53 * h);
  if (p.top === 'trunks' || p.top === 'tshirt' || p.top === 'rashvest' || p.top === 'shirt') {
    const len = p.sex === 'm' ? 0.2 : 0.13;
    ctx.beginPath();
    ctx.rect(-0.165 * k, bottomTop, 0.33 * k, Y(0.53 * h - len * h) - bottomTop);
    garment(ctx, p.bottom, p.top === 'trunks' ? p.pattern : 'plain', lod, k, true);
  } else if (p.top === 'bikini' || p.top === 'onepiece') {
    ctx.beginPath();
    ctx.rect(-0.16 * k, bottomTop, 0.32 * k, Y(0.47 * h) - bottomTop);
    garment(ctx, p.bottom, p.pattern, lod, k, true);
  }
  // Torso.
  const shoulderY = Y(0.81 * h);
  torsoPath(ctx, k, Y(0.52 * h), shoulderY, 0.16, 0.2);
  ctx.fillStyle = skin;
  ctx.fill();
  if (p.top === 'onepiece') {
    torsoPath(ctx, k, Y(0.5 * h), Y(0.74 * h), 0.16, 0.17);
    garment(ctx, p.topColor, p.pattern, lod, k, true);
  } else if (p.top === 'bikini') {
    ctx.beginPath();
    ctx.rect(-0.16 * k, Y(0.75 * h), 0.32 * k, 0.05 * KV * 1.6);
    garment(ctx, p.topColor, p.pattern, lod, k, true);
  } else if (p.top === 'sundress') {
    ctx.beginPath();
    ctx.moveTo(-0.17 * k, Y(0.79 * h));
    ctx.lineTo(0.17 * k, Y(0.79 * h));
    ctx.lineTo(0.27 * k, Y(0.3 * h));
    ctx.lineTo(-0.27 * k, Y(0.3 * h));
    ctx.closePath();
    garment(ctx, p.topColor, p.pattern, lod, k, true);
  } else if (p.top !== 'trunks') {
    torsoPath(ctx, k, Y(0.5 * h), shoulderY, 0.17, 0.215);
    garment(ctx, p.topColor, p.pattern, lod, k, true);
    if (p.top === 'shirt' && lod > 18) {
      ctx.fillStyle = skin;
      ctx.beginPath();
      ctx.moveTo(-0.03 * k, shoulderY);
      ctx.lineTo(0.03 * k, shoulderY);
      ctx.lineTo(0.012 * k, Y(0.6 * h));
      ctx.lineTo(-0.012 * k, Y(0.6 * h));
      ctx.fill();
    }
  }
  // Arms.
  const sleeve = p.top === 'tshirt' || p.top === 'shirt' ? 0.3 : p.top === 'rashvest' ? 1 : 0;
  const armTop = Y(0.79 * h);
  const armBot = Y(0.44 * h);
  const drawArm = (side: number, up: boolean) => {
    const sx = side * 0.225 * k;
    const ex = up ? side * 0.3 * k : side * 0.25 * k + side * g.arm * side;
    const ey = up ? Y(1.08 * h) : armBot;
    limb(ctx, sx, armTop, ex, ey, 0.072 * k, skin);
    if (sleeve > 0) {
      limb(ctx, sx, armTop, sx + (ex - sx) * sleeve, armTop + (ey - armTop) * sleeve, 0.085 * k, PALETTE[p.topColor]);
    }
  };
  const waving = p.waving > 0 || p.held === 'kite';
  drawArm(-1, false);
  drawArm(1, waving);
  // Head and hat.
  const hy = Y(0.925 * h);
  headFromAbove(ctx, p, 0, hy, d.head, lod, { front });
  hatOnHead(ctx, p, 0, hy, d.head, front);
  if (p.held !== 'none' && p.held !== 'kite') {
    heldStanding(ctx, p, -0.27 * k, armBot, d, front);
  }
}

/** Lying on a towel, seen from straight above. Local x runs from the feet towards the head. */
function lyingBody(ctx: Ctx, p: Person, lod: number): void {
  const d = dims(p);
  const k = d.k;
  const skin = skinOf(p);
  const prone = p.pose === 'prone';
  ctx.rotate(p.heading);
  ctx.lineCap = 'round';
  // Long hair fans out on the towel above the head.
  const headX = 0.63 * k;
  if (!prone && (p.hairStyle === 'long' || p.hairStyle === 'curly') && p.hairStyle !== ('bald' as string)) {
    ellipse(ctx, headX + d.head * 0.7, 0, d.head * 1.25, d.head * 1.35, 0, HAIR[p.hairColor]);
  }
  // Legs.
  const legOff = prone ? 0.07 : 0.085;
  limb3(ctx, 0, -legOff * k, -0.45 * k, -0.1 * k, -0.86 * k, -0.11 * k, 0.11 * k, skin);
  limb3(ctx, 0, legOff * k, -0.45 * k, 0.1 * k, -0.86 * k, 0.12 * k, 0.11 * k, shade(skin, -0.04));
  // Torso.
  ctx.beginPath();
  ctx.moveTo(-0.08 * k, -0.165 * k);
  ctx.quadraticCurveTo(0.15 * k, -0.13 * k, 0.32 * k, -0.18 * k);
  ctx.quadraticCurveTo(0.47 * k, -0.22 * k, 0.5 * k, -0.12 * k);
  ctx.lineTo(0.52 * k, 0.12 * k);
  ctx.quadraticCurveTo(0.47 * k, 0.22 * k, 0.32 * k, 0.18 * k);
  ctx.quadraticCurveTo(0.15 * k, 0.13 * k, -0.08 * k, 0.165 * k);
  ctx.closePath();
  ctx.fillStyle = skin;
  ctx.fill();
  // Garments.
  const longShorts = p.sex === 'm' ? 0.36 : 0.22;
  switch (p.top) {
    case 'trunks':
      ctx.beginPath();
      ctx.roundRect(-longShorts * k, -0.175 * k, (longShorts + 0.05) * k, 0.35 * k, 0.04 * k);
      garment(ctx, p.bottom, p.pattern, lod, k, false);
      break;
    case 'bikini':
      ctx.beginPath();
      ctx.roundRect(-0.12 * k, -0.15 * k, 0.15 * k, 0.3 * k, 0.04 * k);
      garment(ctx, p.bottom, p.pattern, lod, k, false);
      if (prone) {
        ctx.beginPath();
        ctx.rect(0.33 * k, -0.19 * k, 0.04 * k, 0.38 * k);
        garment(ctx, p.topColor, 'plain', lod, k, false);
      } else {
        ctx.beginPath();
        ctx.ellipse(0.35 * k, -0.075 * k, 0.055 * k, 0.06 * k, 0, 0, Math.PI * 2);
        ctx.ellipse(0.35 * k, 0.075 * k, 0.055 * k, 0.06 * k, 0, 0, Math.PI * 2);
        garment(ctx, p.topColor, p.pattern, lod, k, false);
      }
      break;
    case 'onepiece':
      ctx.beginPath();
      ctx.moveTo(-0.13 * k, -0.15 * k);
      ctx.quadraticCurveTo(0.15 * k, -0.12 * k, 0.3 * k, -0.17 * k);
      ctx.lineTo(0.44 * k, -0.12 * k);
      ctx.lineTo(0.44 * k, 0.12 * k);
      ctx.lineTo(0.3 * k, 0.17 * k);
      ctx.quadraticCurveTo(0.15 * k, 0.12 * k, -0.13 * k, 0.15 * k);
      ctx.closePath();
      garment(ctx, p.topColor, p.pattern, lod, k, false);
      break;
    case 'sundress':
      ctx.beginPath();
      ctx.moveTo(0.47 * k, -0.17 * k);
      ctx.lineTo(0.47 * k, 0.17 * k);
      ctx.lineTo(-0.42 * k, 0.26 * k);
      ctx.lineTo(-0.42 * k, -0.26 * k);
      ctx.closePath();
      garment(ctx, p.topColor, p.pattern, lod, k, false);
      break;
    default: {
      // T-shirts, rash vests, and shirts over shorts.
      ctx.beginPath();
      ctx.roundRect(-0.36 * k, -0.17 * k, 0.4 * k, 0.34 * k, 0.04 * k);
      garment(ctx, p.bottom, 'plain', lod, k, false);
      ctx.beginPath();
      ctx.moveTo(-0.08 * k, -0.18 * k);
      ctx.lineTo(0.5 * k, -0.22 * k);
      ctx.lineTo(0.52 * k, 0.22 * k);
      ctx.lineTo(-0.08 * k, 0.18 * k);
      ctx.closePath();
      garment(ctx, p.topColor, p.pattern, lod, k, false);
    }
  }
  // Arms: down by the sides, or up behind the head.
  const armsUp = !prone && p.held === 'none' && p.id % 4 === 0;
  const sleeve = p.top === 'rashvest' ? PALETTE[p.topColor] : null;
  for (const side of [-1, 1]) {
    if (armsUp) {
      limb3(
        ctx,
        0.45 * k,
        side * 0.2 * k,
        0.72 * k,
        side * 0.24 * k,
        0.75 * k,
        side * 0.06 * k,
        0.07 * k,
        sleeve ?? skin,
      );
    } else if (prone) {
      limb3(
        ctx,
        0.45 * k,
        side * 0.21 * k,
        0.6 * k,
        side * 0.3 * k,
        0.75 * k,
        side * 0.12 * k,
        0.07 * k,
        sleeve ?? skin,
      );
    } else {
      limb3(
        ctx,
        0.45 * k,
        side * 0.215 * k,
        0.15 * k,
        side * 0.26 * k,
        -0.12 * k,
        side * 0.24 * k,
        0.07 * k,
        sleeve ?? skin,
      );
    }
    if ((p.top === 'tshirt' || p.top === 'shirt') && !sleeve) {
      limb(ctx, 0.45 * k, side * 0.215 * k, 0.36 * k, side * 0.235 * k, 0.085 * k, PALETTE[p.topColor]);
    }
  }
  // Head.
  if (prone) {
    circle(ctx, headX, 0, d.head, HAIR[p.hairColor]);
    if (p.hairStyle === 'bald') circle(ctx, headX, 0, d.head, skin);
    if (p.hairStyle === 'ponytail')
      ellipse(ctx, headX - d.head * 0.9, 0, d.head * 0.8, d.head * 0.28, 0, HAIR[p.hairColor]);
    if (p.hairStyle === 'long') ellipse(ctx, headX - d.head * 0.6, 0, d.head * 1.1, d.head * 0.9, 0, HAIR[p.hairColor]);
  } else {
    circle(ctx, headX, 0, d.head, skin);
    if (p.hairStyle !== 'bald') {
      ctx.fillStyle = HAIR[p.hairColor];
      ctx.beginPath();
      ctx.arc(headX, 0, d.head * 1.03, -Math.PI / 2, Math.PI / 2);
      ctx.fill();
      ellipse(ctx, headX + d.head * 0.25, 0, d.head * 0.75, d.head * 1.0, 0, HAIR[p.hairColor]);
    }
    if (lod > 26 && p.age !== 'child' && p.id % 3 === 0 && !(p.asleep && p.hat !== 'none')) {
      ctx.fillStyle = '#1b1b20';
      ctx.fillRect(headX - d.head * 0.38, -d.head * 0.6, d.head * 0.22, d.head * 1.2);
    }
  }
  // A held book or phone above the chest.
  if (p.held === 'book' || p.held === 'newspaper') {
    ctx.fillStyle = p.held === 'book' ? PALETTE[p.heldColor] : '#ebe7dd';
    ctx.fillRect(0.4 * k, -0.13 * k, 0.16 * k, 0.26 * k);
    if (p.held === 'book') {
      ctx.fillStyle = '#f4efe2';
      ctx.fillRect(0.405 * k, -0.115 * k, 0.15 * k, 0.1 * k);
    }
  } else if (p.held === 'phone') {
    ctx.fillStyle = '#18181c';
    ctx.fillRect(0.62 * k, -0.04 * k, 0.07 * k, 0.12 * k);
  }
  // Hats: over the face if asleep, otherwise on.
  if (p.hat !== 'none') {
    const c = PALETTE[p.hatColor];
    if (p.hat === 'sunhat') {
      const hx = p.asleep ? headX : headX + d.head * 0.4;
      ellipse(ctx, hx, 0, d.head * 2.1, d.head * 2.1, 0, shade(c, -0.08));
      circle(ctx, hx, 0, d.head * 1.0, c);
    } else if (p.hat === 'cap') {
      circle(ctx, headX + d.head * 0.15, 0, d.head * 0.98, c);
      ellipse(ctx, headX - d.head * (p.asleep ? -0.1 : 0.85), 0, d.head * 0.55, d.head * 0.8, 0, shade(c, -0.15));
    } else {
      circle(ctx, headX + d.head * 0.2, 0, d.head * 1.45, shade(c, -0.1));
      circle(ctx, headX + d.head * 0.2, 0, d.head * 0.95, c);
    }
  }
}

/** Sitting on a towel: legs out along the heading, the body upright and foreshortened. */
function sittingBody(ctx: Ctx, p: Person, lod: number): void {
  const d = dims(p);
  const k = d.k;
  const skin = skinOf(p);
  const dx = Math.cos(p.heading);
  const dy = Math.sin(p.heading);
  const legsInFront = dy > -0.1;
  ctx.lineCap = 'round';
  const drawLegs = () => {
    for (const side of [-1, 1]) {
      const ox = -dy * side * 0.08 * k;
      const oy = dx * side * 0.08 * k;
      const knee = { x: dx * 0.42 * k + ox, y: dy * 0.42 * k + oy - 0.2 * k * KV };
      const foot = { x: dx * 0.78 * k + ox * 1.2, y: dy * 0.78 * k + oy * 1.2 };
      limb3(ctx, ox, oy, knee.x, knee.y, foot.x, foot.y, 0.105 * k, side < 0 ? skin : shade(skin, -0.05));
      if (p.top === 'trunks' || p.top === 'tshirt' || p.top === 'shirt' || p.top === 'rashvest') {
        const len = p.sex === 'm' ? 0.5 : 0.3;
        limb(ctx, ox, oy, ox + (knee.x - ox) * len, oy + (knee.y - oy) * len, 0.12 * k, PALETTE[p.bottom]);
      } else if (p.top === 'sundress') {
        limb(ctx, ox, oy, ox + (knee.x - ox) * 0.85, oy + (knee.y - oy) * 0.85, 0.14 * k, PALETTE[p.topColor]);
      }
    }
  };
  if (!legsInFront) drawLegs();
  // The upright body.
  const Y = (z: number) => -z * KV;
  const sh = 0.6 * k;
  ctx.beginPath();
  torsoPath(ctx, k, Y(0.02), Y(sh), 0.165, 0.2);
  ctx.fillStyle = skin;
  ctx.fill();
  if (p.top === 'onepiece' || p.top === 'sundress') {
    torsoPath(ctx, k, Y(0.0), Y(sh - 0.08 * k), 0.165, 0.175);
    garment(ctx, p.topColor, p.pattern, lod, k, true);
  } else if (p.top === 'bikini') {
    ctx.beginPath();
    ctx.rect(-0.165 * k, Y(sh - 0.1 * k), 0.33 * k, 0.05 * KV * 1.6);
    garment(ctx, p.topColor, p.pattern, lod, k, true);
    ctx.beginPath();
    ctx.rect(-0.165 * k, Y(0.08 * k), 0.33 * k, 0.06 * KV);
    garment(ctx, p.bottom, p.pattern, lod, k, true);
  } else if (p.top === 'trunks') {
    ctx.beginPath();
    ctx.rect(-0.17 * k, Y(0.1 * k), 0.34 * k, 0.1 * k * KV);
    garment(ctx, p.bottom, p.pattern, lod, k, true);
  } else {
    torsoPath(ctx, k, Y(0.0), Y(sh), 0.175, 0.215);
    garment(ctx, p.topColor, p.pattern, lod, k, true);
  }
  // Arms propped behind, or holding something in the lap.
  const sleeve = p.top === 'rashvest' ? 1 : p.top === 'tshirt' || p.top === 'shirt' ? 0.35 : 0;
  for (const side of [-1, 1]) {
    const sx = side * 0.22 * k;
    const sy = Y(sh - 0.02);
    const hx = p.held !== 'none' ? side * 0.08 * k + dx * 0.2 * k : side * 0.3 * k - dx * 0.15 * k;
    const hy = p.held !== 'none' ? Y(0.2 * k) + dy * 0.15 * k : Y(0.02) - dy * 0.15 * k;
    limb(ctx, sx, sy, hx, hy, 0.07 * k, skin);
    if (sleeve) limb(ctx, sx, sy, sx + (hx - sx) * sleeve, sy + (hy - sy) * sleeve, 0.085 * k, PALETTE[p.topColor]);
  }
  if (legsInFront) drawLegs();
  if (p.held !== 'none') heldStanding(ctx, p, dx * 0.2 * k, Y(0.22 * k) + dy * 0.18 * k, d, legsInFront);
  const hy = Y(sh + 0.12 * k);
  headFromAbove(ctx, p, 0, hy, d.head, lod, { front: legsInFront });
  hatOnHead(ctx, p, 0, hy, d.head, legsInFront);
}

function deckchairBody(ctx: Ctx, p: Person, lod: number): void {
  // The deckchair itself is drawn as its own item; the sitter reclines into it.
  const d = dims(p);
  const k = d.k;
  const skin = skinOf(p);
  const dx = Math.cos(p.heading);
  const dy = Math.sin(p.heading);
  ctx.lineCap = 'round';
  const Y = (z: number) => -z * KV;
  // Legs out to the front.
  for (const side of [-1, 1]) {
    const ox = -dy * side * 0.08 * k;
    const oy = dx * side * 0.08 * k;
    limb3(
      ctx,
      ox,
      oy + Y(0.3),
      dx * 0.45 * k + ox,
      dy * 0.45 * k + oy + Y(0.35),
      dx * 0.85 * k + ox,
      dy * 0.85 * k + oy,
      0.105 * k,
      skin,
    );
    if (p.top !== 'onepiece') {
      limb(
        ctx,
        ox,
        oy + Y(0.3),
        dx * 0.3 * k + ox,
        dy * 0.3 * k + oy + Y(0.33),
        0.125 * k,
        PALETTE[p.top === 'sundress' ? p.topColor : p.bottom],
      );
    }
  }
  // Reclined body, leaning back against the canvas.
  ctx.save();
  ctx.translate(-dx * 0.18, -dy * 0.18 + Y(0.3));
  torsoPath(ctx, k, 0, Y(0.42 * k), 0.165, 0.2);
  ctx.fillStyle = skin;
  ctx.fill();
  if (p.top !== 'trunks') {
    torsoPath(ctx, k, 0, Y(0.42 * k), 0.17, 0.21);
    garment(ctx, p.topColor, p.pattern, lod, k, true);
  }
  for (const side of [-1, 1]) limb(ctx, side * 0.21 * k, Y(0.4 * k), side * 0.27 * k, Y(0.05), 0.07 * k, skin);
  if (p.held === 'book' || p.held === 'newspaper') {
    ctx.fillStyle = p.held === 'book' ? PALETTE[p.heldColor] : '#ebe7dd';
    ctx.fillRect(-0.11 * k, Y(0.25 * k), 0.22 * k, 0.12 * k);
  }
  const hy = Y(0.5 * k);
  headFromAbove(ctx, p, 0, hy, d.head, lod, { front: dy > 0 });
  hatOnHead(ctx, p, 0, hy, d.head, dy > 0);
  ctx.restore();
}

function kneelingBody(ctx: Ctx, p: Person, lod: number, t: number): void {
  const d = dims(p);
  const k = d.k;
  const skin = skinOf(p);
  const Y = (z: number) => -z * KV;
  ctx.lineCap = 'round';
  // Folded legs behind, on the sand.
  limb(ctx, -0.08 * k, 0, -0.1 * k, -0.28 * k, 0.11 * k, skin);
  limb(ctx, 0.08 * k, 0, 0.1 * k, -0.28 * k, 0.11 * k, shade(skin, -0.05));
  const sh = 0.72 * k;
  const base = Y(0.3 * k);
  torsoPath(ctx, k, base, base + Y(sh - 0.3 * k), 0.16, 0.2);
  ctx.fillStyle = skin;
  ctx.fill();
  if (p.top !== 'trunks') {
    const top = p.top === 'bikini' ? base + Y(sh - 0.42 * k) : base + Y(sh - 0.3 * k);
    torsoPath(ctx, k, base, top, 0.165, p.top === 'bikini' ? 0.18 : 0.205);
    garment(ctx, p.topColor, p.pattern, lod, k, true);
  } else {
    ctx.beginPath();
    ctx.rect(-0.165 * k, base - 0.02, 0.33 * k, 0.06 * KV * 1.4);
    garment(ctx, p.bottom, p.pattern, lod, k, true);
  }
  // Digging.
  const dig = Math.sin(t * 3 + p.phase) * 0.05;
  const shy = base + Y(sh - 0.32 * k);
  limb(ctx, -0.2 * k, shy, -0.1 * k, Y(0.12) + dig, 0.07 * k, skin);
  limb(ctx, 0.2 * k, shy, 0.08 * k, Y(0.1) - dig, 0.07 * k, skin);
  if (p.held === 'spade') {
    limb(ctx, 0.08 * k, Y(0.1) - dig, 0.12 * k, 0.12 - dig, 0.025, '#c9a46a');
    ellipse(ctx, 0.13 * k, 0.16 - dig, 0.05, 0.065, 0, PALETTE[p.heldColor]);
  } else if (p.held === 'bucket') {
    bucket(ctx, 0.2 * k, 0.12, 0.09, PALETTE[p.heldColor]);
  }
  const hy = base + Y(sh - 0.2 * k);
  headFromAbove(ctx, p, 0, hy, d.head, lod, { front: true });
  hatOnHead(ctx, p, 0, hy, d.head, true);
}

/** In the water: a head and shoulders above the surface, the rest blurred under it. */
function swimmingBody(ctx: Ctx, p: Person, lod: number, t: number, water: string): void {
  const d = dims(p);
  const k = d.k;
  const skin = skinOf(p);
  const bob = Math.sin(t * 1.7 + p.phase) * 0.04;
  ctx.lineCap = 'round';
  if (p.held === 'flamingo' || p.held === 'ring') {
    if (p.held === 'flamingo') flamingoFloat(ctx, 0, 0.1 + bob, PALETTE.pink, 1);
    else swimRing(ctx, 0, 0.05 + bob, 0.36, PALETTE[p.heldColor]);
  }
  if (p.held === 'bodyboard') {
    ctx.fillStyle = PALETTE[p.heldColor];
    ctx.beginPath();
    ctx.roundRect(-0.25, -0.05 + bob, 0.5, 0.9, 0.08);
    ctx.fill();
  }
  // The body under water: only a soft shape, mostly the water's own colour.
  ctx.globalAlpha = 0.45;
  ellipse(ctx, 0, 0.36 * k + bob, 0.15 * k, 0.34 * k, 0, mix(PALETTE[p.topColor], water, 0.55));
  ctx.globalAlpha = 1;
  ellipse(ctx, 0, 0.13 * k + bob, 0.19 * k, 0.08 * k, 0, mix(skin, water, 0.3));
  // Breaststroke: both arms sweep out and back just under the surface, never up in the air.
  if (p.held === 'none' && p.id % 2 === 0) {
    const s = 0.5 + 0.5 * Math.sin(t * 2.2 + p.phase);
    const arm = mix(skin, water, 0.35);
    for (const side of [-1, 1]) {
      limb3(
        ctx,
        side * 0.18 * k,
        0.12 * k + bob,
        side * (0.22 + 0.2 * s) * k,
        (0.02 - 0.08 * s) * k + bob,
        side * (0.12 + 0.18 * s) * k,
        (-0.1 - 0.06 * s) * k + bob,
        0.06 * k,
        arm,
      );
    }
  }
  // Ripples.
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 0.03;
  ctx.beginPath();
  ctx.ellipse(0, 0.08 + bob, 0.32 * k + (t % 2) * 0.05, 0.16 * k, 0, 0, Math.PI * 2);
  ctx.stroke();
  const hy = -0.02 + bob;
  headFromAbove(ctx, p, 0, hy, d.head, lod, { front: true, wet: true });
  if (p.hat === 'bucket' || p.hat === 'sunhat') hatOnHead(ctx, p, 0, hy, d.head, true);
}

function boardingBody(ctx: Ctx, p: Person, lod: number, t: number, water: string): void {
  const d = dims(p);
  const k = d.k;
  const bob = Math.sin(t * 1.2 + p.phase) * 0.05;
  ctx.save();
  ctx.translate(0, bob);
  ctx.save();
  ctx.rotate(p.heading);
  ellipse(ctx, 0, 0, 1.05, 0.26, 0, PALETTE[p.heldColor]);
  ctx.strokeStyle = shade(PALETTE[p.heldColor], -0.25);
  ctx.lineWidth = 0.02;
  ctx.beginPath();
  ctx.moveTo(-0.95, 0);
  ctx.lineTo(1.0, 0);
  ctx.stroke();
  ctx.restore();
  // Legs dangle either side into the water.
  ellipse(ctx, -0.25 * k, 0.12, 0.08, 0.2, 0.3, mix(skinOf(p), water, 0.6));
  ellipse(ctx, 0.25 * k, 0.12, 0.08, 0.2, -0.3, mix(skinOf(p), water, 0.6));
  const Y = (z: number) => -z * KV;
  torsoPath(ctx, k, Y(0.05), Y(0.58 * k), 0.17, 0.205);
  garment(ctx, p.topColor, 'plain', lod, k, true);
  limb(ctx, -0.22 * k, Y(0.56 * k), -0.26 * k, Y(0.08), 0.075 * k, PALETTE[p.topColor]);
  limb(ctx, 0.22 * k, Y(0.56 * k), 0.26 * k, Y(0.08), 0.075 * k, PALETTE[p.topColor]);
  headFromAbove(ctx, p, 0, Y(0.7 * k), d.head, lod, { front: true, wet: true });
  ctx.restore();
}

export function flamingoFloat(ctx: Ctx, x: number, y: number, c: string, scale: number): void {
  const s = scale;
  ellipse(ctx, x, y + 0.15 * s, 0.42 * s, 0.32 * s, 0, shade(c, -0.08));
  ellipse(ctx, x, y + 0.15 * s, 0.24 * s, 0.17 * s, 0, shade(c, -0.25));
  ctx.strokeStyle = c;
  ctx.lineWidth = 0.1 * s;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x + 0.3 * s, y + 0.05 * s);
  ctx.quadraticCurveTo(x + 0.62 * s, y - 0.25 * s, x + 0.42 * s, y - 0.42 * s);
  ctx.stroke();
  circle(ctx, x + 0.42 * s, y - 0.44 * s, 0.07 * s, c);
  ctx.fillStyle = '#2b2b2b';
  ctx.beginPath();
  ctx.moveTo(x + 0.36 * s, y - 0.44 * s);
  ctx.lineTo(x + 0.27 * s, y - 0.38 * s);
  ctx.lineTo(x + 0.35 * s, y - 0.4 * s);
  ctx.fill();
}

export function swimRing(ctx: Ctx, x: number, y: number, r: number, c: string): void {
  ctx.lineWidth = r * 0.42;
  const segs = 8;
  for (let i = 0; i < segs; i++) {
    ctx.strokeStyle = i % 2 ? '#f7f3ea' : c;
    ctx.beginPath();
    ctx.ellipse(x, y, r * 0.8, r * 0.62, 0, (i / segs) * Math.PI * 2, ((i + 1) / segs) * Math.PI * 2 + 0.02);
    ctx.stroke();
  }
}

/** Water the wader stands in: everything below the surface line is tinted and the line itself ripples. */
function wadingBody(ctx: Ctx, p: Person, lod: number, t: number, water: string): void {
  const d = dims(p);
  const depth = wadeDepth(p, d);
  const cutY = -depth * KV;
  // Above the water.
  ctx.save();
  ctx.beginPath();
  ctx.rect(-2, -4, 4, 4 + cutY);
  ctx.clip();
  standingBody(ctx, p, t, lod, depth);
  ctx.restore();
  // Below it, a blurred hint of the legs.
  ellipse(ctx, 0, cutY + 0.12, 0.17 * d.k, 0.14, 0, mix(skinOf(p), water, 0.65));
  if (p.held === 'ring') swimRing(ctx, 0, cutY + 0.02, 0.34 * d.k + 0.05, PALETTE[p.heldColor]);
  ctx.strokeStyle = 'rgba(255,255,255,0.6)';
  ctx.lineWidth = 0.03;
  const r = 0.26 * d.k + 0.03 * Math.sin(t * 2 + p.phase);
  ctx.beginPath();
  ctx.ellipse(0, cutY + 0.02, r, r * 0.5, 0, 0, Math.PI * 2);
  ctx.stroke();
}

export function drawPerson(ctx: Ctx, p: Person, t: number, lod: number, water: string): void {
  ctx.save();
  ctx.translate(p.x, p.y);
  switch (p.pose) {
    case 'lying':
    case 'prone':
      lyingBody(ctx, p, lod);
      break;
    case 'sitting':
      sittingBody(ctx, p, lod);
      break;
    case 'deckchair':
      deckchairBody(ctx, p, lod);
      break;
    case 'kneeling':
      kneelingBody(ctx, p, lod, t);
      break;
    case 'swimming':
      swimmingBody(ctx, p, lod, t, water);
      break;
    case 'boarding':
      boardingBody(ctx, p, lod, t, water);
      break;
    case 'wading':
      wadingBody(ctx, p, lod, t, water);
      break;
    default:
      standingBody(ctx, p, t, lod);
  }
  ctx.restore();
}

/** Where a person shows on screen, in world units: a centre and a radius for hit tests and markers. */
export function personBounds(p: Person): { x: number; y: number; r: number } {
  const d = dims(p);
  switch (p.pose) {
    case 'lying':
    case 'prone':
      return {
        x: p.x + Math.cos(p.heading) * 0.05,
        y: p.y + Math.sin(p.heading) * 0.05,
        r: 0.8 * d.k,
      };
    case 'sitting':
      return { x: p.x + Math.cos(p.heading) * 0.25, y: p.y - 0.12 + Math.sin(p.heading) * 0.2, r: 0.55 * d.k };
    case 'deckchair':
      return { x: p.x, y: p.y - 0.15, r: 0.6 };
    case 'kneeling':
      return { x: p.x, y: p.y - 0.2, r: 0.45 * d.k };
    case 'swimming':
    case 'boarding':
      return { x: p.x, y: p.y, r: 0.55 };
    case 'wading':
      return { x: p.x, y: p.y - 0.35 * d.h * KV, r: 0.5 * d.k };
    default:
      return { x: p.x, y: p.y - 0.48 * d.h * KV, r: 0.5 * d.k + 0.05 };
  }
}
