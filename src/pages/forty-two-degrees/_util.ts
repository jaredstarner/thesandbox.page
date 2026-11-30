// Small shared pieces: seeded randomness, noise, canvas sizing, fonts, drop sizes.

import { rainProfile, type Profile } from './_optics';

export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Smooth value noise on a lattice, tiled every `period` cells. */
export function valueNoise(seed: number, period: number): (x: number, y: number) => number {
  const r = rng(seed);
  const grid = new Float32Array(period * period);
  for (let i = 0; i < grid.length; i++) grid[i] = r();
  const at = (i: number, j: number) =>
    grid[(((j % period) + period) % period) * period + (((i % period) + period) % period)];
  return (x, y) => {
    const i = Math.floor(x);
    const j = Math.floor(y);
    const fx = x - i;
    const fy = y - j;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const a = at(i, j) + (at(i + 1, j) - at(i, j)) * sx;
    const b = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * sx;
    return a + (b - a) * sy;
  };
}

export function fbm(noise: (x: number, y: number) => number, x: number, y: number, octaves: number): number {
  let sum = 0;
  let amp = 0.5;
  let f = 1;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * noise(x * f, y * f);
    norm += amp;
    amp *= 0.5;
    f *= 2.03;
  }
  return sum / norm;
}

export const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

/** A font-family list from one of the page's font variables, for canvas text. */
export function fontFamily(el: Element, variable: string, fallback: string): string {
  const v = getComputedStyle(el).getPropertyValue(variable).trim();
  return v ? `${v}, ${fallback}` : fallback;
}

/** Drop diameters on the sliders run on a log scale from 0.02 to 3 mm. */
const D_MIN = 0.02;
const D_MAX = 3;
export const sliderToDiameter = (v: number) => D_MIN * Math.pow(D_MAX / D_MIN, v / 1000);
export const diameterToSlider = (d: number) => (1000 * Math.log(d / D_MIN)) / Math.log(D_MAX / D_MIN);

export function formatDiameter(d: number): string {
  return `${d.toFixed(d < 0.1 ? 2 : 1)} mm`;
}

/** Rain profiles, cached by rounded diameter. */
const profiles = new Map<string, Profile>();
export function profileFor(d: number, orders?: [boolean, boolean, boolean], sunDisc = true): Profile {
  const key = `${d.toPrecision(2)}|${orders ? orders.join('') : 'all'}|${sunDisc}`;
  let p = profiles.get(key);
  if (!p) {
    p = rainProfile({ diameterMm: Number(d.toPrecision(2)), orders, sunDisc });
    if (profiles.size > 40) profiles.clear();
    profiles.set(key, p);
  }
  return p;
}

/**
 * Keep a canvas's backing store matched to its CSS size and device pixels.
 * `height` gives the CSS height for a CSS width. Calls `draw` after each resize.
 */
export function fitCanvas(
  canvas: HTMLCanvasElement,
  height: (w: number) => number,
  draw: () => void,
): { w: number; h: number; dpr: number } {
  const size = { w: 0, h: 0, dpr: 1 };
  const apply = () => {
    const w = canvas.parentElement ? canvas.parentElement.clientWidth : canvas.clientWidth;
    if (!w) return;
    const h = Math.round(height(w));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.style.height = `${h}px`;
    const bw = Math.round(w * dpr);
    const bh = Math.round(h * dpr);
    if (canvas.width !== bw || canvas.height !== bh) {
      canvas.width = bw;
      canvas.height = bh;
    }
    size.w = w;
    size.h = h;
    size.dpr = dpr;
    draw();
  };
  new ResizeObserver(apply).observe(canvas.parentElement ?? canvas);
  apply();
  return size;
}

/** Run `fn` at most once per animation frame. */
export function throttleFrame(fn: () => void): () => void {
  let queued = false;
  return () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      fn();
    });
  };
}
