// Security paper for the pages: tinted grounds, interlaced guilloche waves,
// a rosette on the data page, and microprinted rules along the edges that
// read as plain lines until you zoom in. Drawn once to canvases and handed to
// CSS as images, so turning a page moves pictures rather than thousands of
// SVG paths.

export type PaperKind = 'data' | 'obs' | 'visa' | 'inside' | 'end';

interface Palette {
  ground: [string, string, string];
  lines: [string, string];
  alpha: number;
}

const VISA_TINTS: Palette[] = [
  { ground: ['#e3ebf3', '#eef0ea', '#e6e9f2'], lines: ['#7b93b8', '#b68fa2'], alpha: 0.3 },
  { ground: ['#f3e8de', '#f1eee4', '#efe3e0'], lines: ['#c08a70', '#8fa7a0'], alpha: 0.3 },
  { ground: ['#e4efe6', '#eef0e6', '#e3ece8'], lines: ['#7aa58f', '#a99bc2'], alpha: 0.3 },
  { ground: ['#ece6f2', '#f0ede8', '#e8e4ef'], lines: ['#9a86ba', '#c49b79'], alpha: 0.3 },
];

const PALETTES: Record<Exclude<PaperKind, 'visa'>, Palette> = {
  data: { ground: ['#dcece6', '#f3e3dc', '#dbe6f1'], lines: ['#5f9a94', '#c98f8d'], alpha: 0.42 },
  obs: { ground: ['#eef0e8', '#f3efe4', '#eceee9'], lines: ['#8fa6a2', '#c2a59c'], alpha: 0.2 },
  inside: { ground: ['#e7edf0', '#f2eee4', '#ece6ee'], lines: ['#8a9cb6', '#c0a0a8'], alpha: 0.22 },
  end: { ground: ['#e7edf0', '#f2eee4', '#ece6ee'], lines: ['#8a9cb6', '#c0a0a8'], alpha: 0.22 },
};

function waves(
  g: CanvasRenderingContext2D,
  W: number,
  H: number,
  color: string,
  alpha: number,
  seed: number,
  lw: number,
  count: number,
): void {
  g.save();
  g.strokeStyle = color;
  g.globalAlpha = alpha;
  g.lineWidth = lw;
  const lambda = W / (2.2 + (seed % 3) * 0.4);
  const amp = H * 0.06;
  for (let k = -4; k < count + 4; k++) {
    const y0 = (k / count) * H;
    const phase = k * 0.42 + seed;
    g.beginPath();
    for (let x = 0; x <= W; x += W / 360) {
      const y =
        y0 +
        amp * Math.sin((x / lambda) * Math.PI * 2 + phase) +
        amp * 0.35 * Math.sin((x / lambda) * Math.PI * 5.1 - phase * 1.7);
      if (x === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
  }
  g.restore();
}

/** A spirograph rosette: layered hypotrochoids, as engine-turned onto banknotes. */
function rosette(
  g: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  R: number,
  color: string,
  alpha: number,
  lw: number,
): void {
  g.save();
  g.strokeStyle = color;
  g.globalAlpha = alpha;
  g.lineWidth = lw;
  for (let layer = 0; layer < 3; layer++) {
    const big = R * (1 - layer * 0.22);
    const small = big * (0.137 + layer * 0.031);
    const d = big * (0.52 - layer * 0.08);
    g.beginPath();
    const turns = 2 * Math.PI * 37;
    for (let t = 0; t <= turns; t += 0.012) {
      const x = cx + (big - small) * Math.cos(t) + d * Math.cos(((big - small) / small) * t);
      const y = cy + (big - small) * Math.sin(t) - d * Math.sin(((big - small) / small) * t);
      if (t === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
  }
  g.restore();
}

/** Microprinted rules: a line of tiny capitals that reads as a hairline at arm's length. */
function microline(g: CanvasRenderingContext2D, x0: number, x1: number, y: number, size: number, color: string): void {
  g.save();
  g.fillStyle = color;
  g.globalAlpha = 0.55;
  g.font = `600 ${size}px "IBM Plex Sans Condensed", Arial Narrow, sans-serif`;
  g.textBaseline = 'middle';
  const word = 'THESANDBOX.PAGE·DISTINGUISHING·MARKS·';
  const wWord = g.measureText(word).width;
  for (let x = x0; x < x1; x += wWord) {
    g.save();
    g.beginPath();
    g.rect(x0, y - size, x1 - x0, size * 2);
    g.clip();
    g.fillText(word, x, y);
    g.restore();
  }
  g.restore();
}

export function drawPaper(kind: PaperKind, W: number, H: number, tint = 0): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  if (!g) return c;
  const pal = kind === 'visa' ? VISA_TINTS[tint % VISA_TINTS.length] : PALETTES[kind];
  const grad = g.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, pal.ground[0]);
  grad.addColorStop(0.55, pal.ground[1]);
  grad.addColorStop(1, pal.ground[2]);
  g.fillStyle = grad;
  g.fillRect(0, 0, W, H);

  const lw = Math.max(0.6, W / 1600);
  const seed = kind === 'visa' ? 3 + tint * 1.9 : kind === 'data' ? 1 : 2;
  const count = kind === 'data' ? 46 : 34;
  waves(g, W, H, pal.lines[0], pal.alpha, seed, lw, count);
  waves(g, W, H, pal.lines[1], pal.alpha * 0.8, seed + 2.3, lw, count);

  if (kind === 'data') {
    rosette(g, W * 0.9, H * 0.4, H * 0.3, pal.lines[0], 0.2, lw);
    rosette(g, W * 0.9, H * 0.4, H * 0.17, pal.lines[1], 0.24, lw);
  }
  if (kind === 'data' || kind === 'visa') {
    const size = Math.max(3, H * 0.011);
    microline(g, W * 0.03, W * 0.97, H * 0.02, size, pal.lines[0]);
    microline(g, W * 0.03, W * 0.97, H * 0.98, size, pal.lines[0]);
  }
  if (kind === 'data') {
    // The machine-readable zone sits on a plain band so it scans cleanly.
    g.fillStyle = 'rgba(248, 246, 240, 0.72)';
    g.fillRect(0, H * 0.75, W, H * 0.25);
  }
  return c;
}

/** Seeded so every visit prints the same fibres. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const GLOW = ['#ff5a7a', '#62d0ff', '#ffe45c', '#7dffb8'];

/**
 * What the page shows under ultraviolet: invisible fibres spun into the paper, and on the data and
 * visa pages an emblem in fluorescent ink. Drawn on black so it can be screened over the darkened page.
 */
export function drawUV(kind: PaperKind, W: number, H: number, tint: number, whorl: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  if (!g) return c;
  g.fillStyle = '#000';
  g.fillRect(0, 0, W, H);
  const r = rng(77 + tint * 13 + kind.length * 101);

  // Fibres: short curved strands in three colours.
  const fibres = kind === 'data' ? 80 : 55;
  g.lineCap = 'round';
  for (let i = 0; i < fibres; i++) {
    const x = r() * W;
    const y = r() * H;
    const len = W * (0.008 + r() * 0.016);
    const a = r() * Math.PI * 2;
    const bend = (r() - 0.5) * len * 0.8;
    g.strokeStyle = GLOW[Math.floor(r() * 3)];
    g.globalAlpha = 0.4 + r() * 0.4;
    g.lineWidth = Math.max(0.8, W / 1300);
    g.shadowColor = g.strokeStyle;
    g.shadowBlur = W / 300;
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(
      x + Math.cos(a) * len * 0.5 - Math.sin(a) * bend,
      y + Math.sin(a) * len * 0.5 + Math.cos(a) * bend,
      x + Math.cos(a) * len,
      y + Math.sin(a) * len,
    );
    g.stroke();
  }
  g.globalAlpha = 1;

  if ((kind === 'data' || kind === 'visa' || kind === 'inside') && whorl) {
    const path = new Path2D(whorl);
    const size = kind === 'data' ? H * 0.62 : H * 0.5;
    const cx = kind === 'data' ? W * 0.62 : kind === 'inside' ? W * 0.2 : W * (0.3 + (tint % 2) * 0.4);
    const cy = kind === 'data' ? H * 0.42 : H * 0.5;
    g.save();
    g.translate(cx - size / 2, cy - size / 2);
    g.scale(size / 100, size / 100);
    g.strokeStyle = kind === 'data' ? GLOW[3] : GLOW[(tint + 1) % 4];
    g.globalAlpha = kind === 'data' ? 0.75 : 0.5;
    g.lineWidth = 1.1;
    g.lineCap = 'round';
    g.shadowColor = g.strokeStyle;
    g.shadowBlur = W / 160;
    g.stroke(path);
    g.restore();
  }
  if (kind === 'data') {
    // The issuing page's name, printed in an ink only UV shows.
    g.save();
    g.fillStyle = GLOW[2];
    g.globalAlpha = 0.6;
    g.shadowColor = GLOW[2];
    g.shadowBlur = W / 200;
    g.font = `600 ${Math.round(H * 0.07)}px "Bodoni Moda", Didot, serif`;
    g.textAlign = 'center';
    g.translate(W * 0.62, H * 0.66);
    g.rotate(-0.06);
    g.fillText('RENDER FREELY', 0, 0);
    g.restore();
  }
  return c;
}

/** Rubber-stamp wear: mostly solid ink, with blotches and pinholes where the rubber didn't take it. */
export function grainMask(): string {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  if (!g) return '';
  g.fillStyle = '#000';
  g.fillRect(0, 0, size, size);
  g.globalCompositeOperation = 'destination-out';
  const r = rng(4242);
  for (let i = 0; i < 70; i++) {
    g.globalAlpha = 0.08 + r() * 0.22;
    g.beginPath();
    g.ellipse(r() * size, r() * size, 6 + r() * 30, 3 + r() * 14, r() * Math.PI, 0, Math.PI * 2);
    g.fill();
  }
  for (let i = 0; i < 1600; i++) {
    g.globalAlpha = 0.35 + r() * 0.65;
    const s = 0.6 + r() * 1.6;
    g.fillRect(r() * size, r() * size, s, s);
  }
  return c.toDataURL('image/png');
}

/** Paint every page's ground and its UV layer, sized for the booklet as it is now. */
export function paintPapers(root: HTMLElement, pageW: number): void {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  const W = Math.round(pageW * dpr);
  const H = Math.round(W / 1.4205);
  const whorl = root.dataset.whorl ?? '';
  const cache = new Map<string, string>();
  const paint = (
    selector: string,
    attr: 'paper' | 'uvLayer',
    draw: (kind: PaperKind, tint: number) => HTMLCanvasElement,
  ) => {
    for (const el of root.querySelectorAll<HTMLElement>(selector)) {
      const kind = el.dataset[attr] as PaperKind;
      const tint = Number(el.dataset.tint ?? 0);
      const key = `${attr}:${kind}:${tint}`;
      let url = cache.get(key);
      if (!url) {
        url = draw(kind, tint).toDataURL('image/jpeg', 0.88);
        cache.set(key, url);
      }
      el.style.backgroundImage = `url(${url})`;
    }
  };
  paint('[data-paper]', 'paper', (kind, tint) => drawPaper(kind, W, H, tint));
  paint('[data-uv-layer]', 'uvLayer', (kind, tint) => drawUV(kind, W, H, tint, whorl));
}
