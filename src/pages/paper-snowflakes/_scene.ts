// The window: a snowy street at night outside, and the painted sash with its panes,
// frost, and whatever snowflakes have been taped to the glass.

import type { Rect } from './_geom';

export interface Slot {
  x: number;
  y: number;
  size: number;
  rot: number;
}

export interface Layout {
  W: number;
  H: number;
  frame: number;
  panes: Rect[];
  slots: Slot[];
  /** Where the paper in hand goes. */
  work: Rect;
}

function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function layout(W: number, H: number, dock: number, top: number): Layout {
  const portrait = H > W * 1.15;
  const frame = Math.round(Math.min(34, Math.max(14, Math.min(W, H) * 0.028)));
  const bar = Math.round(frame * 0.55);
  const sill = Math.round(frame * 1.5);
  const cols = portrait ? 2 : 3;
  const rows = portrait ? 3 : 2;
  const inner = { x: frame, y: frame, w: W - frame * 2, h: H - frame - sill };
  const pw = (inner.w - bar * (cols - 1)) / cols;
  const ph = (inner.h - bar * (rows - 1)) / rows;
  const panes: Rect[] = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++)
      panes.push({ x: inner.x + c * (pw + bar), y: inner.y + r * (ph + bar), w: pw, h: ph });

  // Outer panes first, so taped flakes gather round the paper in hand.
  const order = portrait ? [0, 1, 4, 5, 2, 3] : [0, 2, 3, 5, 1, 4];
  const rand = seeded(77);
  const slots: Slot[] = order.map((i, n) => {
    const p = panes[i];
    // On a phone the bottom row sits behind the controls, so its flakes hang high in the pane.
    const low = portrait && i >= 4;
    const size = Math.min(p.w, p.h) * (portrait ? (low ? 0.6 : 0.7) : 0.6);
    const lean = (rand() - 0.5) * 0.18;
    // Keep the top-left flake clear of the title.
    const dy = i === 0 ? p.h * 0.12 : low ? -p.h * 0.17 : (rand() - 0.5) * p.h * 0.1;
    return {
      x: p.x + p.w / 2 + lean * p.w,
      y: p.y + p.h / 2 + dy,
      size,
      rot: (rand() - 0.5) * 16 + (n % 2 ? 4 : -4),
    };
  });

  const work = { x: 12, y: top, w: W - 24, h: Math.max(160, H - top - dock - 12) };
  return { W, H, frame, panes, slots, work };
}

// --- Outside -----------------------------------------------------------------

interface Flake {
  x: number;
  y: number;
  z: number;
  r: number;
  phase: number;
  speed: number;
}

export class Outside {
  private backdrop = document.createElement('canvas');
  private flakes: Flake[] = [];
  private lamp = { x: 0, y: 0, r: 0 };
  private W = 0;
  private H = 0;
  private dpr = 1;
  private sprite = document.createElement('canvas');

  constructor(private canvas: HTMLCanvasElement) {
    const s = this.sprite;
    s.width = s.height = 32;
    const g = s.getContext('2d')!;
    const rg = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    rg.addColorStop(0, 'rgba(255,255,255,1)');
    rg.addColorStop(0.35, 'rgba(255,255,255,0.75)');
    rg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = rg;
    g.fillRect(0, 0, 32, 32);
  }

  resize(W: number, H: number) {
    this.W = W;
    this.H = H;
    this.dpr = Math.min(1.5, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(W * this.dpr);
    this.canvas.height = Math.round(H * this.dpr);
    this.drawBackdrop();
    const count = Math.round(Math.min(420, (W * H) / 3400));
    const rand = seeded(1225);
    this.flakes = Array.from({ length: count }, () => {
      const z = rand();
      return {
        x: rand() * W,
        y: rand() * H,
        z,
        r: 0.6 + z * z * 2.8,
        phase: rand() * Math.PI * 2,
        speed: 14 + z * 46 + rand() * 8,
      };
    });
  }

  private drawBackdrop() {
    const { W, H, dpr } = this;
    const b = this.backdrop;
    b.width = this.canvas.width;
    b.height = this.canvas.height;
    const g = b.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const rand = seeded(2512);
    const m = Math.min(W, H);
    const horizon = H * 0.64;

    // Low snow cloud, lit faintly from below by the town.
    const sky = g.createLinearGradient(0, 0, 0, horizon);
    sky.addColorStop(0, '#050a16');
    sky.addColorStop(0.5, '#0b1529');
    sky.addColorStop(1, '#232640');
    g.fillStyle = sky;
    g.fillRect(0, 0, W, H);

    this.lamp = { x: W * (W > H ? 0.76 : 0.78), y: H * (W > H ? 0.3 : 0.34), r: m * 0.5 };
    const blur = (px: number) => {
      if ('filter' in g) g.filter = px ? `blur(${px}px)` : 'none';
    };

    // A far slope under snow, out of focus.
    blur(m * 0.012);
    const ridge = (y0: number, amp: number, fill: string | CanvasGradient, seed: number) => {
      const r = seeded(seed);
      const ph = [r() * 6, r() * 6, r() * 6];
      g.beginPath();
      g.moveTo(-20, H + 20);
      for (let x = -20; x <= W + 20; x += 8) {
        const u = x / W;
        const y =
          y0 +
          Math.sin(u * 3.1 + ph[0]) * amp +
          Math.sin(u * 7.3 + ph[1]) * amp * 0.35 +
          Math.sin(u * 17 + ph[2]) * amp * 0.08;
        g.lineTo(x, y);
      }
      g.lineTo(W + 20, H + 20);
      g.closePath();
      g.fillStyle = fill;
      g.fill();
    };
    const far = g.createLinearGradient(0, horizon - m * 0.08, 0, H);
    far.addColorStop(0, '#1a2440');
    far.addColorStop(1, '#0d1427');
    ridge(horizon - m * 0.04, m * 0.035, far, 11);

    // Lit windows and street lights in the distance, as soft discs.
    const lights = Math.round(W / 46);
    for (let i = 0; i < lights; i++) {
      const x = rand() * W;
      const y = horizon - m * 0.02 + rand() * m * 0.12;
      const r = 2 + Math.pow(rand(), 2) * m * 0.03;
      const warm = rand() < 0.82;
      const a = 0.18 + rand() * 0.35;
      const col = warm ? '255,186,110' : '200,220,255';
      const disc = g.createRadialGradient(x, y, 0, x, y, r);
      disc.addColorStop(0, `rgba(${col},${a * 0.8})`);
      disc.addColorStop(0.82, `rgba(${col},${a})`);
      disc.addColorStop(1, `rgba(${col},0)`);
      g.fillStyle = disc;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }

    // The near slope: the street's snowbank, a little sharper.
    blur(m * 0.004);
    const near = g.createLinearGradient(0, horizon + m * 0.08, 0, H);
    near.addColorStop(0, '#3b4664');
    near.addColorStop(0.35, '#2b3452');
    near.addColorStop(1, '#161d31');
    ridge(horizon + m * 0.1, m * 0.025, near, 23);
    blur(0);

    // The street lamp, just out of the frame of focus: a glow and its light on the snow.
    const { x: lx, y: ly, r: lr } = this.lamp;
    const pool = g.createRadialGradient(lx, horizon + m * 0.2, 0, lx, horizon + m * 0.2, lr);
    pool.addColorStop(0, 'rgba(255,206,140,0.24)');
    pool.addColorStop(1, 'rgba(255,206,140,0)');
    g.fillStyle = pool;
    g.fillRect(0, 0, W, H);
    const halo = g.createRadialGradient(lx, ly, 0, lx, ly, lr);
    halo.addColorStop(0, 'rgba(255,226,176,0.5)');
    halo.addColorStop(0.06, 'rgba(255,214,150,0.32)');
    halo.addColorStop(0.3, 'rgba(255,200,130,0.09)');
    halo.addColorStop(1, 'rgba(255,200,130,0)');
    g.fillStyle = halo;
    g.fillRect(0, 0, W, H);
    const bulb = g.createRadialGradient(lx, ly, 0, lx, ly, m * 0.022);
    bulb.addColorStop(0, 'rgba(255,246,222,0.95)');
    bulb.addColorStop(0.7, 'rgba(255,226,176,0.7)');
    bulb.addColorStop(1, 'rgba(255,226,176,0)');
    g.fillStyle = bulb;
    g.beginPath();
    g.arc(lx, ly, m * 0.022, 0, Math.PI * 2);
    g.fill();
  }

  frame(dt: number, t: number, still: boolean) {
    const g = this.canvas.getContext('2d')!;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(this.backdrop, 0, 0);
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const { W, H } = this;
    const { x: lx, y: ly, r: lr } = this.lamp;
    const step = still ? 0 : Math.min(dt, 0.05);
    for (const f of this.flakes) {
      f.y += f.speed * step;
      f.x += (Math.sin(t * 0.6 + f.phase) * 8 + 6) * step * (0.4 + f.z);
      if (f.y > H + 6) {
        f.y = -6;
        f.x = Math.random() * W;
      }
      if (f.x > W + 6) f.x = -6;
      const d = Math.hypot(f.x - lx, f.y - ly) / lr;
      const lit = Math.max(0, 1 - d);
      const a = 0.25 + f.z * 0.45 + lit * 0.5;
      const size = f.r * (2.6 + lit);
      g.globalAlpha = Math.min(1, a);
      g.drawImage(this.sprite, f.x - size, f.y - size, size * 2, size * 2);
    }
    g.globalAlpha = 1;
  }
}

// --- Glass ---------------------------------------------------------------------

export interface Hung {
  code: string;
  image: HTMLCanvasElement;
}

export function drawGlass(
  canvas: HTMLCanvasElement,
  L: Layout,
  dpr: number,
  hung: (Hung | null)[],
  frost: HTMLCanvasElement | null,
) {
  canvas.width = Math.round(L.W * dpr);
  canvas.height = Math.round(L.H * dpr);
  const g = canvas.getContext('2d')!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, L.W, L.H);

  // Glass: a faint cold sheen and frost creeping in from the corners.
  for (const p of L.panes) {
    const sheen = g.createLinearGradient(p.x, p.y, p.x + p.w, p.y + p.h);
    sheen.addColorStop(0, 'rgba(200,220,255,0.05)');
    sheen.addColorStop(0.45, 'rgba(200,220,255,0)');
    sheen.addColorStop(0.55, 'rgba(200,220,255,0.025)');
    sheen.addColorStop(1, 'rgba(200,220,255,0)');
    g.fillStyle = sheen;
    g.fillRect(p.x, p.y, p.w, p.h);
  }
  if (frost) g.drawImage(frost, 0, 0, L.W, L.H);

  // Taped flakes.
  hung.forEach((h, i) => {
    const s = L.slots[i];
    if (!h || !s) return;
    g.save();
    g.translate(s.x, s.y);
    g.rotate((s.rot * Math.PI) / 180);
    g.shadowColor = 'rgba(0,0,0,0.35)';
    g.shadowBlur = 6;
    g.shadowOffsetY = 2;
    g.drawImage(h.image, -s.size / 2, -s.size / 2, s.size, s.size);
    g.shadowColor = 'transparent';
    tape(g, 0, -s.size * 0.36, s.size * 0.2, i);
    g.restore();
  });

  // The painted sash.
  const f = L.frame;
  const paint = '#efe7d6';
  const shade = '#d2c7b1';
  g.fillStyle = paint;
  g.beginPath();
  g.rect(0, 0, L.W, L.H);
  for (const p of L.panes) {
    g.moveTo(p.x, p.y);
    g.lineTo(p.x, p.y + p.h);
    g.lineTo(p.x + p.w, p.y + p.h);
    g.lineTo(p.x + p.w, p.y);
    g.closePath();
  }
  g.fill('evenodd');
  // Warm room light on the paint, falling off toward the corners.
  const warm = g.createRadialGradient(L.W / 2, L.H * 0.9, 0, L.W / 2, L.H * 0.9, Math.max(L.W, L.H) * 0.9);
  warm.addColorStop(0, 'rgba(255,214,160,0.16)');
  warm.addColorStop(1, 'rgba(70,45,20,0.2)');
  g.save();
  g.beginPath();
  g.rect(0, 0, L.W, L.H);
  for (const p of L.panes) {
    g.moveTo(p.x, p.y);
    g.lineTo(p.x, p.y + p.h);
    g.lineTo(p.x + p.w, p.y + p.h);
    g.lineTo(p.x + p.w, p.y);
    g.closePath();
  }
  g.clip('evenodd');
  g.fillStyle = warm;
  g.fillRect(0, 0, L.W, L.H);
  g.restore();
  // Each pane's putty bevel: dark along the top and left where the bars throw shade.
  for (const p of L.panes) {
    g.fillStyle = 'rgba(40,30,20,0.28)';
    g.fillRect(p.x, p.y, p.w, 2.5);
    g.fillRect(p.x, p.y, 2.5, p.h);
    g.fillStyle = 'rgba(255,250,240,0.45)';
    g.fillRect(p.x, p.y + p.h - 1, p.w, 1);
    g.fillRect(p.x + p.w - 1, p.y, 1, p.h);
    g.strokeStyle = shade;
    g.lineWidth = 1;
    g.strokeRect(p.x - 3.5, p.y - 3.5, p.w + 7, p.h + 7);
  }
  // Outer edge shadow, as the room frames the window.
  const vig = g.createLinearGradient(0, 0, 0, f * 0.6);
  vig.addColorStop(0, 'rgba(20,12,4,0.35)');
  vig.addColorStop(1, 'rgba(20,12,4,0)');
  g.fillStyle = vig;
  g.fillRect(0, 0, L.W, f * 0.6);
}

function tape(g: CanvasRenderingContext2D, x: number, y: number, w: number, seed: number) {
  const rand = seeded(seed * 31 + 5);
  const h = w * 0.42;
  g.save();
  g.translate(x, y);
  g.rotate((rand() - 0.5) * 0.35);
  g.beginPath();
  const teeth = 5;
  g.moveTo(-w / 2, -h / 2);
  g.lineTo(w / 2, -h / 2);
  for (let i = 1; i <= teeth; i++) g.lineTo(w / 2 + (i % 2 ? 2 : -1), -h / 2 + (h * i) / teeth);
  g.lineTo(-w / 2, h / 2);
  for (let i = teeth - 1; i >= 0; i--) g.lineTo(-w / 2 + (i % 2 ? -2 : 1), -h / 2 + (h * i) / teeth);
  g.closePath();
  g.fillStyle = 'rgba(236,226,196,0.62)';
  g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.25)';
  g.lineWidth = 0.8;
  g.stroke();
  g.restore();
}

/** Fern frost grown along the bottom and into the corners of each pane. */
export function frostLayer(L: Layout, dpr: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.round(L.W * dpr);
  c.height = Math.round(L.H * dpr);
  const g = c.getContext('2d')!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const rand = seeded(1712);
  for (const p of L.panes) {
    g.save();
    g.beginPath();
    g.rect(p.x, p.y, p.w, p.h);
    g.clip();
    // Haze in the corners.
    for (const [cx, cy, k] of [
      [p.x, p.y + p.h, 1],
      [p.x + p.w, p.y + p.h, 1],
      [p.x, p.y, 0.5],
      [p.x + p.w, p.y, 0.5],
    ] as const) {
      const r = Math.min(p.w, p.h) * 0.5 * k;
      const hz = g.createRadialGradient(cx, cy, 0, cx, cy, r);
      hz.addColorStop(0, 'rgba(225,235,250,0.22)');
      hz.addColorStop(1, 'rgba(225,235,250,0)');
      g.fillStyle = hz;
      g.fillRect(cx - r, cy - r, r * 2, r * 2);
    }
    const bottom = g.createLinearGradient(0, p.y + p.h, 0, p.y + p.h - p.h * 0.18);
    bottom.addColorStop(0, 'rgba(225,235,250,0.16)');
    bottom.addColorStop(1, 'rgba(225,235,250,0)');
    g.fillStyle = bottom;
    g.fillRect(p.x, p.y + p.h * 0.8, p.w, p.h * 0.2);
    // Fern frost: straight-ish stems feathered with short barbs on both sides at
    // about sixty degrees, the barbs barbed again, growing in from the corners.
    g.lineCap = 'round';
    const scale = Math.min(p.w, p.h);
    const fern = (x: number, y: number, a: number, len: number, depth: number) => {
      if (depth <= 0 || len < 1.5) return;
      const segs = depth === 3 ? 9 : depth === 2 ? 6 : 4;
      const step = len / segs;
      let px = x;
      let py = y;
      g.strokeStyle = `rgba(236,243,255,${0.05 + depth * 0.04})`;
      g.lineWidth = 0.3 + depth * 0.22;
      g.beginPath();
      g.moveTo(px, py);
      const joints: [number, number, number, number][] = [];
      for (let i = 0; i < segs; i++) {
        a += (rand() - 0.5) * 0.08;
        px += Math.cos(a) * step;
        py += Math.sin(a) * step;
        g.lineTo(px, py);
        joints.push([px, py, a, 1 - i / segs]);
      }
      g.stroke();
      for (const [jx, jy, ja, left] of joints) {
        const barb = len * 0.34 * (0.35 + left * 0.65) * (0.8 + rand() * 0.4);
        fern(jx, jy, ja + 1.05, barb, depth - 1);
        fern(jx, jy, ja - 1.05, barb * (0.8 + rand() * 0.3), depth - 1);
      }
    };
    const corners: [number, number, number, number][] = [
      [p.x, p.y + p.h, -Math.PI / 4, 1],
      [p.x + p.w, p.y + p.h, (-3 * Math.PI) / 4, 1],
      [p.x, p.y, Math.PI / 4, 0.55],
      [p.x + p.w, p.y, (3 * Math.PI) / 4, 0.55],
    ];
    for (const [cx, cy, a0, k] of corners) {
      const count = 2 + Math.floor(rand() * 2);
      for (let i = 0; i < count; i++) {
        const spread = (rand() - 0.5) * 1.1;
        const len = scale * k * (0.1 + rand() * 0.12);
        const off = rand() * scale * 0.06;
        fern(cx + Math.cos(a0 + Math.PI / 2) * off * Math.sign(spread || 1), cy, a0 + spread, len, 3);
      }
    }
    const along = Math.round(p.w / 90);
    for (let i = 0; i < along; i++) {
      const x = p.x + (0.15 + rand() * 0.7) * p.w;
      fern(x, p.y + p.h, -Math.PI / 2 + (rand() - 0.5) * 0.9, scale * (0.04 + rand() * 0.06), 3);
    }
    g.restore();
  }
  return c;
}
