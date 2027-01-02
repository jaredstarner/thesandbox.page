// The LakeCam on Sven's roof: a 1999 webcam pointed north across the ice.
// Each picture is painted small (160 x 120), blown up, and put through the
// kind of damage a cheap camera and heavy JPEG compression did: blur, grain,
// colour smeared across 8 x 8 blocks, and a yellow timestamp burned in.

import { FONT_H, GLYPH_TABLE } from './_pix';

export interface Frame {
  /** Local time of day on the cam's clock. */
  h: number;
  m: number;
  s?: number;
  /** Date shown in the stamp. */
  date: string;
  /** Where Biscuit is, in scene pixels (160 x 120), if he is in shot. */
  dog?: [number, number] | null;
  /** How far along his path the tracks in the snow reach (0 to 1), if any. */
  tracks?: number;
  /** Tommy and his telescope at the end of the dock. */
  tommy?: boolean;
  motion?: boolean;
  /** Seed for grain and falling snow. */
  seed?: number;
}

// Biscuit's path across the ice: from the boathouse shore (lower left) to the
// door of fish house 7 (far right).
export const PATH: [number, number][] = [
  [14, 106],
  [26, 98],
  [40, 88],
  [54, 80],
  [66, 73],
  [78, 67],
  [90, 61],
  [99, 57],
  [104, 55],
];

export function along(t: number): [number, number] {
  const n = PATH.length - 1;
  const k = Math.max(0, Math.min(n - 1e-6, t * n));
  const i = Math.floor(k);
  const f = k - i;
  return [PATH[i][0] + (PATH[i + 1][0] - PATH[i][0]) * f, PATH[i][1] + (PATH[i + 1][1] - PATH[i][1]) * f];
}

function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

type RGB = [number, number, number];
const mix = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const css = (c: RGB) => `rgb(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])})`;

/** 0 at night, 1 in full (overcast) daylight; sunrise about 7:55, sunset 4:35. */
function daylight(hours: number): number {
  const up = 7.9;
  const down = 16.6;
  const ramp = 0.75;
  if (hours < up - ramp || hours > down + ramp) return 0;
  if (hours < up + ramp) return (hours - (up - ramp)) / (2 * ramp);
  if (hours > down - ramp) return 1 - (hours - (down - ramp)) / (2 * ramp);
  return 1;
}

const HOUSES: { n: number; x: number; y: number; w: number; h: number; c: RGB }[] = [
  { n: 1, x: 60, y: 50, w: 4, h: 3, c: [150, 30, 30] },
  { n: 2, x: 66, y: 49, w: 4, h: 3, c: [150, 30, 30] },
  { n: 3, x: 72, y: 50, w: 4, h: 3, c: [150, 30, 30] },
  { n: 4, x: 63, y: 53, w: 4, h: 3, c: [150, 30, 30] },
  { n: 5, x: 69, y: 54, w: 4, h: 3, c: [150, 30, 30] },
  { n: 6, x: 76, y: 53, w: 4, h: 3, c: [150, 30, 30] },
  { n: 7, x: 103, y: 51, w: 5, h: 4, c: [40, 120, 50] },
  { n: 8, x: 86, y: 58, w: 6, h: 4, c: [40, 60, 150] },
  { n: 9, x: 124, y: 57, w: 6, h: 4, c: [200, 170, 40] },
];

function paintScene(ctx: CanvasRenderingContext2D, f: Frame): void {
  const W = 160;
  const H = 120;
  const hours = f.h + f.m / 60 + (f.s ?? 0) / 3600;
  const day = daylight(hours);
  const dusk = day > 0 && day < 1 ? 1 - Math.abs(day - 0.5) * 2 : 0;
  const rand = rng(f.seed ?? 7);

  // sky
  const skyTop = mix([8, 12, 30], [150, 165, 182], day);
  const skyLow = mix(mix([20, 26, 52], [205, 212, 220], day), [220, 150, 120], dusk * 0.6);
  const g = ctx.createLinearGradient(0, 0, 0, 44);
  g.addColorStop(0, css(skyTop));
  g.addColorStop(1, css(skyLow));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, 46);
  if (day < 0.3) {
    ctx.fillStyle = `rgba(255,255,255,${0.8 - day * 2.5})`;
    const sr = rng(99);
    for (let i = 0; i < 40; i++) ctx.fillRect(Math.floor(sr() * W), Math.floor(sr() * 38), 1, 1);
  }

  // the far shore: spruce and pine, the water tower, town on the left
  const shore = mix([6, 10, 8], [60, 72, 66], day);
  ctx.fillStyle = css(shore);
  ctx.beginPath();
  ctx.moveTo(0, 47);
  const tr = rng(3);
  for (let x = 0; x <= W; x += 2) ctx.lineTo(x, 44 - tr() * 5 - (x < 40 ? 1 : 0));
  ctx.lineTo(W, 48);
  ctx.closePath();
  ctx.fill();
  ctx.fillRect(18, 32, 1, 10);
  ctx.fillRect(22, 32, 1, 10);
  ctx.fillRect(16, 28, 9, 5);
  ctx.fillRect(18, 26, 5, 2);
  if (day < 0.5) {
    // house lights, the rink's floodlights, and the water tower's beacon
    ctx.fillStyle = 'rgba(255,220,140,0.9)';
    for (const [x, y] of [
      [6, 45],
      [11, 44],
      [27, 45],
      [33, 44],
      [141, 45],
      [150, 44],
    ])
      ctx.fillRect(x, y, 1, 1);
    ctx.fillStyle = 'rgba(230,240,255,0.95)';
    ctx.fillRect(38, 43, 2, 1);
    ctx.fillRect(43, 43, 2, 1);
    ctx.fillStyle = 'rgba(255,40,40,0.9)';
    ctx.fillRect(20, 25, 1, 1);
  }

  // the ice, under snow
  const iceFar = mix([40, 48, 70], [196, 204, 214], day);
  const iceNear = mix([70, 78, 100], [236, 240, 244], day);
  const ig = ctx.createLinearGradient(0, 46, 0, H);
  ig.addColorStop(0, css(iceFar));
  ig.addColorStop(1, css(iceNear));
  ctx.fillStyle = ig;
  ctx.fillRect(0, 46, W, H - 46);
  // drifts: long soft streaks
  ctx.fillStyle = `rgba(${day > 0.5 ? '255,255,255' : '140,150,180'},0.35)`;
  const dr = rng(11);
  for (let i = 0; i < 26; i++) {
    const y = 50 + dr() * 64;
    const w = 10 + dr() * 40 * (y / 80);
    ctx.fillRect(Math.floor(dr() * W), Math.floor(y), Math.ceil(w), 1);
  }
  // the plowed road out to the fish houses
  ctx.strokeStyle = `rgba(${day > 0.5 ? '170,170,175' : '50,55,75'},0.7)`;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(150, 118);
  ctx.quadraticCurveTo(110, 80, 80, 57);
  ctx.stroke();
  ctx.lineWidth = 1;

  // the public dock, on the left
  ctx.fillStyle = css(mix([20, 16, 14], [92, 76, 60], day));
  ctx.fillRect(0, 68, 26, 2);
  if (f.tommy) {
    ctx.fillStyle = css(mix([30, 30, 50], [60, 40, 90], day));
    ctx.fillRect(24, 65, 1, 3);
    ctx.fillRect(22, 66, 1, 1);
    ctx.fillStyle = css(mix([120, 120, 140], [200, 200, 210], day));
    ctx.fillRect(25, 65, 2, 1);
  }

  // Biscuit's tracks
  if (f.tracks && f.tracks > 0) {
    ctx.fillStyle = `rgba(${day > 0.5 ? '110,115,132' : '22,26,44'},0.9)`;
    const steps = Math.floor(80 * f.tracks);
    for (let i = 0; i < steps; i += 2) {
      const [x, y] = along(i / 80);
      ctx.fillRect(Math.round(x), Math.round(y) + 1, 1, 1);
    }
  }

  // fish houses
  for (const h of HOUSES) {
    const c = mix(mix(h.c, [0, 0, 0], 0.75), h.c, day * 0.8 + 0.2);
    ctx.fillStyle = css(c);
    ctx.fillRect(h.x, h.y, h.w, h.h);
    ctx.fillStyle = css(mix(c, [230, 235, 240], 0.6));
    ctx.fillRect(h.x, h.y - 1, h.w, 1); // snow on the roof
    ctx.fillStyle = `rgba(0,0,0,0.25)`;
    ctx.fillRect(h.x + 1, h.y + h.h, h.w, 1); // shadow
    if (h.n === 7) {
      // stovepipe, smoke, and the window lit by the heater
      ctx.fillStyle = css(mix([20, 20, 20], [60, 60, 60], day));
      ctx.fillRect(h.x + 3, h.y - 3, 1, 2);
      ctx.fillStyle = `rgba(${day > 0.5 ? '235,238,242' : '120,124,140'},0.55)`;
      ctx.fillRect(h.x + 4, h.y - 5, 2, 1);
      ctx.fillRect(h.x + 5, h.y - 7, 2, 1);
      ctx.fillRect(h.x + 7, h.y - 8, 2, 1);
      ctx.fillStyle = day < 0.5 ? 'rgba(255,200,90,1)' : 'rgba(255,220,150,0.6)';
      ctx.fillRect(h.x + 1, h.y + 1, 1, 1);
    }
  }

  // the dog: brown, small, one white ear
  if (f.dog) {
    const [x, y] = f.dog.map(Math.round) as [number, number];
    const near = y > 80 ? 1 : 0;
    ctx.fillStyle = css(mix([96, 60, 30], [120, 78, 40], day));
    ctx.fillRect(x, y, 3 + near, 2);
    ctx.fillRect(x + 2 + near, y - 1, 2, 2);
    ctx.fillRect(x - 1, y - 1, 1, 1); // tail up
    ctx.fillStyle = 'rgb(250,250,250)';
    ctx.fillRect(x + 2 + near, y - 2, 1, 1);
  }

  // Sven's roof edge and the icicles, in the foreground
  ctx.fillStyle = css(mix([12, 10, 10], [70, 60, 56], day));
  ctx.beginPath();
  ctx.moveTo(0, 120);
  ctx.lineTo(0, 114);
  ctx.lineTo(60, 112);
  ctx.lineTo(160, 116);
  ctx.lineTo(160, 120);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = css(mix([120, 130, 150], [245, 248, 250], day));
  ctx.fillRect(0, 112, 160, 2);

  // falling snow
  ctx.fillStyle = `rgba(255,255,255,${day > 0.5 ? 0.9 : 0.55})`;
  for (let i = 0; i < 45; i++) ctx.fillRect(Math.floor(rand() * W), Math.floor(rand() * H), 1, 1);
}

function stampText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, fill: string, scale = 1): void {
  let cx = x;
  for (const ch of text.toUpperCase()) {
    const g = (GLYPH_TABLE[ch] ?? GLYPH_TABLE['?']).split('|');
    for (let gy = 0; gy < FONT_H; gy++)
      for (let gx = 0; gx < 5; gx++)
        if (g[gy][gx] === '#') {
          ctx.fillStyle = '#000000';
          ctx.fillRect(cx + gx * scale + scale, y + gy * scale + scale, scale, scale);
          ctx.fillStyle = fill;
          ctx.fillRect(cx + gx * scale, y + gy * scale, scale, scale);
        }
    cx += 6 * scale;
  }
}

const two = (n: number) => String(n).padStart(2, '0');

/** Paint one LakeCam picture into a 320 x 240 canvas (or a smaller one). */
export function renderFrame(target: HTMLCanvasElement, f: Frame): void {
  const small = document.createElement('canvas');
  small.width = 160;
  small.height = 120;
  const sctx = small.getContext('2d');
  if (!sctx) return;
  paintScene(sctx, f);

  const W = 320;
  const H = 240;
  const big = document.createElement('canvas');
  big.width = W;
  big.height = H;
  const b = big.getContext('2d', { willReadFrequently: true });
  if (!b) return;
  b.imageSmoothingEnabled = true;
  b.drawImage(small, 0, 0, W, H);

  // grain, then JPEG: luma stays, colour is averaged per 8 x 8 block
  const img = b.getImageData(0, 0, W, H);
  const d = img.data;
  const rand = rng((f.seed ?? 7) * 31 + 5);
  const dark = daylight(f.h + f.m / 60) < 0.4;
  for (let by = 0; by < H; by += 8)
    for (let bx = 0; bx < W; bx += 8) {
      let cb = 0;
      let cr = 0;
      for (let y = by; y < by + 8; y++)
        for (let x = bx; x < bx + 8; x++) {
          const i = (y * W + x) * 4;
          const r = d[i];
          const g2 = d[i + 1];
          const bl = d[i + 2];
          cb += -0.1687 * r - 0.3313 * g2 + 0.5 * bl;
          cr += 0.5 * r - 0.4187 * g2 - 0.0813 * bl;
        }
      cb /= 64;
      cr /= 64;
      const q = dark ? 10 : 6;
      for (let y = by; y < by + 8; y++)
        for (let x = bx; x < bx + 8; x++) {
          const i = (y * W + x) * 4;
          let yy = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
          yy += (rand() - 0.5) * (dark ? 16 : 8);
          yy = Math.round(yy / q) * q;
          d[i] = yy + 1.402 * cr;
          d[i + 1] = yy - 0.3441 * cb - 0.7141 * cr;
          d[i + 2] = yy + 1.772 * cb;
        }
    }
  b.putImageData(img, 0, 0);

  stampText(b, "SVEN'S BAIT & TACKLE - LAKECAM", 6, 6, '#ffff66');
  stampText(b, `${f.date}  ${two(f.h)}:${two(f.m)}:${two(f.s ?? 0)}`, 6, H - 14, '#ffff66');
  if (f.motion) stampText(b, 'MOTION', W - 42, 6, '#ff4444');

  const t = target.getContext('2d');
  if (!t) return;
  t.imageSmoothingEnabled = target.width < W;
  t.drawImage(big, 0, 0, target.width, target.height);
}

/** The archive of last night's pictures, the ones the motion sensor kept. */
export const ARCHIVE: Frame[] = [
  { h: 23, m: 30, s: 2, date: '12/30/99', seed: 1, tommy: true },
  { h: 23, m: 36, s: 14, date: '12/30/99', seed: 2, dog: along(0.06), tracks: 0.06, tommy: true, motion: true },
  { h: 23, m: 38, s: 9, date: '12/30/99', seed: 3, dog: along(0.3), tracks: 0.3, tommy: true, motion: true },
  { h: 23, m: 40, s: 21, date: '12/30/99', seed: 4, dog: along(0.55), tracks: 0.55, tommy: true, motion: true },
  { h: 23, m: 42, s: 3, date: '12/30/99', seed: 5, dog: along(0.78), tracks: 0.78, tommy: true, motion: true },
  { h: 23, m: 44, s: 40, date: '12/30/99', seed: 6, dog: along(0.97), tracks: 0.97, tommy: true, motion: true },
  { h: 23, m: 46, s: 0, date: '12/30/99', seed: 7, tracks: 1, tommy: true },
  { h: 7, m: 52, s: 11, date: '12/31/99', seed: 8, tracks: 1 },
];
