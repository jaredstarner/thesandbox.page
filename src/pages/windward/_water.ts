// The sea seen from straight above, in WebGL2: wind waves running downwind,
// puffs darkening and roughening the water as they cross it, lulls left
// glassy, and the sun glittering off wave faces tilted toward it.

import type { Puff } from './_wind';

export const MAX_PUFFS = 24;

const VERT = `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;

const FRAG = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform vec2 uCam;
uniform float uScale;
uniform float uTime;
uniform float uDir;
uniform float uSpeed;
uniform float uGust;
uniform vec4 uPuff[${MAX_PUFFS}];
uniform float uStretch[${MAX_PUFFS}];
uniform int uPuffN;
uniform vec3 uSun;
out vec4 outColor;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float puffField(vec2 p, vec2 along) {
  float f = 0.0;
  for (int i = 0; i < ${MAX_PUFFS}; i++) {
    if (i >= uPuffN) break;
    vec4 q = uPuff[i];
    vec2 d = p - q.xy;
    float a = dot(d, along) / uStretch[i];
    float c = d.x * along.y - d.y * along.x;
    float k = (a * a + c * c) / (q.z * q.z);
    f += q.w * exp(-k * 1.6);
  }
  return f;
}

void main() {
  vec2 frag = gl_FragCoord.xy - 0.5 * uRes;
  vec2 p = uCam + frag / uScale;
  float px = 1.0 / uScale;
  // Air moves toward -(sin, cos) of the direction it comes from.
  vec2 down = -vec2(sin(uDir), cos(uDir));
  vec2 along = -down;
  float rough = clamp(puffField(p, along) / max(uGust * 0.9, 0.05), -1.0, 1.0);
  float wind = uSpeed / 6.0;

  // Wind waves: a fan of directions around downwind, longest first.
  vec2 g = vec2(0.0);
  float crest = 0.0;
  float warp = vnoise(p * 0.035) * 6.2831;
  for (int i = 0; i < 14; i++) {
    float fi = float(i);
    float lambda = 7.5 * pow(0.76, fi);
    float spread = (hash(vec2(fi, 3.1)) - 0.5) * 1.5;
    float a = atan(down.y, down.x) + spread;
    vec2 kd = vec2(cos(a), sin(a));
    float k = 6.2831 / lambda;
    float w = sqrt(9.81 * k);
    float steep = 0.055 * mix(0.6, 1.2, clamp(wind, 0.0, 1.5));
    float small = smoothstep(2.2, 0.4, lambda);
    steep *= 1.0 + small * (rough > 0.0 ? rough * 1.8 : rough * 0.85);
    float amp = steep / k;
    float fade = smoothstep(2.5, 5.0, lambda / px);
    float ph = dot(kd, p) * k - w * uTime + warp * (0.3 + fi * 0.21) + hash(vec2(fi, 7.7)) * 6.2831;
    g += kd * (amp * k * cos(ph) * fade);
    crest += sin(ph) * fade * (lambda < 3.0 ? 0.12 : 0.0);
  }
  // Cat's paws: fine ripples where a puff is landing.
  float cp = max(rough, 0.0);
  if (cp > 0.01 && px < 0.12) {
    vec2 q = p * 3.1 + down * uTime * 1.6;
    float e = 0.08;
    float n0 = vnoise(q);
    float nx = vnoise(q + vec2(e, 0.0));
    float ny = vnoise(q + vec2(0.0, e));
    g += vec2(nx - n0, ny - n0) / e * 0.05 * cp * smoothstep(0.12, 0.05, px);
  }

  vec3 n = normalize(vec3(-g, 1.0));
  vec3 v = vec3(0.0, 0.0, 1.0);
  float fres = 0.02 + 0.98 * pow(1.0 - n.z, 5.0);
  vec3 r = reflect(-v, n);
  vec3 sky = mix(vec3(0.76, 0.86, 0.93), vec3(0.32, 0.53, 0.78), clamp(r.z, 0.0, 1.0));

  float big = vnoise(p * 0.006) * 0.6 + vnoise(p * 0.019) * 0.4;
  vec3 deep = mix(vec3(0.020, 0.170, 0.250), vec3(0.030, 0.245, 0.330), big);
  deep *= 1.0 - 0.42 * max(rough, 0.0);
  deep = mix(deep, deep * vec3(1.12, 1.2, 1.22), max(-rough, 0.0) * 0.8);
  float lit = 0.78 + 0.5 * max(dot(n, uSun), 0.0) - 0.28 * (1.0 - n.z) * 6.0;
  vec3 col = deep * lit * (1.0 - fres) + sky * fres;

  // Sun glitter on facets tilted to the sun, sharper on glassy water.
  vec3 h = normalize(uSun + v);
  float nh = max(dot(n, h), 0.0);
  float sharp = mix(1400.0, 500.0, clamp(rough * 0.5 + 0.5, 0.0, 1.0));
  col += vec3(1.0, 0.95, 0.84) * (pow(nh, sharp) * 14.0 + pow(nh, 90.0) * 0.06);

  // Whitecaps in a fresh breeze, mostly inside puffs.
  float cap = smoothstep(0.38, 0.5, crest + 0.2 * vnoise(p * 1.7 - down * uTime)) * smoothstep(5.8, 8.5, uSpeed * (1.0 + max(rough, 0.0) * 0.6));
  col = mix(col, vec3(0.9, 0.94, 0.95), cap * 0.55);

  col = 1.0 - exp(-col * 1.25);
  outColor = vec4(pow(col, vec3(0.96)), 1.0);
}`;

export interface WaterView {
  /** World point at the centre of the canvas, metres. */
  cx: number;
  cy: number;
  /** CSS pixels per metre. */
  scale: number;
}

export class Water {
  readonly ok: boolean;
  private gl: WebGL2RenderingContext | null = null;
  private prog: WebGLProgram | null = null;
  private loc: Record<string, WebGLUniformLocation | null> = {};
  private puffBuf = new Float32Array(MAX_PUFFS * 4);
  private stretchBuf = new Float32Array(MAX_PUFFS);
  readonly canvas: HTMLCanvasElement;
  dpr = 1;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true });
    if (!gl) {
      this.ok = false;
      return;
    }
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s));
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.error(gl.getProgramInfoLog(prog));
      this.ok = false;
      return;
    }
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const a = gl.getAttribLocation(prog, 'aPos');
    gl.enableVertexAttribArray(a);
    gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    for (const name of ['uRes', 'uCam', 'uScale', 'uTime', 'uDir', 'uSpeed', 'uGust', 'uPuff', 'uStretch', 'uPuffN', 'uSun']) {
      this.loc[name] = gl.getUniformLocation(prog, name);
    }
    this.gl = gl;
    this.prog = prog;
    this.ok = true;
  }

  resize(w: number, h: number, dpr: number): void {
    this.dpr = dpr;
    this.canvas.width = Math.max(1, Math.round(w * dpr));
    this.canvas.height = Math.max(1, Math.round(h * dpr));
  }

  draw(view: WaterView, t: number, dir: number, speed: number, gust: number, puffs: Puff[], sun: [number, number, number]): void {
    const gl = this.gl;
    if (!gl || !this.prog) return;
    const n = Math.min(MAX_PUFFS, puffs.length);
    for (let i = 0; i < n; i++) {
      const p = puffs[i];
      const fade = Math.min(1, p.age / 12);
      this.puffBuf.set([p.x, p.y, p.r, p.s * fade], i * 4);
      this.stretchBuf[i] = p.stretch;
    }
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(this.prog);
    const L = this.loc;
    gl.uniform2f(L.uRes, this.canvas.width, this.canvas.height);
    gl.uniform2f(L.uCam, view.cx, view.cy);
    gl.uniform1f(L.uScale, view.scale * this.dpr);
    gl.uniform1f(L.uTime, t);
    gl.uniform1f(L.uDir, dir);
    gl.uniform1f(L.uSpeed, speed);
    gl.uniform1f(L.uGust, gust);
    gl.uniform4fv(L.uPuff, this.puffBuf);
    gl.uniform1fv(L.uStretch, this.stretchBuf);
    gl.uniform1i(L.uPuffN, n);
    gl.uniform3f(L.uSun, sun[0], sun[1], sun[2]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
