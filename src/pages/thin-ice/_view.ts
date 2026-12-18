// Draws the lake with WebGL2: the world upside down into a mirror, then the sky
// and the ice in one pass, then everything that stands or cracks on top of it.
import { NX, NZ, WORLD_X, WORLD_Z, type Lake, type Tree } from './_lake';
import { buildTimber, paintNoise, paintTrees, type Timber } from './_props';
import {
  AURORA_FRAG,
  BLUR_FRAG,
  FULL_VERT,
  POST_FRAG,
  RIBBON_FRAG,
  RIBBON_VERT,
  SCENE_FRAG,
  SOLID_FRAG,
  SOLID_VERT,
  SPRITE_FRAG,
  SPRITE_VERT,
  TREE_FRAG,
  TREE_VERT,
} from './_shaders';

type GL = WebGL2RenderingContext;

export interface Camera {
  x: number;
  y: number;
  z: number;
  heading: number;
  pitch: number;
  roll: number;
  /** Vertical field of view, radians. */
  fov: number;
}

export interface Look {
  time: number;
  /** 0 last light, 1 full night. */
  night: number;
  /** Northern lights, 0..1. */
  glow: number;
  lamp: number;
  /** Azimuth of the sunset as a unit vector. */
  sun: [number, number];
  /** Hole broken in the ice: x, z, radius. Radius 0 for none. */
  hole: [number, number, number];
  /** 0 above water, 1 under. */
  wet: number;
}

export interface Ribbon {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  /** Metres along the whole crack at each end. */
  u0: number;
  u1: number;
  born: number;
  /** How fast it runs, m/s. */
  speed: number;
  /** Metres it goes down into the ice; 0 for a scratch. */
  depth: number;
  bright: number;
  flash: number;
  /** Half width at the surface, metres. */
  width: number;
}

export interface Sprite {
  x: number;
  y: number;
  z: number;
  size: number;
  r: number;
  g: number;
  b: number;
  /** 0 adds light, up to 1 covers, 2 is a solid disc; below 0 covers, lying flat like mist. */
  a: number;
}

interface Program {
  id: WebGLProgram;
  at: Map<string, WebGLUniformLocation>;
}

interface Target {
  tex: WebGLTexture;
  fbo: WebGLFramebuffer;
  w: number;
  h: number;
}

const MAX_RIBBONS = 6000;
const MAX_SPRITES = 260;

export class View {
  readonly gl: GL;
  /** Share of full resolution being drawn; falls on slow machines. */
  scale = 1;
  timber: Timber | null = null;
  private programs: Record<'scene' | 'aurora' | 'ribbon' | 'tree' | 'solid' | 'sprite' | 'blur' | 'post', Program>;
  private targets: Partial<Record<'scene' | 'mirror' | 'aurora' | 'bloomA' | 'bloomB', Target>> = {};
  private depth: WebGLRenderbuffer;
  private mirrorDepth: WebGLRenderbuffer;
  private empty: WebGLVertexArrayObject;
  private textures: Record<'noise' | 'trees' | 'field', WebGLTexture>;
  private ribbonBuffer: WebGLBuffer;
  private ribbonArray: WebGLVertexArrayObject;
  private ribbonData = new Float32Array(MAX_RIBBONS * 12);
  private ribbonNext = 0;
  private ribbonCount = 0;
  private ribbonDirty: [number, number] | null = null;
  private treeBuffer: WebGLBuffer;
  private treeArray: WebGLVertexArrayObject;
  private trees: (Tree & { d: number })[] = [];
  private treesSorted = -1;
  private solidBuffer: WebGLBuffer;
  private solidArray: WebGLVertexArrayObject;
  private solidCount = 0;
  private spriteBuffer: WebGLBuffer;
  private spriteArray: WebGLVertexArrayObject;
  private spriteData = new Float32Array(MAX_SPRITES * 8);
  private frames = 0;
  private width = 0;
  private height = 0;

  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('The lake needs WebGL2, which this browser has turned off or does not have.');
    if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float'))
      throw new Error('The lake needs a graphics card that can draw to half-float textures.');
    this.gl = gl;
    this.programs = {
      scene: this.compile(FULL_VERT, SCENE_FRAG),
      aurora: this.compile(FULL_VERT, AURORA_FRAG),
      ribbon: this.compile(RIBBON_VERT, RIBBON_FRAG),
      tree: this.compile(TREE_VERT, TREE_FRAG),
      solid: this.compile(SOLID_VERT, SOLID_FRAG),
      sprite: this.compile(SPRITE_VERT, SPRITE_FRAG),
      blur: this.compile(FULL_VERT, BLUR_FRAG),
      post: this.compile(FULL_VERT, POST_FRAG),
    };
    this.empty = gl.createVertexArray()!;
    this.depth = gl.createRenderbuffer()!;
    this.mirrorDepth = gl.createRenderbuffer()!;

    const noise = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, noise);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 256, 0, gl.RGBA, gl.UNSIGNED_BYTE, paintNoise());
    this.filter(gl.REPEAT, true);
    const trees = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, trees);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, paintTrees());
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    this.filter(gl.CLAMP_TO_EDGE, true);
    this.textures = { noise, trees, field: gl.createTexture()! };

    const instanced = (stride: number, count: number, bytes: number): [WebGLBuffer, WebGLVertexArrayObject] => {
      const array = gl.createVertexArray()!;
      const buffer = gl.createBuffer()!;
      gl.bindVertexArray(array);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      if (bytes) gl.bufferData(gl.ARRAY_BUFFER, bytes, gl.DYNAMIC_DRAW);
      for (let i = 0; i < count; i++) {
        gl.enableVertexAttribArray(i);
        gl.vertexAttribPointer(i, 4, gl.FLOAT, false, stride, i * 16);
        gl.vertexAttribDivisor(i, 1);
      }
      gl.bindVertexArray(null);
      return [buffer, array];
    };
    [this.ribbonBuffer, this.ribbonArray] = instanced(48, 3, this.ribbonData.byteLength);
    [this.treeBuffer, this.treeArray] = instanced(16, 1, 0);
    [this.spriteBuffer, this.spriteArray] = instanced(32, 2, this.spriteData.byteLength);
    this.solidBuffer = gl.createBuffer()!;
    this.solidArray = gl.createVertexArray()!;
    gl.bindVertexArray(this.solidArray);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.solidBuffer);
    for (const [i, size, at] of [
      [0, 3, 0],
      [1, 3, 12],
      [2, 4, 24],
    ]) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, size, gl.FLOAT, false, 40, at);
    }
    gl.bindVertexArray(null);
    this.targets.aurora = this.target(1024, 192);
    gl.bindTexture(gl.TEXTURE_2D, this.targets.aurora.tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  }

  private compile(vert: string, frag: string): Program {
    const { gl } = this;
    const id = gl.createProgram()!;
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vert],
      [gl.FRAGMENT_SHADER, frag],
    ] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost())
        throw new Error(`Shader: ${gl.getShaderInfoLog(shader)}`);
      gl.attachShader(id, shader);
    }
    gl.linkProgram(id);
    if (!gl.getProgramParameter(id, gl.LINK_STATUS) && !gl.isContextLost())
      throw new Error(`Link: ${gl.getProgramInfoLog(id)}`);
    const at = new Map<string, WebGLUniformLocation>();
    const count = gl.getProgramParameter(id, gl.ACTIVE_UNIFORMS) as number;
    for (let i = 0; i < count; i++) {
      const { name } = gl.getActiveUniform(id, i)!;
      at.set(name, gl.getUniformLocation(id, name)!);
    }
    return { id, at };
  }

  /** Sampling for the texture bound now. */
  private filter(wrap: number, mips: boolean) {
    const { gl } = this;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    if (mips) gl.generateMipmap(gl.TEXTURE_2D);
  }

  private target(w: number, h: number): Target {
    const { gl } = this;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    this.filter(gl.CLAMP_TO_EDGE, false);
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { tex, fbo, w, h };
  }

  private resize() {
    const { gl, canvas } = this;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const full = Math.min(dpr, Math.sqrt(2.6e6 / Math.max(canvas.clientWidth * canvas.clientHeight, 1)));
    const w = Math.max(Math.round(canvas.clientWidth * full * this.scale), 2);
    const h = Math.max(Math.round(canvas.clientHeight * full * this.scale), 2);
    if (w === this.width && h === this.height) return;
    this.width = canvas.width = w;
    this.height = canvas.height = h;
    for (const name of ['scene', 'mirror', 'bloomA', 'bloomB'] as const) {
      const old = this.targets[name];
      if (!old) continue;
      gl.deleteTexture(old.tex);
      gl.deleteFramebuffer(old.fbo);
    }
    const part = (k: number) => this.target(Math.max(Math.round(w * k), 2), Math.max(Math.round(h * k), 2));
    const deep = (target: Target, buffer: WebGLRenderbuffer) => {
      gl.bindRenderbuffer(gl.RENDERBUFFER, buffer);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, target.w, target.h);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, buffer);
      return target;
    };
    this.targets.scene = deep(part(1), this.depth);
    this.targets.mirror = deep(part(0.75), this.mirrorDepth);
    this.targets.bloomA = part(0.25);
    this.targets.bloomB = part(0.25);
  }

  /** Change lakes. */
  setLake(lake: Lake) {
    const { gl } = this;
    gl.bindTexture(gl.TEXTURE_2D, this.textures.field);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, NX, NZ, 0, gl.RGBA, gl.FLOAT, lake.field);
    this.filter(gl.CLAMP_TO_EDGE, false);
    this.trees = lake.trees.map((t) => ({ ...t, d: 0 }));
    this.treesSorted = -1;
    this.timber = buildTimber(lake);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.solidBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.timber.data, gl.STATIC_DRAW);
    this.solidCount = this.timber.data.length / 10;
    this.ribbonNext = 0;
    this.ribbonCount = 0;
    this.ribbonDirty = null;
  }

  /** Add a piece of crack or a scratch. The oldest go when there is no room. */
  addRibbon(r: Ribbon) {
    const i = this.ribbonNext;
    this.ribbonData.set(
      [r.ax, r.az, r.bx, r.bz, r.u0, r.u1, r.born, r.speed, r.depth, r.bright, r.flash, r.width],
      i * 12,
    );
    this.ribbonNext = (i + 1) % MAX_RIBBONS;
    this.ribbonCount = Math.max(this.ribbonCount, i + 1);
    const d = this.ribbonDirty;
    this.ribbonDirty = d ? [Math.min(d[0], i), Math.max(d[1], i)] : [i, i];
  }

  private sortTrees(cam: Camera, time: number) {
    if (this.treesSorted >= 0 && Math.abs(time - this.treesSorted) < 0.35) return;
    this.treesSorted = time;
    const { gl, trees } = this;
    for (const t of trees) t.d = (t.x - cam.x) ** 2 + (t.z - cam.z) ** 2;
    trees.sort((a, b) => b.d - a.d);
    const data = new Float32Array(trees.length * 4);
    trees.forEach((t, i) => data.set([t.x, t.z, t.h, t.kind], i * 4));
    gl.bindBuffer(gl.ARRAY_BUFFER, this.treeBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
  }

  private use(program: Program, cam: Camera, look: Look, flip: number, height: number) {
    const { gl } = this;
    gl.useProgram(program.id);
    const set = (name: string, ...v: number[]) => {
      const at = program.at.get(name);
      if (!at) return;
      if (v.length === 1) gl.uniform1f(at, v[0]);
      else if (v.length === 2) gl.uniform2f(at, v[0], v[1]);
      else gl.uniform3f(at, v[0], v[1], v[2]);
    };
    const ch = Math.cos(cam.heading);
    const sh = Math.sin(cam.heading);
    const cp = Math.cos(cam.pitch);
    const sp = Math.sin(cam.pitch);
    const cr = Math.cos(cam.roll);
    const sr = Math.sin(cam.roll);
    const right = [-sh, 0, ch];
    const up = [-ch * sp, cp, -sh * sp];
    const tan = Math.tan(cam.fov / 2);
    set('uCam', cam.x, cam.y, cam.z);
    set('uF', ch * cp, sp, sh * cp);
    set('uR', ...right.map((v, i) => v * cr + up[i] * sr));
    set('uU', ...up.map((v, i) => v * cr - right[i] * sr));
    set('uTan', (tan * this.width) / this.height, tan);
    set('uFlip', flip);
    set('uPx', (2 * tan) / height);
    set('uTime', look.time);
    set('uNight', look.night);
    set('uSun', ...look.sun);
    const day = (1 - look.night) ** 2;
    set(
      'uAmb',
      0.0052 + 0.062 * day + 0.004 * look.glow,
      0.0082 + 0.092 * day + 0.0105 * look.glow,
      0.0155 + 0.135 * day + 0.009 * look.glow,
    );
    set('uLamp', look.lamp);
    set('uLantern', ...(this.timber?.lantern ?? [0, 0, 0]));
    set('uGlow', look.glow);
    set('uWorld', WORLD_X, WORLD_Z);
    set('uHole', ...look.hole);
    const mirror = this.targets.mirror!;
    set('uMirrorPx', 0.5 / mirror.w, 0.5 / mirror.h);
    const bind = (name: string, unit: number, tex: WebGLTexture) => {
      const at = program.at.get(name);
      if (!at) return;
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(at, unit);
    };
    bind('uNoise', 0, this.textures.noise);
    if (program !== this.programs.aurora) bind('uAurora', 1, this.targets.aurora!.tex);
    bind('uField', 2, this.textures.field);
    bind('uTrees', 3, this.textures.trees);
    // While the mirror is being drawn it can't be looked into.
    bind('uMirror', 4, flip > 0 ? mirror.tex : this.textures.noise);
  }

  private world(cam: Camera, look: Look, flip: number, target: Target, sprites: number) {
    const { gl, programs } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    gl.viewport(0, 0, target.w, target.h);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    this.use(programs.scene, cam, look, flip, target.h);
    gl.bindVertexArray(this.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (flip > 0 && this.ribbonCount) {
      gl.enable(gl.BLEND);
      this.use(programs.ribbon, cam, look, flip, target.h);
      gl.bindVertexArray(this.ribbonArray);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.ribbonCount);
      gl.disable(gl.BLEND);
    }

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    this.use(programs.solid, cam, look, flip, target.h);
    gl.bindVertexArray(this.solidArray);
    gl.drawArrays(gl.TRIANGLES, 0, this.solidCount);

    gl.enable(gl.BLEND);
    gl.depthMask(false);
    this.use(programs.tree, cam, look, flip, target.h);
    gl.bindVertexArray(this.treeArray);
    gl.uniform1f(programs.tree.at.get('uSolid')!, 0);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.trees.length);
    // Once more for depth alone, so a lamp behind the wood stays behind it.
    gl.uniform1f(programs.tree.at.get('uSolid')!, 1);
    gl.colorMask(false, false, false, false);
    gl.depthMask(true);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.trees.length);
    gl.colorMask(true, true, true, true);
    gl.depthMask(false);
    if (sprites) {
      this.use(programs.sprite, cam, look, flip, target.h);
      gl.bindVertexArray(this.spriteArray);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, sprites);
    }
    gl.depthMask(true);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
  }

  draw(cam: Camera, look: Look, sprites: Sprite[]) {
    const { gl, programs } = this;
    if (gl.isContextLost()) return;
    this.resize();
    this.sortTrees(cam, look.time);
    const { scene, mirror, aurora, bloomA, bloomB } = this.targets as Record<keyof typeof this.targets, Target>;

    if (this.ribbonDirty) {
      const [a, b] = this.ribbonDirty;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.ribbonBuffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, a * 48, this.ribbonData, a * 12, (b - a + 1) * 12);
      this.ribbonDirty = null;
    }
    const shown = Math.min(sprites.length, MAX_SPRITES);
    for (let i = 0; i < shown; i++) {
      const s = sprites[i];
      this.spriteData.set([s.x, s.y, s.z, s.size, s.r, s.g, s.b, s.a], i * 8);
    }
    if (shown) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.spriteBuffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.spriteData, 0, shown * 8);
    }

    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    // The lights drift slowly; a fresh picture every third frame is plenty.
    if (look.glow > 0.005 && this.frames++ % 3 === 0) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, aurora.fbo);
      gl.viewport(0, 0, aurora.w, aurora.h);
      this.use(programs.aurora, cam, look, 1, aurora.h);
      gl.bindVertexArray(this.empty);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    this.world(cam, look, -1, mirror, shown);
    this.world(cam, look, 1, scene, shown);

    gl.bindVertexArray(this.empty);
    const { at } = programs.blur;
    gl.useProgram(programs.blur.id);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(at.get('uTex')!, 0);
    for (const [from, to, x, y, cut] of [
      [scene, bloomA, 1.6, 0, look.wet > 0 ? 0 : 0.55],
      [bloomA, bloomB, 0, 1.6, 0],
      [bloomB, bloomA, 3.4, 0, 0],
      [bloomA, bloomB, 0, 3.4, 0],
    ] as const) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, to.fbo);
      gl.viewport(0, 0, to.w, to.h);
      gl.bindTexture(gl.TEXTURE_2D, from.tex);
      gl.uniform2f(at.get('uStep')!, x / to.w, y / to.h);
      gl.uniform1f(at.get('uCut')!, cut);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.width, this.height);
    const { post } = programs;
    gl.useProgram(post.id);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, scene.tex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, bloomB.tex);
    gl.uniform1i(post.at.get('uTex')!, 0);
    gl.uniform1i(post.at.get('uBloom')!, 1);
    gl.uniform1f(post.at.get('uExposure')!, 1.5 + 0.9 * look.night);
    gl.uniform1f(post.at.get('uWet')!, look.wet);
    gl.uniform1f(post.at.get('uTime')!, look.time % 1000);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
