// Everything on the hill that isn't a carried stone: the sky and what is in it, the ridges going
// away into haze (with snow on the tops in winter and a loch in one glen), mist, the summit's turf
// running toward you in perspective with its grass and stones, the bedrock slab, and the trig
// pillar. Distances are faked the way a painter would: the farther a ridge, the paler and bluer,
// and the less it moves when you do.

import { rng, makeStone, type Stone, type Pt } from './_shape';
import { drawStone, type View, type Light } from './_draw-stone';
import { hex, mix, css, type Sky, type RGB } from './_sky';
import type { Hill } from './_hill';

interface Ridge {
  base: number;
  amp: number;
  span: number;
  offset: number;
  parallax: number;
  colour: RGB;
  depth: number;
  /** How much of the ridge's height lies under snow in deep winter. */
  snow: number;
  peaks: { u: number; w: number; h: number }[];
}

interface Cloud {
  x: number;
  y: number;
  scale: number;
  sprite: number;
  depth: number;
}

/** Things on the turf in front of the cairn, placed in depth: z metres toward the viewer. */
interface Near {
  x: number;
  z: number;
  kind: 'tuft' | 'stone' | 'heather';
  stone?: Stone;
  a: number;
  blades?: { h: number; lean: number }[];
  col: RGB;
  size: number;
}

interface Tuft {
  x: number;
  blades: { h: number; lean: number }[];
  col: RGB;
}

/** 1D value noise with cosine smoothing. */
function noise1(seed: number) {
  const r = rng(seed);
  const table = Array.from({ length: 512 }, () => r());
  return (x: number) => {
    const i = Math.floor(x);
    const f = x - i;
    const a = table[((i % 512) + 512) % 512];
    const b = table[(((i + 1) % 512) + 512) % 512];
    const t = (1 - Math.cos(f * Math.PI)) / 2;
    return a + (b - a) * t;
  };
}

function fbm(n: (x: number) => number, x: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.6;
  let f = 1;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += n(x * f + o * 17.3) * amp;
    norm += amp;
    amp *= 0.42;
    f *= 2.3;
  }
  return sum / norm;
}

const RIDGE_COLOURS: RGB[] = [hex('#a3b3c6'), hex('#8597ab'), hex('#687b86'), hex('#56664f')];

/** The turf texture: 64 m across at 32 px a metre, 8 m deep at 64 px a metre. */
const TURF_X = 32;
const TURF_Z = 64;
const TURF_W = 2048;
const TURF_H = 512;

/** Distance from the camera to the cairn's plane, metres: sets how fast the near turf grows. */
const CAMERA_D = 7;
/** Eye height above the cairn's base: a low camera, so the cairn stands against the sky. */
export const EYE = 0.9;

export class Scene {
  private ridges: Ridge[];
  private ridgeNoise: ((x: number) => number)[];
  private clouds: Cloud[];
  private sprites: HTMLCanvasElement[] = [];
  private tinted: HTMLCanvasElement[] = [];
  private tintKey = '';
  private stars: { x: number; y: number; m: number; p: number }[];
  private near: Near[];
  private tufts: Tuft[];
  private skyline: { stone: Stone; x: number; sink: number; a: number }[];
  private slab: Stone;
  private slabPose: { x: number; y: number; a: number };
  private grain: HTMLCanvasElement;
  private grainPattern: CanvasPattern | null = null;
  private flakes: { x: number; y: number; s: number; v: number; p: number }[];
  private snowNoise: (x: number) => number;
  private turf: HTMLCanvasElement | null = null;
  private turfKey = '';
  private turfSeed: number;

  constructor(
    private hill: Hill,
    seed: number,
  ) {
    const r = rng(seed ^ 0x1234567);
    this.turfSeed = Math.floor(r() * 1e9);
    this.ridges = RIDGE_COLOURS.map((colour, i) => ({
      base: [-0.012, 0.012, 0.04, 0.075][i],
      amp: [0.07, 0.055, 0.045, 0.04][i] * (0.85 + r() * 0.3),
      span: [1.6, 2.2, 2.9, 3.6][i] * (0.8 + r() * 0.4),
      offset: r() * 300,
      parallax: [0.004, 0.009, 0.016, 0.026][i],
      colour,
      depth: [0.72, 0.52, 0.32, 0.16][i],
      snow: [0.5, 0.42, 0.3, 0.12][i],
      peaks: Array.from({ length: 3 }, () => ({ u: r() * 6, w: 0.14 + r() * 0.25, h: 0.12 + r() * 0.4 })),
    }));
    this.ridgeNoise = this.ridges.map(() => noise1(Math.floor(r() * 1e9)));
    this.snowNoise = noise1(Math.floor(r() * 1e9));
    this.clouds = Array.from({ length: 14 }, (_, i) => ({
      x: r() * 1.4 - 0.2,
      y: 0.04 + r() * 0.32,
      scale: 0.5 + r() * 0.9,
      sprite: i % 4,
      depth: 0.3 + r() * 0.7,
    }));
    this.stars = Array.from({ length: 320 }, () => ({ x: r(), y: r(), m: Math.pow(r(), 3), p: r() * 6.28 }));
    this.flakes = Array.from({ length: 260 }, () => ({
      x: r(),
      y: r(),
      s: 0.6 + r() * 1.8,
      v: 0.5 + r(),
      p: r() * 6.28,
    }));

    // Turf in front of the cairn, placed in depth.
    this.near = [];
    for (let i = 0; i < 700; i++) {
      const z = Math.pow(r(), 0.8) * (CAMERA_D - 1.4);
      const x = (r() - 0.5) * (8 + z * 1.4);
      const roll = r();
      if (roll < 0.7) {
        const n = 5 + Math.floor(r() * 8);
        this.near.push({
          x,
          z,
          kind: 'tuft',
          a: 0,
          blades: Array.from({ length: n }, () => ({ h: 0.012 + r() * 0.035, lean: (r() - 0.5) * 1.3 })),
          col: pickTurf(r),
          size: 1,
        });
      } else if (roll < 0.93) {
        const n = 8 + Math.floor(r() * 10);
        this.near.push({
          x,
          z,
          kind: 'heather',
          a: 0,
          blades: Array.from({ length: n }, () => ({ h: r() * 0.05, lean: (r() - 0.5) * 0.12 })),
          col: hex(r() < 0.6 ? '#3e3134' : '#4f4038'),
          size: 0.04 + r() * 0.06,
        });
      } else {
        const stone = makeStone(Math.floor(r() * 2 ** 31), { size: [0.06, 0.24] });
        this.near.push({ x, z, kind: 'stone', stone, a: (r() - 0.5) * 0.5, col: [0, 0, 0], size: 1 });
      }
    }
    this.near.sort((a, b) => a.z - b.z);

    // Stones and grass on the skyline itself.
    this.skyline = [];
    for (let i = 0; i < 70; i++) {
      const x = (r() - 0.5) * 30;
      if (Math.abs(x) < 1.3 || Math.abs(x - hill.pillar.x) < 0.45) continue;
      const stone = makeStone(Math.floor(r() * 2 ** 31), { size: [0.05, 0.2] });
      this.skyline.push({ stone, x, sink: 0.25 + r() * 0.35, a: (r() - 0.5) * 0.6 });
    }
    this.tufts = [];
    for (let x = -26; x < 26; x += 0.035 + r() * 0.05) {
      if (r() < 0.3) continue;
      const n = 2 + Math.floor(r() * 4);
      const blades = Array.from({ length: n }, () => ({ h: 0.02 + r() * 0.06, lean: (r() - 0.5) * 0.9 }));
      this.tufts.push({ x, blades, col: pickTurf(r) });
    }

    // The slab as a stone, so it shares the same paint.
    let cx = 0;
    let cy = 0;
    for (const [x, y] of hill.slab) {
      cx += x;
      cy += y;
    }
    cx /= hill.slab.length;
    cy /= hill.slab.length;
    const base = makeStone(seed ^ 0xabc, { lichen: true, size: [0.4, 0.5] });
    this.slab = {
      ...base,
      kind: 'schist',
      tint: '#7a7d77',
      verts: hill.slab.map(([x, y]) => [x - cx, y - cy] as Pt),
      r: 1.2,
      len: 2.2,
      lichen: base.lichen.map((l) => ({ ...l, x: l.x * 4, y: l.y * 1.5 + 0.04, r: l.r * 2 })),
    };
    this.slabPose = { x: cx, y: cy, a: 0 };

    // Film grain, so flat fills don't look digital.
    this.grain = document.createElement('canvas');
    this.grain.width = 256;
    this.grain.height = 256;
    const g = this.grain.getContext('2d')!;
    const img = g.createImageData(256, 256);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = 128 + (r() - 0.5) * 90;
      img.data[i] = v;
      img.data[i + 1] = v;
      img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    this.makeCloudSprites(r);
  }

  private makeCloudSprites(r: () => number): void {
    for (let k = 0; k < 4; k++) {
      const c = document.createElement('canvas');
      c.width = 640;
      c.height = 240;
      const g = c.getContext('2d')!;
      const puffs = 26 + Math.floor(r() * 16);
      for (let i = 0; i < puffs; i++) {
        const t = r();
        const x = 80 + t * 480;
        const hump = Math.sin(t * Math.PI);
        const rad = 30 + r() * 55 * (0.5 + hump);
        const y = 170 - rad * (0.6 + r() * 0.5) * hump - r() * 10;
        const grd = g.createRadialGradient(x, y - rad * 0.2, rad * 0.1, x, y, rad);
        grd.addColorStop(0, 'rgba(255,255,255,0.95)');
        grd.addColorStop(0.6, 'rgba(240,242,246,0.6)');
        grd.addColorStop(1, 'rgba(230,234,240,0)');
        g.fillStyle = grd;
        g.beginPath();
        g.arc(x, y, rad, 0, Math.PI * 2);
        g.fill();
      }
      g.globalCompositeOperation = 'source-atop';
      const shade = g.createLinearGradient(0, 90, 0, 200);
      shade.addColorStop(0, 'rgba(120,128,145,0)');
      shade.addColorStop(1, 'rgba(110,118,135,0.55)');
      g.fillStyle = shade;
      g.fillRect(0, 0, 640, 240);
      g.globalCompositeOperation = 'destination-out';
      const cut = g.createLinearGradient(0, 168, 0, 200);
      cut.addColorStop(0, 'rgba(0,0,0,0)');
      cut.addColorStop(1, 'rgba(0,0,0,1)');
      g.fillStyle = cut;
      g.fillRect(0, 168, 640, 72);
      this.sprites.push(c);
    }
  }

  private tintClouds(sky: Sky): void {
    const key = sky.ambient + sky.horizon;
    if (key === this.tintKey) return;
    this.tintKey = key;
    const tint = css(mix(hex(toHex(sky.ambient)), hex(toHex(sky.horizon)), 0.35));
    this.tinted = this.sprites.map((s) => {
      const c = document.createElement('canvas');
      c.width = s.width;
      c.height = s.height;
      const g = c.getContext('2d')!;
      g.drawImage(s, 0, 0);
      g.globalCompositeOperation = 'multiply';
      g.fillStyle = tint;
      g.fillRect(0, 0, c.width, c.height);
      g.globalCompositeOperation = 'destination-in';
      g.drawImage(s, 0, 0);
      return c;
    });
  }

  /** Eye level on screen, kept on screen. */
  horizonY(v: View, H: number): number {
    return Math.max(H * 0.18, Math.min(H * 0.62, v.oy - EYE * v.s));
  }

  private ridgeShape(i: number, u: number): number {
    const rd = this.ridges[i];
    let n = fbm(this.ridgeNoise[i], u, 4);
    n = Math.max(0, (n - 0.28) / 0.6);
    for (const p of rd.peaks) {
      const d = (((u - p.u) % 6) + 6) % 6;
      const dd = Math.min(d, 6 - d) / p.w;
      n += p.h * Math.exp(-dd * dd);
    }
    return Math.pow(n, 1.15);
  }

  drawBackdrop(
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    v: View,
    camX: number,
    sky: Sky,
    t: number,
    dpr: number,
  ) {
    const hy = this.horizonY(v, H);
    // Sky.
    const g = ctx.createLinearGradient(0, 0, 0, hy + H * 0.05);
    g.addColorStop(0, sky.top);
    g.addColorStop(0.6, sky.mid);
    g.addColorStop(1, sky.horizon);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    // Stars.
    const starA = Math.max(0, sky.night - 0.15) * 1.2 * (1 - sky.cloud * 0.85);
    if (starA > 0.01) {
      for (const s of this.stars) {
        const y = s.y * hy * 0.95;
        const tw = 0.7 + 0.3 * Math.sin(t * (0.8 + s.m * 3) + s.p);
        const a = starA * (0.25 + s.m * 0.75) * tw * Math.min(1, (hy - y) / (hy * 0.25));
        if (a < 0.02) continue;
        ctx.fillStyle = `rgba(235,240,255,${Math.min(1, a)})`;
        const size = (0.6 + s.m * 1.6) * dpr;
        ctx.fillRect(s.x * W - size / 2, y - size / 2, size, size);
      }
    }

    // Sun and moon set behind the ridges, so they go first.
    const bodyY = (alt: number) => hy - (alt / 30) * hy * 0.92;
    if (sky.alt > -2 && sky.sunX > -0.15 && sky.sunX < 1.15) {
      const x = sky.sunX * W;
      const y = bodyY(sky.alt);
      const rad = Math.max(10, H * 0.02);
      const veil = sky.weather === 'overcast' || sky.weather === 'snow' ? 0.22 : sky.weather === 'mist' ? 0.45 : 1;
      const glow = ctx.createRadialGradient(x, y, rad * 0.5, x, y, rad * 10);
      glow.addColorStop(0, withAlpha(sky.sunColor, 0.5 * veil));
      glow.addColorStop(1, withAlpha(sky.sunColor, 0));
      ctx.fillStyle = glow;
      ctx.fillRect(x - rad * 10, y - rad * 10, rad * 20, rad * 20);
      ctx.fillStyle = withAlpha(sky.sunColor, 0.95 * veil);
      ctx.beginPath();
      ctx.arc(x, y, rad, 0, Math.PI * 2);
      ctx.fill();
    }
    if (sky.moonAlt > -2 && sky.moonX > -0.1 && sky.moonX < 1.1 && sky.moonLit > 0.04) {
      const x = sky.moonX * W;
      const y = bodyY(sky.moonAlt);
      const rad = Math.max(8, H * 0.015);
      const bright = sky.night > 0.3 ? 1 : 0.45;
      const veil = 1 - sky.cloud * 0.6;
      const glow = ctx.createRadialGradient(x, y, rad, x, y, rad * 7);
      glow.addColorStop(0, `rgba(220,228,245,${0.28 * sky.moonLit * bright * veil})`);
      glow.addColorStop(1, 'rgba(220,228,245,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(x - rad * 7, y - rad * 7, rad * 14, rad * 14);
      drawMoon(ctx, x, y, rad, sky.moonLit, sky.waxing, bright * veil);
    }

    this.tintClouds(sky);
    this.drawClouds(ctx, W, hy, sky, t);

    // Ridges, far to near, with a loch in the glen before the nearest.
    const step = Math.max(3, Math.round(3 * dpr));
    const ambient = hex(toHex(sky.ambient));
    const haze = hex(toHex(sky.haze));
    for (let i = 0; i < this.ridges.length; i++) {
      const rd = this.ridges[i];
      const body = mul(rd.colour, ambient);
      const top = mix(body, haze, rd.depth);
      const low = mix(top, haze, 0.55);
      const tops: number[] = [];
      let minY = H;
      const amp = rd.amp * H;
      for (let x = -step; x <= W + step; x += step) {
        const u = (x / W) * rd.span + rd.offset - camX * rd.parallax * 4;
        const y = hy + rd.base * H - amp * this.ridgeShape(i, u);
        tops.push(y);
        minY = Math.min(minY, y);
      }
      const grd = ctx.createLinearGradient(0, minY, 0, hy + rd.base * H + amp * 1.2);
      grd.addColorStop(0, css(top));
      grd.addColorStop(1, css(low));
      ctx.fillStyle = grd;
      ctx.beginPath();
      ctx.moveTo(-step, H);
      tops.forEach((y, k) => ctx.lineTo(-step + k * step, y));
      ctx.lineTo(W + step, H);
      ctx.closePath();
      ctx.fill();

      // Snow on the tops in winter, reaching down the gullies.
      const cover = rd.snow * Math.max(0, (sky.winter - 0.45) / 0.55);
      if (cover > 0.02) {
        const line = hy + rd.base * H - amp * (1.05 - cover * 1.3);
        const snow = mix(mul(hex('#eef1f5'), ambient), haze, rd.depth * 0.7);
        const shade = mix(snow, mul(hex('#8a98b0'), ambient), 0.35);
        ctx.beginPath();
        tops.forEach((y, k) => {
          const x = -step + k * step;
          if (k === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        for (let k = tops.length - 1; k >= 0; k--) {
          const x = -step + k * step;
          const streak = (this.snowNoise(x * (0.03 / dpr) + i * 40) - 0.5) * amp * 0.7;
          ctx.lineTo(x, Math.max(tops[k], line + streak));
        }
        ctx.closePath();
        const sg = ctx.createLinearGradient(0, minY, 0, line + amp * 0.3);
        sg.addColorStop(0, css(snow));
        sg.addColorStop(1, css(shade));
        ctx.fillStyle = sg;
        ctx.fill();
      }

      if (i === 1) this.drawMist(ctx, W, hy + rd.base * H + amp * 0.3, H, sky, t, 0.7);
      if (i === 2) {
        // A loch lying in the glen, holding the sky.
        const ly = hy + this.ridges[3].base * H - this.ridges[3].amp * H * 0.08;
        const lx = (0.66 - camX * 0.002) * W;
        const lw = W * 0.3;
        const lg = ctx.createLinearGradient(0, ly - 2 * dpr, 0, ly + 5 * dpr);
        lg.addColorStop(0, css(mix(hex(toHex(sky.horizon)), haze, 0.25)));
        lg.addColorStop(1, css(mix(hex(toHex(sky.mid)), haze, 0.35)));
        ctx.fillStyle = lg;
        ctx.beginPath();
        ctx.ellipse(lx, ly, lw / 2, 4 * dpr, 0, 0, Math.PI * 2);
        ctx.fill();
        this.drawMist(ctx, W, ly, H, sky, t, 1);
      }
    }
  }

  private drawClouds(ctx: CanvasRenderingContext2D, W: number, hy: number, sky: Sky, t: number) {
    const n = Math.round(this.clouds.length * Math.min(1, 0.12 + sky.cloud));
    for (let i = 0; i < n; i++) {
      const c = this.clouds[i];
      const sprite = this.tinted[c.sprite];
      if (!sprite) continue;
      const w = W * 0.42 * c.scale * (0.6 + c.depth * 0.6);
      const h = (w * sprite.height) / sprite.width;
      const span = W + w * 2;
      const x = ((((c.x * span + t * sky.wind * 6 * c.depth * (W / 1000)) % span) + span) % span) - w;
      const y = c.y * hy * 1.05 + (1 - c.depth) * hy * 0.3 - h * 0.5;
      ctx.globalAlpha = (sky.weather === 'clear' ? 0.5 : 0.82) * (0.5 + c.depth * 0.5);
      ctx.drawImage(sprite, x, y, w, h);
    }
    ctx.globalAlpha = 1;
  }

  private drawMist(ctx: CanvasRenderingContext2D, W: number, y: number, H: number, sky: Sky, t: number, k: number) {
    const amt = sky.weather === 'mist' ? 0.6 : sky.weather === 'snow' ? 0.4 : 0.14 + sky.cloud * 0.1;
    const col = hex(toHex(sky.haze));
    const h = H * 0.05 * (1 + k * 0.4);
    const rgba = (a: number) => `rgba(${col[0] | 0},${col[1] | 0},${col[2] | 0},${a})`;
    const g = ctx.createLinearGradient(0, y - h, 0, y + h);
    g.addColorStop(0, rgba(0));
    g.addColorStop(0.5, rgba(amt * k));
    g.addColorStop(1, rgba(0));
    ctx.fillStyle = g;
    ctx.fillRect(0, y - h, W, h * 2);
    void t;
  }

  /** The turf: area under the ground line in perspective, grass and stones, the slab and pillar. */
  drawGround(ctx: CanvasRenderingContext2D, v: View, W: number, H: number, sky: Sky, light: Light): void {
    const pts = this.hill.profile;
    const x0 = -v.ox / v.s - 1;
    const x1 = (W - v.ox) / v.s + 1;
    const path = new Path2D();
    path.moveTo(-10, H + 10);
    for (const [x, y] of pts) {
      if (x < x0 - 0.5 || x > x1 + 0.5) continue;
      path.lineTo(v.ox + x * v.s, v.oy - y * v.s);
    }
    path.lineTo(W + 10, H + 10);
    path.closePath();

    const snowy = sky.snow;
    const turfTop = mix(mix(hex('#857a52'), hex('#748350'), 1 - sky.winter), hex('#dfe4e8'), snowy * 0.75);
    const turfMid = mix(mix(hex('#5b5338'), hex('#4c5a34'), 1 - sky.winter), hex('#c4ccd4'), snowy * 0.7);
    const turfLow = mix(mix(hex('#2f2a1e'), hex('#28321e'), 1 - sky.winter), hex('#9ea8b2'), snowy * 0.6);
    const g = ctx.createLinearGradient(0, v.oy - 0.4 * v.s, 0, H);
    g.addColorStop(0, css(turfTop));
    g.addColorStop(0.35, css(turfMid));
    g.addColorStop(1, css(turfLow));
    ctx.fillStyle = g;
    ctx.fill(path);

    ctx.save();
    ctx.clip(path);
    // Project from the eye: the horizon is where depth runs out.
    const sky0 = v.oy - EYE * v.s;

    // The turf's texture, laid flat and drawn a row at a time in perspective.
    const turf = this.turfFor(sky);
    const rowH = Math.max(1, Math.round(W / 1400));
    for (let sy = Math.floor(v.oy - 0.5 * v.s); sy < H; sy += rowH) {
      const k = (sy - sky0) / (v.oy - sky0);
      if (k < 1) continue;
      const z = CAMERA_D * (1 - 1 / k);
      const xa = (-W / 2 - (v.ox - W / 2) * k) / (v.s * k);
      const xb = (W / 2 - (v.ox - W / 2) * k) / (v.s * k);
      const ty = Math.min(TURF_H - 1, z * TURF_Z);
      const sx0 = (xa + TURF_W / TURF_X / 2) * TURF_X;
      const sw = (xb - xa) * TURF_X;
      ctx.drawImage(turf, Math.max(0, sx0), ty, Math.min(sw, TURF_W - Math.max(0, sx0)), 1, 0, sy, W, rowH + 0.6);
    }
    const shade = ctx.createLinearGradient(0, v.oy, 0, H);
    shade.addColorStop(0, `rgba(${turfTop[0] | 0},${turfTop[1] | 0},${turfTop[2] | 0},0.35)`);
    shade.addColorStop(0.25, 'rgba(0,0,0,0)');
    shade.addColorStop(1, 'rgba(16,14,10,0.5)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, v.oy - 0.5 * v.s, W, H);

    // Things on the turf, back to front, growing as they come nearer.
    for (const n of this.near) {
      const k = CAMERA_D / (CAMERA_D - n.z);
      const s = v.s * k;
      const sx = W / 2 + (v.ox - W / 2) * k + n.x * s;
      const sy = sky0 + (v.oy - sky0) * k + 0.0;
      if (sy < v.oy - 4 || sy > H + 60 * k || sx < -200 || sx > W + 200) continue;
      const fade = Math.min(1, n.z / 1.2);
      if (n.kind === 'tuft' && n.blades) {
        ctx.strokeStyle = css(mix(mix(n.col, turfMid, 0.4), hex('#e8ecef'), snowy * 0.4));
        ctx.lineWidth = Math.max(0.5, 0.0035 * s);
        ctx.lineCap = 'round';
        ctx.beginPath();
        for (const b of n.blades) {
          ctx.moveTo(sx, sy);
          ctx.quadraticCurveTo(sx + b.lean * b.h * 0.3 * s, sy - b.h * 0.6 * s, sx + b.lean * b.h * s, sy - b.h * s);
        }
        ctx.globalAlpha = 0.55 + 0.45 * fade;
        ctx.stroke();
        ctx.globalAlpha = 1;
      } else if (n.kind === 'heather' && n.blades) {
        // A low woody clump: a scatter of small dark marks.
        const col = mix(n.col, hex('#e4e8ec'), snowy * 0.6);
        ctx.fillStyle = `rgba(${col[0] | 0},${col[1] | 0},${col[2] | 0},0.75)`;
        const d = Math.max(0.8, 0.006 * s);
        for (const b of n.blades) {
          const px = sx + b.lean * 8 * n.size * s;
          const py = sy - b.h * 0.6 * s;
          ctx.fillRect(px - d / 2, py - d / 2, d, d * 1.4);
        }
      } else if (n.stone) {
        const nv: View = { s, ox: sx, oy: sy };
        drawStone(ctx, n.stone, { x: 0, y: n.stone.r * 0.25, a: n.a }, nv, light, { shadow: false, snow: snowy * 0.6 });
      }
    }
    ctx.restore();

    // Above-ground clip, for things half sunk in the turf.
    const above = new Path2D();
    above.moveTo(-10, -10);
    for (const [x, y] of pts) {
      if (x < x0 - 0.5 || x > x1 + 0.5) continue;
      above.lineTo(v.ox + x * v.s, v.oy - y * v.s);
    }
    above.lineTo(W + 10, -10);
    above.closePath();
    ctx.save();
    ctx.clip(above);
    for (const s of this.skyline) {
      if (s.x < x0 - 0.3 || s.x > x1 + 0.3) continue;
      const y = this.hill.groundY(s.x) + s.stone.r * (1 - s.sink * 2) * 0.6;
      drawStone(ctx, s.stone, { x: s.x, y, a: s.a }, v, light, { shadow: false, snow: snowy * 0.6 });
    }
    drawStone(ctx, this.slab, this.slabPose, v, light, { shadow: false, snow: snowy });
    ctx.restore();

    this.drawTufts(ctx, v, x0, x1, sky);
    this.drawPillar(ctx, v, light, sky);
  }

  /** A plan view of the turf: heather, moss, straw, peat, and gravel, in metres across and deep. */
  private turfFor(sky: Sky): HTMLCanvasElement {
    const key = `${sky.winter.toFixed(1)}|${sky.snow.toFixed(1)}`;
    if (this.turf && key === this.turfKey) return this.turf;
    this.turfKey = key;
    const c = this.turf ?? document.createElement('canvas');
    c.width = TURF_W;
    c.height = TURF_H;
    const g = c.getContext('2d')!;
    const r = rng(this.turfSeed);
    const w = sky.winter;
    const snow = sky.snow;
    const tone = (summer: string, winter: string) => mix(mix(hex(summer), hex(winter), w), hex('#e6eaee'), snow * 0.8);
    g.fillStyle = css(tone('#5f6a3e', '#6e6446'));
    g.fillRect(0, 0, TURF_W, TURF_H);
    const blob = (col: RGB, a: number, rx: number, rz: number) => {
      const x = r() * TURF_W;
      const y = r() * TURF_H;
      const px = rx * TURF_X;
      const pz = rz * TURF_Z;
      const grd = g.createRadialGradient(x, y, 0, x, y, px);
      grd.addColorStop(0, `rgba(${col[0] | 0},${col[1] | 0},${col[2] | 0},${a})`);
      grd.addColorStop(0.7, `rgba(${col[0] | 0},${col[1] | 0},${col[2] | 0},${a * 0.6})`);
      grd.addColorStop(1, `rgba(${col[0] | 0},${col[1] | 0},${col[2] | 0},0)`);
      g.save();
      g.translate(x, y);
      g.scale(1, pz / px);
      g.translate(-x, -y);
      g.fillStyle = grd;
      g.fillRect(x - px, y - px, px * 2, px * 2);
      g.restore();
    };
    for (let i = 0; i < 160; i++) blob(tone('#3d3134', '#3f3330'), 0.55, 0.3 + r() * 1.1, 0.2 + r() * 0.6);
    for (let i = 0; i < 140; i++) blob(tone('#7e8b4a', '#8a8358'), 0.5, 0.2 + r() * 0.8, 0.15 + r() * 0.5);
    for (let i = 0; i < 120; i++) blob(tone('#a99a66', '#ab9c6c'), 0.45, 0.15 + r() * 0.5, 0.1 + r() * 0.3);
    for (let i = 0; i < 40; i++) blob(tone('#2c2620', '#2c2620'), 0.5, 0.2 + r() * 0.6, 0.1 + r() * 0.3);
    for (let i = 0; i < 50; i++) blob(tone('#8a8478', '#8a8478'), 0.5, 0.1 + r() * 0.35, 0.08 + r() * 0.2);
    // Fine grass texture.
    for (let i = 0; i < 26000; i++) {
      const x = r() * TURF_W;
      const y = r() * TURF_H;
      const light = r() < 0.5;
      const col = light ? tone('#b5a874', '#b8aa7a') : tone('#2e3220', '#3a3226');
      g.fillStyle = `rgba(${col[0] | 0},${col[1] | 0},${col[2] | 0},${0.25 + r() * 0.35})`;
      g.fillRect(x, y, 1 + r() * 2.5, 1);
    }
    this.turf = c;
    return c;
  }

  private drawTufts(ctx: CanvasRenderingContext2D, v: View, x0: number, x1: number, sky: Sky): void {
    if (v.s < 25) return;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(0.7, 0.0045 * v.s);
    const groups = new Map<string, Path2D>();
    for (const tuft of this.tufts) {
      if (tuft.x < x0 || tuft.x > x1) continue;
      if (Math.abs(tuft.x) < 1.12) continue;
      const key = css(mix(tuft.col, hex('#e6e2d8'), sky.snow * 0.4));
      let p = groups.get(key);
      if (!p) {
        p = new Path2D();
        groups.set(key, p);
      }
      const gx = v.ox + tuft.x * v.s;
      const gy = v.oy - this.hill.groundY(tuft.x) * v.s + 0.006 * v.s;
      for (const b of tuft.blades) {
        p.moveTo(gx, gy);
        p.quadraticCurveTo(
          gx + b.lean * b.h * 0.3 * v.s,
          gy - b.h * 0.6 * v.s,
          gx + b.lean * b.h * v.s,
          gy - b.h * v.s,
        );
      }
    }
    for (const [col, p] of groups) {
      ctx.strokeStyle = col;
      ctx.stroke(p);
    }
    ctx.restore();
  }

  private drawPillar(ctx: CanvasRenderingContext2D, v: View, light: Light, sky: Sky): void {
    const p = this.hill.pillar;
    const X = (x: number) => v.ox + x * v.s;
    const Y = (y: number) => v.oy - y * v.s;
    // Plinth.
    ctx.fillStyle = '#8f8a7e';
    ctx.fillRect(X(p.x - p.base * 0.62), Y(p.y + 0.05), p.base * 1.24 * v.s, 0.1 * v.s);
    const body = new Path2D();
    body.moveTo(X(p.x - p.base / 2), Y(p.y + 0.04));
    body.lineTo(X(p.x + p.base / 2), Y(p.y + 0.04));
    body.lineTo(X(p.x + p.top / 2), Y(p.y + p.h));
    body.lineTo(X(p.x - p.top / 2), Y(p.y + p.h));
    body.closePath();
    ctx.save();
    ctx.shadowColor = light.shade;
    ctx.shadowBlur = 0.05 * v.s;
    ctx.shadowOffsetX = light.dx * 0.03 * v.s;
    ctx.fillStyle = '#dcd8cc';
    ctx.fill(body);
    ctx.restore();
    ctx.save();
    ctx.clip(body);
    // The pillar is square in plan; show the corner, with the face away from the light in shade.
    const edge = X(p.x + (light.dx > 0 ? 0.06 : -0.06));
    ctx.fillStyle = 'rgba(38,44,62,0.34)';
    if (light.dx > 0) ctx.fillRect(edge, Y(p.y + p.h + 0.1), X(p.x + p.base) - edge, (p.h + 0.2) * v.s);
    else ctx.fillRect(X(p.x - p.base), Y(p.y + p.h + 0.1), edge - X(p.x - p.base), (p.h + 0.2) * v.s);
    const grime = ctx.createLinearGradient(0, Y(p.y + p.h), 0, Y(p.y));
    grime.addColorStop(0, 'rgba(90,86,70,0)');
    grime.addColorStop(1, 'rgba(90,86,70,0.32)');
    ctx.fillStyle = grime;
    ctx.fill(body);
    ctx.strokeStyle = 'rgba(70,66,56,0.16)';
    ctx.lineWidth = Math.max(0.6, 0.004 * v.s);
    for (let i = 0; i < 9; i++) {
      const x = p.x - p.top / 2 + ((i + 0.5) / 9) * p.top + Math.sin(i * 7.3) * 0.01;
      ctx.beginPath();
      ctx.moveTo(X(x), Y(p.y + p.h - 0.02));
      ctx.lineTo(X(x + 0.01), Y(p.y + p.h - 0.15 - (i % 3) * 0.12));
      ctx.stroke();
    }
    ctx.restore();
    // The brass fitting on top, and the flush bracket on the face.
    ctx.fillStyle = '#5d564a';
    ctx.fillRect(X(p.x - p.top / 2 - 0.01), Y(p.y + p.h + 0.012), (p.top + 0.02) * v.s, 0.025 * v.s);
    ctx.fillStyle = '#8a7a52';
    ctx.fillRect(X(p.x - 0.05), Y(p.y + p.h + 0.03), 0.1 * v.s, 0.018 * v.s);
    ctx.fillStyle = '#4f4a40';
    ctx.fillRect(X(p.x - 0.045), Y(p.y + 0.55), 0.09 * v.s, 0.12 * v.s);
    ctx.fillStyle = 'rgba(170,160,130,0.8)';
    ctx.fillRect(X(p.x - 0.035), Y(p.y + 0.54), 0.07 * v.s, 0.1 * v.s);
    if (sky.snow > 0.05) {
      ctx.fillStyle = 'rgba(244,246,249,0.95)';
      ctx.beginPath();
      ctx.ellipse(X(p.x), Y(p.y + p.h + 0.035), (p.top / 2 + 0.02) * v.s, 0.03 * v.s * sky.snow, 0, Math.PI, 0);
      ctx.fill();
    }
  }

  /** Mist in front of the summit, falling snow, and grain over everything. */
  drawFront(ctx: CanvasRenderingContext2D, W: number, H: number, sky: Sky, t: number, dpr: number): void {
    if (sky.weather === 'mist') {
      const col = hex(toHex(sky.haze));
      const drift = Math.sin(t * 0.05) * 0.5 + 0.5;
      const rgba = (a: number) => `rgba(${col[0] | 0},${col[1] | 0},${col[2] | 0},${a})`;
      const g = ctx.createLinearGradient(0, H * 0.3, 0, H);
      g.addColorStop(0, rgba(0));
      g.addColorStop(0.55, rgba(0.1 + drift * 0.08));
      g.addColorStop(1, rgba(0.2 + drift * 0.08));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }
    if (sky.weather === 'snow') {
      ctx.fillStyle = 'rgba(248,250,252,0.85)';
      for (const f of this.flakes) {
        const y = ((f.y + t * 0.035 * f.v) % 1) * H;
        const x = ((f.x + t * 0.01 * sky.wind + Math.sin(t * 0.8 + f.p) * 0.004 + 1) % 1) * W;
        const s = f.s * dpr;
        ctx.beginPath();
        ctx.arc(x, y, s, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (!this.grainPattern) this.grainPattern = ctx.createPattern(this.grain, 'repeat');
    if (this.grainPattern) {
      ctx.save();
      ctx.globalCompositeOperation = 'overlay';
      ctx.globalAlpha = 0.06;
      ctx.fillStyle = this.grainPattern;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }
  }
}

function pickTurf(r: () => number): RGB {
  const pick = r();
  return pick < 0.45 ? hex('#a99c66') : pick < 0.75 ? hex('#8b8553') : pick < 0.9 ? hex('#6c7a46') : hex('#5b4a46');
}

function toHex(c: string): string {
  if (c.startsWith('#')) return c;
  const m = c.match(/\d+(\.\d+)?/g);
  if (!m) return '#808080';
  return (
    '#' +
    m
      .slice(0, 3)
      .map((n) => Math.round(Number(n)).toString(16).padStart(2, '0'))
      .join('')
  );
}

function withAlpha(c: string, a: number): string {
  const [r, g, b] = hex(toHex(c));
  return `rgba(${r | 0},${g | 0},${b | 0},${a})`;
}

function mul(a: RGB, b: RGB): RGB {
  return [(a[0] * b[0]) / 255, (a[1] * b[1]) / 255, (a[2] * b[2]) / 255];
}

function drawMoon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  lit: number,
  waxing: boolean,
  a: number,
) {
  ctx.save();
  ctx.fillStyle = `rgba(60,66,84,${0.35 * a})`;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  // The lit part: a half disc, plus or minus an ellipse out to the terminator.
  const k = 1 - 2 * lit;
  ctx.fillStyle = `rgba(238,240,246,${0.95 * a})`;
  ctx.beginPath();
  const side = waxing ? 1 : -1;
  ctx.arc(x, y, r, -Math.PI / 2, Math.PI / 2, side < 0);
  ctx.ellipse(x, y, Math.abs(k) * r, r, 0, Math.PI / 2, -Math.PI / 2, k > 0 === side > 0);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export { toHex };
