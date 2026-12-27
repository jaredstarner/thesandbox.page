// The portrait: the system's own neutral-face emoji, drawn by whatever emoji
// font the platform ships, then re-cut as a line engraving the way security
// printers cut portraits: parallel lines that swell where the picture is
// dark and ride up and down with its relief.

function sourceTones(sw: number, sh: number): Float32Array {
  const c = document.createElement('canvas');
  c.width = sw;
  c.height = sh;
  const g = c.getContext('2d', { willReadFrequently: true });
  const out = new Float32Array(sw * sh).fill(0.9);
  if (!g) return out;
  const bg = g.createLinearGradient(0, 0, 0, sh);
  bg.addColorStop(0, '#f4f4f2');
  bg.addColorStop(1, '#dcdcd8');
  g.fillStyle = bg;
  g.fillRect(0, 0, sw, sh);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const size = Math.round(sh * 0.62);
  g.font = `${size}px sans-serif`;
  // No smiling for passport photographs.
  g.fillText('\u{1F610}', sw / 2, sh * 0.5);
  const px = g.getImageData(0, 0, sw, sh).data;
  for (let i = 0; i < sw * sh; i++) {
    const r = px[i * 4] / 255;
    const gr = px[i * 4 + 1] / 255;
    const b = px[i * 4 + 2] / 255;
    // Weight blue heavily so the yellow face prints as a mid tone against a pale ground.
    const t = 0.22 * r + 0.3 * gr + 0.48 * b;
    out[i] = Math.pow(t, 1.15);
  }
  return out;
}

export function engrave(
  canvas: HTMLCanvasElement,
  opts: { lines: number; ink: string; ground: string; cutoff?: number },
): void {
  const w = canvas.offsetWidth;
  const h = canvas.offsetHeight;
  if (!w || !h) return;
  const dpr = Math.min(devicePixelRatio || 1, 2.5);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const g = canvas.getContext('2d');
  if (!g) return;
  const W = canvas.width;
  const H = canvas.height;
  g.fillStyle = opts.ground;
  g.fillRect(0, 0, W, H);

  const sw = 150;
  const sh = Math.round((sw * h) / w);
  const tone = sourceTones(sw, sh);
  const sample = (x: number, y: number) => {
    const sx = Math.min(sw - 1.001, Math.max(0, (x / W) * sw));
    const sy = Math.min(sh - 1.001, Math.max(0, (y / H) * sh));
    const x0 = Math.floor(sx);
    const y0 = Math.floor(sy);
    const fx = sx - x0;
    const fy = sy - y0;
    const i = y0 * sw + x0;
    const a = tone[i] * (1 - fx) + tone[i + 1] * fx;
    const b = tone[i + sw] * (1 - fx) + tone[i + sw + 1] * fx;
    return a * (1 - fy) + b * fy;
  };

  const s = H / opts.lines;
  const step = Math.max(1, W / 220);
  g.fillStyle = opts.ink;
  for (let j = -1; j <= opts.lines; j++) {
    const y0 = (j + 0.5) * s;
    const top: number[] = [];
    const bottom: number[] = [];
    for (let x = 0; x <= W + step; x += step) {
      const t = sample(x, y0);
      const dark = 1 - t;
      const yc = y0 + Math.sin(x * 0.018 + j * 0.45) * s * 0.07 + (t - 0.55) * s * 0.9;
      // A ghost image drops the pale ground and keeps only the face.
      const half = t > (opts.cutoff ?? 2) ? 0 : (0.05 + dark * 0.95) * s * 0.47;
      top.push(x, yc - half);
      bottom.push(x, yc + half);
    }
    g.beginPath();
    g.moveTo(top[0], top[1]);
    for (let k = 2; k < top.length; k += 2) g.lineTo(top[k], top[k + 1]);
    for (let k = bottom.length - 2; k >= 0; k -= 2) g.lineTo(bottom[k], bottom[k + 1]);
    g.closePath();
    g.fill();
  }
}
