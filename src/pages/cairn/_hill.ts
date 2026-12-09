// The summit itself, in metres with y up and the cairn's site at the origin: a broad dome of
// ground, a bedrock slab breaking the turf where the cairn was started, and an Ordnance Survey
// style triangulation pillar a few paces off, 1.2 m of white concrete that gives the eye a scale.

import { rng, type Pt } from './_shape';

export interface Hill {
  seed: number;
  groundY(x: number): number;
  /** Ground surface from left to right, for the physics chain and for drawing. */
  profile: Pt[];
  /** The bedrock slab under the cairn, convex, world coordinates. */
  slab: Pt[];
  /** Trig pillar: centre x, base width, top width, height, and the ground level it stands on. */
  pillar: { x: number; base: number; top: number; h: number; y: number };
}

/** Stones that come to rest within this distance of the cairn stay on the hill. */
export const KEEP_X = 3.2;
/** Past this a stone has rolled off down the hill. */
export const LOST_X = 10;

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function makeHill(seed: number): Hill {
  const r = rng(seed ^ 0x5eed);
  // The site itself (the dome near the cairn and the slab) is the same on every hill, so the baked
  // footing fits any of them; only the ground farther out and the scenery change with the seed.
  const curve = 0.019;
  const waves = [0, 1, 2].map((i) => ({
    k: (0.35 + r() * 0.5) * (i + 1),
    p: r() * Math.PI * 2,
    a: (0.05 - i * 0.012) * (0.6 + r() * 0.8),
  }));
  const groundY = (x: number) => {
    let bump = 0;
    for (const w of waves) bump += w.a * Math.sin(w.k * x + w.p);
    // The cairn's site is level; the bumps start a couple of metres out.
    const level = smooth(1.2, 3.4, Math.abs(x));
    const site = waves.reduce((s, w) => s + w.a * Math.sin(w.p), 0);
    // Past the summit's flat top the ground falls away on both sides.
    const fall = Math.max(0, Math.abs(x) - 2);
    return -curve * x * x - 0.11 * fall * fall + (bump - site) * level * 0.6 - 0.004 * x;
  };
  const profile: Pt[] = [];
  for (let x = -26; x <= 26.001; x += 0.25) profile.push([x, groundY(x)]);

  const w = 1.06;
  const slab: Pt[] = [
    [-1.1 * w, groundY(-1.1 * w) - 0.14],
    [-0.99 * w, 0.07],
    [-0.66 * w, 0.18],
    [-0.14 * w, 0.24],
    [0.42 * w, 0.21],
    [0.87 * w, 0.12],
    [1.06 * w, groundY(1.06 * w) - 0.14],
  ];
  const px = 2.05 + r() * 0.2;
  return {
    seed,
    groundY,
    profile,
    slab,
    pillar: { x: px, base: 0.62, top: 0.5, h: 1.22, y: groundY(px) },
  };
}
