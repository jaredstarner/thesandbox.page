import {
  createPair,
  createTarget,
  createTexture,
  deleteTarget,
  fullscreenTriangle,
  Program,
  VERT,
  type Format,
  type Pair,
  type Target,
} from './_gl';
import * as S from './_shaders';

export const SHEET_W = 600;
export const SHEET_H = 848;
const SIM_W = 360;
const SIM_H = 509;
export const PROBE_W = 90;
export const PROBE_H = 127;

/** Where the sheet sits, in canvas CSS pixels. */
export interface Placement {
  left: number;
  top: number;
  scale: number;
}

/** A piece of the sheet that has burnt loose and is falling. */
interface Piece {
  target: Target;
  x: number;
  y: number;
  hw: number;
  hh: number;
  vx: number;
  vy: number;
  angle: number;
  spin: number;
}

/** A region of the probe grid, in sheet uv (y up). */
export interface Box {
  u: number;
  v: number;
  du: number;
  dv: number;
}

export interface Inputs {
  /** Match head in canvas CSS px and its heat (0 when out). */
  match: { x: number; y: number; power: number } | null;
  /** A puff of smoke from a match just shaken out. */
  puff: number;
  /** Breath: centre in canvas CSS px, strength 0..1, direction of drag. */
  blow: { x: number; y: number; strength: number; dx: number; dy: number } | null;
}

function grainData(): Uint8Array {
  // Static per-texel character of the paper: a fibre field, how soon a patch
  // crumbles to nothing, and how readily it catches.
  const data = new Uint8Array(SIM_W * SIM_H * 4);
  const hash = (x: number, y: number) => {
    let h = (x * 374761393 + y * 668265263) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const value = (x: number, y: number, s: number, seed: number) => {
    const fx = x / s;
    const fy = y / s;
    const ix = Math.floor(fx);
    const iy = Math.floor(fy);
    const ux = fx - ix;
    const uy = fy - iy;
    const sx = ux * ux * (3 - 2 * ux);
    const sy = uy * uy * (3 - 2 * uy);
    const a = hash(ix + seed, iy);
    const b = hash(ix + 1 + seed, iy);
    const c = hash(ix + seed, iy + 1);
    const d = hash(ix + 1 + seed, iy + 1);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };
  for (let y = 0; y < SIM_H; y++) {
    for (let x = 0; x < SIM_W; x++) {
      const i = (y * SIM_W + x) * 4;
      const fib = value(x, y, 6, 11) * 0.6 + value(x, y, 2, 37) * 0.4;
      const crumble = value(x, y, 14, 101) * 0.55 + value(x, y, 3, 211) * 0.3 + hash(x + 7, y + 3) * 0.15;
      const catchy = value(x, y, 9, 307) * 0.5 + value(x, y, 3, 401) * 0.3 + hash(x, y) * 0.2;
      data[i] = Math.round(fib * 255);
      data[i + 1] = Math.round(crumble * 255);
      data[i + 2] = Math.round(catchy * 255);
      // The clip's jaws cover the top centre of the sheet (rows count up from the bottom).
      const sx = (x / SIM_W) * SHEET_W - SHEET_W / 2;
      const sy = (1 - y / SIM_H) * SHEET_H;
      // A ragged scrap pinched in the jaws survives, a little past the clip's edge.
      const reach = 24 + (value(x, 0, 16, 503) - 0.5) * 9 + (value(x, 0, 4, 607) - 0.5) * 4;
      data[i + 3] = Math.abs(sx) < 47 - (sy > 18 ? (sy - 18) * 1.6 : 0) && sy < reach ? 255 : 0;
    }
  }
  return data;
}

export class Fire {
  private readonly gl: WebGL2RenderingContext;
  private readonly vao: WebGLVertexArrayObject | null;
  private readonly p: Record<string, Program>;
  private readonly half: Format;
  private readonly rg: Format;
  private readonly r: Format;
  private readonly rgba8: Format;

  private state: Pair;
  private readonly grain: WebGLTexture;
  private readonly shadow: Target;
  private readonly probeT: Target;
  readonly probeData = new Uint8Array(PROBE_W * PROBE_H * 4);
  private readonly mask: WebGLTexture;
  private readonly quad: WebGLVertexArrayObject | null;
  private readonly pieceProg: Program;
  private pieces: Piece[] = [];

  private vel!: Pair;
  private dye!: Pair;
  private pressure!: Pair;
  private div!: Target;
  private curl!: Target;
  private emit!: Target;
  private glowA!: Pair;
  private glowB!: Pair;
  private sized = false;

  dom: WebGLTexture;
  domSize = { w: 1, h: 1 };
  hasDom = false;

  private cssW = 1;
  private cssH = 1;
  private gridW = 1;
  private gridH = 1;
  private place: Placement = { left: 0, top: 0, scale: 1 };
  private time = 0;

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('no float render targets');
    gl.getExtension('OES_texture_float_linear');
    this.half = { internal: gl.RGBA16F, format: gl.RGBA, type: gl.HALF_FLOAT };
    this.rg = { internal: gl.RG16F, format: gl.RG, type: gl.HALF_FLOAT };
    this.r = { internal: gl.R16F, format: gl.RED, type: gl.HALF_FLOAT };
    this.rgba8 = { internal: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE };
    this.vao = fullscreenTriangle(gl);

    const mk = (name: string, fs: string) => new Program(gl, VERT, fs, name);
    this.p = {
      init: mk('init', S.SHEET_INIT),
      step: mk('step', S.sheetStep()),
      probe: mk('probe', S.PROBE),
      shadow: mk('shadow', S.SHADOW),
      advect: mk('advect', S.ADVECT),
      curl: mk('curl', S.CURL),
      forces: mk('forces', S.FORCES),
      source: mk('source', S.source()),
      div: mk('div', S.DIVERGENCE),
      scale: mk('scale', S.SCALE),
      jacobi: mk('jacobi', S.JACOBI),
      gradient: mk('gradient', S.GRADIENT),
      emission: mk('emission', S.EMISSION),
      blur: mk('blur', S.BLUR),
      copy: mk('copy', S.COPY),
      composite: mk('composite', S.COMPOSITE),
      snapshot: mk('snapshot', S.SNAPSHOT),
      cut: mk('cut', S.CUT),
    };
    this.pieceProg = new Program(gl, S.PIECE_VS, S.PIECE_FS, 'piece');
    this.quad = gl.createVertexArray();
    gl.bindVertexArray(this.quad);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    this.mask = createTexture(
      gl,
      PROBE_W,
      PROBE_H,
      { internal: gl.R8, format: gl.RED, type: gl.UNSIGNED_BYTE },
      gl.LINEAR,
    );

    this.state = createPair(gl, SIM_W, SIM_H, this.half, gl.LINEAR);
    this.grain = createTexture(gl, SIM_W, SIM_H, this.rgba8, gl.LINEAR, grainData());
    this.shadow = createTarget(gl, 256, 256, this.rgba8, gl.LINEAR_MIPMAP_LINEAR);
    this.probeT = createTarget(gl, PROBE_W, PROBE_H, this.rgba8, gl.LINEAR);
    this.dom = createTexture(gl, 1, 1, this.rgba8, gl.LINEAR, new Uint8Array(4));
    this.resetSheet();
  }

  private draw(target: Target | null) {
    const gl = this.gl;
    if (target) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
      gl.viewport(0, 0, target.w, target.h);
    } else {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, this.gridW, this.gridH);
    }
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  resetSheet() {
    for (const piece of this.pieces) deleteTarget(this.gl, piece.target);
    this.pieces = [];
    this.p.init.use();
    this.draw(this.state.read);
    this.draw(this.state.write);
    if (this.sized) {
      for (const pair of [this.vel, this.dye, this.pressure]) {
        for (const t of [pair.read, pair.write]) {
          this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, t.fbo);
          this.gl.clearColor(0, 0, 0, 0);
          this.gl.clear(this.gl.COLOR_BUFFER_BIT);
        }
      }
    }
  }

  /** Allocate the texture the sheet's HTML is drawn into, at the size the browser reports. */
  allocDom(w: number, h: number) {
    if (w === this.domSize.w && h === this.domSize.h && this.hasDom) return;
    const gl = this.gl;
    gl.deleteTexture(this.dom);
    this.dom = createTexture(gl, w, h, this.rgba8, gl.LINEAR_MIPMAP_LINEAR);
    this.domSize = { w, h };
  }

  /** After the page uploads new pixels into `dom`. */
  domUpdated() {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.dom);
    gl.generateMipmap(gl.TEXTURE_2D);
    this.hasDom = true;
  }

  resize(cssW: number, cssH: number, gridW: number, gridH: number, place: Placement) {
    this.cssW = cssW;
    this.cssH = cssH;
    this.gridW = gridW;
    this.gridH = gridH;
    this.place = place;
    const gl = this.gl;
    const vw = Math.max(32, Math.round(cssW / 6));
    const vh = Math.max(32, Math.round(cssH / 6));
    const dw = Math.max(64, Math.round(cssW / 2.5));
    const dh = Math.max(64, Math.round(cssH / 2.5));
    if (this.sized && this.vel.read.w === vw && this.vel.read.h === vh && this.dye.read.w === dw) return;
    if (this.sized) {
      for (const pair of [this.vel, this.dye, this.pressure, this.glowA, this.glowB]) {
        deleteTarget(gl, pair.read);
        deleteTarget(gl, pair.write);
      }
      for (const t of [this.div, this.curl, this.emit]) deleteTarget(gl, t);
    }
    this.vel = createPair(gl, vw, vh, this.rg, gl.LINEAR);
    this.pressure = createPair(gl, vw, vh, this.r, gl.NEAREST);
    this.div = createTarget(gl, vw, vh, this.r, gl.NEAREST);
    this.curl = createTarget(gl, vw, vh, this.r, gl.NEAREST);
    this.dye = createPair(gl, dw, dh, this.half, gl.LINEAR);
    const ew = Math.max(16, Math.round(cssW / 4));
    const eh = Math.max(16, Math.round(cssH / 4));
    this.emit = createTarget(gl, ew, eh, this.half, gl.LINEAR);
    this.glowA = createPair(
      gl,
      Math.max(8, Math.round(cssW / 10)),
      Math.max(8, Math.round(cssH / 10)),
      this.half,
      gl.LINEAR,
    );
    this.glowB = createPair(
      gl,
      Math.max(4, Math.round(cssW / 40)),
      Math.max(4, Math.round(cssH / 40)),
      this.half,
      gl.LINEAR,
    );
    this.sized = true;
  }

  private rect(): [number, number, number, number] {
    const { left, top, scale } = this.place;
    return [left / this.cssW, top / this.cssH, (SHEET_W * scale) / this.cssW, (SHEET_H * scale) / this.cssH];
  }

  step(dt: number, inp: Inputs) {
    if (!this.sized) return;
    const gl = this.gl;
    this.time += dt;
    const rect = this.rect();
    const { left, top, scale } = this.place;
    const sheetAspect = SHEET_W / SHEET_H;
    const toSheet = (x: number, y: number) => [(x - left) / (SHEET_W * scale), 1 - (y - top) / (SHEET_H * scale)];

    // Sheet: two substeps per frame.
    const m = inp.match;
    const mSheet = m ? toSheet(m.x, m.y) : [0, 0];
    const b = inp.blow;
    const bSheet = b ? toSheet(b.x, b.y) : [0, 0];
    const domLod = Math.max(0, Math.log2(this.domSize.w / SIM_W));
    const sub = 2;
    const sdt = dt / sub;
    for (let i = 0; i < sub; i++) {
      this.p.step
        .use()
        .tex('uState', 0, this.state.read.tex)
        .tex('uGrain', 1, this.grain)
        .tex('uDom', 2, this.dom)
        .tex('uDye', 3, this.dye.read.tex)
        .f('uTexel', 1 / SIM_W, 1 / SIM_H)
        .f('uDt', sdt)
        .f('uDomLod', this.hasDom ? domLod : 20)
        .f('uRect', ...rect)
        // The flame stands about ten screen pixels above the head, whatever the sheet's scale.
        .f('uMatch', mSheet[0], mSheet[1] + 10 / scale / SHEET_H, 8.5 / scale / SHEET_H, m ? m.power * 2.4 : 0)
        .f('uBlow', bSheet[0], bSheet[1], 70 / SHEET_H / Math.max(scale, 0.4), b ? b.strength : 0)
        .f('uAspect', sheetAspect);
      this.draw(this.state.write);
      this.state.swap();
    }

    // Air.
    const vt = [1 / this.vel.read.w, 1 / this.vel.read.h] as const;
    const aspect = this.cssW / this.cssH;
    this.p.curl
      .use()
      .tex('uVel', 0, this.vel.read.tex)
      .f('uTexel', ...vt);
    this.draw(this.curl);
    const blowUv = b ? [b.x / this.cssW, 1 - b.y / this.cssH] : [0, 0];
    this.p.forces
      .use()
      .tex('uVel', 0, this.vel.read.tex)
      .tex('uCurl', 1, this.curl.tex)
      .tex('uDye', 2, this.dye.read.tex)
      .f('uTexel', ...vt)
      .f('uDt', dt)
      .f('uTime', this.time)
      .f('uAspect', aspect)
      .f('uBlow', blowUv[0], blowUv[1], (90 * scale + 30) / this.cssH, b ? b.strength * 2200 : 0)
      .f('uBlowDir', b ? b.dx : 0, b ? -b.dy : 0);
    this.draw(this.vel.write);
    this.vel.swap();

    const matchUv = m ? [m.x / this.cssW, 1 - m.y / this.cssH] : [0, 0];
    this.p.source
      .use()
      .tex('uDye', 0, this.dye.read.tex)
      .tex('uState', 1, this.state.read.tex)
      .f('uStateTexel', 1 / SIM_W, 1 / SIM_H)
      .f('uRect', ...rect)
      .f('uDt', dt)
      .f('uAspect', aspect)
      .f('uMatch', matchUv[0], matchUv[1], (5 + 4 * scale) / this.cssH, m ? m.power * 9 : 0)
      .f('uPuff', inp.puff);
    this.draw(this.dye.write);
    this.dye.swap();

    this.p.div
      .use()
      .tex('uVel', 0, this.vel.read.tex)
      .f('uTexel', ...vt);
    this.draw(this.div);
    this.p.scale.use().tex('uSrc', 0, this.pressure.read.tex).f('uK', 0.8);
    this.draw(this.pressure.write);
    this.pressure.swap();
    this.p.jacobi
      .use()
      .tex('uDiv', 1, this.div.tex)
      .f('uTexel', ...vt);
    for (let i = 0; i < 24; i++) {
      this.p.jacobi.tex('uP', 0, this.pressure.read.tex);
      this.draw(this.pressure.write);
      this.pressure.swap();
    }
    this.p.gradient
      .use()
      .tex('uP', 0, this.pressure.read.tex)
      .tex('uVel', 1, this.vel.read.tex)
      .f('uTexel', ...vt);
    this.draw(this.vel.write);
    this.vel.swap();

    this.p.advect
      .use()
      .tex('uVel', 0, this.vel.read.tex)
      .tex('uSrc', 1, this.vel.read.tex)
      .f('uVelTexel', ...vt)
      .f('uDt', dt)
      .f('uDecay', 1, 1, 1, 1);
    this.draw(this.vel.write);
    this.vel.swap();
    this.p.advect
      .use()
      .tex('uVel', 0, this.vel.read.tex)
      .tex('uSrc', 1, this.dye.read.tex)
      .f('uVelTexel', ...vt)
      .f('uDt', dt)
      .f('uDecay', Math.exp(-5.2 * dt), Math.exp(-0.45 * dt), 1, 1);
    this.draw(this.dye.write);
    this.dye.swap();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  render() {
    if (!this.sized) return;
    const gl = this.gl;
    const rect = this.rect();

    this.p.shadow.use().tex('uState', 0, this.state.read.tex);
    this.draw(this.shadow);
    gl.bindTexture(gl.TEXTURE_2D, this.shadow.tex);
    gl.generateMipmap(gl.TEXTURE_2D);

    this.p.emission
      .use()
      .tex('uDye', 0, this.dye.read.tex)
      .tex('uState', 1, this.state.read.tex)
      .f('uRect', ...rect);
    this.draw(this.emit);
    this.p.copy.use().tex('uSrc', 0, this.emit.tex);
    this.draw(this.glowA.read);
    this.blur(this.glowA, 1.6);
    this.p.copy.use().tex('uSrc', 0, this.glowA.read.tex);
    this.draw(this.glowB.read);
    this.blur(this.glowB, 1.4);

    const ratio = this.gridW / this.cssW;
    this.p.composite
      .use()
      .tex('uState', 0, this.state.read.tex)
      .tex('uDom', 1, this.dom)
      .tex('uDye', 2, this.dye.read.tex)
      .tex('uGlowA', 3, this.glowA.read.tex)
      .tex('uGlowB', 4, this.glowB.read.tex)
      .tex('uShadow', 5, this.shadow.tex)
      .f('uRect', ...rect)
      .f('uRes', this.gridW, this.gridH)
      .f('uScale', this.place.scale * ratio)
      .f('uDpr', ratio)
      .f('uTime', this.time)
      .f('uHasDom', this.hasDom ? 1 : 0);
    this.draw(null);
    this.renderPieces();
  }

  get falling() {
    return this.pieces.length;
  }

  /**
   * Cut a loose region out of the sheet and let it fall: draw it once into its
   * own texture, clear it from the paper, and hand it to gravity.
   */
  detach(cells: Uint8Array, box: Box) {
    const gl = this.gl;
    const { left, top, scale } = this.place;
    gl.bindTexture(gl.TEXTURE_2D, this.mask);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, PROBE_W, PROBE_H, gl.RED, gl.UNSIGNED_BYTE, cells);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);

    const ratio = this.gridW / this.cssW;
    const cssW = box.du * SHEET_W * scale;
    const cssH = box.dv * SHEET_H * scale;
    const w = Math.max(2, Math.min(1024, Math.round(cssW * ratio)));
    const h = Math.max(2, Math.min(1024, Math.round(cssH * ratio)));
    const target = createTarget(gl, w, h, this.rgba8, gl.LINEAR);
    this.p.snapshot
      .use()
      .tex('uState', 0, this.state.read.tex)
      .tex('uDom', 1, this.dom)
      .tex('uGlowA', 2, this.glowA.read.tex)
      .tex('uGlowB', 3, this.glowB.read.tex)
      .tex('uMask', 4, this.mask)
      .f('uRect', ...this.rect())
      .f('uBox', box.u, box.v, box.du, box.dv)
      .f('uTime', this.time)
      .f('uHasDom', this.hasDom ? 1 : 0);
    this.draw(target);

    this.p.cut.use().tex('uState', 0, this.state.read.tex).tex('uMask', 1, this.mask);
    this.draw(this.state.write);
    this.state.swap();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    this.pieces.push({
      target,
      x: left + (box.u + box.du / 2) * SHEET_W * scale,
      y: top + (1 - box.v - box.dv / 2) * SHEET_H * scale,
      hw: cssW / 2,
      hh: cssH / 2,
      vx: (Math.random() - 0.5) * 30 * scale,
      vy: -10 * scale,
      angle: 0,
      spin: (Math.random() - 0.5) * 1.6,
    });
  }

  stepPieces(dt: number) {
    const keep: Piece[] = [];
    for (const p of this.pieces) {
      // Burnt paper is light: it drops, catches the air, and sways down.
      const s = this.place.scale;
      const terminal = 520 * s;
      p.vy += (1300 * s - (p.vy / terminal) * 1300 * s) * dt;
      p.vx += Math.sin(p.angle * 3 + p.spin * 7) * 120 * s * dt;
      p.vx *= Math.exp(-0.9 * dt);
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.angle += p.spin * dt;
      if (p.y - Math.hypot(p.hw, p.hh) > this.cssH) {
        deleteTarget(this.gl, p.target);
        continue;
      }
      keep.push(p);
    }
    this.pieces = keep;
  }

  private renderPieces() {
    if (this.pieces.length === 0) return;
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.gridW, this.gridH);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(this.quad);
    this.pieceProg.use().f('uCss', this.cssW, this.cssH).f('uFade', 1);
    for (const p of this.pieces) {
      this.pieceProg.tex('uSrc', 0, p.target.tex).f('uCenter', p.x, p.y).f('uHalf', p.hw, p.hh).f('uAngle', p.angle);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
  }

  private blur(pair: Pair, spread: number) {
    for (let i = 0; i < 2; i++) {
      this.p.blur
        .use()
        .tex('uSrc', 0, pair.read.tex)
        .f('uDir', spread / pair.read.w, 0);
      this.draw(pair.write);
      pair.swap();
      this.p.blur
        .use()
        .tex('uSrc', 0, pair.read.tex)
        .f('uDir', 0, spread / pair.read.h);
      this.draw(pair.write);
      pair.swap();
    }
  }

  /** Summarise the sheet into probeData (rows bottom to top). */
  probe() {
    const gl = this.gl;
    this.p.probe
      .use()
      .tex('uState', 0, this.state.read.tex)
      .f('uTexel', 1 / SIM_W, 1 / SIM_H);
    this.draw(this.probeT);
    gl.readPixels(0, 0, PROBE_W, PROBE_H, gl.RGBA, gl.UNSIGNED_BYTE, this.probeData);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return this.probeData;
  }
}
