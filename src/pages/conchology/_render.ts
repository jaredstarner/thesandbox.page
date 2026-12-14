// WebGL2 drawing for /conchology/: the shell as far as it has grown, lit by
// one shadowing key light and a softbox, on a sheet of paper.

import { lookAt, mul, ortho, perspective, rotY, translate, norm, type Mat4 } from './_math';
import type { ShellMesh } from './_shell';

export interface Look {
  ground: [number, number, number];
  fill: [number, number, number];
  line: [number, number, number];
  inside: [number, number, number];
  /** How strongly the paler fill pigment shows (0 to 1). */
  fillAmount: number;
  /** Surface roughness: 0.12 polished porcelain to 0.6 chalky. */
  rough: number;
  /** Nacre in the aperture (0 to 1). */
  nacre: number;
}

export interface View {
  yaw: number;
  pitch: number;
  /** Extra zoom on top of the automatic framing (1 = framed). */
  zoom: number;
}

const SHELL_VS = `#version 300 es
in vec3 aPos;
in vec3 aNor;
in vec2 aUv;
in float aSize;
uniform mat4 uModel;
uniform mat4 uViewProj;
uniform mat4 uLightVP;
out vec3 vPos;
out vec3 vNor;
out vec2 vUv;
out vec4 vLight;
out float vSize;
void main() {
  vec4 w = uModel * vec4(aPos, 1.0);
  vPos = w.xyz;
  vSize = aSize;
  vNor = mat3(uModel) * aNor;
  vUv = aUv;
  vLight = uLightVP * w;
  gl_Position = uViewProj * w;
}`;

const LIGHTING = `
uniform vec3 uLightDir;
uniform vec3 uEye;
uniform highp sampler2D uShadow;
uniform float uShadowTexel;
uniform float uWorldPerTexel;

const vec2 DISK[12] = vec2[](
  vec2(-0.326, -0.406), vec2(-0.840, -0.074), vec2(-0.696, 0.457), vec2(-0.203, 0.621),
  vec2(0.962, -0.195), vec2(0.473, -0.480), vec2(0.519, 0.767), vec2(0.185, -0.893),
  vec2(0.507, 0.064), vec2(0.896, 0.412), vec2(-0.322, -0.933), vec2(-0.792, -0.598));

// Percentage-closer soft shadows: blockers far above the receiver blur more.
float shadowAt(vec4 lp, float bias, float maxBlur) {
  vec3 p = lp.xyz / lp.w * 0.5 + 0.5;
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0) return 1.0;
  float search = 10.0 * uShadowTexel;
  float sum = 0.0;
  float n = 0.0;
  for (int i = 0; i < 12; i++) {
    float d = texture(uShadow, p.xy + DISK[i] * search).r;
    if (d < p.z - bias) { sum += d; n += 1.0; }
  }
  if (n < 0.5) return 1.0;
  float blocker = sum / n;
  float pen = clamp((p.z - blocker) * 40.0, 0.0, 1.0);
  float r = mix(1.5, maxBlur, pen) * uShadowTexel;
  float lit = 0.0;
  for (int i = 0; i < 12; i++) {
    float d = texture(uShadow, p.xy + DISK[i] * r).r;
    lit += d < p.z - bias ? 0.0 : 1.0;
  }
  return lit / 12.0;
}

vec3 softbox(vec3 r) {
  // A large overhead softbox to the left and a white card to the right.
  float box = smoothstep(0.55, 0.8, r.y) * smoothstep(-0.9, -0.2, -r.x * 0.6 + r.z * 0.2 + 0.1);
  float card = smoothstep(0.55, 0.85, dot(r, normalize(vec3(0.9, 0.15, 0.4)))) * 0.35;
  vec3 room = mix(vec3(0.16, 0.15, 0.14), vec3(0.42, 0.4, 0.37), clamp(r.y * 0.5 + 0.5, 0.0, 1.0));
  return room + vec3(3.2, 3.1, 2.95) * box + vec3(1.0) * card;
}

vec3 tonemap(vec3 c) {
  c *= 0.92;
  vec3 a = c * (2.51 * c + 0.03);
  vec3 b = c * (2.43 * c + 0.59) + 0.14;
  return pow(clamp(a / b, 0.0, 1.0), vec3(1.0 / 2.2));
}
`;

const SHELL_FS = `#version 300 es
precision highp float;
in vec3 vPos;
in vec3 vNor;
in vec2 vUv;
in vec4 vLight;
in float vSize;
uniform sampler2D uPattern;
uniform float uGrown;
uniform float uLaid;
uniform float uWhorls;
uniform vec3 uGround;
uniform vec3 uFill;
uniform vec3 uLine;
uniform vec3 uInside;
uniform float uFillAmt;
uniform float uRough;
uniform float uNacre;
uniform float uSize;
${LIGHTING}
out vec4 outColor;

float ggx(float nh, float a) {
  float a2 = a * a;
  float d = nh * nh * (a2 - 1.0) + 1.0;
  return a2 / (3.14159 * d * d);
}

void main() {
  if (vUv.y > uGrown) discard;
  vec3 N = normalize(vNor);
  bool outside = gl_FrontFacing;
  if (!outside) N = -N;
  vec3 V = normalize(uEye - vPos);
  vec3 L = uLightDir;
  float back = uGrown - vUv.y;

  if (outside) {
    // Growth lines: the fine ridges each spell of growth leaves at the lip,
    // stronger where the animal rested. A bump with no tangents (Mikkelsen).
    float g = vUv.y * uWhorls * 64.0;
    float fade = 1.0 - smoothstep(0.25, 0.7, fwidth(g));
    float rest = 0.55 + 0.45 * sin(vUv.y * uWhorls * 9.0 + sin(vUv.y * uWhorls * 2.3) * 2.0);
    float h = (sin(g * 6.2832) + 0.4 * sin(g * 2.61 * 6.2832 + 1.7)) * rest * fade * vSize * 0.004;
    vec3 dpdx = dFdx(vPos);
    vec3 dpdy = dFdy(vPos);
    vec3 r1 = cross(dpdy, N);
    vec3 r2 = cross(N, dpdx);
    float det = dot(dpdx, r1);
    vec3 grad = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
    vec3 Nb = normalize(abs(det) * N - grad);
    if (abs(det) > 1e-12) N = Nb;
  }

  // Pigment: rows of the lip's record, one per growth line laid.
  vec2 pat = texture(uPattern, vec2(vUv.x, min(vUv.y, uLaid - 0.0005))).rg;
  // Read the line as an edge, so a magnified line stays crisp rather than stepped.
  float lw = clamp(fwidth(pat.r) * 0.75, 0.03, 0.4);
  float ink = smoothstep(0.38 - lw, 0.38 + lw, pat.r);
  // No pigment on the protoconch; it comes in over the first whorls.
  float born = smoothstep(1.0, 2.2, vUv.y * uWhorls);
  vec3 albedo = uGround;
  albedo = mix(albedo, uFill, pat.g * uFillAmt * born);
  albedo = mix(albedo, uLine, ink * born);
  // The newest shell at the lip is thin and pale before it thickens.
  float rim = exp(-back * uWhorls * 40.0);
  albedo = mix(albedo, uGround * 1.08 + 0.04, rim * 0.5);

  float rough = uRough;
  float ao = 1.0;
  if (!outside) {
    // Inside: the inner layer, porcelain or nacre, darkening down the whorl.
    float depth = back * uWhorls;
    vec3 inner = uInside;
    float pearl = uNacre * (0.5 + 0.5 * sin(dot(N, V) * 9.0 + vUv.x * 20.0));
    inner += uNacre * 0.18 * vec3(0.3 * pearl, 0.15 * (1.0 - pearl), 0.35 * pearl);
    // Near the lip the outer colour shows through the thin edge.
    albedo = mix(inner, albedo * 0.85, exp(-depth * 60.0) * 0.6);
    ao = exp(-depth * 5.0) * 0.85 + 0.15;
    rough = mix(uRough, 0.18, uNacre);
  }

  float nl = dot(N, L);
  float wrap = clamp((nl + 0.25) / 1.25, 0.0, 1.0);
  float sh = shadowAt(vLight, 0.0015 + 0.002 * (1.0 - abs(nl)), 3.0);
  vec3 key = vec3(1.0, 0.95, 0.88) * 2.7;
  vec3 col = albedo * key * wrap * sh;
  // Light passing through the thin shell: a warm glow on the side away from the lamp.
  col += albedo * albedo * key * 0.22 * clamp(-nl, 0.0, 1.0) * (1.0 - sh * 0.3);
  // Sky and paper bounce; inside the aperture, light that came in at the
  // opening and bounced about the polished walls.
  float up = N.y * 0.5 + 0.5;
  vec3 amb = mix(vec3(0.42, 0.39, 0.36), vec3(0.62, 0.64, 0.7), up);
  col += albedo * amb * (outside ? 0.55 : 1.05) * ao;
  if (!outside) col += albedo * key * 0.16 * clamp(-nl, 0.0, 1.0) * ao;
  // Gloss: the key's highlight and the studio in reflection.
  vec3 H = normalize(L + V);
  float nv = max(dot(N, V), 0.0);
  float fres = 0.04 + 0.96 * pow(1.0 - nv, 5.0);
  float a = max(0.04, rough * rough);
  col += key * ggx(max(dot(N, H), 0.0), a) * fres * max(nl, 0.0) * sh * 0.25;
  vec3 R = reflect(-V, N);
  float gloss = 1.0 - smoothstep(0.1, 0.65, rough);
  col += softbox(R) * fres * gloss * ao * mix(0.6, 1.0, sh);
  outColor = vec4(tonemap(col), 1.0);
}`;

const DEPTH_VS = `#version 300 es
in vec3 aPos;
in vec2 aUv;
uniform mat4 uModel;
uniform mat4 uLightVP;
out float vV;
void main() {
  vV = aUv.y;
  gl_Position = uLightVP * uModel * vec4(aPos, 1.0);
}`;

const DEPTH_FS = `#version 300 es
precision highp float;
in float vV;
uniform float uGrown;
void main() {
  if (vV > uGrown) discard;
}`;

const GROUND_VS = `#version 300 es
in vec2 aXY;
uniform mat4 uViewProj;
uniform mat4 uLightVP;
uniform float uExtent;
uniform vec2 uCentre;
out vec3 vPos;
out vec4 vLight;
void main() {
  vec3 w = vec3(uCentre.x + aXY.x * uExtent, 0.0, uCentre.y + aXY.y * uExtent);
  vPos = w;
  vLight = uLightVP * vec4(w, 1.0);
  gl_Position = uViewProj * vec4(w, 1.0);
}`;

const GROUND_FS = `#version 300 es
precision highp float;
in vec3 vPos;
in vec4 vLight;
uniform float uR;
uniform vec2 uCentre;
uniform float uPx;
uniform vec3 uPaper;
uniform vec3 uFar;
${LIGHTING}
out vec4 outColor;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
// Paper fibre at a world scale (millimetres), faded out where it is too fine to see.
float fibre(vec2 p) {
  float v = 0.0;
  float amp = 0.5;
  float freq = 0.6;
  float tot = 0.0;
  for (int i = 0; i < 6; i++) {
    float fine = smoothstep(0.7, 0.2, uPx * freq);
    vec2 q = p * freq;
    q.x *= 0.35;
    v += amp * fine * (vnoise(q + float(i) * 7.1) - 0.5);
    tot += amp;
    freq *= 2.3;
    amp *= 0.62;
  }
  return v / tot;
}

void main() {
  vec2 d = vPos.xz - uCentre;
  float r = length(d) / uR;
  // The pool of light on the paper, falling off into the room.
  float pool = exp(-r * r * 0.035);
  vec3 paper = uPaper * (1.0 + fibre(vPos.xz) * 0.12);
  float sh = shadowAt(vLight, 0.0008, 14.0);
  float lit = mix(0.38, 1.0, sh);
  vec3 col = paper * (0.52 + 0.78 * lit) * pool;
  col = mix(uFar, col, pool);
  outColor = vec4(tonemap(col), 1.0);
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

type Uniforms = Record<string, WebGLUniformLocation | null>;
function uniforms(gl: WebGL2RenderingContext, p: WebGLProgram): Uniforms {
  const out: Uniforms = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) as number;
  for (let i = 0; i < n; i++) {
    const info = gl.getActiveUniform(p, i);
    if (info) out[info.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(p, info.name);
  }
  return out;
}

const SHADOW = 2048;
export const PATTERN_W = 256;

export class Renderer {
  readonly gl: WebGL2RenderingContext;
  private shell: WebGLProgram;
  private depth: WebGLProgram;
  private ground: WebGLProgram;
  private uS: Uniforms;
  private uD: Uniforms;
  private uG: Uniforms;
  private vaoShell: WebGLVertexArrayObject;
  private vaoDepth: WebGLVertexArrayObject;
  private vaoGround: WebGLVertexArrayObject;
  private buffers: WebGLBuffer[] = [];
  private ibo: WebGLBuffer;
  private shadowTex: WebGLTexture;
  private shadowFbo: WebGLFramebuffer;
  private patternTex: WebGLTexture;
  private patternRows = 1;
  private mesh: ShellMesh | null = null;
  /** The last frame's view-projection, for picking and the scale bar. */
  viewProj: Mat4 = new Float32Array(16);
  /** Millimetres per CSS pixel at the shell, from the last frame. */
  mmPerPx = 1;

  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, preserveDrawingBuffer: false });
    if (!gl) throw new Error('webgl2');
    this.gl = gl;
    this.shell = compile(gl, SHELL_VS, SHELL_FS);
    this.depth = compile(gl, DEPTH_VS, DEPTH_FS);
    this.ground = compile(gl, GROUND_VS, GROUND_FS);
    this.uS = uniforms(gl, this.shell);
    this.uD = uniforms(gl, this.depth);
    this.uG = uniforms(gl, this.ground);

    this.vaoShell = gl.createVertexArray()!;
    this.vaoDepth = gl.createVertexArray()!;
    this.vaoGround = gl.createVertexArray()!;
    this.ibo = gl.createBuffer()!;

    gl.bindVertexArray(this.vaoGround);
    const gb = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, gb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(this.ground, 'aXY');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    this.shadowTex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT32F, SHADOW, SHADOW);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.shadowFbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadowTex, 0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    this.patternTex = gl.createTexture()!;
  }

  setMesh(m: ShellMesh): void {
    const gl = this.gl;
    this.mesh = m;
    for (const b of this.buffers) gl.deleteBuffer(b);
    this.buffers = [];
    const attr = (vao: WebGLVertexArrayObject, prog: WebGLProgram, name: string, data: Float32Array, size: number) => {
      const loc = gl.getAttribLocation(prog, name);
      if (loc < 0) return;
      gl.bindVertexArray(vao);
      const b = gl.createBuffer()!;
      this.buffers.push(b);
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
    };
    attr(this.vaoShell, this.shell, 'aPos', m.position, 3);
    attr(this.vaoShell, this.shell, 'aNor', m.normal, 3);
    attr(this.vaoShell, this.shell, 'aUv', m.uv, 2);
    attr(this.vaoShell, this.shell, 'aSize', m.size, 1);
    attr(this.vaoDepth, this.depth, 'aPos', m.position, 3);
    attr(this.vaoDepth, this.depth, 'aUv', m.uv, 2);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.index, gl.STATIC_DRAW);
    for (const vao of [this.vaoShell, this.vaoDepth]) {
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ibo);
    }
    gl.bindVertexArray(null);

    this.patternRows = m.patternRows;
    gl.bindTexture(gl.TEXTURE_2D, this.patternTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, PATTERN_W, m.patternRows, 0, gl.RG, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  /** Write pattern rows [from, from + count) from an RG byte array. */
  putPattern(from: number, count: number, data: Uint8Array): void {
    const gl = this.gl;
    if (count <= 0) return;
    gl.bindTexture(gl.TEXTURE_2D, this.patternTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, from, PATTERN_W, count, gl.RG, gl.UNSIGNED_BYTE, data);
  }

  /**
   * Draw the shell grown to `grown` (0 to 1 of its rows), with `laid` of its
   * pattern rows written so far.
   */
  draw(
    grown: number,
    laid: number,
    look: Look,
    view: View,
    whorls: number,
    width: number,
    height: number,
    dpr: number,
  ) {
    const gl = this.gl;
    const m = this.mesh;
    if (!m) return;
    const row = Math.max(1, Math.min(m.rows, Math.ceil(grown * m.rows)));
    const b = m.bounds.subarray(row * 6, row * 6 + 6);
    // The coiling axis is x = z = 0; the shell turns about it on the paper.
    const rx = Math.max(Math.abs(b[0]), Math.abs(b[3]), Math.abs(b[2]), Math.abs(b[5]));
    const h = b[4] - b[1];
    const radius = Math.max(0.02, Math.hypot(rx, h / 2));
    const model = mul(translate(0, -b[1], 0), rotY(view.yaw));
    const centre = [0, h / 2, 0];

    // Camera: framed on the shell as it is now, so it seems to stay a size
    // while the scale bar tells the truth.
    const aspect = width / height;
    const fov = 0.5;
    const fit = aspect < 1 ? 1.25 / aspect : 1.25;
    const dist = (radius * fit) / Math.tan(fov / 2) / view.zoom;
    const cp = Math.cos(view.pitch);
    const eye = [0, centre[1] + dist * Math.sin(view.pitch), dist * cp];
    const viewM = lookAt(eye, centre, [0, 1, 0]);
    const proj = perspective(fov, aspect, dist * 0.05, dist * 30);
    this.viewProj = mul(proj, viewM);
    this.mmPerPx = (2 * dist * Math.tan(fov / 2)) / height;

    const L = norm([-0.55, 0.85, 0.42]);
    const lc = [centre[0], centre[1], centre[2]];
    const lr = radius * 1.15;
    const lightView = lookAt([lc[0] + L[0] * lr * 4, lc[1] + L[1] * lr * 4, lc[2] + L[2] * lr * 4], lc, [0, 1, 0]);
    const lightProj = ortho(-lr, lr, -lr, lr, lr * 0.5, lr * 8);
    const lightVP = mul(lightProj, lightView);

    const grownV = grown;
    const count = row * m.cols * 6;
    const laidV = Math.max(1 / this.patternRows, laid / this.patternRows);

    // Shadow pass.
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
    gl.viewport(0, 0, SHADOW, SHADOW);
    gl.clearDepth(1);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.useProgram(this.depth);
    gl.uniformMatrix4fv(this.uD.uModel, false, model);
    gl.uniformMatrix4fv(this.uD.uLightVP, false, lightVP);
    gl.uniform1f(this.uD.uGrown, grownV);
    gl.bindVertexArray(this.vaoDepth);
    gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0);

    // Main pass.
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, Math.round(width * dpr), Math.round(height * dpr));
    const far = [0.11, 0.1, 0.095];
    gl.clearColor(far[0], far[1], far[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
    const texel = 1 / SHADOW;

    // Paper.
    gl.useProgram(this.ground);
    gl.uniformMatrix4fv(this.uG.uViewProj, false, this.viewProj);
    gl.uniformMatrix4fv(this.uG.uLightVP, false, lightVP);
    gl.uniform1f(this.uG.uExtent, radius * 40);
    gl.uniform2f(this.uG.uCentre, 0, 0);
    gl.uniform1f(this.uG.uR, radius);
    gl.uniform1f(this.uG.uPx, this.mmPerPx);
    gl.uniform3f(this.uG.uPaper, 0.86, 0.82, 0.74);
    gl.uniform3f(this.uG.uFar, far[0] * 0.8, far[1] * 0.8, far[2] * 0.8);
    gl.uniform3fv(this.uG.uLightDir, L);
    gl.uniform3fv(this.uG.uEye, eye);
    gl.uniform1i(this.uG.uShadow, 1);
    gl.uniform1f(this.uG.uShadowTexel, texel);
    gl.bindVertexArray(this.vaoGround);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // Shell.
    gl.useProgram(this.shell);
    gl.uniformMatrix4fv(this.uS.uModel, false, model);
    gl.uniformMatrix4fv(this.uS.uViewProj, false, this.viewProj);
    gl.uniformMatrix4fv(this.uS.uLightVP, false, lightVP);
    gl.uniform1f(this.uS.uGrown, grownV);
    gl.uniform1f(this.uS.uLaid, laidV);
    gl.uniform1f(this.uS.uWhorls, whorls);
    gl.uniform3fv(this.uS.uGround, look.ground);
    gl.uniform3fv(this.uS.uFill, look.fill);
    gl.uniform3fv(this.uS.uLine, look.line);
    gl.uniform3fv(this.uS.uInside, look.inside);
    gl.uniform1f(this.uS.uFillAmt, look.fillAmount);
    gl.uniform1f(this.uS.uRough, look.rough);
    gl.uniform1f(this.uS.uNacre, look.nacre);
    gl.uniform3fv(this.uS.uLightDir, L);
    gl.uniform3fv(this.uS.uEye, eye);
    gl.uniform1i(this.uS.uShadow, 1);
    gl.uniform1f(this.uS.uShadowTexel, texel);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.patternTex);
    gl.uniform1i(this.uS.uPattern, 0);
    gl.bindVertexArray(this.vaoShell);
    gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0);
    gl.bindVertexArray(null);
  }
}
