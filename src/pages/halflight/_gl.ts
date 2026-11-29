// The renderer: one full-screen triangle per pass. The scene renders at a
// reduced resolution into a half-float target, a mip chain blooms it, and the
// composite scales it up to the canvas with shafts, tone mapping, and grain.

import type { Program } from './_song';
import { COMPOSITE, DOWNSAMPLE, PREFILTER, SCENES, UPSAMPLE, VERTEX } from './_shaders';

export interface FrameInput {
  program: Program;
  mode: number;
  t: number;
  local: number;
  kick: number;
  clap: number;
  hat: number;
  claps: number;
  beat: number;
  lift: number;
  camPos: [number, number, number];
  camTarget: [number, number, number];
  roll: number;
  focal: number;
  sun: [number, number, number];
  exposure: number;
  bloom: number;
  fade: number;
  flash: number;
  sunUV: [number, number] | null;
  rays: number;
  rayCol: [number, number, number];
}

interface Target {
  fb: WebGLFramebuffer;
  tex: WebGLTexture;
  w: number;
  h: number;
}

interface Prog {
  p: WebGLProgram;
  u: Map<string, WebGLUniformLocation | null>;
  vs: WebGLShader;
  fs: WebGLShader;
}

const BLOOM_LEVELS = 6;
const PROGRAMS: Program[] = ['orb', 'colonnade', 'engine', 'monolith'];

export class Renderer {
  readonly gl: WebGL2RenderingContext;
  private scenes = new Map<Program, Prog>();
  private post: Record<'prefilter' | 'down' | 'up' | 'composite', Prog | null> = {
    prefilter: null,
    down: null,
    up: null,
    composite: null,
  };
  private scene: Target | null = null;
  private bloom: Target[] = [];
  /** Whether the scene renders to a float target; without one there is no bloom. */
  readonly half: boolean;
  private vao: WebGLVertexArrayObject;
  outW = 1;
  outH = 1;
  sceneScale = 0.6;

  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', {
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      powerPreference: 'high-performance',
    });
    if (!gl) throw new Error('no-webgl2');
    this.gl = gl;
    this.half = !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float');
    const vao = gl.createVertexArray();
    const buf = gl.createBuffer();
    if (!vao || !buf) throw new Error('no-webgl2');
    this.vao = vao;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  }

  /** Compile every program, reporting progress; uses parallel compile where the browser has it. */
  async compile(onProgress: (f: number) => void): Promise<void> {
    const gl = this.gl;
    const par = gl.getExtension('KHR_parallel_shader_compile');
    const list: { key: string; src: string }[] = [
      ...PROGRAMS.map((k) => ({ key: k, src: this.half ? SCENES[k] : withPack(SCENES[k]) })),
      { key: 'prefilter', src: PREFILTER },
      { key: 'down', src: DOWNSAMPLE },
      { key: 'up', src: UPSAMPLE },
      { key: 'composite', src: COMPOSITE },
    ];
    const pending = list.map(({ key, src }) => ({ key, prog: this.build(src) }));
    const done = new Set<string>();
    const total = pending.length;
    const finish = (key: string, prog: Prog) => {
      this.check(prog, key);
      if ((PROGRAMS as string[]).includes(key)) this.scenes.set(key as Program, prog);
      else this.post[key as keyof typeof this.post] = prog;
      done.add(key);
      onProgress(done.size / total);
    };
    if (par) {
      const COMPLETION = 0x91b1;
      while (done.size < total) {
        for (const { key, prog } of pending) {
          if (done.has(key)) continue;
          if (gl.getProgramParameter(prog.p, COMPLETION)) finish(key, prog);
        }
        if (done.size < total) await new Promise((r) => setTimeout(r, 30));
      }
    } else {
      for (const { key, prog } of pending) {
        finish(key, prog);
        await new Promise((r) => setTimeout(r, 0));
      }
    }
  }

  private build(fsrc: string): Prog {
    const gl = this.gl;
    const vs = gl.createShader(gl.VERTEX_SHADER);
    const fs = gl.createShader(gl.FRAGMENT_SHADER);
    const p = gl.createProgram();
    if (!vs || !fs || !p) throw new Error('shader');
    gl.shaderSource(vs, VERTEX);
    gl.compileShader(vs);
    gl.shaderSource(fs, fsrc);
    gl.compileShader(fs);
    gl.attachShader(p, vs);
    gl.attachShader(p, fs);
    gl.bindAttribLocation(p, 0, 'aPos');
    gl.linkProgram(p);
    return { p, u: new Map(), vs, fs };
  }

  private check(prog: Prog, key: string) {
    const gl = this.gl;
    if (!gl.getProgramParameter(prog.p, gl.LINK_STATUS)) {
      const log = gl.getShaderInfoLog(prog.fs) || gl.getProgramInfoLog(prog.p) || 'unknown';
      console.error(`halflight: ${key} failed to compile\n${log}`);
      throw new Error(`shader:${key}`);
    }
  }

  private loc(prog: Prog, name: string): WebGLUniformLocation | null {
    let l = prog.u.get(name);
    if (l === undefined) {
      l = this.gl.getUniformLocation(prog.p, name);
      prog.u.set(name, l);
    }
    return l;
  }

  private target(w: number, h: number): Target {
    const gl = this.gl;
    const tex = gl.createTexture();
    const fb = gl.createFramebuffer();
    if (!tex || !fb) throw new Error('target');
    gl.bindTexture(gl.TEXTURE_2D, tex);
    if (this.half) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { fb, tex, w, h };
  }

  private free(t: Target | null) {
    if (!t) return;
    this.gl.deleteTexture(t.tex);
    this.gl.deleteFramebuffer(t.fb);
  }

  /** Size the canvas to its box and rebuild the targets when the size or scale changes. */
  resize(cssW: number, cssH: number, dpr: number, scale: number) {
    const outW = Math.max(2, Math.round(cssW * dpr));
    const outH = Math.max(2, Math.round(cssH * dpr));
    const sw = Math.max(2, Math.round(outW * scale));
    const sh = Math.max(2, Math.round(outH * scale));
    if (this.scene && outW === this.outW && outH === this.outH && sw === this.scene.w && sh === this.scene.h) return;
    this.canvas.width = outW;
    this.canvas.height = outH;
    this.outW = outW;
    this.outH = outH;
    this.sceneScale = scale;
    this.free(this.scene);
    this.bloom.forEach((b) => this.free(b));
    this.scene = this.target(sw, sh);
    this.bloom = [];
    let w = sw;
    let h = sh;
    for (let i = 0; i < BLOOM_LEVELS; i++) {
      w = Math.max(1, w >> 1);
      h = Math.max(1, h >> 1);
      this.bloom.push(this.target(w, h));
    }
  }

  render(f: FrameInput) {
    const gl = this.gl;
    const prog = this.scenes.get(f.program);
    const { prefilter, down, up, composite } = this.post;
    if (!prog || !prefilter || !down || !up || !composite || !this.scene) return;
    gl.bindVertexArray(this.vao);
    gl.disable(gl.BLEND);

    // Scene.
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.scene.fb);
    gl.viewport(0, 0, this.scene.w, this.scene.h);
    gl.useProgram(prog.p);
    gl.uniform2f(this.loc(prog, 'uRes'), this.scene.w, this.scene.h);
    gl.uniform1f(this.loc(prog, 'uT'), f.t);
    gl.uniform1f(this.loc(prog, 'uL'), f.local);
    gl.uniform1f(this.loc(prog, 'uMode'), f.mode);
    gl.uniform1f(this.loc(prog, 'uKick'), f.kick);
    gl.uniform1f(this.loc(prog, 'uClap'), f.clap);
    gl.uniform1f(this.loc(prog, 'uHat'), f.hat);
    gl.uniform1f(this.loc(prog, 'uClaps'), f.claps);
    gl.uniform1f(this.loc(prog, 'uBeat'), f.beat);
    gl.uniform1f(this.loc(prog, 'uLift'), f.lift);
    gl.uniform3fv(this.loc(prog, 'uCamPos'), f.camPos);
    gl.uniform3fv(this.loc(prog, 'uCamTarget'), f.camTarget);
    gl.uniform1f(this.loc(prog, 'uRoll'), f.roll);
    gl.uniform1f(this.loc(prog, 'uFocal'), f.focal);
    gl.uniform3fv(this.loc(prog, 'uSun'), f.sun);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Bloom: threshold into the first level, then down the chain and back up.
    const pass = (p: Prog, src: Target, dst: Target, extra?: () => void) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fb);
      gl.viewport(0, 0, dst.w, dst.h);
      gl.useProgram(p.p);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, src.tex);
      gl.uniform1i(this.loc(p, 'uTex'), 0);
      gl.uniform2f(this.loc(p, 'uTexel'), 1 / src.w, 1 / src.h);
      gl.uniform2f(this.loc(p, 'uOut'), dst.w, dst.h);
      extra?.();
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    pass(prefilter, this.scene, this.bloom[0], () => gl.uniform1f(this.loc(prefilter, 'uThreshold'), 1.0));
    for (let i = 0; i < BLOOM_LEVELS - 1; i++) pass(down, this.bloom[i], this.bloom[i + 1]);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = BLOOM_LEVELS - 1; i > 0; i--) {
      pass(up, this.bloom[i], this.bloom[i - 1], () => gl.uniform1f(this.loc(up, 'uRadius'), 1.0));
    }
    gl.disable(gl.BLEND);

    // Composite to the canvas.
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.outW, this.outH);
    gl.useProgram(composite.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.scene.tex);
    gl.uniform1i(this.loc(composite, 'uScene'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.bloom[0].tex);
    gl.uniform1i(this.loc(composite, 'uBloom'), 1);
    gl.uniform2f(this.loc(composite, 'uOut'), this.outW, this.outH);
    gl.uniform1f(this.loc(composite, 'uTime'), f.t);
    gl.uniform1f(this.loc(composite, 'uExposure'), f.exposure);
    gl.uniform1f(this.loc(composite, 'uBloomAmt'), f.bloom);
    gl.uniform1f(this.loc(composite, 'uFade'), f.fade);
    gl.uniform1f(this.loc(composite, 'uFlash'), f.flash);
    gl.uniform2f(this.loc(composite, 'uSunUV'), f.sunUV?.[0] ?? 0.5, f.sunUV?.[1] ?? 0.5);
    gl.uniform1f(this.loc(composite, 'uRays'), f.sunUV ? f.rays : 0);
    gl.uniform3fv(this.loc(composite, 'uRayCol'), f.rayCol);
    gl.uniform1f(this.loc(composite, 'uPacked'), this.half ? 0 : 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.activeTexture(gl.TEXTURE0);
  }

  /** Block until the GPU has drawn the last frame (for timing in checks): a pixel read waits for it. */
  sync() {
    const px = new Uint8Array(4);
    this.gl.readPixels(0, 0, 1, 1, this.gl.RGBA, this.gl.UNSIGNED_BYTE, px);
  }
}

/** Without float targets the scene packs HDR colour as c / (1 + c) into 8 bits. */
function withPack(src: string): string {
  return src.replace(
    'void main() { fragColor = render(gl_FragCoord.xy); }',
    'void main() { vec4 c = render(gl_FragCoord.xy); fragColor = vec4(c.rgb / (1.0 + c.rgb), clamp(c.a, 0.0, 1.0)); }',
  );
}
