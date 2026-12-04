// Tesserae without WebGL2: flat stones on a 2D canvas, lit by a soft pool of lamplight.

import { linearTo8 } from './_colour';
import type { DrawState, Look, Mosaic, Renderer } from './_view';

const GOLD = ['#e6c068', '#b98a35', '#f3d98e'];

export class FlatRenderer implements Renderer {
  readonly kind = 'flat';
  private ctx: CanvasRenderingContext2D;
  private mosaic: Mosaic | null = null;
  private fills: string[] = [];
  private material: Float32Array = new Float32Array(0);
  private w = 1;
  private h = 1;
  private dpr = 1;
  private sinopia: HTMLCanvasElement | null = null;
  private lastBorn = 0;
  private version = 0;
  // Once every stone is down, the stones are drawn once and only the lamp moves over them.
  private cache: HTMLCanvasElement | null = null;
  private cacheKey = '';

  constructor(private canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('no 2d context');
    this.ctx = ctx;
  }

  resize(cssW: number, cssH: number, dpr: number): void {
    this.w = cssW;
    this.h = cssH;
    this.dpr = dpr;
    this.canvas.width = Math.round(cssW * dpr);
    this.canvas.height = Math.round(cssH * dpr);
  }

  setMosaic(m: Mosaic, look: Look): void {
    this.mosaic = m;
    const { laid } = m;
    const c = document.createElement('canvas');
    c.width = laid.pw;
    c.height = laid.ph;
    const g = c.getContext('2d')!;
    const img = g.createImageData(laid.pw, laid.ph);
    for (let i = 0; i < laid.sinopia.length; i++) {
      img.data[i * 4] = 150;
      img.data[i * 4 + 1] = 62;
      img.data[i * 4 + 2] = 40;
      img.data[i * 4 + 3] = laid.sinopia[i];
    }
    g.putImageData(img, 0, 0);
    this.sinopia = c;
    this.lastBorn = 0;
    for (let t = 0; t < m.born.length; t++) this.lastBorn = Math.max(this.lastBorn, m.born[t]);
    this.setLook(look);
  }

  setLook(look: Look): void {
    const n = look.material.length;
    this.version++;
    this.material = look.material;
    this.fills = new Array(n);
    for (let t = 0; t < n; t++) {
      const r = linearTo8(look.colour[t * 3]);
      const g = linearTo8(look.colour[t * 3 + 1]);
      const b = linearTo8(look.colour[t * 3 + 2]);
      this.fills[t] = look.material[t] > 1.5 ? GOLD[t % 3] : `rgb(${r},${g},${b})`;
    }
  }

  private paint(g: CanvasRenderingContext2D, s: DrawState): void {
    this.paintStones(g, s);
    this.paintLamp(g, s);
  }

  private paintStones(g: CanvasRenderingContext2D, s: DrawState): void {
    const m = this.mosaic;
    if (!m) return;
    const { laid, born } = m;
    g.save();
    g.translate(s.tx, s.ty);
    g.scale(s.scale, s.scale);
    const pad = 4;
    g.fillStyle = 'rgba(0,0,0,0.45)';
    g.fillRect(-pad + 6, -pad + 8, laid.width + pad * 2, laid.height + pad * 2);
    g.fillStyle = '#5a534a';
    g.fillRect(-pad, -pad, laid.width + pad * 2, laid.height + pad * 2);
    if (this.sinopia && s.sinopia > 0) {
      g.globalAlpha = s.sinopia * 0.8;
      g.drawImage(this.sinopia, laid.ox, laid.oy);
      g.globalAlpha = 1;
    }
    const poly = laid.poly;
    g.lineWidth = 0.6;
    g.strokeStyle = 'rgba(30, 24, 18, 0.35)';
    for (let t = 0; t < laid.count; t++) {
      if (born[t] > s.time) continue;
      const k = laid.sides[t];
      g.beginPath();
      g.moveTo(poly[t * 12], poly[t * 12 + 1]);
      for (let i = 1; i < k; i++) g.lineTo(poly[t * 12 + i * 2], poly[t * 12 + i * 2 + 1]);
      g.closePath();
      g.fillStyle = this.fills[t];
      g.fill();
      if (this.material[t] < 0.5) g.stroke();
    }
    g.restore();
  }

  private paintLamp(g: CanvasRenderingContext2D, s: DrawState): void {
    const m = this.mosaic;
    if (!m) return;
    const { laid } = m;
    const pad = 4;
    g.save();
    g.translate(s.tx, s.ty);
    g.scale(s.scale, s.scale);
    // The lamp: a warm pool where it is, falling away into the room.
    const [lx, ly, lz] = s.lamp;
    const pool = g.createRadialGradient(lx, ly, 0, lx, ly, lz * 2.6);
    pool.addColorStop(0, 'rgba(255, 226, 180, 0.16)');
    pool.addColorStop(0.5, 'rgba(255, 210, 160, 0.04)');
    pool.addColorStop(1, 'rgba(0, 0, 0, 0.22)');
    g.fillStyle = pool;
    g.fillRect(-pad, -pad, laid.width + pad * 2, laid.height + pad * 2);
    g.restore();
  }

  draw(s: DrawState): void {
    const g = this.ctx;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.clearRect(0, 0, this.w, this.h);
    if (!this.mosaic || s.time < this.lastBorn + 0.6 || s.sinopia > 0) {
      this.paint(g, s);
      return;
    }
    const key = [s.scale, s.tx, s.ty, this.w, this.h, this.dpr, this.version].join(' ');
    if (!this.cache || key !== this.cacheKey) {
      this.cache ??= document.createElement('canvas');
      this.cache.width = this.canvas.width;
      this.cache.height = this.canvas.height;
      const cg = this.cache.getContext('2d')!;
      cg.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      cg.clearRect(0, 0, this.w, this.h);
      this.paintStones(cg, s);
      this.cacheKey = key;
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(this.cache, 0, 0);
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.paintLamp(g, s);
  }

  snapshot(s: DrawState, width: number): Promise<Blob | null> {
    const m = this.mosaic;
    if (!m) return Promise.resolve(null);
    const scale = width / m.laid.width;
    const c = document.createElement('canvas');
    c.width = Math.round(m.laid.width * scale);
    c.height = Math.round(m.laid.height * scale);
    const g = c.getContext('2d')!;
    this.paint(g, { ...s, scale, tx: 0, ty: 0, time: 1e9, sinopia: 0 });
    return new Promise((resolve) => c.toBlob(resolve, 'image/png'));
  }
}
