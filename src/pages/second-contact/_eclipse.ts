// The total solar eclipse of 2 August 2027, worked out from its Besselian
// elements: the Moon's shadow described on the fundamental plane, the plane
// through the Earth's centre square to the shadow's axis.
//
// Elements: Fred Espenak, NASA GSFC, "Besselian Elements for the Total Solar
// Eclipse of 2027 Aug 02" (t0 = 10:00 TDT, valid 07:00 to 13:00 TDT, ΔT = 71.7 s).
// Method: the Explanatory Supplement to the Astronomical Almanac, and Meeus,
// "Elements of Solar Eclipses 1951-2200".

const RAD = Math.PI / 180;

/** Reference time of the elements, in TDT hours on 2 August 2027. */
export const T0_TDT = 10;
/** ΔT used by the elements, in seconds. */
export const DELTA_T = 71.7;
/** The UT instant (ms since 1970) at which t = 0. */
export const EPOCH_UT = Date.UTC(2027, 7, 2, 10, 0, 0) - DELTA_T * 1000;
/** The elements' validity window, in hours from t0. */
export const T_MIN = -3;
export const T_MAX = 3;

const X = [-0.019645, 0.5447105, -0.0000444, -0.0000091];
const Y = [0.160063, -0.2111569, -0.0001217, 0.0000037];
const D = [17.76247, -0.010181, -0.000004];
const L1 = [0.530596, 0.0000138, -0.0000128];
const L2 = [-0.015464, 0.0000137, -0.0000128];
const MU = [328.42249, 15.002093];
const TAN_F1 = 0.0046064;
const TAN_F2 = 0.0045834;

// WGS-84 style ellipsoid, as the elements assume (f = 1/298.257).
const E2 = 0.00669438;
const BA = 0.99664719; // b/a
const EARTH_A_KM = 6378.137;

/** Sun's mean apparent angular radius on 2 August, in radians (15.77'). */
export const SUN_RADIUS = (15.77 / 60) * RAD;

const poly = (c: number[], t: number) => {
  let v = 0;
  for (let i = c.length - 1; i >= 0; i--) v = v * t + c[i];
  return v;
};

export interface Elements {
  t: number;
  x: number;
  y: number;
  /** Declination of the shadow axis, radians. */
  d: number;
  /** Greenwich hour angle of the shadow axis, degrees. */
  mu: number;
  l1: number;
  l2: number;
}

export function elements(t: number): Elements {
  return {
    t,
    x: poly(X, t),
    y: poly(Y, t),
    d: poly(D, t) * RAD,
    mu: poly(MU, t),
    l1: poly(L1, t),
    l2: poly(L2, t),
  };
}

export const utOf = (t: number) => EPOCH_UT + t * 3_600_000;
export const tOf = (ut: number) => (ut - EPOCH_UT) / 3_600_000;

export interface Site {
  /** Geodetic latitude, degrees north. */
  lat: number;
  /** Longitude, degrees east. */
  lon: number;
  /** Height above sea level, metres. */
  h?: number;
}

interface Geo {
  rs: number; // ρ sin φ'
  rc: number; // ρ cos φ'
  phi: number; // geodetic latitude, radians
  lon: number; // degrees east
}

function geo(site: Site): Geo {
  const phi = site.lat * RAD;
  const u = Math.atan(BA * Math.tan(phi));
  const hk = (site.h ?? 0) / (EARTH_A_KM * 1000);
  return {
    rs: BA * Math.sin(u) + hk * Math.sin(phi),
    rc: Math.cos(u) + hk * Math.cos(phi),
    phi,
    lon: site.lon,
  };
}

/** The observer's place on the fundamental plane, and their local hour angle (radians). */
function onPlane(e: Elements, g: Geo) {
  const H = (e.mu + g.lon - 0.00417807 * DELTA_T) * RAD;
  const sd = Math.sin(e.d);
  const cd = Math.cos(e.d);
  const ch = Math.cos(H);
  return {
    H,
    xi: g.rc * Math.sin(H),
    eta: g.rs * cd - g.rc * ch * sd,
    zeta: g.rs * sd + g.rc * ch * cd,
  };
}

export interface Local {
  t: number;
  xi: number;
  eta: number;
  zeta: number;
  /** Shadow axis relative to the observer, Earth radii. */
  u: number;
  v: number;
  m: number;
  /** Penumbral and umbral radii at the observer (L2 is negative for a total eclipse). */
  L1: number;
  L2: number;
  /** Moon-to-Sun apparent diameter ratio. */
  k: number;
  /** Centre separation, in solar radii. */
  sep: number;
  /** Position angle of the Moon's centre from the Sun's, radians, north through east. */
  pa: number;
  /** Magnitude: the fraction of the Sun's diameter covered. */
  mag: number;
  /** Fraction of the Sun's disc area covered. */
  obsc: number;
  /** Sun's altitude (radians, refracted) and azimuth (radians from north, eastward). */
  alt: number;
  az: number;
  /** Parallactic angle at the Sun, radians. */
  q: number;
  /** Local hour angle, radians. */
  H: number;
  /** Declination of the axis, radians. */
  d: number;
}

/** Area of the Sun (radius 1) covered by the Moon (radius k) at separation s, as a fraction. */
export function covered(s: number, k: number): number {
  if (s >= 1 + k) return 0;
  if (s <= k - 1) return 1;
  if (s <= 1 - k) return (k * k);
  const a = Math.acos(Math.max(-1, Math.min(1, (s * s + 1 - k * k) / (2 * s))));
  const b = Math.acos(Math.max(-1, Math.min(1, (s * s + k * k - 1) / (2 * s * k))));
  const area = a + k * k * b - 0.5 * Math.sqrt(Math.max(0, (-s + 1 + k) * (s + 1 - k) * (s - 1 + k) * (s + 1 + k)));
  return area / Math.PI;
}

function refraction(alt: number) {
  const h = alt / RAD;
  if (h < -1.5) return 0;
  const r = 1.02 / Math.tan((h + 10.3 / (h + 5.11)) * RAD); // arcminutes
  return (r / 60) * RAD;
}

export function local(t: number, site: Site, g: Geo = geo(site)): Local {
  const e = elements(t);
  const p = onPlane(e, g);
  const u = e.x - p.xi;
  const v = e.y - p.eta;
  const m = Math.hypot(u, v);
  const L1v = e.l1 - p.zeta * TAN_F1;
  const L2v = e.l2 - p.zeta * TAN_F2;
  const k = (L1v - L2v) / (L1v + L2v);
  const sep = (2 * m) / (L1v + L2v);
  const sd = Math.sin(e.d);
  const cd = Math.cos(e.d);
  const sp = Math.sin(g.phi);
  const cp = Math.cos(g.phi);
  const sh = Math.sin(p.H);
  const ch = Math.cos(p.H);
  const alt0 = Math.asin(sp * sd + cp * cd * ch);
  const az = Math.atan2(-cd * sh, sd * cp - cd * sp * ch);
  const q = Math.atan2(sh, Math.tan(g.phi) * cd - sd * ch);
  return {
    t,
    xi: p.xi,
    eta: p.eta,
    zeta: p.zeta,
    u,
    v,
    m,
    L1: L1v,
    L2: L2v,
    k,
    sep,
    pa: Math.atan2(u, v),
    mag: (L1v - m) / (L1v + L2v),
    obsc: covered(sep, k),
    alt: alt0 + refraction(alt0),
    az: (az + 2 * Math.PI) % (2 * Math.PI),
    q,
    H: p.H,
    d: e.d,
  };
}

export interface Contacts {
  /** Hours from t0, or null when that contact does not happen at this site. */
  c1: number | null;
  c2: number | null;
  c3: number | null;
  c4: number | null;
  max: number;
  /** Magnitude and obscuration at maximum. */
  mag: number;
  obsc: number;
  /** Sun's altitude at maximum, radians. */
  alt: number;
  /** Seconds of totality, 0 when only partial. */
  duration: number;
  /** Whether the Sun is up at each moment. */
  up: { c1: boolean; c2: boolean; max: boolean; c3: boolean; c4: boolean };
}

function root(f: (t: number) => number, a: number, b: number) {
  let fa = f(a);
  for (let i = 0; i < 48; i++) {
    const c = (a + b) / 2;
    const fc = f(c);
    if (fa < 0 === fc < 0) {
      a = c;
      fa = fc;
    } else b = c;
  }
  return (a + b) / 2;
}

/** Contact times at a site, found on the geometric (mean-limb) Moon. */
export function contacts(site: Site): Contacts {
  const g = geo(site);
  const pen = (t: number) => {
    const l = local(t, site, g);
    return l.m - l.L1;
  };
  const umb = (t: number) => {
    const l = local(t, site, g);
    return l.m + l.L2;
  };
  const step = 1 / 60;
  let c1: number | null = null;
  let c4: number | null = null;
  let c2: number | null = null;
  let c3: number | null = null;
  let best = T_MIN;
  let bestM = Infinity;
  let pp = pen(T_MIN);
  let pu = umb(T_MIN);
  for (let t = T_MIN + step; t <= T_MAX + 1e-9; t += step) {
    const l = local(t, site, g);
    const np = l.m - l.L1;
    const nu = l.m + l.L2;
    if (l.m < bestM) {
      bestM = l.m;
      best = t;
    }
    if (pp > 0 && np <= 0 && c1 === null) c1 = root(pen, t - step, t);
    if (pp <= 0 && np > 0 && c1 !== null) c4 = root(pen, t - step, t);
    if (pu > 0 && nu <= 0 && c2 === null) c2 = root(umb, t - step, t);
    if (pu <= 0 && nu > 0 && c2 !== null) c3 = root(umb, t - step, t);
    pp = np;
    pu = nu;
  }
  // Golden-section refine of the closest approach.
  let a = best - step;
  let b = best + step;
  const gr = (Math.sqrt(5) - 1) / 2;
  for (let i = 0; i < 40; i++) {
    const c = b - gr * (b - a);
    const d = a + gr * (b - a);
    if (local(c, site, g).m < local(d, site, g).m) b = d;
    else a = c;
  }
  const max = (a + b) / 2;
  const lm = local(max, site, g);
  const up = (t: number | null) => t !== null && local(t, site, g).alt > -0.0145; // upper limb clears a level horizon
  return {
    c1,
    c2,
    c3,
    c4,
    max,
    mag: Math.max(0, lm.mag),
    obsc: c1 === null ? 0 : lm.obsc,
    alt: lm.alt,
    duration: c2 !== null && c3 !== null ? (c3 - c2) * 3600 : 0,
    up: { c1: up(c1), c2: up(c2), max: up(max), c3: up(c3), c4: up(c4) },
  };
}

export interface GeoPoint {
  lat: number;
  lon: number;
}

/** Fundamental-plane point (ξ, η) back to the ground, or null when it misses the Earth. */
export function toGround(e: Elements, xi: number, eta: number): GeoPoint | null {
  const sd = Math.sin(e.d);
  const cd = Math.cos(e.d);
  const w = 1 / Math.sqrt(1 - E2 * cd * cd);
  const y1 = w * eta;
  const b1 = w * sd;
  const b2 = BA * w * cd;
  const B2 = 1 - xi * xi - y1 * y1;
  if (B2 < 0) return null;
  const B = Math.sqrt(B2);
  const phi1 = Math.asin(Math.max(-1, Math.min(1, B * b1 + y1 * b2)));
  const H = Math.atan2(xi, B * b2 - y1 * b1) / RAD;
  const lat = Math.atan(Math.tan(phi1) / BA) / RAD;
  let lon = H - e.mu + 0.00417807 * DELTA_T;
  lon = ((((lon + 180) % 360) + 360) % 360) - 180;
  return { lat, lon };
}

/** Where the shadow axis meets the ground at t (the central line), or null. */
export function centre(t: number): GeoPoint | null {
  const e = elements(t);
  return toGround(e, e.x, e.y);
}

/** Outline of the umbra (which = 2) or penumbra (which = 1) on the ground at t. */
export function outline(t: number, which: 1 | 2, n = 72): (GeoPoint | null)[] {
  const e = elements(t);
  const out: (GeoPoint | null)[] = [];
  for (let i = 0; i < n; i++) {
    const Q = (i / n) * 2 * Math.PI;
    let zeta = 1;
    let pt: GeoPoint | null = null;
    for (let it = 0; it < 3; it++) {
      const R = Math.abs(which === 1 ? e.l1 - zeta * TAN_F1 : e.l2 - zeta * TAN_F2);
      const xi = e.x + R * Math.sin(Q);
      const eta = e.y + R * Math.cos(Q);
      const z2 = 1 - xi * xi - eta * eta;
      if (z2 < 0) {
        pt = null;
        break;
      }
      zeta = Math.sqrt(z2);
      pt = toGround(e, xi, eta);
    }
    out.push(pt);
  }
  return out;
}

/** The fundamental-plane position of a site at t, plus how it moves per km east and north. */
export function frame(t: number, site: Site) {
  const e = elements(t);
  const g0 = geo(site);
  const p0 = onPlane(e, g0);
  const dKm = 10;
  const dLat = dKm / 111.2;
  const dLon = dKm / (111.32 * Math.max(0.05, Math.cos(site.lat * RAD)));
  const pe = onPlane(e, geo({ ...site, lon: site.lon + dLon }));
  const pn = onPlane(e, geo({ ...site, lat: site.lat + dLat }));
  return {
    xi: p0.xi,
    eta: p0.eta,
    zeta: p0.zeta,
    // Columns: d(ξ, η) per km east, and per km north.
    je: [(pe.xi - p0.xi) / dKm, (pe.eta - p0.eta) / dKm] as [number, number],
    jn: [(pn.xi - p0.xi) / dKm, (pn.eta - p0.eta) / dKm] as [number, number],
    x: e.x,
    y: e.y,
    l1: e.l1,
    l2: e.l2,
    tanF1: TAN_F1,
    tanF2: TAN_F2,
  };
}

/** The Earth's equatorial radius, km. */
export const EARTH_RADIUS_KM = EARTH_A_KM;

/** Place-on-plane for an arbitrary site (used to pin a site on the globe). */
export function sitePlane(t: number, site: Site) {
  const p = onPlane(elements(t), geo(site));
  return { xi: p.xi, eta: p.eta, zeta: p.zeta };
}
