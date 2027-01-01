// The Earth as the Sun sees it: the fundamental plane itself, with the whole
// sunlit hemisphere facing us and the Moon's shadow sliding across it. The
// map underneath is drawn once: Natural Earth's coastlines, a graticule, and
// the path of totality swept out by the umbra.

import topo from 'world-atlas/land-110m.json';
import { elements, outline, T_MIN, T_MAX, DELTA_T, toGround, type GeoPoint } from './_eclipse';
import { program, quad } from './_render';

interface Topology {
  transform: { scale: [number, number]; translate: [number, number] };
  arcs: [number, number][][];
  objects: { land: { geometries: { type: string; arcs: number[][][] | number[][] }[] } };
}

const W = 2048;
const H = 1024;
const px = (lon: number) => ((lon + 180) / 360) * W;
const py = (lat: number) => ((90 - lat) / 180) * H;

function landRings(): [number, number][][] {
  const t = topo as unknown as Topology;
  const [sx, sy] = t.transform.scale;
  const [tx, ty] = t.transform.translate;
  const arcs = t.arcs.map((arc) => {
    let x = 0;
    let y = 0;
    return arc.map(([dx, dy]) => {
      x += dx;
      y += dy;
      return [x * sx + tx, y * sy + ty] as [number, number];
    });
  });
  const rings: [number, number][][] = [];
  for (const g of t.objects.land.geometries) {
    const polys = (g.type === 'Polygon' ? [g.arcs] : g.arcs) as number[][][];
    for (const poly of polys) {
      for (const ids of poly) {
        const ring: [number, number][] = [];
        for (const id of ids) {
          const a = id < 0 ? arcs[~id].slice().reverse() : arcs[id];
          ring.push(...(ring.length ? a.slice(1) : a));
        }
        // Unwrap longitudes so rings that cross the antimeridian stay whole.
        let prev = ring[0][0];
        let shift = 0;
        rings.push(
          ring.map(([lon, lat]) => {
            if (lon - prev > 180) shift -= 360;
            else if (prev - lon > 180) shift += 360;
            prev = lon;
            return [lon + shift, lat] as [number, number];
          }),
        );
      }
    }
  }
  return rings;
}

/** The map texture: sea, land, graticule, and the path of totality. */
function drawMap(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const sea = g.createLinearGradient(0, 0, 0, H);
  sea.addColorStop(0, '#1a2c44');
  sea.addColorStop(0.5, '#1d3550');
  sea.addColorStop(1, '#1a2c44');
  g.fillStyle = sea;
  g.fillRect(0, 0, W, H);
  // Graticule every 15°.
  g.strokeStyle = 'rgba(160, 190, 220, 0.14)';
  g.lineWidth = 1.2;
  for (let lon = -180; lon <= 180; lon += 15) {
    g.beginPath();
    g.moveTo(px(lon), 0);
    g.lineTo(px(lon), H);
    g.stroke();
  }
  for (let lat = -75; lat <= 75; lat += 15) {
    g.beginPath();
    g.moveTo(0, py(lat));
    g.lineTo(W, py(lat));
    g.stroke();
  }
  const rings = landRings();
  g.fillStyle = '#b9a37a';
  for (const shift of [-360, 0, 360]) {
    g.beginPath();
    for (const ring of rings) {
      ring.forEach(([lon, lat], i) => {
        const x = px(lon + shift);
        const y = py(lat);
        if (i) g.lineTo(x, y);
        else g.moveTo(x, y);
      });
      g.closePath();
    }
    g.fill('evenodd');
  }
  // Antarctica's ring runs along the bottom edge; fill under it.
  g.fillRect(0, py(-84.5), W, H - py(-84.5));
  // Coast line.
  g.strokeStyle = 'rgba(40, 30, 18, 0.45)';
  g.lineWidth = 1;
  for (const ring of rings) {
    g.beginPath();
    ring.forEach(([lon, lat], i) => (i ? g.lineTo(px(lon), py(lat)) : g.moveTo(px(lon), py(lat))));
    g.stroke();
  }
  // The path of totality: every umbra footprint from sunrise to sunset, filled on a layer of its own.
  const path = document.createElement('canvas');
  path.width = W;
  path.height = H;
  const pg = path.getContext('2d')!;
  pg.fillStyle = '#000';
  for (let t = T_MIN; t <= T_MAX; t += 1 / 240) {
    const pts = outline(t, 2, 48).filter((p): p is GeoPoint => p !== null);
    if (pts.length < 6) continue;
    pg.beginPath();
    pts.forEach((p, i) => (i ? pg.lineTo(px(p.lon), py(p.lat)) : pg.moveTo(px(p.lon), py(p.lat))));
    pg.closePath();
    pg.fill();
  }
  g.globalAlpha = 0.58;
  g.drawImage(path, 0, 0);
  g.globalAlpha = 1;
  return c;
}

const VERT = `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;

const FRAG = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uScale;
uniform vec2 uAxis, uL, uTanF;
uniform float uD, uMu;
uniform sampler2D uMap;
out vec4 outColor;
const float PI = 3.14159265;
const float TAU = 6.2831853;
const float E2 = 0.00669438;
const float BA = 0.99664719;

float covered(float s, float k) {
  if (s >= 1.0 + k) return 0.0;
  if (s <= k - 1.0) return 1.0;
  float a = acos(clamp((s * s + 1.0 - k * k) / (2.0 * s), -1.0, 1.0));
  float b = acos(clamp((s * s + k * k - 1.0) / (2.0 * s * k), -1.0, 1.0));
  float t = (-s + 1.0 + k) * (s + 1.0 - k) * (s - 1.0 + k) * (s + 1.0 + k);
  return (a + k * k * b - 0.5 * sqrt(max(t, 0.0))) / PI;
}

void main() {
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / (0.5 * uRes.y) * uScale;
  float r = length(p);
  float aa = 2.0 * uScale / uRes.y;
  // Space, with a thin blue limb of air.
  vec3 space = vec3(0.35, 0.55, 0.95) * exp(-max(r - 1.0, 0.0) * 55.0) * 0.5;
  float disc = smoothstep(1.0 + aa, 1.0 - aa, r);
  float xi = p.x;
  float eta = p.y;
  float sd = sin(uD);
  float cd = cos(uD);
  float w = 1.0 / sqrt(1.0 - E2 * cd * cd);
  float y1 = w * eta;
  float b1 = w * sd;
  float b2 = BA * w * cd;
  float B = sqrt(max(1.0 - xi * xi - y1 * y1, 0.0));
  float phi1 = asin(clamp(B * b1 + y1 * b2, -1.0, 1.0));
  float Hh = atan(xi, B * b2 - y1 * b1);
  float lat = atan(tan(phi1) / BA);
  float lon = Hh - radians(uMu) + radians(0.00417807 * ${DELTA_T.toFixed(1)});
  vec2 uv = vec2(fract(lon / TAU + 0.5), 0.5 - lat / PI);
  vec3 map = texture(uMap, uv).rgb;
  map = pow(map, vec3(2.2));
  float m = length(vec2(xi, eta) - uAxis);
  float l1 = uL.x - B * uTanF.x;
  float l2 = uL.y - B * uTanF.y;
  float s = 2.0 * m / (l1 + l2);
  float k = (l1 - l2) / (l1 + l2);
  float lit = pow(max(1.0 - covered(s, k), 0.0), 1.12);
  float sun = 0.18 + 0.82 * pow(B, 0.55);
  vec3 col = map * sun * (0.04 + 0.96 * lit);
  // Haze toward the limb.
  col = mix(col, vec3(0.5, 0.65, 0.9) * 0.45, pow(1.0 - B, 3.0) * 0.55);
  // The umbra itself: a black spot with a hairline of gold.
  float um = abs(l2) - m;
  col *= smoothstep(-0.0015, 0.001, -um);
  col += vec3(1.0, 0.78, 0.4) * 0.8 * exp(-pow((m - abs(l2)) / 0.0022, 2.0)) * step(0.0, B - 0.02);
  col = pow(col, vec3(1.0 / 2.2));
  vec3 outc = mix(pow(space, vec3(1.0 / 2.2)), col, disc);
  outColor = vec4(outc, max(disc, min(1.0, length(space) * 2.0)));
}`;

export class Globe {
  private gl: WebGL2RenderingContext;
  private prog: WebGLProgram;
  private vao: WebGLVertexArrayObject;
  private loc: Record<string, WebGLUniformLocation | null> = {};
  /** Drawing margin: the disc spans 1/scale of the half-height. */
  readonly scale = 1.06;

  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { premultipliedAlpha: false, antialias: false });
    if (!gl) throw new Error('webgl2');
    this.gl = gl;
    this.prog = program(gl, VERT, FRAG);
    this.vao = quad(gl, this.prog);
    gl.useProgram(this.prog);
    for (const n of ['uRes', 'uScale', 'uAxis', 'uL', 'uTanF', 'uD', 'uMu', 'uMap'])
      this.loc[n] = gl.getUniformLocation(this.prog, n);
    const tex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, drawMap());
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.uniform1i(this.loc.uMap, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }

  draw(t: number) {
    const e = elements(t);
    const gl = this.gl;
    const L = this.loc;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.prog);
    gl.bindVertexArray(this.vao);
    gl.uniform2f(L.uRes, this.canvas.width, this.canvas.height);
    gl.uniform1f(L.uScale, this.scale);
    gl.uniform2f(L.uAxis, e.x, e.y);
    gl.uniform2f(L.uL, e.l1, e.l2);
    gl.uniform2f(L.uTanF, 0.0046064, 0.0045834);
    gl.uniform1f(L.uD, e.d);
    gl.uniform1f(L.uMu, e.mu);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** CSS-pixel position of fundamental-plane point (ξ, η) in a box of side `size`. */
  place(xi: number, eta: number, size: number) {
    return { x: size / 2 + (xi / this.scale) * (size / 2), y: size / 2 - (eta / this.scale) * (size / 2) };
  }

  /** The ground under a CSS-pixel tap, or null off the disc. */
  pick(x: number, y: number, size: number, t: number): GeoPoint | null {
    const xi = ((x - size / 2) / (size / 2)) * this.scale;
    const eta = (-(y - size / 2) / (size / 2)) * this.scale;
    if (xi * xi + eta * eta >= 0.995) return null;
    return toGround(elements(t), xi, eta);
  }
}
