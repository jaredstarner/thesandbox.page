// Everything on the hill that isn't a carried stone: the sky and what is in it, the ridges going
// away into haze (with snow on them in winter and a loch in one glen), mist, the summit's turf,
// its scree and grass, the bedrock slab, and the trig pillar. Distances are faked the way a
// painter would: the farther a ridge, the paler and bluer, and the less it moves when you do.

import { rng, makeStone, type Stone, type Pt } from './_shape';
import { drawStone, type View, type Light } from './_draw-stone';
import { hex, mix, css, type Sky, type RGB } from './_sky';
import type { Hill } from './_hill';

interface Ridge {
  base: number;
  height: number;
  span: number;
  offset: number;
  parallax: number;
  colour: RGB;
  depth: number;
  seed: number;
}

interface Cloud {
  x: number;
  y: number;
  scale: number;
  sprite: number;
  depth: number;
}

interface Scree {
  stone: Stone;
  x: number;
  sink: number;
  a: number;
}

interface Tuft {
  x: number;
  blades: { h: number; lean: number }[];
  col: RGB;
}

interface Patch {
  x: number;
  y: number;
  w: number;
  h: number;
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

function fbm(n: (x: number) => number, x: number): number {
  let sum = 0;
  let amp = 0.55;
  let f = 1;
  let norm = 0;
  for (let o = 0; o < 5; o++) {
    sum += n(x * f + o * 17.3) * amp;
    norm += amp;
    amp *= 0.5;
    f *= 2.1;
  }
  return sum / norm;
}

const DAY_RIDGES: RGB[] = [hex('#8e9fb6'), hex('#72869c'), hex('#5a6e7c'), hex('#4a5b50')];

export class Scene {
  private ridges: Ridge[];
  private ridgeNoise: ((x: number) => number)[];
  private clouds: Cloud[];
  private sprites: HTMLCanvasElement[] = [];
  private tinted: HTMLCanvasElement[] = [];
  private tintKey = '';
  private stars: { x: number; y: number; m: number; p: number }[];
  private scree: Scree[];
  private tufts: Tuft[];
  private patches: Patch[];
  private slab: Stone;
  private slabPose: { x: number; y: number; a: number };
  private grain: HTMLCanvasElement;
  private grainPattern: CanvasPattern | null = null;
  private flakes: { x: number; y: number; s: number; v: number; p: number }[];
  private snowNoise: (x: number) => number;

  constructor(
    private hill: Hill,
    seed: number,
  ) {
    const r = rng(seed ^ 0x1234567);
    this.ridges = DAY_RIDGES.map((colour, i) => ({
      base: [0.015, 0.045, 0.085, 0.14][i],
      height: [0.1, 0.09, 0.075, 0.06][i] * (0.85 + r() * 0.3),
      span: [2.2, 3.0, 3.8, 4.6][i] * (0.8 + r() * 0.4),
      offset: r() * 300,
      parallax: [0.004, 0.009, 0.016, 0.026][i],
      colour,
      depth: [0.78, 0.58, 0.38, 0.2][i],
      seed: Math.floor(r() * 1e9),
    }));
    this.ridgeNoise = this.ridges.map((rd) => noise1(rd.seed));
    this.snowNoise = noise1(Math.floor(r() * 1e9));
    this.clouds = Array.from({ length: 14 }, (_, i) => ({
      x: r() * 1.4 - 0.2,
      y: 0.04 + r() * 0.32,
      scale: 0.5 + r() * 0.9,
      sprite: i % 4,
      depth: 0.3 + r() * 0.7,
    }));
    this.stars = Array.from({ length: 320 }, () => ({ x: r(), y: r(), m: Math.pow(r(), 3), p: r() * 6.28 }));
    this.flakes = Array.from({ length: 260 }, () => ({ x: r(), y: r(), s: 0.6 + r() * 1.8, v: 0.5 + r(), p: r() * 6.28 }));

    // Scree and turf on the summit, away from the slab and the pillar.
    this.scree = [];
    for (let i = 0; i < 90; i++) {
      const x = (r() - 0.5) * 36;
      if (Math.abs(x) < 1.35 || Math.abs(x - hill.pillar.x) < 0.5) continue;
      const stone = makeStone(Math.floor(r() * 2 ** 31), { size: [0.05, 0.2] });
      this.scree.push({ stone, x, sink: 0.25 + r() * 0.35, a: (r() - 0.5) * 0.6 });
    }
    this.tufts = [];
    for (let x = -26; x < 26; x += 0.035 + r() * 0.05) {
      if (r() < 0.3) continue;
      const n = 2 + Math.floor(r() * 4);
      const blades = Array.from({ length: n }, () => ({ h: 0.02 + r() * 0.06, lean: (r() - 0.5) * 0.9 }));
      const pick = r();
      const col = pick < 0.45 ? hex('#a99c66') : pick < 0.75 ? hex('#8b8553') : pick < 0.9 ? hex('#6c7a46') : hex('#5b4a46');
      this.tufts.push({ x, blades, col });
    }
    this.patches = [];
    for (let i = 0; i < 220; i++) {
      const x = (r() - 0.5) * 40;
      const depth = Math.pow(r(), 0.8) * 4;
      const pick = r();
      const col =
        pick < 0.35 ? hex('#4c3d3f') : pick < 0.6 ? hex('#7e8a4c') : pick < 0.8 ? hex('#8e8677') : hex('#a39468');
      this.patches.push({ x, y: hill.groundY(x) - 0.06 - depth, w: 0.3 + r() * 1.4, h: 0.04 + r() * 0.12, col });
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
      tint: '#7c7f79',
      verts: hill.slab.map(([x, y]) => [x - cx, y - cy] as Pt),
      r: 1.2,
      len: 2.2,
      lichen: base.lichen.map((l) => ({ ...l, x: l.x * 5, y: l.y * 2 + 0.05, r: l.r * 2.2 })),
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
      // Flat, greyer bases.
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

  /** Eye level on screen: a walker's eye by the cairn, kept on screen. */
  horizonY(v: View, H: number): number {
    return Math.max(H * 0.2, Math.min(H * 0.66, v.oy - 1.65 * v.s));
  }

  ridgeTop(i: number, x: number, W: number, H: number, hy: number, camX: number, dpr: number): number {
    const rd = this.ridges[i];
    const u = (x / W) * rd.span + rd.offset - camX * rd.parallax * 4;
    const n = Math.pow(fbm(this.ridgeNoise[i], u), 1.35);
    void dpr;
    return hy + rd.base * H - rd.height * H * (0.25 + n * 1.5);
  }

  drawBackdrop(ctx: CanvasRenderingContext2D, W: number, H: number, v: View, camX: number, sky: Sky, t: number, dpr: number) {
    const hy = this.horizonY(v, H);
    // Sky.
    const g = ctx.createLinearGradient(0, 0, 0, hy + H * 0.1);
    g.addColorStop(0, sky.top);
    g.addColorStop(0.62, sky.mid);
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
    const bodyY = (alt: number) => hy - (alt / 34) * hy * 0.95;
    if (sky.alt > -2 && sky.sunX > -0.15 && sky.sunX < 1.15) {
      const x = sky.sunX * W;
      const y = bodyY(sky.alt);
      const rad = Math.max(10, H * 0.022);
      const veil = sky.weather === 'overcast' || sky.weather === 'snow' ? 0.25 : sky.weather === 'mist' ? 0.5 : 1;
      const glow = ctx.createRadialGradient(x, y, rad * 0.5, x, y, rad * 9);
      glow.addColorStop(0, withAlpha(sky.sunColor, 0.55 * veil));
      glow.addColorStop(1, withAlpha(sky.sunColor, 0));
      ctx.fillStyle = glow;
      ctx.fillRect(x - rad * 9, y - rad * 9, rad * 18, rad * 18);
      ctx.fillStyle = withAlpha(sky.sunColor, 0.95 * veil);
      ctx.beginPath();
      ctx.arc(x, y, rad, 0, Math.PI * 2);
      ctx.fill();
    }
    if (sky.moonAlt > -2 && sky.moonX > -0.1 && sky.moonX < 1.1 && sky.moonLit > 0.04) {
      const x = sky.moonX * W;
      const y = bodyY(sky.moonAlt);
      const rad = Math.max(8, H * 0.016);
      const bright = sky.night > 0.3 ? 1 : 0.45;
      const veil = 1 - sky.cloud * 0.6;
      const glow = ctx.createRadialGradient(x, y, rad, x, y, rad * 6);
      glow.addColorStop(0, `rgba(220,228,245,${0.25 * sky.moonLit * bright * veil})`);
      glow.addColorStop(1, 'rgba(220,228,245,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(x - rad * 6, y - rad * 6, rad * 12, rad * 12);
      drawMoon(ctx, x, y, rad, sky.moonLit, sky.waxing, bright * veil);
    }

    // Far clouds.
    this.tintClouds(sky);
    this.drawClouds(ctx, W, hy, sky, t, 0, 0.6);

    // Ridges, far to near, with a loch in the glen before the nearest.
    const step = Math.max(3, Math.round(4 * dpr));
    const ambient = hex(toHex(sky.ambient));
    const haze = hex(toHex(sky.haze));
    const snowCol = mix(hex('#f4f6f8'), ambient, 0.0);
    for (let i = 0; i < this.ridges.length; i++) {
      const rd = this.ridges[i];
      const body = mul(rd.colour, ambient);
      const near = mix(body, haze, rd.depth);
      const low = mix(near, haze, 0.35);
      const tops: number[] = [];
      let minY = H;
      for (let x = -step; x <= W + step; x += step) {
        const y = this.ridgeTop(i, x, W, H, hy, camX, dpr);
        tops.push(y);
        minY = Math.min(minY, y);
      }
      const grd = ctx.createLinearGradient(0, minY, 0, minY + H * 0.22);
      grd.addColorStop(0, css(near));
      grd.addColorStop(1, css(low));
      ctx.fillStyle = grd;
      ctx.beginPath();
      ctx.moveTo(-step, H);
      tops.forEach((y, k) => ctx.lineTo(-step + k * step, y));
      ctx.lineTo(W + step, H);
      ctx.closePath();
      ctx.fill();

      // Snow above the snowline, streaked down the gullies.
      if (sky.snowline < 0.98) {
        const lineY = hy + rd.base * H - rd.height * H * (0.25 + sky.snowline * 1.5 * 0.8);
        const cap = mix(mul(snowCol, ambient), haze, rd.depth * 0.75);
        ctx.fillStyle = css(cap);
        ctx.beginPath();
        let open = false;
        tops.forEach((y, k) => {
          const x = -step + k * step;
          const streak = (this.snowNoise(x * 0.05 + i * 40) - 0.5) * rd.height * H * 0.5;
          const bottom = Math.max(y, lineY + streak);
          if (bottom - y > 0.5) {
            if (!open) {
              ctx.moveTo(x, y);
              open = true;
            }
            ctx.lineTo(x, y);
          } else if (open) {
            ctx.lineTo(x, y);
            open = false;
          }
        });
        // Walk back along the lower edge.
        for (let k = tops.length - 1; k >= 0; k--) {
          const x = -step + k * step;
          const y = tops[k];
          const streak = (this.snowNoise(x * 0.05 + i * 40) - 0.5) * rd.height * H * 0.5;
          ctx.lineTo(x, Math.max(y, lineY + streak));
        }
        ctx.closePath();
        ctx.fill();
      }

      if (i === 1) this.drawMist(ctx, W, hy + rd.base * H, H, sky, t, 0.6);
      if (i === 2) {
        // A loch lying in the glen, holding the sky.
        const ly = hy + this.ridges[3].base * H - this.ridges[3].height * H * 0.1;
        const lx = (0.62 - camX * 0.002) * W;
        const lw = W * 0.34;
        const lg = ctx.createLinearGradient(0, ly - 3 * dpr, 0, ly + 6 * dpr);
        lg.addColorStop(0, css(mix(hex(toHex(sky.horizon)), haze, 0.3)));
        lg.addColorStop(1, css(mix(hex(toHex(sky.mid)), haze, 0.4)));
        ctx.fillStyle = lg;
        ctx.beginPath();
        ctx.ellipse(lx, ly, lw / 2, 5 * dpr, 0, 0, Math.PI * 2);
        ctx.fill();
        this.drawMist(ctx, W, hy + rd.base * H + H * 0.02, H, sky, t, 1);
      }
    }
  }

  private drawClouds(ctx: CanvasRenderingContext2D, W: number, hy: number, sky: Sky, t: number, d0: number, d1: number) {
    const n = Math.round(this.clouds.length * Math.min(1, 0.15 + sky.cloud));
    for (let i = 0; i < n; i++) {
      const c = this.clouds[i];
      if (c.depth < d0 || c.depth >= d1) continue;
      const sprite = this.tinted[c.sprite];
      if (!sprite) continue;
      const w = W * 0.42 * c.scale * (0.6 + c.depth * 0.6);
      const h = (w * sprite.height) / sprite.width;
      const span = W + w * 2;
      const x = ((((c.x * span + t * sky.wind * 6 * c.depth * (W / 1000)) % span) + span) % span) - w;
      const y = c.y * hy * 1.1 + (1 - c.depth) * hy * 0.25 - h * 0.5;
      ctx.globalAlpha = (sky.weather === 'clear' ? 0.55 : 0.85) * (0.5 + c.depth * 0.5);
      ctx.drawImage(sprite, x, y, w, h);
    }
    ctx.globalAlpha = 1;
  }

  private drawMist(ctx: CanvasRenderingContext2D, W: number, y: number, H: number, sky: Sky, t: number, k: number) {
    const amt = sky.weather === 'mist' ? 0.55 : sky.weather === 'snow' ? 0.35 : 0.12 + sky.cloud * 0.1;
    const col = hex(toHex(sky.haze));
    const h = H * 0.07 * (1 + k * 0.4);
    const g = ctx.createLinearGradient(0, y - h, 0, y + h);
    g.addColorStop(0, `rgba(${col[0] | 0},${col[1] | 0},${col[2] | 0},0)`);
    g.addColorStop(0.5, `rgba(${col[0] | 0},${col[1] | 0},${col[2] | 0},${amt * k})`);
    g.addColorStop(1, `rgba(${col[0] | 0},${col[1] | 0},${col[2] | 0},0)`);
    ctx.fillStyle = g;
    const drift = (t * 4) % W;
    ctx.fillRect(-drift, y - h, W * 2, h * 2);
  }

  /** The turf: area under the ground line, its patches, grass, snow, scree, slab, and pillar. */
  drawGround(ctx: CanvasRenderingContext2D, v: View, W: number, H: number, sky: Sky, light: Light): void {
    const pts = this.hill.profile;
    const x0 = (-v.ox / v.s) - 1;
    const x1 = (W - v.ox) / v.s + 1;
    const path = new Path2D();
    path.moveTo(-10, H + 10);
    let first = true;
    for (const [x, y] of pts) {
      if (x < x0 - 0.5 || x > x1 + 0.5) continue;
      const sx = v.ox + x * v.s;
      const sy = v.oy - y * v.s;
      if (first) {
        path.lineTo(sx, sy);
        first = false;
      }
      path.lineTo(sx, sy);
    }
    path.lineTo(W + 10, H + 10);
    path.closePath();

    const top = v.oy;
    const turfTop = mix(hex('#78704c'), hex('#6a7748'), 1 - sky.winter);
    const turfLow = mix(hex('#3f3a2a'), hex('#34402a'), 1 - sky.winter);
    const g = ctx.createLinearGradient(0, top - 0.3 * v.s, 0, top + 3.5 * v.s);
    g.addColorStop(0, css(turfTop));
    g.addColorStop(1, css(turfLow));
    ctx.fillStyle = g;
    ctx.fill(path);

    // Patches of heather, moss, and gravel on the plateau in front.
    ctx.save();
    ctx.clip(path);
    for (const p of this.patches) {
      if (p.x < x0 - 2 || p.x > x1 + 2) continue;
      const sx = v.ox + p.x * v.s;
      const sy = v.oy - p.y * v.s;
      ctx.fillStyle = `rgba(${p.col[0]},${p.col[1]},${p.col[2]},0.32)`;
      ctx.beginPath();
      ctx.ellipse(sx, sy, (p.w * v.s) / 2, (p.h * v.s) / 2, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    if (sky.snow > 0.05) {
      for (let i = 0; i < this.patches.length; i += 2) {
        const p = this.patches[i];
        if (this.snowNoise(p.x * 0.7) < 0.75 - sky.snow * 0.4) continue;
        const sx = v.ox + p.x * v.s;
        const sy = v.oy - (p.y + 0.02) * v.s;
        ctx.fillStyle = 'rgba(242,245,248,0.9)';
        ctx.beginPath();
        ctx.ellipse(sx, sy, (p.w * v.s) / 1.6, (p.h * v.s) / 1.5, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    // Snow lying along the skyline of the turf.
    if (sky.snow > 0.05) {
      ctx.save();
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(244,246,249,0.95)';
      for (let x = Math.floor(x0 * 4) / 4; x < x1; x += 0.25) {
        const n = this.snowNoise(x * 0.9 + 3);
        if (n < 0.55 - sky.snow * 0.35) continue;
        const w = (0.02 + n * 0.05) * sky.snow * v.s;
        ctx.lineWidth = w;
        ctx.beginPath();
        ctx.moveTo(v.ox + x * v.s, v.oy - this.hill.groundY(x) * v.s + w * 0.3);
        ctx.lineTo(v.ox + (x + 0.27) * v.s, v.oy - this.hill.groundY(x + 0.27) * v.s + w * 0.3);
        ctx.stroke();
      }
      ctx.restore();
    }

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
    for (const s of this.scree) {
      if (s.x < x0 - 0.3 || s.x > x1 + 0.3) continue;
      const y = this.hill.groundY(s.x) + s.stone.r * (1 - s.sink * 2) * 0.6;
      drawStone(ctx, s.stone, { x: s.x, y, a: s.a }, v, light, { shadow: false, snow: sky.snow * 0.6 });
    }
    drawStone(ctx, this.slab, this.slabPose, v, light, { shadow: false, snow: sky.snow });
    ctx.restore();

    this.drawPillar(ctx, v, light, sky);
    this.drawTufts(ctx, v, x0, x1, sky);
  }

  private drawTufts(ctx: CanvasRenderingContext2D, v: View, x0: number, x1: number, sky: Sky): void {
    if (v.s < 25) return;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(0.7, 0.0045 * v.s);
    const groups = new Map<string, Path2D>();
    for (const tuft of this.tufts) {
      if (tuft.x < x0 || tuft.x > x1) continue;
      if (Math.abs(tuft.x) < 1.15) continue;
      const key = css(mix(tuft.col, hex('#e6e2d8'), sky.snow * 0.3));
      let p = groups.get(key);
      if (!p) {
        p = new Path2D();
        groups.set(key, p);
      }
      const gx = v.ox + tuft.x * v.s;
      const gy = v.oy - this.hill.groundY(tuft.x) * v.s + 0.006 * v.s;
      for (const b of tuft.blades) {
        p.moveTo(gx, gy);
        p.quadraticCurveTo(gx + b.lean * b.h * 0.3 * v.s, gy - b.h * 0.6 * v.s, gx + b.lean * b.h * v.s, gy - b.h * v.s);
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
    ctx.fillStyle = '#9d988c';
    ctx.fillRect(X(p.x - p.base * 0.62), Y(p.y + 0.06), p.base * 1.24 * v.s, 0.1 * v.s);
    const body = new Path2D();
    body.moveTo(X(p.x - p.base / 2), Y(p.y + 0.05));
    body.lineTo(X(p.x + p.base / 2), Y(p.y + 0.05));
    body.lineTo(X(p.x + p.top / 2), Y(p.y + p.h));
    body.lineTo(X(p.x - p.top / 2), Y(p.y + p.h));
    body.closePath();
    ctx.save();
    ctx.shadowColor = light.shade;
    ctx.shadowBlur = 0.05 * v.s;
    ctx.shadowOffsetX = light.dx * 0.03 * v.s;
    ctx.fillStyle = '#e1ddd2';
    ctx.fill(body);
    ctx.restore();
    ctx.save();
    ctx.clip(body);
    // One face lit, one in shade: the pillar is square, so show its edge.
    const mid = X(p.x + light.dx * -0.06);
    const lit = light.dx > 0;
    ctx.fillStyle = lit ? 'rgba(40,44,60,0.32)' : 'rgba(40,44,60,0.32)';
    if (lit) ctx.fillRect(mid, Y(p.y + p.h + 0.1), X(p.x + p.base) - mid, (p.h + 0.2) * v.s);
    else ctx.fillRect(X(p.x - p.base), Y(p.y + p.h + 0.1), mid - X(p.x - p.base), (p.h + 0.2) * v.s);
    // Rain streaks and grime toward the foot.
    const grime = ctx.createLinearGradient(0, Y(p.y + p.h), 0, Y(p.y));
    grime.addColorStop(0, 'rgba(90,86,70,0)');
    grime.addColorStop(1, 'rgba(90,86,70,0.3)');
    ctx.fillStyle = grime;
    ctx.fill(body);
    ctx.strokeStyle = 'rgba(70,66,56,0.18)';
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
      const g = ctx.createLinearGradient(0, H * 0.35, 0, H);
      g.addColorStop(0, `rgba(${col[0] | 0},${col[1] | 0},${col[2] | 0},0)`);
      g.addColorStop(0.6, `rgba(${col[0] | 0},${col[1] | 0},${col[2] | 0},${0.12 + drift * 0.1})`);
      g.addColorStop(1, `rgba(${col[0] | 0},${col[1] | 0},${col[2] | 0},${0.22 + drift * 0.1})`);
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

function toHex(c: string): string {
  if (c.startsWith('#')) return c;
  const m = c.match(/\d+(\.\d+)?/g);
  if (!m) return '#808080';
  return '#' + m.slice(0, 3).map((n) => Math.round(Number(n)).toString(16).padStart(2, '0')).join('');
}

function withAlpha(c: string, a: number): string {
  const [r, g, b] = hex(toHex(c));
  return `rgba(${r | 0},${g | 0},${b | 0},${a})`;
}

function mul(a: RGB, b: RGB): RGB {
  return [(a[0] * b[0]) / 255, (a[1] * b[1]) / 255, (a[2] * b[2]) / 255];
}

function drawMoon(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, lit: number, waxing: boolean, a: number) {
  ctx.save();
  ctx.fillStyle = `rgba(60,66,84,${0.35 * a})`;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  // The lit part: a half disc plus or minus an ellipse to the terminator.
  const k = 1 - 2 * lit;
  ctx.fillStyle = `rgba(238,240,246,${0.95 * a})`;
  ctx.beginPath();
  const side = waxing ? 1 : -1;
  ctx.arc(x, y, r, -Math.PI / 2, Math.PI / 2, side < 0);
  ctx.ellipse(x, y, Math.abs(k) * r, r, 0, Math.PI / 2, -Math.PI / 2, (k > 0) === side > 0);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export { toHex };
