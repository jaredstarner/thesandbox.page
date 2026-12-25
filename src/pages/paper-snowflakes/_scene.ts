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
    for (let c = 0; c < cols; c++) panes.push({ x: inner.x + c * (pw + bar), y: inner.y + r * (ph + bar), w: pw, h: ph });

  // Outer panes first, so taped flakes gather round the paper in hand.
  const order = portrait ? [0, 1, 4, 5, 2, 3] : [0, 2, 3, 5, 1, 4];
  const rand = seeded(77);
  const slots: Slot[] = order.map((i, n) => {
    const p = panes[i];
    const size = Math.min(p.w, p.h) * (portrait ? 0.7 : 0.6);
    const lean = (rand() - 0.5) * 0.18;
    // Keep the top-left flake clear of the title.
    const dy = i === 0 ? p.h * 0.12 : (rand() - 0.5) * p.h * 0.1;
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
    const horizon = H * 0.66;

    // Low snow cloud, lit from below by the town.
    const sky = g.createLinearGradient(0, 0, 0, horizon);
    sky.addColorStop(0, '#060b18');
    sky.addColorStop(0.55, '#0e1830');
    sky.addColorStop(1, '#2a2c45');
    g.fillStyle = sky;
    g.fillRect(0, 0, W, horizon + 2);

    this.lamp = { x: W * (W > H ? 0.74 : 0.8), y: horizon - Math.min(W, H) * 0.3, r: Math.min(W, H) * 0.42 };

    // Houses across the street: gables and snow on the roofs, a few lit windows.
    const unit = Math.max(70, Math.min(W, H) * 0.16);
    let x = -unit * rand();
    g.save();
    if ('filter' in g) g.filter = 'blur(1.2px)';
    while (x < W + unit) {
      const w = unit * (0.9 + rand() * 0.9);
      const wallH = unit * (0.6 + rand() * 0.5);
      const roofH = w * (0.28 + rand() * 0.2);
      const base = horizon + unit * 0.06;
      const top = base - wallH;
      g.fillStyle = rand() < 0.5 ? '#0b1222' : '#0d1528';
      g.fillRect(x, top, w, wallH + 4);
      // Roof and its snow.
      g.beginPath();
      g.moveTo(x - 4, top);
      g.lineTo(x + w / 2, top - roofH);
      g.lineTo(x + w + 4, top);
      g.closePath();
      g.fillStyle = '#0a1020';
      g.fill();
      g.beginPath();
      g.moveTo(x - 4, top);
      g.lineTo(x + w / 2, top - roofH);
      g.lineTo(x + w + 4, top);
      g.lineTo(x + w + 4, top + 5);
      g.lineTo(x + w / 2, top - roofH + 9);
      g.lineTo(x - 4, top + 5);
      g.closePath();
      g.fillStyle = '#7d8aa6';
      g.fill();
      if (rand() < 0.5) {
        const cx = x + w * (0.2 + rand() * 0.15);
        g.fillStyle = '#0a1020';
        g.fillRect(cx, top - roofH * 0.75, w * 0.08, roofH * 0.6);
        g.fillStyle = '#7d8aa6';
        g.fillRect(cx - 1, top - roofH * 0.75 - 3, w * 0.08 + 2, 4);
      }
      // Windows.
      const cols = w > unit * 1.3 ? 3 : 2;
      for (let r = 0; r < 2; r++) {
        for (let c = 0; c < cols; c++) {
          if (rand() < 0.45) continue;
          const ww = w * 0.13;
          const wh = wallH * 0.2;
          const wx = x + (w / (cols + 1)) * (c + 1) - ww / 2;
          const wy = top + wallH * (0.18 + r * 0.42);
          const warm = rand();
          const glow = g.createRadialGradient(wx + ww / 2, wy + wh / 2, 0, wx + ww / 2, wy + wh / 2, ww * 2.4);
          glow.addColorStop(0, `rgba(255,190,110,${0.18 + warm * 0.1})`);
          glow.addColorStop(1, 'rgba(255,190,110,0)');
          g.fillStyle = glow;
          g.fillRect(wx - ww * 2, wy - ww * 2, ww * 5, wh + ww * 4);
          g.fillStyle = warm < 0.7 ? '#f6b866' : '#e9d9a8';
          g.globalAlpha = 0.55 + warm * 0.35;
          g.fillRect(wx, wy, ww, wh);
          g.globalAlpha = 1;
          g.fillStyle = '#0b1222';
          g.fillRect(wx + ww / 2 - 0.8, wy, 1.6, wh);
          g.fillRect(wx, wy + wh / 2 - 0.8, ww, 1.6);
        }
      }
      x += w + unit * (0.08 + rand() * 0.35);
    }
    g.restore();

    // The street under snow.
    const ground = g.createLinearGradient(0, horizon, 0, H);
    ground.addColorStop(0, '#3a4562');
    ground.addColorStop(1, '#1b2338');
    g.fillStyle = ground;
    g.fillRect(0, horizon + unit * 0.06, W, H);

    // Lamp post and its pool of light.
    const { x: lx, y: ly, r: lr } = this.lamp;
    g.fillStyle = '#05080f';
    g.fillRect(lx - 2.5, ly, 5, horizon + unit * 0.3 - ly);
    g.fillRect(lx - 9, ly - 4, 18, 6);
    const pool = g.createRadialGradient(lx, horizon + unit * 0.25, 0, lx, horizon + unit * 0.25, lr * 0.9);
    pool.addColorStop(0, 'rgba(255,214,150,0.32)');
    pool.addColorStop(1, 'rgba(255,214,150,0)');
    g.fillStyle = pool;
    g.fillRect(0, horizon, W, H - horizon);
    const halo = g.createRadialGradient(lx, ly - 6, 0, lx, ly - 6, lr);
    halo.addColorStop(0, 'rgba(255,224,170,0.55)');
    halo.addColorStop(0.08, 'rgba(255,214,150,0.3)');
    halo.addColorStop(0.4, 'rgba(255,200,130,0.08)');
    halo.addColorStop(1, 'rgba(255,200,130,0)');
    g.fillStyle = halo;
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#fff3d6';
    g.beginPath();
    g.arc(lx, ly - 6, 3.2, 0, Math.PI * 2);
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
  const paint = '#e7dfcf';
  const shade = '#c9bfab';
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
  warm.addColorStop(0, 'rgba(255,220,170,0.12)');
  warm.addColorStop(1, 'rgba(40,25,10,0.28)');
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
    // Ferns: branching strokes that grow from the putty line inward.
    g.lineCap = 'round';
    const scale = Math.min(p.w, p.h);
    const fern = (x: number, y: number, a: number, len: number, depth: number) => {
      if (depth <= 0 || len < 2) return;
      let px = x;
      let py = y;
      const segs = 5;
      for (let i = 0; i < segs; i++) {
        a += (rand() - 0.5) * 0.25;
        const nx = px + Math.cos(a) * (len / segs);
        const ny = py + Math.sin(a) * (len / segs);
        g.strokeStyle = `rgba(232,240,252,${0.06 + depth * 0.035})`;
        g.lineWidth = 0.35 + depth * 0.3;
        g.beginPath();
        g.moveTo(px, py);
        g.lineTo(nx, ny);
        g.stroke();
        if (rand() < 0.85) {
          const side = i % 2 ? 1 : -1;
          fern(nx, ny, a + side * (0.7 + rand() * 0.4), len * (0.32 + rand() * 0.18), depth - 1);
        }
        px = nx;
        py = ny;
      }
    };
    const n = Math.round(p.w / 26);
    for (let i = 0; i < n; i++) {
      const x = p.x + rand() * p.w;
      const corner = Math.min(x - p.x, p.x + p.w - x) / (p.w / 2);
      const len = scale * (0.05 + (1 - corner) * 0.16) * (0.6 + rand() * 0.6);
      fern(x, p.y + p.h, -Math.PI / 2 + (rand() - 0.5) * 1.2, len, 3);
    }
    for (const side of [0, 1]) {
      const m = Math.round(p.h / 60);
      for (let i = 0; i < m; i++) {
        const y = p.y + p.h - rand() * p.h * 0.55;
        const x = side ? p.x + p.w : p.x;
        const a = side ? Math.PI + (rand() - 0.5) * 1 : (rand() - 0.5) * 1;
        fern(x, y, a, scale * (0.04 + rand() * 0.08), 3);
      }
    }
    g.restore();
  }
  return c;
}
