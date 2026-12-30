// WebGL2 renderer for /come-bye/: the hillside, the sky, the course, the animals, and a pair of binoculars.

import { compose, invert, lookAt, mat4, multiply, perspective, type Mat4 } from './_math';
import {
  DOG_PIVOTS,
  HANDLER_PIVOTS,
  SHEEP_PIVOTS,
  STRIDE,
  discMesh,
  dogMesh,
  handlerMesh,
  penGateMesh,
  sceneryMesh,
  sheepMesh,
} from './_meshes';
import { FIELD, ground, groundNormal, penBox } from './_world';

export interface View {
  eye: [number, number, number];
  target: [number, number, number];
  fov: number;
}

export interface SheepPose {
  x: number;
  y: number;
  heading: number;
  speed: number;
  phase: number;
  graze: number;
}

export interface DogPose {
  x: number;
  y: number;
  heading: number;
  speed: number;
  gait: number;
  crouch: number;
  lie: number;
}

export interface FigurePose {
  x: number;
  y: number;
  heading: number;
  walking: number;
  moving: boolean;
}

export interface Scene {
  view: View;
  bino: View | null;
  /** Binocular inset in CSS pixels: left, top, width, height. */
  binoRect: [number, number, number, number] | null;
  sheep: SheepPose[];
  extraSheep: SheepPose[];
  dog: DogPose;
  setoutDog: DogPose;
  handler: FigurePose;
  setoutMan: FigurePose;
  penGate: number;
  time: number;
}

/** Toward the sun: low in the west-south-west on a late summer afternoon. */
const SUN = normalize([-0.74, -0.36, 0.42]);

function normalize(v: number[]): [number, number, number] {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

const NOISE_GLSL = `
uint hashu(uvec2 q) {
  q = q * uvec2(1597334673u, 3812015801u);
  uint n = (q.x ^ q.y) * 1597334673u;
  return n ^ (n >> 16);
}
float hash(vec2 p) {
  return float(hashu(uvec2(ivec2(floor(p)) + 65536))) / 4294967295.0;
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
float fbm(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 5; i++) {
    s += a * vnoise(p);
    p = p * 2.03 + vec2(17.1, -9.7);
    a *= 0.5;
  }
  return s / 0.96875;
}
`;

const LIGHT_GLSL = `
uniform vec3 uSun;
uniform vec3 uCam;
uniform float uTime;
// Shadows of the fair-weather clouds drifting over the hill on the westerly.
float cloudShade(vec3 w) {
  vec2 q = w.xy + uSun.xy / uSun.z * (1500.0 - w.z) * -1.0;
  q += vec2(uTime * 2.5, uTime * 0.8);
  float c = fbm(q * 0.0011);
  c = smoothstep(0.52, 0.78, c + fbm(q * 0.004) * 0.12);
  return 1.0 - c * 0.62;
}
vec3 lightIt(vec3 col, vec3 N, float ao, vec3 w) {
  float dif = max(dot(N, uSun), 0.0) * cloudShade(w);
  vec3 sky = vec3(0.50, 0.58, 0.70);
  vec3 bounce = vec3(0.34, 0.33, 0.22);
  vec3 amb = mix(bounce, sky, N.z * 0.5 + 0.5) * 0.52 * ao;
  return col * (amb + vec3(1.0, 0.9, 0.74) * dif * 1.08);
}
vec3 haze(vec3 col, vec3 w) {
  float d = length(w - uCam);
  float h = clamp((w.z - uCam.z) / 900.0, 0.0, 1.0);
  float f = 1.0 - exp(-d * (0.00034 - h * 0.00012));
  vec3 hz = vec3(0.71, 0.76, 0.80);
  return mix(col, hz, clamp(f, 0.0, 0.92));
}
vec3 grade(vec3 c) {
  // A gentle shoulder so the low sun never clips, and a touch of warmth in the shadows.
  c = c / (1.0 + c * 0.18);
  return pow(c, vec3(0.96, 0.98, 1.0));
}
`;

const TERRAIN_VS = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNrm;
uniform mat4 uViewProj;
out vec3 vW;
out vec3 vN;
void main() {
  vW = aPos;
  vN = aNrm;
  gl_Position = uViewProj * vec4(aPos, 1.0);
}`;

const TERRAIN_FS = `#version 300 es
precision highp float;
in vec3 vW;
in vec3 vN;
uniform vec4 uField;
out vec4 outColor;
${NOISE_GLSL}
${LIGHT_GLSL}
// Distance to the nearest cell edge of a jittered grid: the walls between upland fields.
vec2 cells(vec2 p) {
  vec2 i = floor(p);
  float d1 = 9.0;
  float d2 = 9.0;
  float id = 0.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 c = i + vec2(float(x), float(y));
      vec2 o = vec2(hash(c * 1.31), hash(c * 2.17 + 5.0)) * 0.8 + 0.1;
      float d = length(c + o - p);
      if (d < d1) {
        d2 = d1;
        d1 = d;
        id = hash(c * 3.7 + 1.0);
      } else if (d < d2) {
        d2 = d;
      }
    }
  }
  return vec2(d2 - d1, id);
}
void main() {
  vec3 N = normalize(vN);
  vec2 p = vW.xy;
  float px = length(fwidth(vW.xy));
  float fine = 1.0 - smoothstep(0.06, 0.4, px);
  float mid = 1.0 - smoothstep(0.5, 2.5, px);
  bool inField = p.x > uField.x - 0.4 && p.x < uField.y + 0.4 && p.y > uField.z - 0.4 && p.y < uField.w + 0.4;
  vec3 col;
  float slope = 1.0 - N.z;
  if (inField) {
    float n1 = fbm(p * 0.016 + 4.0);
    float n2 = fbm(p * 0.06 + 3.0);
    col = mix(vec3(0.32, 0.43, 0.16), vec3(0.47, 0.53, 0.22), smoothstep(0.28, 0.72, n1));
    col = mix(col, vec3(0.6, 0.57, 0.3), smoothstep(0.62, 0.84, n2) * 0.4);
    // Rushes: small dark spiky clumps, thicker in the wet ground at the foot of the hill.
    float wet = smoothstep(90.0, -10.0, p.y) * 0.6 + 0.2;
    float rn = vnoise(p * 1.5 + 7.0) * 0.7 + vnoise(p * 5.0) * 0.3;
    float rush = smoothstep(0.78 - wet * 0.1, 0.84 - wet * 0.1, rn) * mid;
    col = mix(col, vec3(0.22, 0.28, 0.12), rush * 0.75);
    // Thistles and tussocks, and sheep tracks worn pale across the slope.
    col *= 1.0 + (vnoise(p * 3.3) - 0.5) * 0.14 * fine;
    col *= 1.0 + (vnoise(p * 0.9 + 3.0) - 0.5) * 0.12 * mid;
    float track = 1.0 - smoothstep(0.0, 0.04, abs(fract(p.y * 0.021 + fbm(p * 0.03) * 1.7) - 0.5) * 2.0);
    col = mix(col, vec3(0.56, 0.54, 0.34), track * 0.16 * mid * smoothstep(40.0, 120.0, p.y));
    // Hummocks catch the low sun: tilt the normal by the slope of a little height noise.
    float e = 0.35;
    float hc = fbm(p * 0.28) * 0.5 + vnoise(p * 1.4) * 0.12;
    float hx = fbm((p + vec2(e, 0.0)) * 0.28) * 0.5 + vnoise((p + vec2(e, 0.0)) * 1.4) * 0.12;
    float hy = fbm((p + vec2(0.0, e)) * 0.28) * 0.5 + vnoise((p + vec2(0.0, e)) * 1.4) * 0.12;
    N = normalize(N + vec3(hc - hx, hc - hy, 0.0) / e * 0.55 * mid);
  } else {
    float h = vW.z;
    vec2 c = cells(p / 95.0);
    float lower = smoothstep(260.0, 150.0, h);
    // Lower slopes: walled fields of grass and hay, each its own green.
    vec3 fieldCol = mix(vec3(0.33, 0.43, 0.17), vec3(0.52, 0.55, 0.24), c.y);
    fieldCol = mix(fieldCol, vec3(0.62, 0.58, 0.32), step(0.86, c.y) * 0.6);
    float wall = 1.0 - smoothstep(0.0, 0.012 + px * 0.004, c.x);
    fieldCol = mix(fieldCol, vec3(0.28, 0.29, 0.22), wall * 0.85);
    fieldCol *= 0.92 + fbm(p * 0.05) * 0.16;
    // Open hill above: bracken going over, heather, and rock where it is steep.
    float b = fbm(p * 0.008 + 11.0);
    vec3 hill = mix(vec3(0.45, 0.38, 0.17), vec3(0.36, 0.40, 0.18), smoothstep(0.35, 0.65, b));
    hill = mix(hill, vec3(0.32, 0.25, 0.25), smoothstep(0.55, 0.75, fbm(p * 0.004 - 3.0)) * smoothstep(250.0, 420.0, h));
    float gully = fbm(p * 0.012 + 5.0);
    hill *= 0.82 + gully * 0.36;
    hill = mix(hill, vec3(0.48, 0.47, 0.43), smoothstep(0.5, 0.72, slope + (fbm(p * 0.02) - 0.5) * 0.35) * 0.8);
    // Patches of woodland in the valley.
    float wood = smoothstep(0.62, 0.66, fbm(p * 0.006 + 2.0)) * smoothstep(300.0, 120.0, h);
    col = mix(hill, fieldCol, lower);
    col = mix(col, vec3(0.16, 0.22, 0.12) * (0.8 + vnoise(p * 0.15) * 0.4), wood);
    // High tops go blue-grey.
    col = mix(col, vec3(0.40, 0.40, 0.34), smoothstep(380.0, 600.0, h) * 0.45);
  }
  // Near the walls the grass grows rank and dark.
  float edge = min(min(abs(p.x - uField.x), abs(p.x - uField.y)), min(abs(p.y - uField.z), abs(p.y - uField.w)));
  col *= mix(0.8, 1.0, smoothstep(0.6, 3.5, edge));
  vec3 lit = lightIt(col, N, 1.0, vW);
  outColor = vec4(grade(haze(lit, vW)), 1.0);
}`;

const PROP_VS = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNrm;
layout(location = 2) in vec3 aCol;
layout(location = 3) in float aMat;
layout(location = 4) in float aPart;
uniform mat4 uViewProj;
uniform mat4 uModel;
uniform mat4 uParts[8];
out vec3 vW;
out vec3 vN;
out vec3 vC;
out vec3 vL;
flat out int vMat;
void main() {
  mat4 P = uParts[int(aPart + 0.5)];
  vec4 lp = P * vec4(aPos, 1.0);
  vec4 wp = uModel * lp;
  vW = wp.xyz;
  vN = mat3(uModel) * (mat3(P) * aNrm);
  vC = aCol;
  vL = aPos;
  vMat = int(aMat + 0.5);
  gl_Position = uViewProj * wp;
}`;

const PROP_FS = `#version 300 es
precision highp float;
in vec3 vW;
in vec3 vN;
in vec3 vC;
in vec3 vL;
flat in int vMat;
out vec4 outColor;
${NOISE_GLSL}
${LIGHT_GLSL}
void main() {
  vec3 N = normalize(vN);
  vec3 col = vC;
  float ao = clamp(N.z * 0.35 + 0.75, 0.45, 1.0);
  float spec = 0.0;
  float rough = 30.0;
  if (vMat == 1) {
    // Dry stone: irregular courses of stones with dark gaps.
    vec2 q = vec2((vW.x + vW.y) * 2.6, vW.z * 5.0);
    q.x += floor(q.y) * 0.5;
    vec2 f = fract(q);
    float gap = smoothstep(0.0, 0.08, f.x) * smoothstep(1.0, 0.92, f.x) * smoothstep(0.0, 0.12, f.y) * smoothstep(1.0, 0.85, f.y);
    float tone = hash(floor(q) + 3.0);
    col *= (0.72 + tone * 0.42) * mix(0.45, 1.0, gap);
    col = mix(col, vec3(0.55, 0.58, 0.42), step(0.82, vnoise(vW.xy * 1.7 + vW.z * 3.0)) * 0.35);
  } else if (vMat == 2) {
    // Fleece: lumpy and soft, with a little sheen where the light grazes it.
    float n = vnoise(vL.xy * 22.0 + vL.z * 13.0) * 0.6 + vnoise(vL.yz * 47.0) * 0.4;
    col *= 0.86 + n * 0.22;
    ao *= 0.92;
    float rim = pow(1.0 - max(dot(N, normalize(uCam - vW)), 0.0), 3.0);
    col += vec3(0.08, 0.07, 0.05) * rim;
  } else if (vMat == 3) {
    float g = vnoise(vec2(vL.x * 3.0, vL.y * 60.0 + vL.z * 60.0));
    col *= 0.86 + g * 0.2;
  } else if (vMat == 4) {
    spec = 0.22;
    rough = 18.0;
  } else if (vMat == 6) {
    float n = vnoise(vW.xy * 1.6 + vW.z * 1.3) * 0.6 + vnoise(vW.xz * 4.0) * 0.4;
    col *= 0.72 + n * 0.5;
    ao *= 0.85;
  } else if (vMat == 5) {
    col *= 0.92 + vnoise(vL.xz * 40.0) * 0.12;
  }
  vec3 lit = lightIt(col, N, ao, vW);
  if (spec > 0.0) {
    vec3 V = normalize(uCam - vW);
    vec3 H = normalize(uSun + V);
    lit += vec3(1.0, 0.93, 0.8) * pow(max(dot(N, H), 0.0), rough) * spec * max(dot(N, uSun), 0.0);
  }
  outColor = vec4(grade(haze(lit, vW)), 1.0);
}`;

const SKY_VS = `#version 300 es
const vec2 P[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 vP;
void main() {
  vP = P[gl_VertexID];
  gl_Position = vec4(vP, 0.9999, 1.0);
}`;

const SKY_FS = `#version 300 es
precision highp float;
in vec2 vP;
uniform mat4 uInvViewProj;
uniform vec3 uSun;
uniform vec3 uCam;
uniform float uTime;
out vec4 outColor;
${NOISE_GLSL}
void main() {
  vec4 a = uInvViewProj * vec4(vP, -1.0, 1.0);
  vec4 b = uInvViewProj * vec4(vP, 1.0, 1.0);
  vec3 dir = normalize(b.xyz / b.w - a.xyz / a.w);
  float up = clamp(dir.z, -0.05, 1.0);
  vec3 zenith = vec3(0.36, 0.53, 0.76);
  vec3 horizon = vec3(0.80, 0.82, 0.80);
  vec3 col = mix(horizon, zenith, pow(max(up, 0.0), 0.55));
  float sd = max(dot(dir, uSun), 0.0);
  col += vec3(1.0, 0.82, 0.55) * (pow(sd, 6.0) * 0.22 + pow(sd, 60.0) * 0.4);
  // Fair-weather cumulus on a plane far overhead, drifting slowly.
  if (dir.z > 0.0) {
    vec2 q = dir.xy / (dir.z + 0.06) * 900.0 + vec2(uTime * 2.5, uTime * 0.8);
    float c = fbm(q * 0.0011);
    c = smoothstep(0.52, 0.78, c + fbm(q * 0.004) * 0.12);
    float shade = fbm(q * 0.0011 + vec2(18.0, -11.0) * 0.06);
    vec3 cloud = mix(vec3(0.97, 0.95, 0.90), vec3(0.66, 0.68, 0.72), smoothstep(0.45, 0.8, shade));
    cloud += vec3(0.12, 0.08, 0.03) * pow(sd, 3.0);
    col = mix(col, cloud, c * smoothstep(0.0, 0.12, dir.z) * 0.92);
  }
  col = mix(col, vec3(0.71, 0.76, 0.80), smoothstep(0.12, -0.02, dir.z) * 0.6);
  col = col / (1.0 + col * 0.18);
  outColor = vec4(col, 1.0);
}`;

const SHADOW_VS = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 2) in vec3 aCol;
uniform mat4 uViewProj;
uniform mat4 uModel;
out float vA;
void main() {
  vA = aCol.r;
  gl_Position = uViewProj * uModel * vec4(aPos, 1.0);
}`;

const SHADOW_FS = `#version 300 es
precision highp float;
in float vA;
uniform float uStrength;
out vec4 outColor;
void main() {
  float a = smoothstep(0.0, 0.75, vA) * uStrength;
  outColor = vec4(0.05, 0.07, 0.10, a);
}`;

const BINO_VS = `#version 300 es
const vec2 P[4] = vec2[4](vec2(0.0, 0.0), vec2(1.0, 0.0), vec2(0.0, 1.0), vec2(1.0, 1.0));
out vec2 vUv;
void main() {
  vUv = P[gl_VertexID];
  gl_Position = vec4(vUv * 2.0 - 1.0, 0.0, 1.0);
}`;

const BINO_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uSize;
out vec4 outColor;
void main() {
  vec2 p = vUv * uSize;
  float r = uSize.y * 0.5 - 3.0;
  float off = (uSize.x * 0.5 - r - 3.0);
  vec2 c1 = vec2(uSize.x * 0.5 - off, uSize.y * 0.5);
  vec2 c2 = vec2(uSize.x * 0.5 + off, uSize.y * 0.5);
  float d = min(length(p - c1), length(p - c2));
  float lens = 1.0 - smoothstep(r - 1.2, r + 0.3, d);
  float housing = 1.0 - smoothstep(r + 2.0, r + 3.4, d);
  vec3 col = texture(uTex, vUv).rgb;
  float vig = smoothstep(r * 1.02, r * 0.45, d);
  col *= mix(0.42, 1.0, vig);
  col = mix(vec3(0.08, 0.09, 0.08), col, lens);
  float a = max(lens, housing * 0.92);
  outColor = vec4(col * a, a);
}`;

function compile(gl: WebGL2RenderingContext, vs: string, fs: string): WebGLProgram {
  const make = (type: number, src: string) => {
    const s = gl.createShader(type);
    if (!s) throw new Error('shader');
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'compile');
    return s;
  };
  const p = gl.createProgram();
  if (!p) throw new Error('program');
  gl.attachShader(p, make(gl.VERTEX_SHADER, vs));
  gl.attachShader(p, make(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link');
  return p;
}

interface Mesh {
  vao: WebGLVertexArrayObject;
  count: number;
  indexed: boolean;
}

function terrainGrid(
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  step: number,
  hole?: [number, number, number, number],
) {
  const nx = Math.round((x1 - x0) / step) + 1;
  const ny = Math.round((y1 - y0) / step) + 1;
  const pos = new Float32Array(nx * ny * 6);
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const x = x0 + i * step;
      const y = y0 + j * step;
      const k = (j * nx + i) * 6;
      const n = groundNormal(x, y);
      pos[k] = x;
      pos[k + 1] = y;
      pos[k + 2] = ground(x, y);
      pos[k + 3] = n[0];
      pos[k + 4] = n[1];
      pos[k + 5] = n[2];
    }
  }
  const idx: number[] = [];
  for (let j = 0; j < ny - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const cx0 = x0 + i * step;
      const cy0 = y0 + j * step;
      if (hole && cx0 >= hole[0] && cx0 + step <= hole[1] && cy0 >= hole[2] && cy0 + step <= hole[3]) continue;
      const a = j * nx + i;
      const b = a + 1;
      const c = a + nx;
      const d = c + 1;
      idx.push(a, b, d, a, d, c);
    }
  }
  return { pos, idx: new Uint32Array(idx) };
}

export class Renderer {
  private gl: WebGL2RenderingContext;
  private canvas: HTMLCanvasElement;
  private terrainProg: WebGLProgram;
  private propProg: WebGLProgram;
  private skyProg: WebGLProgram;
  private shadowProg: WebGLProgram;
  private binoProg: WebGLProgram;
  private near: Mesh;
  private far: Mesh;
  private skirt: Mesh;
  private scenery: Mesh;
  private sheep: Mesh;
  private dog: Mesh;
  private handler: Mesh;
  private gate: Mesh;
  private disc: Mesh;
  private emptyVao: WebGLVertexArrayObject;
  private fbo: WebGLFramebuffer | null = null;
  private fboTex: WebGLTexture | null = null;
  private fboDepth: WebGLRenderbuffer | null = null;
  private fboSize = [0, 0];
  private viewProj = mat4();
  private model = mat4();
  private parts: Float32Array = new Float32Array(16 * 8);
  private tmp = mat4();
  private loc = new Map<WebGLProgram, Map<string, WebGLUniformLocation | null>>();
  lost = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('no webgl2');
    this.gl = gl;
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.lost = true;
    });
    this.terrainProg = compile(gl, TERRAIN_VS, TERRAIN_FS);
    this.propProg = compile(gl, PROP_VS, PROP_FS);
    this.skyProg = compile(gl, SKY_VS, SKY_FS);
    this.shadowProg = compile(gl, SHADOW_VS, SHADOW_FS);
    this.binoProg = compile(gl, BINO_VS, BINO_FS);
    const nearRect: [number, number, number, number] = [-200, 200, -80, 320];
    const n = terrainGrid(nearRect[0], nearRect[1], nearRect[2], nearRect[3], 2);
    this.near = this.terrainMesh(n.pos, n.idx);
    const f = terrainGrid(-3200, 3200, -1600, 4400, 40, nearRect);
    this.far = this.terrainMesh(f.pos, f.idx);
    this.skirt = this.skirtMesh(nearRect);
    this.scenery = this.propMesh(sceneryMesh());
    this.sheep = this.propMesh(sheepMesh());
    this.dog = this.propMesh(dogMesh());
    this.handler = this.propMesh(handlerMesh());
    this.gate = this.propMesh(penGateMesh());
    this.disc = this.propMesh(discMesh());
    this.emptyVao = gl.createVertexArray()!;
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
  }

  private u(p: WebGLProgram, name: string): WebGLUniformLocation | null {
    let m = this.loc.get(p);
    if (!m) {
      m = new Map();
      this.loc.set(p, m);
    }
    if (!m.has(name)) m.set(name, this.gl.getUniformLocation(p, name));
    return m.get(name) ?? null;
  }

  private terrainMesh(pos: Float32Array, idx: Uint32Array): Mesh {
    const gl = this.gl;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    const vb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, pos, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
    const ib = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { vao, count: idx.length, indexed: true };
  }

  /** A curtain hanging down from the edge of the near ground, hiding seams with the coarse far ground. */
  private skirtMesh(r: [number, number, number, number]): Mesh {
    const pts: [number, number][] = [];
    const step = 2;
    for (let x = r[0]; x < r[1]; x += step) pts.push([x, r[2]]);
    for (let y = r[2]; y < r[3]; y += step) pts.push([r[1], y]);
    for (let x = r[1]; x > r[0]; x -= step) pts.push([x, r[3]]);
    for (let y = r[3]; y > r[2]; y -= step) pts.push([r[0], y]);
    pts.push(pts[0]);
    const data: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const [x, y] = pts[i];
      const g = ground(x, y);
      const nrm = groundNormal(x, y);
      data.push(x, y, g + 1.5, nrm[0], nrm[1], nrm[2], x, y, g - 6, nrm[0], nrm[1], nrm[2]);
      if (i > 0) {
        const a = (i - 1) * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2, a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
    }
    return this.terrainMesh(new Float32Array(data), new Uint32Array(idx));
  }

  private propMesh(data: Float32Array): Mesh {
    const gl = this.gl;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    const vb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    const s = STRIDE * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, s, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, s, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 3, gl.FLOAT, false, s, 24);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 1, gl.FLOAT, false, s, 36);
    gl.enableVertexAttribArray(4);
    gl.vertexAttribPointer(4, 1, gl.FLOAT, false, s, 40);
    gl.bindVertexArray(null);
    return { vao, count: data.length / STRIDE, indexed: false };
  }

  resize(): { w: number; h: number; dpr: number } {
    const dprRaw = Math.min(window.devicePixelRatio || 1, 2);
    const cw = this.canvas.clientWidth || 1;
    const ch = this.canvas.clientHeight || 1;
    let dpr = dprRaw;
    if (cw * ch * dpr * dpr > 3.4e6) dpr = Math.sqrt(3.4e6 / (cw * ch));
    const w = Math.max(1, Math.round(cw * dpr));
    const h = Math.max(1, Math.round(ch * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    return { w, h, dpr };
  }

  private setView(v: View, aspect: number): void {
    const proj = perspective(mat4(), v.fov, aspect, Math.max(0.25, v.fov < 0.3 ? 2 : 0.25), 9000);
    const view = lookAt(mat4(), v.eye[0], v.eye[1], v.eye[2], v.target[0], v.target[1], v.target[2]);
    multiply(this.viewProj, proj, view);
  }

  private ensureFbo(w: number, h: number): void {
    const gl = this.gl;
    if (this.fbo && this.fboSize[0] === w && this.fboSize[1] === h) return;
    if (this.fbo) gl.deleteFramebuffer(this.fbo);
    if (this.fboTex) gl.deleteTexture(this.fboTex);
    if (this.fboDepth) gl.deleteRenderbuffer(this.fboDepth);
    this.fboTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.fboTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.fboDepth = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.fboDepth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
    this.fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.fboTex, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.fboDepth);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.fboSize = [w, h];
  }

  render(s: Scene): void {
    if (this.lost) return;
    const gl = this.gl;
    const { w, h, dpr } = this.resize();
    if (s.bino && s.binoRect) {
      const bw = Math.max(2, Math.round(s.binoRect[2] * dpr));
      const bh = Math.max(2, Math.round(s.binoRect[3] * dpr));
      this.ensureFbo(bw, bh);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
      gl.viewport(0, 0, bw, bh);
      this.drawWorld(s, s.bino, bw / bh);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    gl.viewport(0, 0, w, h);
    this.drawWorld(s, s.view, w / h);
    if (s.bino && s.binoRect && this.fboTex) {
      const [l, t, bw, bh] = s.binoRect;
      const vx = Math.round(l * dpr);
      const vy = Math.round(h - (t + bh) * dpr);
      gl.viewport(vx, vy, Math.round(bw * dpr), Math.round(bh * dpr));
      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(this.binoProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.fboTex);
      gl.uniform1i(this.u(this.binoProg, 'uTex'), 0);
      gl.uniform2f(this.u(this.binoProg, 'uSize'), bw * dpr, bh * dpr);
      gl.bindVertexArray(this.emptyVao);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.disable(gl.BLEND);
      gl.enable(gl.DEPTH_TEST);
    }
  }

  private drawWorld(s: Scene, v: View, aspect: number): void {
    const gl = this.gl;
    this.setView(v, aspect);
    gl.clearColor(0.71, 0.76, 0.8, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // Sky first, at the far plane.
    gl.depthMask(false);
    gl.useProgram(this.skyProg);
    const inv = invert(mat4(), this.viewProj);
    if (inv) gl.uniformMatrix4fv(this.u(this.skyProg, 'uInvViewProj'), false, inv);
    gl.uniform3fv(this.u(this.skyProg, 'uSun'), SUN);
    gl.uniform3fv(this.u(this.skyProg, 'uCam'), v.eye);
    gl.uniform1f(this.u(this.skyProg, 'uTime'), s.time);
    gl.bindVertexArray(this.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.depthMask(true);

    // Ground.
    gl.useProgram(this.terrainProg);
    gl.uniformMatrix4fv(this.u(this.terrainProg, 'uViewProj'), false, this.viewProj);
    gl.uniform3fv(this.u(this.terrainProg, 'uSun'), SUN);
    gl.uniform3fv(this.u(this.terrainProg, 'uCam'), v.eye);
    gl.uniform4f(this.u(this.terrainProg, 'uField'), FIELD.x0, FIELD.x1, FIELD.y0, FIELD.y1);
    gl.uniform1f(this.u(this.terrainProg, 'uTime'), s.time);
    for (const m of [this.near, this.far]) {
      gl.bindVertexArray(m.vao);
      gl.drawElements(gl.TRIANGLES, m.count, gl.UNSIGNED_INT, 0);
    }
    gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(this.skirt.vao);
    gl.drawElements(gl.TRIANGLES, this.skirt.count, gl.UNSIGNED_INT, 0);

    // Props and animals.
    const p = this.propProg;
    gl.useProgram(p);
    gl.uniformMatrix4fv(this.u(p, 'uViewProj'), false, this.viewProj);
    gl.uniform3fv(this.u(p, 'uSun'), SUN);
    gl.uniform3fv(this.u(p, 'uCam'), v.eye);
    gl.uniform1f(this.u(p, 'uTime'), s.time);
    this.identityParts();
    gl.uniformMatrix4fv(this.u(p, 'uModel'), false, mat4());
    gl.uniformMatrix4fv(this.u(p, 'uParts'), false, this.parts);
    this.draw(this.scenery);
    // The pen gate on its hinge.
    {
      const b = penBox();
      const ang = s.penGate * 2.2;
      // Shut it runs north from the hinge (yaw PI/2); opening swings it west and round to the south-west.
      compose(this.model, b.x0, b.y0, ground(b.x0, b.y0), Math.PI / 2 + ang);
      gl.uniformMatrix4fv(this.u(p, 'uModel'), false, this.model);
      this.draw(this.gate);
    }
    for (const sh of s.sheep) this.drawSheep(sh);
    for (const sh of s.extraSheep) this.drawSheep(sh);
    this.drawDog(s.dog);
    this.drawDog(s.setoutDog);
    this.drawFigure(s.handler);
    this.drawFigure(s.setoutMan);
    gl.enable(gl.CULL_FACE);

    // Long late-afternoon shadows on the grass.
    gl.useProgram(this.shadowProg);
    gl.uniformMatrix4fv(this.u(this.shadowProg, 'uViewProj'), false, this.viewProj);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(-2, -4);
    gl.disable(gl.CULL_FACE);
    for (const sh of s.sheep) this.shadow(sh.x, sh.y, 0.7, 0.45, 0.5);
    for (const sh of s.extraSheep) this.shadow(sh.x, sh.y, 0.7, 0.45, 0.5);
    this.shadow(s.dog.x, s.dog.y, 0.55 * (1 - s.dog.lie * 0.4), 0.3, 0.45);
    this.shadow(s.handler.x, s.handler.y, 1.75, 0.3, 0.5);
    this.shadow(s.setoutMan.x, s.setoutMan.y, 1.75, 0.3, 0.5);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.enable(gl.CULL_FACE);
  }

  private draw(m: Mesh): void {
    const gl = this.gl;
    gl.bindVertexArray(m.vao);
    gl.drawArrays(gl.TRIANGLES, 0, m.count);
  }

  private identityParts(): void {
    for (let i = 0; i < 8; i++) {
      this.parts.fill(0, i * 16, i * 16 + 16);
      this.parts[i * 16] = this.parts[i * 16 + 5] = this.parts[i * 16 + 10] = this.parts[i * 16 + 15] = 1;
    }
  }

  private setPart(i: number, m: Mat4): void {
    this.parts.set(m, i * 16);
  }

  /** Model matrix that stands an animal on the slope, nose up or down with the ground. */
  private stand(x: number, y: number, heading: number, len: number, lift = 0): void {
    const c = Math.cos(heading);
    const sn = Math.sin(heading);
    const gf = ground(x + c * len, y + sn * len);
    const gb = ground(x - c * len, y - sn * len);
    const pitch = -Math.atan2(gf - gb, len * 2);
    compose(this.model, x, y, ground(x, y) + lift, heading, pitch);
  }

  private drawSheep(sh: SheepPose): void {
    const gl = this.gl;
    const p = this.propProg;
    this.stand(sh.x, sh.y, sh.heading, 0.45);
    const run = sh.speed > 2.2;
    const amp = run ? 0.65 : 0.42 * Math.min(1, sh.speed / 1.1);
    const bob = Math.abs(Math.sin(sh.phase)) * 0.03 * Math.min(1, sh.speed);
    compose(this.tmp, 0, 0, bob, 0);
    this.setPart(0, this.tmp);
    const nk = SHEEP_PIVOTS.neck;
    const g = sh.graze;
    compose(
      this.tmp,
      nk[0] + g * 0.04,
      nk[1],
      nk[2] - g * 0.16 + bob,
      0,
      -0.15 + g * 1.15 + Math.sin(sh.phase * 2) * 0.04 * amp,
    );
    this.setPart(1, this.tmp);
    const offs = run ? [0, 0.5, Math.PI, Math.PI + 0.5] : [0, Math.PI, Math.PI, 0];
    for (let i = 0; i < 4; i++) {
      const hp = SHEEP_PIVOTS.legs[i];
      compose(this.tmp, hp[0], hp[1], hp[2] + bob, 0, Math.sin(sh.phase + offs[i]) * amp);
      this.setPart(2 + i, this.tmp);
    }
    const tp = SHEEP_PIVOTS.tail;
    compose(this.tmp, tp[0], tp[1], tp[2] + bob, Math.sin(sh.phase * 0.7) * 0.2, 0.3);
    this.setPart(6, this.tmp);
    gl.uniformMatrix4fv(this.u(p, 'uModel'), false, this.model);
    gl.uniformMatrix4fv(this.u(p, 'uParts'), false, this.parts);
    this.draw(this.sheep);
  }

  private drawDog(d: DogPose): void {
    const gl = this.gl;
    const p = this.propProg;
    const lie = d.lie;
    const crouch = d.crouch * (1 - lie);
    const gallop = d.speed > 3.2;
    const drop = -crouch * 0.1 - lie * 0.26;
    this.stand(d.x, d.y, d.heading, 0.35);
    const flex = gallop ? Math.sin(d.gait) * 0.08 : 0;
    const bob = gallop ? Math.abs(Math.sin(d.gait)) * 0.05 : Math.abs(Math.sin(d.gait)) * 0.015 * Math.min(1, d.speed);
    compose(this.tmp, 0, 0, drop + bob, 0, flex);
    this.setPart(0, this.tmp);
    const nk = DOG_PIVOTS.neck;
    // Stalking, the head drops level with the back and the eye goes on the sheep.
    compose(
      this.tmp,
      nk[0],
      nk[1],
      nk[2] + drop + bob - crouch * 0.1 + lie * 0.06,
      0,
      crouch * 0.3 - lie * 0.05 + (gallop ? 0.15 : 0),
    );
    this.setPart(1, this.tmp);
    let amp: number;
    let offs = [0, Math.PI, Math.PI, 0];
    if (gallop) {
      amp = 0.8;
      offs = [0, 0.45, Math.PI, Math.PI + 0.45];
    } else amp = 0.45 * Math.min(1, d.speed / 1.4);
    for (let i = 0; i < 4; i++) {
      const hp = DOG_PIVOTS.legs[i];
      const swing = Math.sin(d.gait + offs[i]) * amp * (1 - lie);
      const fold = -1.45 * lie;
      compose(this.tmp, hp[0], hp[1], hp[2] + drop + bob, 0, swing + fold);
      this.setPart(2 + i, this.tmp);
    }
    const tp = DOG_PIVOTS.tail;
    compose(
      this.tmp,
      tp[0],
      tp[1],
      tp[2] + drop + bob,
      Math.sin(d.gait * 0.5) * 0.15,
      -crouch * 0.3 + (gallop ? -0.4 : 0),
    );
    this.setPart(6, this.tmp);
    gl.uniformMatrix4fv(this.u(p, 'uModel'), false, this.model);
    gl.uniformMatrix4fv(this.u(p, 'uParts'), false, this.parts);
    this.draw(this.dog);
  }

  private drawFigure(f: FigurePose): void {
    const gl = this.gl;
    const p = this.propProg;
    compose(this.model, f.x, f.y, ground(f.x, f.y), f.heading);
    this.identityParts();
    const swing = f.moving ? Math.sin(f.walking) * 0.4 : 0;
    for (let i = 0; i < 2; i++) {
      const hp = HANDLER_PIVOTS.legs[i];
      compose(this.tmp, hp[0], hp[1], hp[2], 0, i ? -swing : swing);
      this.setPart(1 + i, this.tmp);
    }
    const ap = HANDLER_PIVOTS.arm;
    compose(this.tmp, ap[0], ap[1], ap[2], 0, f.moving ? -swing * 0.5 : -0.05);
    this.setPart(3, this.tmp);
    gl.uniformMatrix4fv(this.u(p, 'uModel'), false, this.model);
    gl.uniformMatrix4fv(this.u(p, 'uParts'), false, this.parts);
    this.draw(this.handler);
    this.identityParts();
  }

  /** A soft shadow stretched away from the low sun, its length set by the height of what casts it. */
  private shadow(x: number, y: number, height: number, width: number, strength: number): void {
    const gl = this.gl;
    const sx = -SUN[0];
    const sy = -SUN[1];
    const sl = Math.hypot(sx, sy) || 1;
    const tanEl = SUN[2] / Math.hypot(SUN[0], SUN[1]);
    const len = height / tanEl;
    const cx = x + (sx / sl) * len * 0.45;
    const cy = y + (sy / sl) * len * 0.45;
    const yaw = Math.atan2(sy, sx);
    compose(this.model, cx, cy, ground(cx, cy) + 0.03, yaw, 0, 0, len * 0.55 + 0.2, width, 1);
    gl.uniformMatrix4fv(this.u(this.shadowProg, 'uModel'), false, this.model);
    gl.uniform1f(this.u(this.shadowProg, 'uStrength'), strength);
    this.draw(this.disc);
  }

  /** Project a world point to CSS pixels in the main view (null if behind the camera). */
  project(v: View, x: number, y: number, z: number, cssW: number, cssH: number): [number, number] | null {
    this.setView(v, cssW / cssH);
    const m = this.viewProj;
    const cx = m[0] * x + m[4] * y + m[8] * z + m[12];
    const cy = m[1] * x + m[5] * y + m[9] * z + m[13];
    const cw = m[3] * x + m[7] * y + m[11] * z + m[15];
    if (cw <= 0) return null;
    return [((cx / cw) * 0.5 + 0.5) * cssW, (1 - ((cy / cw) * 0.5 + 0.5)) * cssH];
  }
}
