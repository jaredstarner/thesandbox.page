// The renderer. Sand and everything that sits still are painted into cached layers whenever the view
// changes; the sea, the surf, and everyone moving are painted every frame on top.

import type { Item, Person, World } from './_world';
import { KV, PALETTE, PROM_Y, SAND_Y, SUN_DX, SUN_DY, WORLD_H, WORLD_W, along } from './_world';
import { drawPerson, personBounds, personShadow } from './_figures';
import * as T from './_things';
import { noise1, noise2, clamp } from './_rng';
import { alpha, mix } from './_paint';

type Ctx = CanvasRenderingContext2D;

export interface Camera {
  x: number;
  y: number;
  s: number;
}

const SAND_DRY = '#ecd5a6';
const SAND_BACK = '#f1dcb2';
const SAND_WET = '#c7a777';
const SHADOW_TINT = '#26325e';
const SHADOW_ALPHA = 0.3;
export const WAVE_PERIOD = 5.6;
const DEPTH_PAD = 24;
const WAVE_MAX = 28;

export interface Mark {
  x: number;
  y: number;
  r: number;
  born: number;
  seed: number;
  /** Follow an item as it moves. */
  follow?: number;
}

export interface Ripple {
  x: number;
  y: number;
  born: number;
}

interface Cache {
  canvas: HTMLCanvasElement;
  ctx: Ctx;
}

function makeCache(): Cache {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2d context unavailable');
  return { canvas, ctx };
}

export class Scene {
  readonly world: World;
  readonly canvas: HTMLCanvasElement;
  private ctx: Ctx;
  cam: Camera = { x: 100, y: 50, s: 20 };
  private w = 0;
  private h = 0;
  private dpr = 1;
  private ground = makeCache();
  private objects = makeCache();
  private shadow = makeCache();
  private dynShadow = makeCache();
  private cacheView: { s: number; x0: number; y0: number; pw: number; ph: number } | null = null;
  private dirty = true;
  private grain: CanvasPattern | null = null;
  private depth: HTMLCanvasElement;
  private statics: Item[] = [];
  private movers: Item[] = [];
  marks: Mark[] = [];
  ripples: Ripple[] = [];
  hint: { x: number; y: number; r: number; born: number } | null = null;
  messageFont = 'cursive';
  private shoreSeed: number;
  private waterMid = '#3aa9b4';
  private lastZoomAt = 0;
  private hiddenIds = new Set<number>();

  constructor(canvas: HTMLCanvasElement, world: World) {
    this.world = world;
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2d context unavailable');
    this.ctx = ctx;
    this.shoreSeed = world.shoreSeed;
    this.depth = this.buildDepth();
    this.grain = this.buildGrain();
    this.sortItems();
  }

  /** Split items into the cached still life and the movers drawn every frame. */
  sortItems(): void {
    this.statics = [];
    this.movers = [];
    for (const it of this.world.items) {
      if (this.hiddenIds.has(it.id)) continue;
      if ('dynamic' in it && it.dynamic) this.movers.push(it);
      else if (it.kind === 'kite') this.movers.push(it);
      else this.statics.push(it);
    }
    this.statics.sort((a, b) => sortKey(a) - sortKey(b));
    this.dirty = true;
  }

  invalidate(): void {
    this.dirty = true;
  }

  hide(id: number): void {
    this.hiddenIds.add(id);
  }

  resize(w: number, h: number, dpr: number): void {
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.dirty = true;
  }

  get size(): { w: number; h: number } {
    return { w: this.w, h: this.h };
  }

  /** Screen point (CSS px) to world metres. */
  toWorld(px: number, py: number): { x: number; y: number } {
    return { x: this.cam.x + (px - this.w / 2) / this.cam.s, y: this.cam.y + (py - this.h / 2) / this.cam.s };
  }

  toScreen(x: number, y: number): { x: number; y: number } {
    return { x: (x - this.cam.x) * this.cam.s + this.w / 2, y: (y - this.cam.y) * this.cam.s + this.h / 2 };
  }

  noteZoom(now: number): void {
    this.lastZoomAt = now;
  }

  // ----- One-off textures ------------------------------------------------------------------------

  private buildGrain(): CanvasPattern | null {
    const c = document.createElement('canvas');
    c.width = c.height = 192;
    const g = c.getContext('2d');
    if (!g) return null;
    const img = g.createImageData(192, 192);
    let s = 1234567;
    for (let i = 0; i < img.data.length; i += 4) {
      s = (s * 1103515245 + 12345) >>> 0;
      const v = (s >>> 16) & 255;
      const dark = v < 128;
      img.data[i] = dark ? 120 : 255;
      img.data[i + 1] = dark ? 95 : 250;
      img.data[i + 2] = dark ? 60 : 235;
      img.data[i + 3] = Math.abs(v - 128) < 98 ? 0 : 40 + (Math.abs(v - 128) - 98) * 3;
    }
    g.putImageData(img, 0, 0);
    return g.createPattern(c, 'repeat');
  }

  /** The sea's colour by depth, painted once at 3 px a metre and stretched over the view. */
  private buildDepth(): HTMLCanvasElement {
    const res = 3;
    const c = document.createElement('canvas');
    c.width = (WORLD_W + DEPTH_PAD * 2) * res;
    c.height = WORLD_H * res;
    const g = c.getContext('2d');
    if (!g) return c;
    const img = g.createImageData(c.width, c.height);
    const w = this.world;
    const stops: [number, number[]][] = [
      [-3, [160, 214, 200, 0.5]],
      [0, [126, 208, 198, 0.66]],
      [2.5, [86, 194, 192, 0.9]],
      [8, [52, 172, 182, 1]],
      [12, [74, 190, 188, 1]],
      [16, [56, 160, 176, 1]],
      [26, [34, 124, 154, 1]],
      [44, [24, 90, 130, 1]],
    ];
    const at = (d: number): number[] => {
      if (d <= stops[0][0]) return stops[0][1];
      for (let i = 0; i < stops.length - 1; i++) {
        const [d0, c0] = stops[i];
        const [d1, c1] = stops[i + 1];
        if (d <= d1) {
          const t = (d - d0) / (d1 - d0);
          return c0.map((v, j) => v + (c1[j] - v) * t);
        }
      }
      return stops[stops.length - 1][1];
    };
    for (let py = 0; py < c.height; py++) {
      const y = py / res;
      for (let px = 0; px < c.width; px++) {
        const x = px / res - DEPTH_PAD;
        const s = w.shore(x);
        let d = y - s;
        if (d < -3.5) continue;
        // Patches of weed and sand under the water, and a channel cut through the bar by each groyne.
        const n = noise2(x / 7, y / 5, 911) * 0.6 + noise2(x / 2.3, y / 1.9, 412) * 0.4;
        d += n * 0.7;
        let col = at(d);
        for (const gr of w.groynes) {
          const k = Math.abs(x - gr.x - 3) / 4;
          if (k < 1 && d > 9 && d < 20) {
            col = col.map((v, j) => (j < 3 ? v * (0.95 + 0.05 * k) : v));
          }
        }
        if (d > 18) {
          // Weed beds as faint shadows on the bottom.
          const field = 0.65 * noise2(x / 16, y / 10, 271) + 0.35 * noise2(x / 5.5, y / 4.2, 272);
          const weed = Math.min(1, Math.max(0, -0.12 - field) * 2.2) * 0.13 * Math.min(1, (d - 18) / 8);
          col = col.map((v, j) => (j < 3 ? v * (1 - weed) : v));
        }
        const i = (py * c.width + px) * 4;
        img.data[i] = col[0];
        img.data[i + 1] = col[1];
        img.data[i + 2] = col[2];
        img.data[i + 3] = Math.round(col[3] * 255);
      }
    }
    g.putImageData(img, 0, 0);
    return c;
  }

  // ----- Surf ---------------------------------------------------------------------------------

  private arrival(x: number): number {
    // Waves meet the beach at a slight angle, and the shoreline's wobble bends them.
    return 1.4 * noise1(x / 38, this.shoreSeed) + x * 0.012;
  }

  /** How far up the beach the last wave has run at x. */
  swash(x: number, t: number): number {
    const s = ((((t + this.arrival(x)) / WAVE_PERIOD) % 1) + 1) % 1;
    const f = s < 0.22 ? Math.sin((s / 0.22) * (Math.PI / 2)) : 0.5 + 0.5 * Math.cos(((s - 0.22) / 0.78) * Math.PI);
    return 2.6 * f * (0.8 + 0.2 * noise1(x / 6 + Math.floor((t + this.arrival(x)) / WAVE_PERIOD) * 3.1, 77));
  }

  edgeY(x: number, t: number): number {
    return this.world.shore(x) - this.swash(x, t);
  }

  // ----- Painting -------------------------------------------------------------------------------

  private viewRect(pad: number): { x0: number; y0: number; x1: number; y1: number } {
    const halfW = this.w / 2 / this.cam.s + pad;
    const halfH = this.h / 2 / this.cam.s + pad;
    return { x0: this.cam.x - halfW, y0: this.cam.y - halfH, x1: this.cam.x + halfW, y1: this.cam.y + halfH };
  }

  private ensureCaches(now: number): void {
    const v = this.cacheView;
    const s = this.cam.s;
    const marginPx = 160;
    const zooming = now - this.lastZoomAt < 140;
    if (!this.dirty && v) {
      const sameScale = Math.abs(v.s - s) < 1e-6;
      if (sameScale) {
        const left = (this.cam.x - this.w / 2 / s - v.x0) * s;
        const top = (this.cam.y - this.h / 2 / s - v.y0) * s;
        const inside = left >= 0 && top >= 0 && left + this.w <= v.pw && top + this.h <= v.ph;
        if (inside) return;
      } else if (zooming) {
        // Mid-gesture: stretch the old layers rather than repaint every wheel tick.
        return;
      }
    }
    const pw = this.w + marginPx * 2;
    const ph = this.h + marginPx * 2;
    const x0 = this.cam.x - this.w / 2 / s - marginPx / s;
    const y0 = this.cam.y - this.h / 2 / s - marginPx / s;
    this.cacheView = { s, x0, y0, pw, ph };
    this.dirty = false;
    const dpr = this.dpr;
    for (const c of [this.ground, this.objects, this.shadow]) {
      c.canvas.width = Math.round(pw * dpr);
      c.canvas.height = Math.round(ph * dpr);
      c.ctx.setTransform(dpr * s, 0, 0, dpr * s, -x0 * s * dpr, -y0 * s * dpr);
    }
    const x1 = x0 + pw / s;
    const y1 = y0 + ph / s;
    this.paintGround(this.ground.ctx, x0, y0, x1, y1);
    this.paintStatics(x0, y0, x1, y1);
  }

  private paintGround(g: Ctx, x0: number, y0: number, x1: number, y1: number): void {
    const w = this.world;
    const lod = this.cam.s;
    const top = Math.max(y0, -4);
    // Dry sand, paler and finer up by the wall.
    const grad = g.createLinearGradient(0, SAND_Y, 0, 80);
    grad.addColorStop(0, SAND_BACK);
    grad.addColorStop(1, SAND_DRY);
    g.fillStyle = grad;
    g.fillRect(x0, top, x1 - x0, y1 - top);
    // Wet sand: everything the tide has covered today, darker towards the water.
    const step = Math.max(0.5, 6 / lod);
    g.beginPath();
    g.moveTo(x0, y1);
    for (let x = x0; x <= x1 + step; x += step) g.lineTo(x, w.shore(x) - 8.5 + 0.8 * noise1(x / 5, 31));
    g.lineTo(x1 + step, y1);
    g.closePath();
    const wet = g.createLinearGradient(0, 60, 0, 90);
    wet.addColorStop(0, mix(SAND_DRY, SAND_WET, 0.45));
    wet.addColorStop(1, SAND_WET);
    g.fillStyle = wet;
    g.fill();
    // The line of the last high tide: weed, shells, and the odd bottle top.
    if (lod > 4) {
      // Clumps of dried weed and the odd shell, scattered along a wavering line.
      const i0 = Math.floor(x0 / 0.7);
      const i1 = Math.ceil(x1 / 0.7);
      for (let i = i0; i <= i1; i++) {
        const h = hash2(i, 7);
        if (h < 0.5) continue;
        const x = i * 0.7 + h * 0.5;
        const y = w.shore(x) - 10.8 + 0.7 * noise1(x / 4, 55) + (hash2(i, 9) - 0.5) * 0.9;
        const r = 0.05 + hash2(i, 11) * 0.09;
        g.fillStyle = h > 0.93 ? 'rgba(245,240,228,0.9)' : h > 0.6 ? 'rgba(92,88,52,0.42)' : 'rgba(120,96,60,0.32)';
        g.beginPath();
        g.ellipse(x, y, r * 1.6, r, hash2(i, 13) * 3, 0, Math.PI * 2);
        g.fill();
      }
    }
    // Grain.
    if (this.grain) {
      const m = new DOMMatrix();
      const k = 2.4 / 192;
      m.a = k;
      m.d = k;
      this.grain.setTransform(m);
      g.fillStyle = this.grain;
      g.globalAlpha = 0.55;
      g.fillRect(x0, SAND_Y, x1 - x0, y1 - SAND_Y);
      g.globalAlpha = 1;
    }
    // Trampled sand: soft dimples and scuffs where everyone has been walking.
    if (lod > 7) {
      const c0 = Math.floor(x0 / 1.3);
      const c1 = Math.ceil(x1 / 1.3);
      const r0 = Math.floor(Math.max(y0, SAND_Y) / 1.3);
      const r1 = Math.ceil(y1 / 1.3);
      for (let i = c0; i <= c1; i++) {
        for (let j = r0; j <= r1; j++) {
          const h = hash2(i, j);
          if (h < 0.55) continue;
          const x = i * 1.3 + hash2(j, i) * 1.3;
          const y = j * 1.3 + h * 1.3;
          if (y > w.shore(x) - 0.5) continue;
          g.fillStyle = h > 0.8 ? 'rgba(255,248,230,0.22)' : 'rgba(150,115,70,0.09)';
          g.beginPath();
          g.ellipse(x, y, 0.09 + h * 0.08, 0.05 + h * 0.035, h * 6, 0, Math.PI * 2);
          g.fill();
        }
      }
    }
    T.drawPromenade(g, w, x0, x1, lod);
    T.drawSeaWall(g, w, x0, x1, lod);
    // Things lying flat on the sand go down before the shadows, so shade falls across them.
    for (const it of this.statics) {
      if (!isFlat(it) || !near(it, x0 - 3, y0 - 3, x1 + 3, y1 + 3)) continue;
      this.paintItem(g, it, 0, lod);
    }

    // Shadows of everything that stands still, painted solid and laid on in one tinted pass so overlaps
    // don't double up.
    const sh = this.shadow.ctx;
    sh.save();
    sh.setTransform(1, 0, 0, 1, 0, 0);
    sh.clearRect(0, 0, this.shadow.canvas.width, this.shadow.canvas.height);
    sh.restore();
    T.seaWallShadow(sh, x0, x1);
    T.towerShadow(sh, w);
    T.vanShadow(sh, w);
    for (const gr of w.groynes) T.groyneShadow(sh, gr, w.shore);
    for (const it of this.statics) {
      if (!near(it, x0 - 6, y0 - 6, x1 + 2, y1 + 2)) continue;
      shadowOf(sh, it, 0);
    }
    this.composite(g, this.shadow);
  }

  private composite(target: Ctx, layer: Cache): void {
    const c = layer.ctx;
    c.save();
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalCompositeOperation = 'source-in';
    c.fillStyle = SHADOW_TINT;
    c.fillRect(0, 0, layer.canvas.width, layer.canvas.height);
    c.restore();
    target.save();
    target.setTransform(1, 0, 0, 1, 0, 0);
    target.globalAlpha = SHADOW_ALPHA;
    target.drawImage(layer.canvas, 0, 0);
    target.restore();
  }

  private paintStatics(x0: number, y0: number, x1: number, y1: number): void {
    const o = this.objects.ctx;
    const w = this.world;
    const lod = this.cam.s;
    o.save();
    o.setTransform(1, 0, 0, 1, 0, 0);
    o.clearRect(0, 0, this.objects.canvas.width, this.objects.canvas.height);
    o.restore();
    T.drawHuts(o, w, x0, x1, lod);
    T.drawBenches(o, w, x0, x1);
    T.drawVan(o, w, 0);
    T.drawRailing(o, x0, x1, lod);
    for (const gr of w.groynes) {
      if (gr.x < x0 - 2 || gr.x > x1 + 2) continue;
      T.drawGroyne(o, gr, w.shore, lod);
    }
    if (w.net) T.drawNet(o, w.net, lod);
    let towerDone = false;
    for (const it of this.statics) {
      if (!towerDone && sortKey(it) > w.tower.y) {
        this.paintTower(o, 0, lod);
        towerDone = true;
      }
      if (isFlat(it) || !near(it, x0 - 3, y0 - 3, x1 + 3, y1 + 3)) continue;
      this.paintItem(o, it, 0, lod);
    }
    if (!towerDone) this.paintTower(o, 0, lod);
  }

  private paintTower(o: Ctx, t: number, lod: number): void {
    const w = this.world;
    T.drawTowerBack(o, w);
    const guard = w.byId.get(w.lifeguards[0]) as Person | undefined;
    if (guard) {
      o.save();
      o.translate(0, -2.4 * KV - 0.3);
      drawPerson(o, guard, t, lod, this.waterMid);
      o.restore();
    }
    T.drawTowerFront(o, w);
  }

  private paintItem(o: Ctx, it: Item, t: number, lod: number): void {
    const w = this.world;
    switch (it.kind) {
      case 'person':
        if (it.id === w.lifeguards[0]) return;
        drawPerson(o, it, t, lod, this.waterAt(it.x, it.y));
        break;
      case 'umbrella':
        T.drawUmbrella(o, it, lod);
        break;
      case 'towel':
        T.drawTowel(o, it, lod);
        break;
      case 'windbreak':
        T.drawWindbreak(o, it, lod);
        break;
      case 'deckchair':
        T.drawDeckchair(o, it, lod);
        break;
      case 'prop':
        T.drawProp(o, it, lod);
        break;
      case 'castle':
        T.drawCastle(o, it, it.y > w.shore(it.x) - 9 ? SAND_WET : SAND_DRY);
        break;
      case 'message':
        T.drawMessage(o, it, it.y > w.shore(it.x) - 9 ? SAND_WET : SAND_DRY, this.messageFont);
        break;
      case 'dog': {
        if (it.lead && !it.lying) {
          const owner = w.byId.get(it.owner) as Person | undefined;
          const collar = { x: it.x + Math.cos(it.heading) * 0.25 * it.size, y: it.y - 0.3 * it.size * KV };
          o.strokeStyle = PALETTE[it.lead];
          o.lineWidth = 0.035;
          o.beginPath();
          o.moveTo(collar.x, collar.y);
          if (it.loose || !owner) {
            // Trailing behind it in the sand.
            const bx = -Math.cos(it.heading);
            const by = -Math.sin(it.heading);
            const wig = Math.sin(t * 9 + it.phase) * 0.15;
            o.quadraticCurveTo(
              collar.x + bx * 0.7 - by * wig,
              collar.y + by * 0.7 + 0.2 + bx * wig,
              it.x + bx * 1.4,
              it.y + by * 1.4 + 0.1,
            );
          } else {
            const hand = { x: owner.x + 0.25 * owner.facing, y: owner.y - 0.75 * KV };
            o.quadraticCurveTo((collar.x + hand.x) / 2, Math.max(collar.y, hand.y) + 0.25, hand.x, hand.y);
          }
          o.stroke();
        }
        T.drawDog(o, it, t, lod);
        break;
      }
      case 'gull':
        T.drawGull(o, it, t, lod);
        break;
      case 'kite': {
        const flyer = w.byId.get(it.flyer) as Person | undefined;
        if (!flyer) return;
        const hand = { x: flyer.x + 0.3, y: flyer.y - 1.75 * KV * 1.05 };
        it.x = flyer.x;
        it.y = flyer.y;
        T.drawKite(o, it, t, hand);
        break;
      }
      case 'boat':
        T.drawBoat(o, it, t, this.waterAt(it.x, it.y));
        break;
    }
  }

  private waterAt(x: number, y: number): string {
    const d = y - this.world.shore(x);
    if (d < 4) return '#6cc8c0';
    if (d < 14) return '#3db0b6';
    return '#2a86a0';
  }

  private paintSea(ctx: Ctx, t: number): void {
    const w = this.world;
    const v = this.viewRect(2);
    const lod = this.cam.s;
    const x0 = v.x0;
    const x1 = v.x1;
    const step = clamp(8 / lod, 0.25, 2);
    // Is any sea in view?
    let minEdge = Infinity;
    for (let x = x0; x <= x1; x += 4) minEdge = Math.min(minEdge, w.shore(x) - 3);
    if (minEdge > v.y1) return;
    // The water, up to wherever the last wave has run.
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x0, v.y1 + 5);
    for (let x = x0; x <= x1 + step; x += step) ctx.lineTo(x, this.edgeY(x, t));
    ctx.lineTo(x1 + step, v.y1 + 5);
    ctx.closePath();
    ctx.clip();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.depth, -DEPTH_PAD, 0, WORLD_W + DEPTH_PAD * 2, WORLD_H);
    // Glints where the low sun catches the chop.
    if (lod > 5) {
      const gx0 = Math.floor(x0 / 2.5);
      const gx1 = Math.ceil(x1 / 2.5);
      const gy0 = Math.floor(Math.max(minEdge, v.y0) / 2.5);
      const gy1 = Math.ceil(v.y1 / 2.5);
      ctx.fillStyle = '#ffffff';
      for (let i = gx0; i <= gx1; i++) {
        for (let j = gy0; j <= gy1; j++) {
          const h = hash2(i, j);
          const tw = Math.sin(t * (1.3 + h * 2.4) + h * 40);
          if (tw < 0.86) continue;
          const gx = i * 2.5 + h * 2.5;
          const gy = j * 2.5 + ((h * 7.3) % 1) * 2.5;
          if (gy < w.shore(gx) + 4) continue;
          const a = (tw - 0.86) / 0.14;
          ctx.globalAlpha = a * 0.75;
          ctx.beginPath();
          ctx.ellipse(gx, gy, 0.22 * (0.6 + a * 0.4), 0.035, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    }
    // Lines of surf: swells further out, breaking into broken white water, running up the beach.
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const xs: number[] = [];
    for (let x = x0; x <= x1 + step; x += step) xs.push(x);
    const n = xs.length;
    const front = new Float32Array(n);
    const width = new Float32Array(n);
    const dist = new Float32Array(n);
    for (let k = 0; k < 4; k++) {
      for (let i = 0; i < n; i++) {
        const x = xs[i];
        const u = ((((t + this.arrival(x)) / (WAVE_PERIOD * 4) + k / 4) % 1) + 1) % 1;
        const d = WAVE_MAX * Math.pow(1 - u, 1.15);
        dist[i] = d;
        front[i] = w.shore(x) + d + 0.35 * noise1(x / 3 + k * 9 + t * 0.15, 5);
        const breaking = d > 15 || d < 1 ? 0 : Math.min(1, (15 - d) / 3.5) * (0.3 + 0.7 * Math.min(1, d / 9));
        // White water comes and goes along the crest: some stretches break hard, some barely.
        const patchy = 0.5 + 0.5 * noise1(x / 6 + k * 17.3, 21) + 0.25 * noise1(x / 1.9 + k * 5.1, 23);
        width[i] = breaking * Math.max(0, patchy) * (0.6 + 1.5 * Math.min(1, (15 - d) / 6));
      }
      // Unbroken swell: a faint ridge of light.
      ctx.beginPath();
      let pen = false;
      for (let i = 0; i < n; i++) {
        if (dist[i] > 13 && dist[i] < WAVE_MAX - 1) {
          if (pen) ctx.lineTo(xs[i], front[i]);
          else ctx.moveTo(xs[i], front[i]);
          pen = true;
        } else pen = false;
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.16)';
      ctx.lineWidth = 0.28 * Math.min(1, 18 / lod);
      ctx.stroke();
      // The foam band, ragged at the back.
      ctx.beginPath();
      ctx.moveTo(xs[0], front[0]);
      for (let i = 1; i < n; i++) ctx.lineTo(xs[i], front[i]);
      for (let i = n - 1; i >= 0; i--) {
        const rag = width[i] > 0.05 ? 0.3 * noise1(xs[i] / 0.9 + k * 3.3, 41) : 0;
        ctx.lineTo(xs[i], front[i] + width[i] + rag);
      }
      ctx.closePath();
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.fill();
      // Lace drifting behind it, in broken threads.
      if (lod > 5) {
        ctx.lineWidth = 0.12;
        for (const off of [0.5, 1.3, 2.4]) {
          ctx.beginPath();
          pen = false;
          for (let i = 0; i < n; i++) {
            const x = xs[i];
            const on = width[i] > 0.25 && noise1(x / 1.6 + off * 7 + k * 3, 33) > -0.05;
            const y = front[i] + width[i] + off + 0.35 * noise1(x / 1.3 + off * 3, 9);
            if (on) {
              if (pen) ctx.lineTo(x, y);
              else ctx.moveTo(x, y);
            }
            pen = on;
          }
          ctx.strokeStyle = `rgba(255,255,255,${(0.5 - off * 0.13).toFixed(3)})`;
          ctx.stroke();
        }
      }
    }
    ctx.restore();
    // The run-up's leading edge, brightest as it rushes in, a scatter of lace as it drains.
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const y = this.edgeY(xs[i], t);
      if (i === 0) ctx.moveTo(xs[i], y);
      else ctx.lineTo(xs[i], y);
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.lineWidth = 0.2;
    ctx.stroke();
    if (lod > 7) {
      for (const off of [0.3, 0.75]) {
        ctx.beginPath();
        let pen = false;
        for (let i = 0; i < n; i++) {
          const x = xs[i];
          const on = noise1(x / 0.8 + off * 11, 61) > 0.05;
          const y = this.edgeY(x, t) + off + 0.12 * noise1(x / 0.5, 63);
          if (on) {
            if (pen) ctx.lineTo(x, y);
            else ctx.moveTo(x, y);
          }
          pen = on;
        }
        ctx.strokeStyle = `rgba(255,255,255,${off < 0.5 ? 0.5 : 0.3})`;
        ctx.lineWidth = 0.1;
        ctx.stroke();
      }
    }
  }

  // ----- Frame --------------------------------------------------------------------------------

  frame(t: number, now: number): void {
    this.ensureCaches(now);
    const ctx = this.ctx;
    const dpr = this.dpr;
    const v = this.cacheView;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#d8d2c6';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    if (v) {
      // Blit the cached layers, stretched if a zoom is still settling.
      const k = this.cam.s / v.s;
      const sx = (v.x0 - (this.cam.x - this.w / 2 / this.cam.s)) * this.cam.s * dpr;
      const sy = (v.y0 - (this.cam.y - this.h / 2 / this.cam.s)) * this.cam.s * dpr;
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(this.ground.canvas, sx, sy, this.ground.canvas.width * k, this.ground.canvas.height * k);
      this.setWorld(ctx);
      this.paintSea(ctx, t);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(this.objects.canvas, sx, sy, this.objects.canvas.width * k, this.objects.canvas.height * k);
    }
    this.setWorld(ctx);
    this.paintMovers(ctx, t);
    this.paintOverlay(ctx, t);
  }

  private setWorld(ctx: Ctx): void {
    const s = this.cam.s * this.dpr;
    ctx.setTransform(
      s,
      0,
      0,
      s,
      (this.w / 2 - this.cam.x * this.cam.s) * this.dpr,
      (this.h / 2 - this.cam.y * this.cam.s) * this.dpr,
    );
  }

  private paintMovers(ctx: Ctx, t: number): void {
    const v = this.viewRect(4);
    const lod = this.cam.s;
    const w = this.world;
    const visible = this.movers.filter((it) => near(it, v.x0, v.y0, v.x1, v.y1 + 20));
    // Shadows on their own layer, tinted in one pass.
    const sc = this.dynShadow;
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    if (sc.canvas.width !== cw || sc.canvas.height !== ch) {
      sc.canvas.width = cw;
      sc.canvas.height = ch;
    }
    sc.ctx.setTransform(1, 0, 0, 1, 0, 0);
    sc.ctx.clearRect(0, 0, cw, ch);
    sc.ctx.setTransform(ctx.getTransform());
    for (const it of visible) {
      if (it.kind === 'person' && (it.pose === 'swimming' || it.pose === 'boarding')) continue;
      if (it.kind === 'person' && it.wet > 0.2) continue;
      shadowOf(sc.ctx, it, t);
    }
    T.flagShadow(sc.ctx, w.flags[0], w.shore(w.flags[0]) - 3);
    T.flagShadow(sc.ctx, w.flags[1], w.shore(w.flags[1]) - 3);
    const saved = ctx.getTransform();
    this.composite(ctx, sc);
    ctx.setTransform(saved);
    // Bodies, back to front, with the two flags slotted in.
    const list: { y: number; draw: () => void }[] = [];
    for (const it of visible) list.push({ y: moverKey(it), draw: () => this.paintItem(ctx, it, t, lod) });
    for (const fx of w.flags) {
      const fy = w.shore(fx) - 3;
      list.push({ y: fy, draw: () => T.drawFlag(ctx, fx, fy, t, w.cond.windTo, w.cond.windKnots) });
    }
    list.sort((a, b) => a.y - b.y);
    for (const l of list) l.draw();
  }

  private paintOverlay(ctx: Ctx, t: number): void {
    const s = this.cam.s;
    // Found marks: a red grease-pencil ring, drawn on fast.
    for (const m of this.marks) {
      const age = clamp((t - m.born) / 0.45, 0, 1);
      const r = Math.max(m.r * 1.35, 14 / s);
      ctx.strokeStyle = 'rgba(210,38,38,0.92)';
      ctx.lineWidth = Math.max(0.09, 3.2 / s);
      ctx.lineCap = 'round';
      ctx.beginPath();
      const turns = 1.12 * age;
      const n = 48;
      for (let i = 0; i <= n * turns; i++) {
        const a = -Math.PI * 0.6 + (i / n) * Math.PI * 2;
        const wob = 1 + 0.06 * Math.sin(i * 0.7 + m.seed) + (i / n) * 0.08;
        const x = m.x + Math.cos(a) * r * wob * 1.08;
        const y = m.y + Math.sin(a) * r * wob * 0.92;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    // Taps that hit nothing in particular.
    this.ripples = this.ripples.filter((r) => t - r.born < 0.6);
    for (const r of this.ripples) {
      const a = (t - r.born) / 0.6;
      ctx.strokeStyle = `rgba(255,255,255,${(0.8 * (1 - a)).toFixed(3)})`;
      ctx.lineWidth = 2 / s;
      ctx.beginPath();
      ctx.arc(r.x, r.y, (6 + a * 16) / s, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Binoculars: everything outside the circle darkens for a few seconds.
    if (this.hint) {
      const age = t - this.hint.born;
      const life = 4.5;
      if (age > life) {
        this.hint = null;
      } else {
        const a = Math.min(1, age / 0.4) * Math.min(1, (life - age) / 0.8);
        const v = this.viewRect(10);
        ctx.save();
        ctx.beginPath();
        ctx.rect(v.x0, v.y0, v.x1 - v.x0, v.y1 - v.y0);
        ctx.arc(this.hint.x, this.hint.y, this.hint.r, 0, Math.PI * 2, true);
        ctx.fillStyle = `rgba(10,20,40,${(0.5 * a).toFixed(3)})`;
        ctx.fill('evenodd');
        ctx.strokeStyle = `rgba(255,255,255,${(0.85 * a).toFixed(3)})`;
        ctx.lineWidth = 2.5 / s;
        ctx.beginPath();
        ctx.arc(this.hint.x, this.hint.y, this.hint.r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  // ----- Hit testing -----------------------------------------------------------------------------

  /** Items under a screen point, nearest first. */
  pick(px: number, py: number): Item[] {
    const p = this.toWorld(px, py);
    const slack = 9 / this.cam.s;
    const hits: { it: Item; d: number }[] = [];
    for (const it of this.world.items) {
      if (this.hiddenIds.has(it.id)) continue;
      const b = bounds(it, this.world);
      if (!b) continue;
      const d = Math.hypot(b.x - p.x, b.y - p.y);
      if (d < b.r + slack) hits.push({ it, d: d / (b.r + slack) });
    }
    hits.sort((a, b) => a.d - b.d);
    return hits.map((h) => h.it);
  }

  bounds(it: Item): { x: number; y: number; r: number } | null {
    return bounds(it, this.world);
  }

  /** A miniature of the whole beach for the map on the board. */
  paintMap(target: HTMLCanvasElement): void {
    const g = target.getContext('2d');
    if (!g) return;
    const w = this.world;
    const k = target.width / WORLD_W;
    g.setTransform(k, 0, 0, k, 0, 0);
    g.fillStyle = '#d8d2c6';
    g.fillRect(0, 0, WORLD_W, PROM_Y);
    g.fillStyle = SAND_DRY;
    g.fillRect(0, PROM_Y, WORLD_W, WORLD_H);
    g.drawImage(this.depth, -DEPTH_PAD, 0, WORLD_W + DEPTH_PAD * 2, WORLD_H);
    for (const gr of w.groynes) {
      g.fillStyle = '#6b5440';
      g.fillRect(gr.x - 0.5, gr.y0, 1, gr.y1 - gr.y0);
    }
    for (const it of w.items) {
      if (it.kind === 'umbrella') {
        g.fillStyle = PALETTE[it.colors[0]];
        g.beginPath();
        g.arc(it.x, it.y - 0.8, 1.1, 0, Math.PI * 2);
        g.fill();
      } else if (it.kind === 'towel') {
        g.fillStyle = alpha(PALETTE[it.color], 0.8);
        g.fillRect(it.x - 0.8, it.y - 0.5, 1.6, 1);
      }
    }
    g.fillStyle = PALETTE.red;
    g.fillRect(w.tower.x - 1.6, w.tower.y - 2.6, 3.2, 2.6);
    g.fillStyle = PALETTE.yellow;
    for (const fx of w.flags) g.fillRect(fx - 0.9, w.shore(fx) - 4, 1.8, 1.8);
    g.fillStyle = '#f39cbd';
    g.fillRect(w.van.x - 2, w.van.y - 1, 4, 2);
  }
}

function hash2(i: number, j: number): number {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function sortKey(it: Item): number {
  switch (it.kind) {
    case 'towel':
      return it.y - 1000;
    case 'message':
      return it.y - 1001;
    case 'prop':
      return it.type === 'picnic' || it.type === 'flipflops' || it.type === 'book' ? it.y - 999 : it.y;
    case 'castle':
      return it.y - 0.3;
    case 'person':
      return it.pose === 'lying' || it.pose === 'prone' ? it.y - 0.5 : it.y;
    case 'umbrella':
      return it.y + 0.01;
    case 'windbreak':
      return it.y;
    default:
      return it.y;
  }
}

/** Flat on the ground: painted under the shadows. */
function isFlat(it: Item): boolean {
  switch (it.kind) {
    case 'towel':
    case 'message':
      return true;
    case 'prop':
      return (
        it.type !== 'cooler' && it.type !== 'bag' && it.type !== 'speaker' && it.type !== 'bucket' && it.type !== 'ball'
      );
    case 'person':
      return it.pose === 'lying' || it.pose === 'prone';
    case 'dog':
      return it.lying;
    default:
      return false;
  }
}

function moverKey(it: Item): number {
  if (it.kind === 'gull' && it.flying) return it.y + 200;
  if (it.kind === 'kite') return it.y + 300;
  return it.y;
}

function near(it: Item, x0: number, y0: number, x1: number, y1: number): boolean {
  if (it.kind === 'kite') return true;
  if (it.kind === 'windbreak') return it.pts.some((p) => p.x > x0 && p.x < x1 && p.y > y0 && p.y < y1);
  return it.x > x0 && it.x < x1 && it.y > y0 && it.y < y1;
}

function shadowOf(sh: Ctx, it: Item, t: number): void {
  switch (it.kind) {
    case 'person':
      personShadow(sh, it, t);
      break;
    case 'umbrella':
      T.umbrellaShadow(sh, it);
      break;
    case 'windbreak':
      T.windbreakShadow(sh, it);
      break;
    case 'deckchair':
      T.deckchairShadow(sh, it);
      break;
    case 'prop':
      T.propShadow(sh, it);
      break;
    case 'castle':
      T.castleShadow(sh, it);
      break;
    case 'dog':
      T.dogShadow(sh, it);
      break;
    case 'gull':
      T.gullShadow(sh, it, t);
      break;
    case 'kite':
      T.kiteShadow(sh, it, t);
      break;
    default:
      break;
  }
}

function bounds(it: Item, w: World): { x: number; y: number; r: number } | null {
  switch (it.kind) {
    case 'person':
      if (it.id === w.lifeguards[0]) return null;
      return personBounds(it);
    case 'dog':
      return { x: it.x, y: it.y - 0.12, r: 0.42 * it.size };
    case 'gull':
      return it.flying ? null : { x: it.x, y: it.y - 0.08, r: 0.3 };
    case 'message':
      return { x: it.x, y: it.y, r: Math.max(1.2, it.text.length * it.size * 0.32) };
    case 'umbrella':
      return { x: it.x, y: it.y - 1.95 * KV, r: it.r };
    default:
      return null;
  }
}

/** Move everyone who moves; returns nothing, mutates in place. */
export function step(w: World, dt: number, t: number, scene: Scene): void {
  for (const it of w.items) {
    if (!('dynamic' in it) || !it.dynamic) continue;
    if (it.kind === 'person') stepPerson(w, it, dt, t, scene);
    else if (it.kind === 'dog') stepDog(w, it, dt, t);
    else if (it.kind === 'gull') stepGull(w, it, dt, t);
    else if (it.kind === 'boat') {
      it.x += Math.cos(it.heading) * it.speed * dt;
      if (it.x > WORLD_W + 8) it.x = -8;
      if (it.x < -8) it.x = WORLD_W + 8;
    }
  }
}

function stepPerson(w: World, p: Person, dt: number, t: number, scene: Scene): void {
  if (p.waving > 0) p.waving = Math.max(0, p.waving - dt);
  if (p.goal) {
    const dx = p.goal.x - p.x;
    const dy = p.goal.y - p.y;
    const d = Math.hypot(dx, dy);
    const sp = (p.pose === 'swimming' ? 1.1 : p.pose === 'running' ? 2.4 : 1.3) * dt;
    if (d <= sp) {
      p.x = p.goal.x;
      p.y = p.goal.y;
      p.goal = null;
      p.home = { x: p.x, y: p.y };
      if (p.goalPose) {
        p.pose = p.goalPose;
        p.goalPose = null;
      }
    } else {
      p.x += (dx / d) * sp;
      p.y += (dy / d) * sp;
      p.facing = dx >= 0 ? 1 : -1;
      p.heading = Math.atan2(dy, dx);
    }
  } else if (p.path) {
    p.pathAt += p.speed * dt;
    const a = along(p.path, p.pathAt);
    p.facing = Math.cos(a.dir) >= 0 ? 1 : -1;
    p.x = a.x;
    p.y = a.y;
  } else if (p.pose === 'swimming' || p.pose === 'wading' || p.pose === 'boarding') {
    // Drift around home, as if treading water.
    p.x = p.home.x + Math.sin(t * 0.13 + p.phase) * 0.8;
    p.y = p.home.y + Math.sin(t * 0.09 + p.phase * 1.7) * 0.6;
  } else if (p.pose === 'standing' && w.net && Math.abs(p.home.y - w.net.y) < 3 && Math.abs(p.home.x - w.net.x) < 5) {
    p.x = p.home.x + Math.sin(t * 0.8 + p.phase) * 0.9;
    p.y = p.home.y + Math.sin(t * 0.6 + p.phase * 2) * 0.5;
  }
  const s = w.shore(p.x);
  const depth = p.y - s;
  p.wet = depth > 0 ? (p.pose === 'running' ? depth * 0.25 : 0.35 + depth * 0.09) : 0;
  if (p.pose === 'running' && depth > 0.5) p.wet = Math.min(0.5, depth * 0.2);
  void scene;
}

function stepDog(w: World, d: import('./_world').Dog, dt: number, t: number): void {
  const owner = w.byId.get(d.owner) as Person | undefined;
  let tx = d.x;
  let ty = d.y;
  if (d.goal) {
    tx = d.goal.x;
    ty = d.goal.y;
  } else if (d.loose && d.path) {
    d.pathAt += 2.2 * dt;
    const a = along(d.path, d.pathAt);
    tx = a.x;
    ty = a.y;
  } else if (owner) {
    // Trot along beside the owner, nosing ahead and dropping back.
    tx = owner.x + 0.9 * owner.facing + Math.sin(t * 0.7 + d.phase) * 0.6;
    ty = owner.y + 0.6 + Math.sin(t * 0.5 + d.phase) * 0.3;
  }
  const dx = tx - d.x;
  const dy = ty - d.y;
  const dist = Math.hypot(dx, dy);
  const maxSp = d.goal ? 4 : d.loose ? 2.6 : 2;
  const sp = Math.min(dist, maxSp * dt);
  if (dist > 0.05) {
    d.x += (dx / dist) * sp;
    d.y += (dy / dist) * sp;
    d.heading = Math.atan2(dy, dx);
  }
  d.speed = sp / Math.max(dt, 1e-3);
  if (d.goal && dist < 0.3) d.goal = null;
}

function stepGull(w: World, g: import('./_world').Gull, dt: number, t: number): void {
  if (g.flying && g.alt < 9) g.alt = Math.min(9, g.alt + dt * 2.5);
  if (!g.flying) {
    // Standing gulls shuffle and turn now and then.
    g.heading += Math.sin(t * 0.3 + g.phase) * 0.002;
    return;
  }
  const turn = noise1(t * 0.08 + g.phase, 3) * 0.5;
  const sp = Math.hypot(g.vx, g.vy);
  const a = Math.atan2(g.vy, g.vx) + turn * dt;
  g.vx = Math.cos(a) * sp;
  g.vy = Math.sin(a) * sp;
  g.x += g.vx * dt;
  g.y += g.vy * dt;
  g.heading = a;
  if (g.x < -15) g.x = WORLD_W + 15;
  if (g.x > WORLD_W + 15) g.x = -15;
  if (g.y < 0) g.vy = Math.abs(g.vy);
  if (g.y > WORLD_H) g.vy = -Math.abs(g.vy);
  void w;
}

export { SUN_DX, SUN_DY };
