// Tesserae in WebGL2: every tessera its own little tilted, bevelled stone, glass, or gold surface,
// lit by a lamp that follows the pointer, over a lime setting bed that shows the design until it is
// grouted, with soft contact shadows from a blurred footprint of the stones.

import type { DrawState, Look, Mosaic, Renderer } from './_view';

const TILE_VS = `#version 300 es
layout(location = 0) in vec2 a_pos;
layout(location = 1) in float a_edge;
layout(location = 2) in vec2 a_centre;
layout(location = 3) in float a_born;
layout(location = 4) in float a_size;
layout(location = 5) in vec3 a_colour;
layout(location = 6) in float a_mat;
layout(location = 7) in vec3 a_rand;
uniform vec4 u_view;
uniform float u_time;
out vec2 v_pos;
out vec2 v_local;
out float v_edge;
out float v_lift;
flat out vec3 v_colour;
flat out float v_mat;
flat out vec3 v_rand;
flat out float v_size;
void main() {
  float age = u_time - a_born;
  float t = clamp(age / 0.42, 0.0, 1.0);
  float e = 1.0 - (1.0 - t) * (1.0 - t) * (1.0 - t);
  float sc = age < 0.0 ? 0.0 : mix(1.35, 1.0, e);
  vec2 p = a_centre + (a_pos - a_centre) * sc;
  v_pos = p;
  v_local = a_pos - a_centre;
  v_edge = a_edge;
  v_lift = 1.0 - e;
  v_colour = a_colour;
  v_mat = a_mat;
  v_rand = a_rand;
  v_size = a_size;
  gl_Position = vec4(p * u_view.xy + u_view.zw, 0.0, 1.0);
}`;

const NOISE = `
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x), mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x), u.y);
}
`;

const LIGHT = `
uniform vec3 u_lamp;
const vec3 LAMP = vec3(1.0, 0.83, 0.62) * 2.0;
const vec3 ROOM = vec3(0.56, 0.58, 0.62) * 0.3;
const vec3 KEY = vec3(-0.36, -0.52, 0.775);
float attenuation(vec3 P) {
  vec3 d = u_lamp - P;
  return 1.0 / (1.0 + dot(d, d) / (u_lamp.z * u_lamp.z * 2.4));
}
vec3 finish(vec3 c) {
  c = vec3(1.0) - exp(-c * 1.4);
  return pow(c, vec3(1.0 / 2.2));
}
`;

const TILE_FS = `#version 300 es
precision highp float;
in vec2 v_pos;
in vec2 v_local;
in float v_edge;
in float v_lift;
flat in vec3 v_colour;
flat in float v_mat;
flat in vec3 v_rand;
flat in float v_size;
uniform float u_mask;
out vec4 o;
${NOISE}
${LIGHT}
void main() {
  if (u_mask > 0.5) {
    o = vec4(1.0);
    return;
  }
  vec2 q = v_local / v_size;
  float seed = v_rand.z * 97.0;
  bool stone = v_mat < 0.5;
  bool gold = v_mat > 1.5;
  // Each piece pressed in at its own slight angle; gold more, and leaning down to the viewer.
  float amp = gold ? 0.22 : (stone ? 0.03 : 0.09);
  vec2 tilt = (v_rand.xy * 2.0 - 1.0) * amp;
  if (gold) tilt.y += 0.05;
  // Edges worn round.
  float r = length(v_local) + 1e-3;
  vec2 outward = v_local / r;
  float bevel = smoothstep(0.34, 0.0, v_edge);
  vec2 slope = outward * bevel * 0.95;
  vec2 micro = vec2(0.0);
  vec3 albedo = v_colour;
  if (stone) {
    micro = (vec2(vnoise(q * 7.0 + seed), vnoise(q * 7.0 + seed + 13.1)) - 0.5) * 0.06;
    float mott = vnoise(q * 3.2 + seed) * 0.6 + vnoise(q * 9.0 + seed * 1.7) * 0.4;
    albedo *= 0.88 + 0.22 * mott;
    float vein = abs(fract(vnoise(q * 2.2 + seed * 0.7) * 3.0 + q.x * 0.6) - 0.5);
    albedo *= mix(0.9, 1.0, smoothstep(0.0, 0.08, vein));
    if (hash12(floor(q * 26.0 + seed * 3.1)) > 0.982) albedo *= 0.72;
  } else if (!gold) {
    // Smalti: glass split from a cake, so the face is a few glossy conchoidal facets.
    float a = v_rand.z * 6.2831;
    mat2 rot = mat2(cos(a), -sin(a), sin(a), cos(a));
    vec2 cell = floor(rot * q * 2.3 + v_rand.xy * 7.0);
    micro = (hash22(cell) - 0.5) * 0.3;
    albedo *= 0.9 + 0.14 * vnoise(q * 5.0 + seed);
    if (hash12(floor(q * 20.0 + seed * 2.3)) > 0.975) albedo *= 0.6;
  } else {
    micro = (vec2(vnoise(q * 12.0 + seed), vnoise(q * 12.0 + seed + 5.3)) - 0.5) * 0.03;
  }
  vec3 n = normalize(vec3(tilt + slope + micro, 1.0));
  vec3 P = vec3(v_pos, 0.0);
  vec3 L = normalize(u_lamp - P);
  float att = attenuation(P);
  vec3 H = normalize(L + vec3(0.0, 0.0, 1.0));
  float ndl = max(dot(n, L), 0.0);
  float ndh = max(dot(n, H), 0.0);
  vec3 K = normalize(KEY);
  float ndk = max(dot(n, K), 0.0);
  vec3 HK = normalize(K + vec3(0.0, 0.0, 1.0));
  float ndhk = max(dot(n, HK), 0.0);
  vec3 col;
  if (stone) {
    col = albedo * (ROOM * (0.35 + 0.65 * ndk) + LAMP * att * ndl);
    col += LAMP * att * 0.035 * pow(ndh, 18.0);
  } else if (!gold) {
    col = albedo * (ROOM * (0.3 + 0.7 * ndk) + LAMP * att * ndl * 0.85);
    col += LAMP * att * (0.75 * pow(ndh, 120.0) + 0.05 * pow(ndh, 10.0));
    col += ROOM * 0.25 * pow(ndhk, 60.0);
  } else {
    vec3 metal = mix(vec3(0.93, 0.62, 0.22), vec3(1.0, 0.8, 0.42), v_rand.z);
    col = metal * (ROOM * 0.4 * (0.3 + ndk) + LAMP * att * 0.14 * ndl);
    col += metal * LAMP * att * (0.7 * pow(ndh, 6.0) + 1.5 * pow(ndh, 34.0) + 7.0 * pow(ndh, 460.0));
    col += metal * ROOM * 0.9 * pow(ndhk, 24.0);
  }
  col *= mix(0.55, 1.0, smoothstep(0.0, 0.2, v_edge));
  col *= 1.0 + 0.3 * v_lift;
  o = vec4(finish(col), 1.0);
}`;

const QUAD_VS = `#version 300 es
layout(location = 0) in vec2 a_pos;
uniform vec4 u_view;
out vec2 v_pos;
void main() {
  v_pos = a_pos;
  gl_Position = vec4(a_pos * u_view.xy + u_view.zw, 0.0, 1.0);
}`;

const BED_FS = `#version 300 es
precision highp float;
in vec2 v_pos;
uniform sampler2D u_mask;
uniform sampler2D u_sinopia;
uniform vec4 u_pic;
uniform vec4 u_panel;
uniform float u_sinopiaAmt;
out vec4 o;
${NOISE}
${LIGHT}
void main() {
  vec2 P = v_pos;
  vec2 size = u_panel.xy;
  float pad = u_panel.z;
  // Outside the bed: the panel's shadow on the wall.
  vec2 lo = -vec2(pad);
  vec2 hi = size + vec2(pad);
  vec2 dq = max(lo - P, P - hi);
  float outside = max(dq.x, dq.y);
  if (outside > 0.0) {
    vec2 S = P - vec2(5.0, 9.0) * (size.x / 1000.0);
    vec2 ds = max(max(lo - S, S - hi), vec2(0.0));
    float sd = length(ds);
    float a = 0.6 * (1.0 - smoothstep(0.0, u_panel.w, sd));
    o = vec4(0.0, 0.0, 0.0, a);
    return;
  }
  vec3 albedo = vec3(0.19, 0.172, 0.145);
  albedo *= 0.9 + 0.12 * vnoise(P * 0.35) + 0.08 * hash12(floor(P * 1.7));
  vec2 uv = (P - u_pic.xy) / u_pic.zw;
  if (uv.x > 0.0 && uv.y > 0.0 && uv.x < 1.0 && uv.y < 1.0) {
    float s = texture(u_sinopia, uv).r;
    albedo = mix(albedo, vec3(0.44, 0.12, 0.05), s * 0.8 * u_sinopiaAmt);
  }
  vec3 n = normalize(vec3((vec2(vnoise(P * 0.9), vnoise(P * 0.9 + 7.0)) - 0.5) * 0.35, 1.0));
  vec3 Pw = vec3(P, -1.0);
  vec3 L = normalize(u_lamp - Pw);
  float att = attenuation(Pw);
  float ndl = max(dot(n, L), 0.0);
  float ndk = max(dot(n, normalize(KEY)), 0.0);
  vec2 muv = P / size;
  float ao = texture(u_mask, muv).r;
  vec2 toLamp = normalize(u_lamp.xy - P + 1e-3) * 2.4 * (size.x / 1000.0);
  float shadow = texture(u_mask, (P + toLamp) / size).r;
  vec3 col = albedo * (ROOM * (0.4 + 0.6 * ndk) + LAMP * att * ndl * (1.0 - 0.5 * shadow));
  col *= 1.0 - 0.62 * ao;
  float edge = min(min(P.x - lo.x, hi.x - P.x), min(P.y - lo.y, hi.y - P.y));
  col *= mix(0.55, 1.0, smoothstep(0.0, pad * 0.8, edge));
  o = vec4(finish(col), 1.0);
}`;

const BLUR_VS = `#version 300 es
out vec2 v_uv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  v_uv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const BLUR_FS = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_tex;
uniform vec2 u_dir;
out vec4 o;
void main() {
  float w[5] = float[](0.227, 0.194, 0.121, 0.054, 0.016);
  float s = texture(u_tex, v_uv).r * w[0];
  for (int i = 1; i < 5; i++) {
    s += texture(u_tex, v_uv + u_dir * float(i)).r * w[i];
    s += texture(u_tex, v_uv - u_dir * float(i)).r * w[i];
  }
  o = vec4(s, s, s, 1.0);
}`;

function compile(gl: WebGL2RenderingContext, vs: string, fs: string): WebGLProgram {
  const make = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
    return s;
  };
  const p = gl.createProgram()!;
  gl.attachShader(p, make(gl.VERTEX_SHADER, vs));
  gl.attachShader(p, make(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link');
  return p;
}

interface Target {
  fb: WebGLFramebuffer;
  tex: WebGLTexture;
  w: number;
  h: number;
}

export class GLRenderer implements Renderer {
  readonly kind = 'gl';
  private gl: WebGL2RenderingContext;
  private tileProg: WebGLProgram;
  private bedProg: WebGLProgram;
  private blurProg: WebGLProgram;
  private tileVao: WebGLVertexArrayObject;
  private bedVao: WebGLVertexArrayObject;
  private blurVao: WebGLVertexArrayObject;
  private geomBuf: WebGLBuffer;
  private lookBuf: WebGLBuffer;
  private indexBuf: WebGLBuffer;
  private bedBuf: WebGLBuffer;
  private sinopiaTex: WebGLTexture;
  private maskA: Target | null = null;
  private maskB: Target | null = null;
  private indexCount = 0;
  private mosaic: Mosaic | null = null;
  private vertexTile = new Int32Array(0);
  private lastBorn = 0;
  private maskTime = -1;
  private cssW = 1;
  private cssH = 1;
  private uniforms = new Map<WebGLProgram, Map<string, WebGLUniformLocation | null>>();

  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: true });
    if (!gl) throw new Error('no webgl2');
    this.gl = gl;
    this.tileProg = compile(gl, TILE_VS, TILE_FS);
    this.bedProg = compile(gl, QUAD_VS, BED_FS);
    this.blurProg = compile(gl, BLUR_VS, BLUR_FS);
    this.geomBuf = gl.createBuffer()!;
    this.lookBuf = gl.createBuffer()!;
    this.indexBuf = gl.createBuffer()!;
    this.bedBuf = gl.createBuffer()!;
    this.tileVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.tileVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.geomBuf);
    const g = 7 * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, g, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 1, gl.FLOAT, false, g, 8);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, g, 12);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 1, gl.FLOAT, false, g, 20);
    gl.enableVertexAttribArray(4);
    gl.vertexAttribPointer(4, 1, gl.FLOAT, false, g, 24);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lookBuf);
    const l = 7 * 4;
    gl.enableVertexAttribArray(5);
    gl.vertexAttribPointer(5, 3, gl.FLOAT, false, l, 0);
    gl.enableVertexAttribArray(6);
    gl.vertexAttribPointer(6, 1, gl.FLOAT, false, l, 12);
    gl.enableVertexAttribArray(7);
    gl.vertexAttribPointer(7, 3, gl.FLOAT, false, l, 16);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indexBuf);
    this.bedVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.bedVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bedBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);
    this.blurVao = gl.createVertexArray()!;
    gl.bindVertexArray(null);
    this.sinopiaTex = gl.createTexture()!;
    canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
  }

  private u(p: WebGLProgram, name: string): WebGLUniformLocation | null {
    let m = this.uniforms.get(p);
    if (!m) {
      m = new Map();
      this.uniforms.set(p, m);
    }
    if (!m.has(name)) m.set(name, this.gl.getUniformLocation(p, name));
    return m.get(name)!;
  }

  private target(w: number, h: number): Target {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fb = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { fb, tex, w, h };
  }

  private drop(t: Target | null) {
    if (!t) return;
    this.gl.deleteFramebuffer(t.fb);
    this.gl.deleteTexture(t.tex);
  }

  resize(cssW: number, cssH: number, dpr: number): void {
    this.cssW = cssW;
    this.cssH = cssH;
    this.canvas.width = Math.max(1, Math.round(cssW * dpr));
    this.canvas.height = Math.max(1, Math.round(cssH * dpr));
  }

  setMosaic(m: Mosaic, look: Look): void {
    const gl = this.gl;
    this.mosaic = m;
    const { laid, born } = m;
    let verts = 0;
    let idx = 0;
    for (let t = 0; t < laid.count; t++) {
      verts += laid.sides[t] + 1;
      idx += laid.sides[t] * 3;
    }
    const geom = new Float32Array(verts * 7);
    const index = new Uint32Array(idx);
    const vt = new Int32Array(verts);
    let v = 0;
    let k = 0;
    this.lastBorn = 0;
    for (let t = 0; t < laid.count; t++) {
      const sides = laid.sides[t];
      const cx = laid.centre[t * 2];
      const cy = laid.centre[t * 2 + 1];
      const base = v;
      const put = (x: number, y: number, edge: number) => {
        const o = v * 7;
        geom[o] = x;
        geom[o + 1] = y;
        geom[o + 2] = edge;
        geom[o + 3] = cx;
        geom[o + 4] = cy;
        geom[o + 5] = born[t];
        geom[o + 6] = laid.size[t];
        vt[v] = t;
        v++;
      };
      put(cx, cy, 1);
      for (let i = 0; i < sides; i++) put(laid.poly[t * 12 + i * 2], laid.poly[t * 12 + i * 2 + 1], 0);
      for (let i = 0; i < sides; i++) {
        index[k++] = base;
        index[k++] = base + 1 + i;
        index[k++] = base + 1 + ((i + 1) % sides);
      }
      this.lastBorn = Math.max(this.lastBorn, born[t]);
    }
    this.vertexTile = vt;
    this.indexCount = idx;
    gl.bindVertexArray(this.tileVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.geomBuf);
    gl.bufferData(gl.ARRAY_BUFFER, geom, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indexBuf);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    this.setLook(look);

    // The setting bed reaches a little past the outer row, then the panel's shadow.
    const pad = laid.width * 0.006;
    const shadow = laid.width * 0.05;
    const x0 = -pad - shadow;
    const y0 = -pad - shadow;
    const x1 = laid.width + pad + shadow;
    const y1 = laid.height + pad + shadow;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bedBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([x0, y0, x1, y0, x0, y1, x1, y1]), gl.STATIC_DRAW);

    gl.bindTexture(gl.TEXTURE_2D, this.sinopiaTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, laid.pw, laid.ph, 0, gl.RED, gl.UNSIGNED_BYTE, laid.sinopia);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    const mw = Math.round(laid.width / 2);
    const mh = Math.round(laid.height / 2);
    if (!this.maskA || this.maskA.w !== mw || this.maskA.h !== mh) {
      this.drop(this.maskA);
      this.drop(this.maskB);
      this.maskA = this.target(mw, mh);
      this.maskB = this.target(mw, mh);
    }
    this.maskTime = -1;
  }

  setLook(look: Look): void {
    const gl = this.gl;
    const m = this.mosaic;
    if (!m) return;
    const vt = this.vertexTile;
    const data = new Float32Array(vt.length * 7);
    const rand = m.laid.rand;
    for (let v = 0; v < vt.length; v++) {
      const t = vt[v];
      const o = v * 7;
      data[o] = look.colour[t * 3];
      data[o + 1] = look.colour[t * 3 + 1];
      data[o + 2] = look.colour[t * 3 + 2];
      data[o + 3] = look.material[t];
      data[o + 4] = rand[t * 3];
      data[o + 5] = rand[t * 3 + 1];
      data[o + 6] = rand[t * 3 + 2];
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lookBuf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  }

  /** The stones' footprint, blurred: contact shadow and occlusion for the bed. */
  private updateMask(time: number) {
    const gl = this.gl;
    const m = this.mosaic;
    const A = this.maskA;
    const B = this.maskB;
    if (!m || !A || !B) return;
    const settled = this.maskTime > this.lastBorn + 0.5;
    if (settled && time >= this.maskTime) return;
    if (Math.abs(time - this.maskTime) < 1 / 40 && this.maskTime >= 0) return;
    this.maskTime = time;
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, A.fb);
    gl.viewport(0, 0, A.w, A.h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.tileProg);
    gl.uniform4f(this.u(this.tileProg, 'u_view'), 2 / m.laid.width, 2 / m.laid.height, -1, -1);
    gl.uniform1f(this.u(this.tileProg, 'u_time'), time);
    gl.uniform1f(this.u(this.tileProg, 'u_mask'), 1);
    gl.bindVertexArray(this.tileVao);
    gl.drawElements(gl.TRIANGLES, this.indexCount, gl.UNSIGNED_INT, 0);
    gl.useProgram(this.blurProg);
    gl.bindVertexArray(this.blurVao);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(this.u(this.blurProg, 'u_tex'), 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, B.fb);
    gl.bindTexture(gl.TEXTURE_2D, A.tex);
    gl.uniform2f(this.u(this.blurProg, 'u_dir'), 1 / A.w, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, A.fb);
    gl.bindTexture(gl.TEXTURE_2D, B.tex);
    gl.uniform2f(this.u(this.blurProg, 'u_dir'), 0, 1 / A.h);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  private scene(s: DrawState, view: [number, number, number, number]) {
    const gl = this.gl;
    const m = this.mosaic!;
    const { laid } = m;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this.bedProg);
    gl.uniform4f(this.u(this.bedProg, 'u_view'), ...view);
    gl.uniform3f(this.u(this.bedProg, 'u_lamp'), ...s.lamp);
    gl.uniform4f(this.u(this.bedProg, 'u_pic'), laid.ox, laid.oy, laid.pw, laid.ph);
    gl.uniform4f(this.u(this.bedProg, 'u_panel'), laid.width, laid.height, laid.width * 0.006, laid.width * 0.05);
    gl.uniform1f(this.u(this.bedProg, 'u_sinopiaAmt'), s.sinopia);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.maskA!.tex);
    gl.uniform1i(this.u(this.bedProg, 'u_mask'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.sinopiaTex);
    gl.uniform1i(this.u(this.bedProg, 'u_sinopia'), 1);
    gl.bindVertexArray(this.bedVao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.disable(gl.BLEND);
    gl.useProgram(this.tileProg);
    gl.uniform4f(this.u(this.tileProg, 'u_view'), ...view);
    gl.uniform1f(this.u(this.tileProg, 'u_time'), s.time);
    gl.uniform1f(this.u(this.tileProg, 'u_mask'), 0);
    gl.uniform3f(this.u(this.tileProg, 'u_lamp'), ...s.lamp);
    gl.bindVertexArray(this.tileVao);
    gl.drawElements(gl.TRIANGLES, this.indexCount, gl.UNSIGNED_INT, 0);
    gl.bindVertexArray(null);
    gl.activeTexture(gl.TEXTURE0);
  }

  draw(s: DrawState): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (!this.mosaic) return;
    this.updateMask(s.time);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    const k = s.scale;
    this.scene(s, [(2 * k) / this.cssW, (-2 * k) / this.cssH, (2 * s.tx) / this.cssW - 1, 1 - (2 * s.ty) / this.cssH]);
  }

  snapshot(s: DrawState, width: number): Promise<Blob | null> {
    const gl = this.gl;
    const m = this.mosaic;
    if (!m) return Promise.resolve(null);
    const { laid } = m;
    const pad = laid.width * 0.006;
    const fullW = laid.width + pad * 2;
    const fullH = laid.height + pad * 2;
    const w = Math.min(width, gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number);
    const h = Math.round((w * fullH) / fullW);
    const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) as number);
    const msFb = gl.createFramebuffer()!;
    const msRb = gl.createRenderbuffer()!;
    gl.bindRenderbuffer(gl.RENDERBUFFER, msRb);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.RGBA8, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, msFb);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, msRb);
    const out = this.target(w, h);
    this.updateMask(1e9);
    gl.bindFramebuffer(gl.FRAMEBUFFER, msFb);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const k = w / fullW;
    this.scene({ ...s, time: 1e9, sinopia: 0 }, [
      (2 * k) / w,
      (-2 * k) / h,
      (2 * pad * k) / w - 1,
      1 - (2 * pad * k) / h,
    ]);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, msFb);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, out.fb);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, out.fb);
    const px = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(msFb);
    gl.deleteRenderbuffer(msRb);
    this.drop(out);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d')!;
    const img = g.createImageData(w, h);
    for (let y = 0; y < h; y++) {
      const src = (h - 1 - y) * w * 4;
      img.data.set(px.subarray(src, src + w * 4), y * w * 4);
    }
    g.putImageData(img, 0, 0);
    return new Promise((resolve) => c.toBlob(resolve, 'image/png'));
  }
}
