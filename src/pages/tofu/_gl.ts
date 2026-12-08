// The map, drawn in one full-screen pass. Every pixel works out which sheet and
// cell it falls in and reads that cell's colour, state, block, and glyph from
// textures, so a million cells cost the same as one.
//
// Far out, a mipmapped copy of the colours averages many cells into a pixel
// (with each glyph's ink folded in, so dense scripts read darker). Closer in,
// each cell gets its own colour plus its glyph from the atlas the census drew.

import { CELL, PER_LAYER, SHEET as ATLAS } from './_scan';
import { GAP, PLANE, TEX_H, TEX_W } from './_layout';

const VERT = `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;

const FRAG = `#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;
precision highp sampler2DArray;

uniform sampler2D uTint;
uniform sampler2D uFar;
uniform usampler2D uCell;
uniform sampler2DArray uAtlas;
uniform vec2 uOrigin;
uniform float uScale;
uniform float uHeight;
uniform int uCols;
uniform int uMode;
uniform int uHoverBlock;
uniform ivec3 uHoverCell;
uniform vec4 uFlash;
uniform float uGlyphs;
out vec4 outColor;

const float PLANE = ${PLANE.toFixed(1)};
const float PITCH = ${(PLANE + GAP).toFixed(1)};
const vec3 TABLE = vec3(0.890, 0.871, 0.824);
const vec3 INK = vec3(0.122, 0.114, 0.102);
const vec3 TOFU = vec3(0.867, 0.263, 0.153);
const vec3 CREAM = vec3(0.984, 0.953, 0.914);

// The texel of a map point, or (-1, -1) off the sheets.
ivec2 texelAt(vec2 w) {
  vec2 slot = floor(w / PITCH);
  vec2 local = w - slot * PITCH;
  int plane = int(slot.y) * uCols + int(slot.x);
  if (slot.x < 0.0 || slot.y < 0.0 || int(slot.x) >= uCols || plane > 16 || local.x >= PLANE || local.y >= PLANE)
    return ivec2(-1);
  return ivec2(plane % 4, plane / 4) * 256 + ivec2(floor(local));
}

int blockAt(vec2 w) {
  ivec2 t = texelAt(w);
  if (t.x < 0) return -1;
  return int(texelFetch(uCell, t, 0).r >> 20u);
}

void main() {
  vec2 px = vec2(gl_FragCoord.x, uHeight - gl_FragCoord.y);
  vec2 w = uOrigin + px / uScale;
  vec2 slot = floor(w / PITCH);
  vec2 local = w - slot * PITCH;
  int plane = int(slot.y) * uCols + int(slot.x);
  bool onGrid = slot.x >= 0.0 && slot.y >= 0.0 && int(slot.x) < uCols && plane <= 16;

  if (!onGrid || local.x >= PLANE || local.y >= PLANE) {
    vec3 c = TABLE;
    if (onGrid) {
      // A soft shadow, a little down and to the right of each sheet.
      vec2 q = (local - vec2(PLANE * 0.5)) * uScale - vec2(1.5, 2.5);
      vec2 d = max(abs(q) - vec2(PLANE * 0.5 * uScale), 0.0);
      c *= 1.0 - exp(-length(d) / 4.0) * 0.2;
    }
    outColor = vec4(c, 1.0);
    return;
  }

  ivec2 cell = ivec2(floor(local));
  vec2 f = local - vec2(cell);
  ivec2 tile = ivec2(plane % 4, plane / 4) * 256;
  ivec2 tc = tile + cell;
  vec4 t = texelFetch(uTint, tc, 0);
  int state = int(t.a * 255.0 + 0.5);
  uint info = texelFetch(uCell, tc, 0).r;
  int slotId = int(info & 0xFFFFFu) - 1;
  int block = int(info >> 20u);

  vec3 far = texture(uFar, (vec2(tile) + local) / vec2(${TEX_W.toFixed(1)}, ${TEX_H.toFixed(1)})).rgb;

  vec3 near = t.rgb;
  if (state == 5 || state == 6) {
    float stripe = step(0.5, fract((w.x + w.y) * uScale / 7.0));
    near = mix(near, vec3(0.973, 0.961, 0.933), stripe * (state == 5 ? 0.85 : 0.45));
  }
  if ((state == 2 || state == 3) && slotId >= 0 && uGlyphs > 0.0) {
    int layer = slotId / ${PER_LAYER};
    int gi = slotId - layer * ${PER_LAYER};
    vec2 g = vec2(float(gi % ${ATLAS / CELL}), float(gi / ${ATLAS / CELL})) * ${CELL.toFixed(1)};
    float lod = clamp(log2(${CELL.toFixed(1)} / uScale), 0.0, 4.0);
    float h = 0.5 * exp2(lod);
    vec2 p = clamp(f * ${CELL.toFixed(1)}, vec2(h), vec2(${CELL.toFixed(1)} - h));
    float a = textureLod(uAtlas, vec3((g + p) / ${ATLAS.toFixed(1)}, float(layer)), lod).r * uGlyphs;
    vec3 ink = state == 3 ? (uMode == 0 ? CREAM : TOFU) : INK;
    near = mix(near, ink, a * 0.92);
  }
  if (state == 0 && uScale > 7.0) {
    float d = length(f - 0.5) * uScale;
    near = mix(near, INK, (1.0 - smoothstep(0.5, 1.3, d)) * 0.16 * smoothstep(7.0, 12.0, uScale));
  }
  if (uScale > 14.0) {
    vec2 e = min(f, 1.0 - f) * uScale;
    near = mix(near, INK, (1.0 - smoothstep(0.0, 1.0, min(e.x, e.y))) * 0.07 * smoothstep(14.0, 24.0, uScale));
  }

  vec3 c = mix(far, near, smoothstep(1.4, 2.8, uScale));

  // Block borders: a hairline wherever the block changes.
  float one = 1.0 / uScale;
  int bl = blockAt(w - vec2(max(one, 0.0), 0.0));
  int bu = blockAt(w - vec2(0.0, one));
  float border = (bl >= 0 && bl != block) || (bu >= 0 && bu != block) ? 1.0 : 0.0;
  c = mix(c, INK, border * mix(0.0, 0.34, smoothstep(0.7, 3.0, uScale)));

  // The block under the pointer: a firm outline and a little shade.
  if (uHoverBlock > 0) {
    if (block == uHoverBlock) {
      int br = blockAt(w + vec2(one, 0.0));
      int bd = blockAt(w + vec2(0.0, one));
      bool edge = bl != block || bu != block || br != block || bd != block;
      c = edge ? mix(c, INK, 0.85) : mix(c, INK, 0.06);
    }
  }

  // The cell under the pointer, once cells are big enough to point at.
  if (uHoverCell.x == plane && cell == uHoverCell.yz && uScale > 6.0) {
    vec2 e = min(f, 1.0 - f) * uScale;
    c = mix(c, INK, 1.0 - smoothstep(1.0, 2.0, min(e.x, e.y)));
  }

  // A found character rings for a moment.
  if (uFlash.w > 0.0 && int(uFlash.x) == plane) {
    vec2 d = abs(local - (uFlash.yz + 0.5)) * uScale;
    float r = max(d.x, d.y) - (0.5 * uScale + 5.0 + 22.0 * (1.0 - uFlash.w));
    c = mix(c, TOFU, (1.0 - smoothstep(1.0, 2.5, abs(r))) * uFlash.w);
  }

  // The sheet's own edge.
  vec2 e = min(local, vec2(PLANE) - local) * uScale;
  c = mix(c, INK, (1.0 - smoothstep(0.0, 1.0, min(e.x, e.y))) * 0.3);

  outColor = vec4(c, 1.0);
}`;

export interface MapUniforms {
  originX: number;
  originY: number;
  scale: number;
  cols: number;
  mode: number;
  hoverBlock: number;
  hoverCell: [number, number, number];
  flash: [number, number, number, number];
  glyphs: number;
}

export class MapGL {
  readonly gl: WebGL2RenderingContext;
  private prog: WebGLProgram;
  private tint: WebGLTexture;
  private far: WebGLTexture;
  private cells: WebGLTexture;
  private atlas: WebGLTexture;
  private loc: Record<string, WebGLUniformLocation | null> = {};

  constructor(canvas: HTMLCanvasElement, layers: number) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: false });
    if (!gl) throw new Error('WebGL 2 is not available');
    this.gl = gl;
    this.prog = this.program();
    gl.useProgram(this.prog);
    for (const name of [
      'uTint',
      'uFar',
      'uCell',
      'uAtlas',
      'uOrigin',
      'uScale',
      'uHeight',
      'uCols',
      'uMode',
      'uHoverBlock',
      'uHoverCell',
      'uFlash',
      'uGlyphs',
    ])
      this.loc[name] = gl.getUniformLocation(this.prog, name);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(this.prog, 'aPos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);

    this.tint = this.texture(0, gl.TEXTURE_2D, () => {
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, TEX_W, TEX_H);
      this.nearest(gl.TEXTURE_2D);
    });
    const farLevels = 1 + Math.floor(Math.log2(Math.max(TEX_W, TEX_H)));
    this.far = this.texture(1, gl.TEXTURE_2D, () => {
      gl.texStorage2D(gl.TEXTURE_2D, farLevels, gl.RGBA8, TEX_W, TEX_H);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    });
    this.cells = this.texture(2, gl.TEXTURE_2D, () => {
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R32UI, TEX_W, TEX_H);
      this.nearest(gl.TEXTURE_2D);
    });
    this.atlas = this.texture(3, gl.TEXTURE_2D_ARRAY, () => {
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 5, gl.R8, ATLAS, ATLAS, Math.max(1, layers));
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAX_LEVEL, 4);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    });
    gl.uniform1i(this.loc.uTint, 0);
    gl.uniform1i(this.loc.uFar, 1);
    gl.uniform1i(this.loc.uCell, 2);
    gl.uniform1i(this.loc.uAtlas, 3);
  }

  private program(): WebGLProgram {
    const { gl } = this;
    const shader = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, shader(gl.VERTEX_SHADER, VERT));
    gl.attachShader(p, shader(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link');
    return p;
  }

  private texture(unit: number, target: number, init: () => void): WebGLTexture {
    const { gl } = this;
    const t = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(target, t);
    init();
    return t;
  }

  private nearest(target: number): void {
    const { gl } = this;
    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(target, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(target, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  /** Upload rows y0..y1 (inclusive) of the colour textures. */
  colours(tint: Uint8Array, far: Uint8Array, y0 = 0, y1 = TEX_H - 1): void {
    const { gl } = this;
    const rows = y1 - y0 + 1;
    const from = y0 * TEX_W * 4;
    const to = from + rows * TEX_W * 4;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tint);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y0, TEX_W, rows, gl.RGBA, gl.UNSIGNED_BYTE, tint.subarray(from, to));
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.far);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y0, TEX_W, rows, gl.RGBA, gl.UNSIGNED_BYTE, far.subarray(from, to));
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  cellInfo(data: Uint32Array): void {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.cells);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, TEX_W, TEX_H, gl.RED_INTEGER, gl.UNSIGNED_INT, data);
  }

  /** Upload a chunk of the census's glyph atlas: its rows at every mip level. */
  glyphs(start: number, levels: Uint8Array[]): void {
    const { gl } = this;
    const layer = Math.floor(start / PER_LAYER);
    const row = Math.floor((start % PER_LAYER) / (ATLAS / CELL)) * CELL;
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.atlas);
    levels.forEach((data, level) => {
      const w = ATLAS >> level;
      const h = data.length / w;
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, level, 0, row >> level, layer, w, h, 1, gl.RED, gl.UNSIGNED_BYTE, data);
    });
  }

  draw(u: MapUniforms): void {
    const { gl } = this;
    const c = gl.canvas as HTMLCanvasElement;
    gl.viewport(0, 0, c.width, c.height);
    gl.uniform2f(this.loc.uOrigin, u.originX, u.originY);
    gl.uniform1f(this.loc.uScale, u.scale);
    gl.uniform1f(this.loc.uHeight, c.height);
    gl.uniform1i(this.loc.uCols, u.cols);
    gl.uniform1i(this.loc.uMode, u.mode);
    gl.uniform1i(this.loc.uHoverBlock, u.hoverBlock);
    gl.uniform3i(this.loc.uHoverCell, ...u.hoverCell);
    gl.uniform4f(this.loc.uFlash, ...u.flash);
    gl.uniform1f(this.loc.uGlyphs, u.glyphs);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
