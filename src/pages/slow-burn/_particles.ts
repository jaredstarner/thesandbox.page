// Sparks that ride up off the flames and flakes of ash that drop away from
// the char, simulated on the CPU and drawn as point sprites over the scene.

import { Program } from './_gl';

interface Bit {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  size: number;
  spark: boolean;
  seed: number;
}

const MAX = 600;

const VS = `#version 300 es
layout(location = 0) in vec4 aBit;   // x, y (css px), size (css px), heat 0..1
layout(location = 1) in vec2 aMore;  // seed, kind (1 spark, 0 ash)
uniform vec2 uCss;
uniform float uDpr;
out float vHeat;
out float vSeed;
out float vKind;
void main() {
  vec2 p = aBit.xy / uCss * 2.0 - 1.0;
  gl_Position = vec4(p.x, -p.y, 0.0, 1.0);
  gl_PointSize = aBit.z * uDpr;
  vHeat = aBit.w;
  vSeed = aMore.x;
  vKind = aMore.y;
}`;

const FS = `#version 300 es
precision highp float;
in float vHeat;
in float vSeed;
in float vKind;
out vec4 o;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  if (vKind > 0.5) {
    float r = dot(q, q);
    float a = exp(-r * 3.2) * vHeat;
    vec3 c = mix(vec3(1.0, 0.25, 0.03), vec3(1.0, 0.75, 0.35), vHeat);
    o = vec4(c * a * 1.6, 0.0);
  } else {
    // An irregular flake: a lumpy outline from the seed.
    float ang = atan(q.y, q.x);
    float rim = 0.65 + 0.25 * sin(ang * 3.0 + vSeed * 6.3) + 0.12 * sin(ang * 5.0 + vSeed * 17.0);
    float a = 1.0 - smoothstep(rim - 0.15, rim, length(q));
    // Paper ash: some flakes black char, most a soft grey.
    vec3 c = mix(vec3(0.04, 0.037, 0.034), vec3(0.42, 0.4, 0.38), smoothstep(0.25, 0.9, fract(vSeed * 7.31)));
    c += vec3(0.9, 0.22, 0.02) * vHeat * (1.0 - smoothstep(0.0, rim, length(q)));
    o = vec4(c * a, a * 0.92);
  }
}`;

export class Particles {
  private bits: Bit[] = [];
  private readonly prog: Program;
  private readonly vao: WebGLVertexArrayObject | null;
  private readonly buf: WebGLBuffer | null;
  private readonly more: WebGLBuffer | null;
  private readonly data = new Float32Array(MAX * 4);
  private readonly moreData = new Float32Array(MAX * 2);

  constructor(private readonly gl: WebGL2RenderingContext) {
    this.prog = new Program(gl, VS, FS, 'particles');
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    this.buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
    this.more = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.more);
    gl.bufferData(gl.ARRAY_BUFFER, this.moreData.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
  }

  get count() {
    return this.bits.length;
  }

  clear() {
    this.bits = [];
  }

  spark(x: number, y: number, scale: number) {
    if (this.bits.length >= MAX) return;
    this.bits.push({
      x,
      y,
      vx: (Math.random() - 0.5) * 50 * scale,
      vy: -(70 + Math.random() * 120) * scale,
      age: 0,
      life: 0.5 + Math.random() * 1.1,
      size: (2.2 + Math.random() * 2.4) * Math.max(scale, 0.6),
      spark: true,
      seed: Math.random(),
    });
  }

  ash(x: number, y: number, scale: number, hot: boolean) {
    if (this.bits.length >= MAX) return;
    this.bits.push({
      x,
      y,
      vx: (Math.random() - 0.5) * 30 * scale,
      vy: -(10 + Math.random() * 40) * scale,
      age: hot ? 0 : 0.6,
      life: 3 + Math.random() * 4,
      size: (3 + Math.random() * 6) * Math.max(scale, 0.6),
      spark: false,
      seed: Math.random(),
    });
  }

  step(dt: number, scale: number, height: number) {
    const keep: Bit[] = [];
    for (const b of this.bits) {
      b.age += dt;
      if (b.age > b.life || b.y > height + 20) continue;
      if (b.spark) {
        b.vx += (Math.random() - 0.5) * 260 * dt * scale;
        b.vy -= 40 * dt * scale;
        b.vx *= Math.exp(-1.5 * dt);
      } else {
        // Ash: lifted by the heat at first, then it flutters down.
        b.vy += (55 * scale - b.vy) * Math.min(1, dt * 0.9);
        b.vx += Math.sin(b.age * (2 + b.seed * 3) + b.seed * 9) * 40 * dt * scale;
        b.vx *= Math.exp(-0.8 * dt);
      }
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      keep.push(b);
    }
    this.bits = keep;
  }

  render(cssW: number, cssH: number, gridW: number, gridH: number) {
    const gl = this.gl;
    const n = Math.min(this.bits.length, MAX);
    if (n === 0) return;
    let ashN = 0;
    // Ash first (blended), sparks after (added); sort by kind into one buffer.
    const ordered = this.bits.filter((b) => !b.spark).concat(this.bits.filter((b) => b.spark));
    for (let i = 0; i < n; i++) {
      const b = ordered[i];
      const t = b.age / b.life;
      const heat = b.spark ? Math.max(0, 1 - t) : Math.max(0, 1 - b.age / 0.6);
      this.data.set([b.x, b.y, b.size * (b.spark ? 1 - t * 0.5 : 1), heat], i * 4);
      this.moreData.set([b.seed, b.spark ? 1 : 0], i * 2);
      if (!b.spark) ashN++;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.data, 0, n * 4);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.more);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.moreData, 0, n * 2);
    this.prog
      .use()
      .f('uCss', cssW, cssH)
      .f('uDpr', gridW / cssW);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, gridW, gridH);
    gl.bindVertexArray(this.vao);
    gl.enable(gl.BLEND);
    if (ashN > 0) {
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.drawArrays(gl.POINTS, 0, ashN);
    }
    if (n - ashN > 0) {
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.drawArrays(gl.POINTS, ashN, n - ashN);
    }
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
  }
}
