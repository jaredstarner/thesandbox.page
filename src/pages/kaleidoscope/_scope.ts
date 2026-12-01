// The eyepiece. Every pixel is a ray from the eye down the tube: it bounces between the mirror
// planes, losing a little light at each one, until it reaches the cell at the far end and picks
// up whatever colour the glass lets through there. A ray that meets a blackened side, or is
// turned back toward the eye by leaning mirrors, sees dark.

import type { Tube } from './_mirrors';

const VS = `#version 300 es
in vec2 aPos;
out vec2 vP;
void main() {
  vP = aPos;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const FS = `#version 300 es
precision highp float;
in vec2 vP;
out vec4 frag;

uniform sampler2D uCell;
uniform vec4 uPlane[4];
uniform int uKind[4];
uniform int uCount;
uniform vec3 uEye;
uniform float uLen;
uniform float uObj;
uniform float uTanFov;
uniform float uRot;
uniform float uPx;
uniform vec3 uRefl;
uniform int uSS;

// Follow one ray. Returns linear light.
vec3 trace(vec2 q) {
  vec3 o = uEye;
  vec3 d = normalize(vec3(q * uTanFov, 1.0));
  vec3 thr = vec3(1.0);
  // The cell image is magnified the same everywhere in an untapered tube, so one gradient
  // serves every pixel and the seams between images don't pick a blurry mip level.
  float g = uPx * uTanFov * uLen * uObj * 0.5;
  int last = -1;
  for (int i = 0; i < 72; i++) {
    float tEnd = (uLen - o.z) / d.z;
    float best = tEnd;
    int hit = -1;
    for (int k = 0; k < 4; k++) {
      if (k >= uCount) break;
      if (k == last) continue;
      vec4 pl = uPlane[k];
      float dn = dot(pl.xyz, d);
      if (dn < -1e-7) {
        // A ray that meets the line where two mirrors join can land a hair outside the second
        // one after bouncing off the first; take that bounce at once instead of letting the ray
        // slip out between them.
        float t = (pl.w - dot(pl.xyz, o)) / dn;
        if (t > -1e-4 && t < best) {
          best = max(t, 0.0);
          hit = k;
        }
      }
    }
    if (hit < 0) {
      vec2 xy = (o.xy + d.xy * tEnd) * uObj;
      vec2 uv = vec2(0.5 + 0.5 * xy.x, 0.5 - 0.5 * xy.y);
      return textureGrad(uCell, uv, vec2(g, 0.0), vec2(0.0, g)).rgb * thr;
    }
    o += d * best;
    if (uKind[hit] == 1) return vec3(0.006, 0.005, 0.004) * thr;
    d = reflect(d, uPlane[hit].xyz);
    thr *= uRefl;
    last = hit;
    if (d.z < 1e-4) return vec3(0.0);
  }
  return vec3(0.0);
}

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

void main() {
  float r = length(vP);
  if (r > 1.0) {
    frag = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }
  float c = cos(uRot);
  float s = sin(uRot);
  vec3 col = vec3(0.0);
  float n = float(uSS);
  for (int j = 0; j < 3; j++) {
    if (j >= uSS) break;
    for (int i = 0; i < 3; i++) {
      if (i >= uSS) break;
      vec2 off = (vec2(float(i), float(j)) + 0.5) / n - 0.5;
      // A rotated grid keeps the samples off the image's own axes.
      off = vec2(off.x * 0.894 - off.y * 0.447, off.x * 0.447 + off.y * 0.894);
      vec2 p = vP + off * uPx;
      // Turning the tube turns the whole image on the screen.
      vec2 q = vec2(c * p.x + s * p.y, -s * p.x + c * p.y);
      col += trace(q);
    }
  }
  col /= n * n;
  // The eyepiece darkens a little toward its rim.
  col *= mix(1.0, 0.72, smoothstep(0.55, 1.0, r));
  col *= smoothstep(1.0, 0.985, r);
  vec3 outc = pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2));
  outc += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  frag = vec4(outc, 1.0);
}`;

export interface Scope {
  setTube(t: Tube): void;
  upload(cell: HTMLCanvasElement): void;
  render(rot: number): void;
  resize(px: number): void;
  canvas: HTMLCanvasElement;
}

function compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type);
  if (!sh) throw new Error('shader');
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    console.error(log);
    throw new Error(`shader compile: ${log}`);
  }
  return sh;
}

export function createScope(canvas: HTMLCanvasElement): Scope | null {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: false });
  if (!gl) return null;

  const prog = gl.createProgram();
  gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VS));
  gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FS));
  gl.bindAttribLocation(prog, 0, 'aPos');
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    console.error(gl.getProgramInfoLog(prog));
    return null;
  }
  gl.useProgram(prog);

  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const tex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);

  const u = (name: string) => gl.getUniformLocation(prog, name);
  const U = {
    cell: u('uCell'),
    plane: u('uPlane'),
    kind: u('uKind'),
    count: u('uCount'),
    eye: u('uEye'),
    len: u('uLen'),
    obj: u('uObj'),
    tanFov: u('uTanFov'),
    rot: u('uRot'),
    px: u('uPx'),
    refl: u('uRefl'),
    ss: u('uSS'),
  };
  gl.uniform1i(U.cell, 0);
  // Aluminised mirrors: about seven per cent lost at each bounce, a touch more in the blue.
  gl.uniform3f(U.refl, 0.935, 0.93, 0.915);

  let size = 1;

  return {
    canvas,
    setTube(t) {
      gl.uniform4fv(U.plane, t.planes);
      gl.uniform1iv(U.kind, t.kinds);
      gl.uniform1i(U.count, t.count);
      gl.uniform3f(U.eye, t.eye[0], t.eye[1], t.eye[2]);
      gl.uniform1f(U.len, t.length);
      gl.uniform1f(U.obj, t.objScale);
      gl.uniform1f(U.tanFov, t.tanFov);
    },
    upload(cell) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, cell);
      gl.generateMipmap(gl.TEXTURE_2D);
    },
    resize(px) {
      size = Math.max(16, Math.round(px));
      if (canvas.width !== size || canvas.height !== size) {
        canvas.width = size;
        canvas.height = size;
      }
      gl.viewport(0, 0, size, size);
      gl.uniform1f(U.px, 2 / size);
      // Fewer samples on very large canvases, where pixels are already small.
      gl.uniform1i(U.ss, size > 1800 ? 1 : 2);
    },
    render(rot) {
      gl.uniform1f(U.rot, rot);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
  };
}
