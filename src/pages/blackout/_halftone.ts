// Newspaper photographs: a picture screened into dots of one ink on a grid
// turned 45 degrees, each dot as wide as the picture is dark there.

import type { Picture } from './_edition';

const INK = 'rgba(29,28,33,0.94)';

export function halftone(box: HTMLElement, picture: Picture) {
  const canvas = document.createElement('canvas');
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', picture.caption || 'Photograph');
  box.append(canvas);
  let img: HTMLImageElement | null = null;
  let tainted = false;

  const draw = () => {
    if (!img) return;
    const w = box.clientWidth;
    const h = box.clientHeight;
    if (w < 2 || h < 2) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    // Crop to fill the box, as a picture editor would.
    const ar = w / h;
    const iar = img.naturalWidth / img.naturalHeight;
    let sw = img.naturalWidth;
    let sh = img.naturalHeight;
    if (iar > ar) sw = sh * ar;
    else sh = sw / ar;
    const sx = (img.naturalWidth - sw) / 2;
    const sy = (img.naturalHeight - sh) * 0.4;

    if (tainted) {
      ctx.filter = 'grayscale(1) contrast(1.15)';
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
      return;
    }

    const cw = Math.ceil(w);
    const ch = Math.ceil(h);
    const off = document.createElement('canvas');
    off.width = cw;
    off.height = ch;
    const octx = off.getContext('2d', { willReadFrequently: true });
    if (!octx) return;
    octx.drawImage(img, sx, sy, sw, sh, 0, 0, cw, ch);
    let data: Uint8ClampedArray;
    try {
      data = octx.getImageData(0, 0, cw, ch).data;
    } catch {
      tainted = true;
      draw();
      return;
    }
    const lum = new Float32Array(cw * ch);
    const hist = new Uint32Array(256);
    for (let k = 0; k < lum.length; k++) {
      const v = 0.2126 * data[k * 4] + 0.7152 * data[k * 4 + 1] + 0.0722 * data[k * 4 + 2];
      lum[k] = v;
      hist[Math.min(255, v | 0)]++;
    }
    // Stretch the levels between the 2nd and 98th percentiles.
    const pick = (q: number) => {
      let acc = 0;
      for (let v = 0; v < 256; v++) {
        acc += hist[v];
        if (acc >= lum.length * q) return v;
      }
      return 255;
    };
    const lo = pick(0.02);
    const hi = Math.max(lo + 20, pick(0.98));

    const cell = w < 420 ? 3.6 : 4.4;
    const c = Math.SQRT1_2;
    const reach = Math.hypot(w, h) / 2 / cell + 2;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = INK;
    ctx.beginPath();
    for (let i = -reach; i <= reach; i++) {
      for (let j = -reach; j <= reach; j++) {
        const x = w / 2 + (i - j) * c * cell;
        const y = h / 2 + (i + j) * c * cell;
        if (x < -cell || y < -cell || x > w + cell || y > h + cell) continue;
        const px = Math.min(cw - 1, Math.max(0, x | 0));
        const py = Math.min(ch - 1, Math.max(0, y | 0));
        const l = Math.min(1, Math.max(0, (lum[py * cw + px] - lo) / (hi - lo)));
        // Darkness to dot size, holding back the midtones for dot gain.
        const d = Math.pow(1 - l, 1.15);
        const r = cell * 0.5 * Math.sqrt(d) * 1.22;
        if (r < 0.22) continue;
        ctx.moveTo(x + r, y);
        ctx.arc(x, y, r, 0, Math.PI * 2);
      }
    }
    ctx.fill();
  };

  const load = (cors: boolean) => {
    const im = new Image();
    if (cors) im.crossOrigin = 'anonymous';
    im.decoding = 'async';
    im.onload = () => {
      img = im;
      tainted = !cors;
      box.dataset.loaded = '';
      draw();
    };
    im.onerror = () => {
      if (cors) load(false);
      else box.dataset.failed = '';
    };
    im.src = picture.src;
  };
  load(true);

  let timer = 0;
  new ResizeObserver(() => {
    clearTimeout(timer);
    timer = window.setTimeout(draw, 150);
  }).observe(box);

  return canvas;
}
