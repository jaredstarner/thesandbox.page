// WebGL2 host for the dial shader: sizing, uniforms, one full-screen triangle.

import { DIAL, lineWaveK, rayWaveK, type Pass } from './_patterns';
import { FRAG, VERT } from './_shader';

export interface Coat {
  absorb: [number, number, number];
  scatter: number;
  top: number;
}

export interface Frame {
  passes: Pass[];
  /** Cuts done in each pass; fractional for the cut in progress. */
  done: number[];
  metal: [number, number, number];
  lamp: [number, number, number];
  spin: number;
  cutter: { x: number; y: number; dx: number; dy: number } | null;
  loupe: { x: number; y: number; r: number; mag: number } | null;
  coats: Coat[];
  follow: number;
  glassRough: number;
  frit: number;
  fritColor: [number, number, number];
  heat: number;
  samples: 1 | 4;
}

export interface Layout {
  /** Dial centre and diameter, CSS px, relative to the canvas. */
  cx: number;
  cy: number;
  d: number;
  dpr: number;
  width: number;
  height: number;
}

const FAMILY = { rose: 0, line: 1, ray: 2 } as const;
const SHAPE = { round: 0, pointed: 1, flat: 2 } as const;

export class Dial {
  readonly gl: WebGL2RenderingContext;
  private readonly prog: WebGLProgram;
  private readonly u: Record<string, WebGLUniformLocation | null> = {};
  layout: Layout = { cx: 0, cy: 0, d: 0, dpr: 1, width: 0, height: 0 };

  private constructor(
    readonly canvas: HTMLCanvasElement,
    gl: WebGL2RenderingContext,
    prog: WebGLProgram,
  ) {
    this.gl = gl;
    this.prog = prog;
    const names = [
      'uRes',
      'uDial',
      'uMmPx',
      'uLamp',
      'uLoupe',
      'uSpin',
      'uCutter',
      'uCutterOn',
      'uSamples',
      'uPasses',
      'uA',
      'uB',
      'uC',
      'uMetal',
      'uCoats',
      'uCoat',
      'uScat',
      'uFollow',
      'uGlassRough',
      'uFrit',
      'uFritCol',
      'uHeat',
      'uExposure',
    ];
    for (const n of names) this.u[n] = gl.getUniformLocation(prog, n) ?? gl.getUniformLocation(prog, `${n}[0]`);
  }

  static create(canvas: HTMLCanvasElement): Dial | null {
    const gl = canvas.getContext('webgl2', {
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: 'high-performance',
    });
    if (!gl) return null;
    const compile = (type: number, src: string) => {
      const sh = gl.createShader(type)!;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        console.error(gl.getShaderInfoLog(sh));
        return null;
      }
      return sh;
    };
    const vs = compile(gl.VERTEX_SHADER, VERT);
    const fs = compile(gl.FRAGMENT_SHADER, FRAG);
    if (!vs || !fs) return null;
    const prog = gl.createProgram()!;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.error(gl.getProgramInfoLog(prog));
      return null;
    }
    gl.useProgram(prog);
    gl.bindVertexArray(gl.createVertexArray());
    return new Dial(canvas, gl, prog);
  }

  /** Fit the canvas to its box; the dial takes most of the shorter side. */
  resize(maxDpr = 2): Layout {
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    // Cap the buffer at about 4.2 million pixels: the shader is heavy.
    let dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    const budget = 4.2e6;
    if (w * h * dpr * dpr > budget) dpr = Math.sqrt(budget / (w * h));
    const bw = Math.round(w * dpr);
    const bh = Math.round(h * dpr);
    if (this.canvas.width !== bw || this.canvas.height !== bh) {
      this.canvas.width = bw;
      this.canvas.height = bh;
    }
    const narrow = w < 560;
    const d = Math.min(w * (narrow ? 0.92 : 0.84), h * (narrow ? 0.9 : 0.84));
    this.layout = { cx: w / 2, cy: h * (narrow ? 0.49 : 0.48), d, dpr: bw / w, width: w, height: h };
    return this.layout;
  }

  /** Millimetres on the dial (y up) for a point in CSS px on the canvas. */
  toMm(x: number, y: number): [number, number] {
    const { cx, cy, d } = this.layout;
    const s = (DIAL.radius * 2) / d;
    return [(x - cx) * s, (cy - y) * s];
  }

  draw(f: Frame): void {
    const gl = this.gl;
    const { cx, cy, d, dpr } = this.layout;
    const bw = this.canvas.width;
    const bh = this.canvas.height;
    gl.viewport(0, 0, bw, bh);
    const u = this.u;
    gl.uniform2f(u.uRes, bw, bh);
    gl.uniform2f(u.uDial, cx * dpr, bh - cy * dpr);
    gl.uniform1f(u.uMmPx, (DIAL.radius * 2) / (d * dpr));
    gl.uniform3f(u.uLamp, f.lamp[0], f.lamp[1], f.lamp[2]);
    if (f.loupe) gl.uniform4f(u.uLoupe, f.loupe.x * dpr, bh - f.loupe.y * dpr, f.loupe.r * dpr, f.loupe.mag);
    else gl.uniform4f(u.uLoupe, 0, 0, 0, 1);
    gl.uniform1f(u.uSpin, f.spin);
    if (f.cutter) {
      gl.uniform4f(u.uCutter, f.cutter.x, f.cutter.y, f.cutter.dx, f.cutter.dy);
      gl.uniform1f(u.uCutterOn, 1);
    } else gl.uniform1f(u.uCutterOn, 0);
    gl.uniform1i(u.uSamples, f.samples);

    const A = new Float32Array(8);
    const B = new Float32Array(8);
    const C = new Float32Array(8);
    f.passes.slice(0, 2).forEach((p, j) => {
      A.set([FAMILY[p.family], SHAPE[p.shape], p.lobes, p.rock], j * 4);
      B.set([p.pitch, p.phaseStep, p.angle, p.depth], j * 4);
      const wk = p.family === 'line' ? lineWaveK(p.lobes) : p.family === 'ray' ? rayWaveK(p.lobes) : 0;
      C.set([p.start, p.cuts, f.done[j] ?? 0, wk], j * 4);
    });
    gl.uniform1i(u.uPasses, Math.min(2, f.passes.length));
    gl.uniform4fv(u.uA, A);
    gl.uniform4fv(u.uB, B);
    gl.uniform4fv(u.uC, C);

    gl.uniform3f(u.uMetal, f.metal[0], f.metal[1], f.metal[2]);
    const coat = new Float32Array(24);
    const scat = new Float32Array(6);
    f.coats.slice(0, 6).forEach((c, j) => {
      coat.set([c.absorb[0], c.absorb[1], c.absorb[2], c.top], j * 4);
      scat[j] = c.scatter;
    });
    gl.uniform1i(u.uCoats, Math.min(6, f.coats.length));
    gl.uniform4fv(u.uCoat, coat);
    gl.uniform1fv(u.uScat, scat);
    gl.uniform1f(u.uFollow, f.follow);
    gl.uniform1f(u.uGlassRough, f.glassRough);
    gl.uniform1f(u.uFrit, f.frit);
    gl.uniform3f(u.uFritCol, f.fritColor[0], f.fritColor[1], f.fritColor[2]);
    gl.uniform1f(u.uHeat, f.heat);
    gl.uniform1f(u.uExposure, 1.0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
