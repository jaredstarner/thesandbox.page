// Colour helpers shared by the painters, cached because the same few hundred mixes repeat every frame.

const cache = new Map<string, string>();

function parse(c: string): [number, number, number] {
  if (c.startsWith('#')) {
    const n = parseInt(c.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const m = /rgba?\(([^)]+)\)/.exec(c);
  if (m) {
    const [r, g, b] = m[1].split(',').map((v) => parseFloat(v));
    return [r, g, b];
  }
  return [0, 0, 0];
}

/** Mix two colours; t = 0 gives a, t = 1 gives b. */
export function mix(a: string, b: string, t: number): string {
  const key = a + '|' + b + '|' + t.toFixed(3);
  const hit = cache.get(key);
  if (hit) return hit;
  const [r1, g1, b1] = parse(a);
  const [r2, g2, b2] = parse(b);
  const out = `rgb(${Math.round(r1 + (r2 - r1) * t)},${Math.round(g1 + (g2 - g1) * t)},${Math.round(b1 + (b2 - b1) * t)})`;
  cache.set(key, out);
  return out;
}

export function shade(c: string, amount: number): string {
  return amount >= 0 ? mix(c, '#ffffff', amount) : mix(c, '#000000', -amount);
}

export function alpha(c: string, a: number): string {
  const key = c + '@' + a.toFixed(3);
  const hit = cache.get(key);
  if (hit) return hit;
  const [r, g, b] = parse(c);
  const out = `rgba(${r},${g},${b},${a.toFixed(3)})`;
  cache.set(key, out);
  return out;
}
