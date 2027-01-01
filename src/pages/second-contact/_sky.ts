// The stars and planets that come out in totality, placed for the moment and
// the site. Planets: Keplerian elements and rates from JPL's "Approximate
// Positions of the Planets" (Standish), valid 1800-2050. Magnitudes: the
// phase-angle fits in Meeus, "Astronomical Algorithms", chapter 41.

const RAD = Math.PI / 180;

export interface Light {
  name: string;
  /** Unit vector in the local east-north-up frame. */
  dir: [number, number, number];
  mag: number;
  /** Colour, linear RGB, roughly normalized. */
  tint: [number, number, number];
  planet: boolean;
}

// Name, RA (h, J2000), Dec (deg, J2000), visual magnitude, B-V colour.
const STARS: [string, number, number, number, number][] = [
  ['Sirius', 6.7525, -16.7161, -1.46, 0.0],
  ['Canopus', 6.3992, -52.6957, -0.74, 0.15],
  ['Arcturus', 14.261, 19.1824, -0.05, 1.23],
  ['Vega', 18.6156, 38.7837, 0.03, 0.0],
  ['Capella', 5.2782, 45.998, 0.08, 0.8],
  ['Rigel', 5.2423, -8.2016, 0.13, -0.03],
  ['Procyon', 7.655, 5.225, 0.34, 0.42],
  ['Achernar', 1.6286, -57.2368, 0.46, -0.16],
  ['Betelgeuse', 5.9195, 7.4071, 0.5, 1.85],
  ['Hadar', 14.0637, -60.373, 0.61, -0.23],
  ['Altair', 19.8464, 8.8683, 0.76, 0.22],
  ['Acrux', 12.4433, -63.0991, 0.77, -0.24],
  ['Aldebaran', 4.5987, 16.5093, 0.86, 1.54],
  ['Antares', 16.4901, -26.432, 0.96, 1.83],
  ['Spica', 13.4199, -11.1613, 0.97, -0.23],
  ['Pollux', 7.7553, 28.0262, 1.14, 1.0],
  ['Fomalhaut', 22.9608, -29.6222, 1.16, 0.09],
  ['Deneb', 20.6905, 45.2803, 1.25, 0.09],
  ['Mimosa', 12.7953, -59.6888, 1.25, -0.23],
  ['Regulus', 10.1395, 11.9672, 1.35, -0.11],
  ['Adhara', 6.9771, -28.9721, 1.5, -0.21],
  ['Castor', 7.5767, 31.8883, 1.58, 0.03],
  ['Shaula', 17.5601, -37.1038, 1.62, -0.22],
  ['Gacrux', 12.5194, -57.1132, 1.63, 1.6],
  ['Bellatrix', 5.4189, 6.3497, 1.64, -0.22],
  ['Elnath', 5.4382, 28.6075, 1.65, -0.13],
  ['Alnilam', 5.6036, -1.2019, 1.69, -0.18],
  ['Alnitak', 5.6793, -1.9426, 1.77, -0.2],
  ['Alioth', 12.9005, 55.9598, 1.77, -0.02],
  ['Dubhe', 11.0621, 61.751, 1.79, 1.07],
  ['Mirfak', 3.4054, 49.8612, 1.79, 0.48],
  ['Wezen', 7.1399, -26.3932, 1.83, 0.68],
  ['Alkaid', 13.7923, 49.3133, 1.86, -0.19],
  ['Menkalinan', 5.9921, 44.9474, 1.9, 0.08],
  ['Alhena', 6.6285, 16.3993, 1.93, 0.0],
  ['Polaris', 2.5303, 89.2641, 1.98, 0.6],
  ['Mirzam', 6.3783, -17.9559, 1.98, -0.23],
  ['Alphard', 9.4598, -8.6586, 1.98, 1.44],
  ['Hamal', 2.1195, 23.4624, 2.0, 1.15],
];

// a, e, I, L, long.peri, long.node; then the same per Julian century.
const PLANETS: Record<string, number[]> = {
  Mercury: [
    0.38709927, 0.20563593, 7.00497902, 252.2503235, 77.45779628, 48.33076593, 0.00000037, 0.00001906, -0.00594749,
    149472.67411175, 0.16047689, -0.12534081,
  ],
  Venus: [
    0.72333566, 0.00677672, 3.39467605, 181.9790995, 131.60246718, 76.67984255, 0.0000039, -0.00004107, -0.0007889,
    58517.81538729, 0.00268329, -0.27769418,
  ],
  Earth: [
    1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0, 0.00000562, -0.00004392, -0.01294668,
    35999.37244981, 0.32327364, 0,
  ],
  Mars: [
    1.52371034, 0.0933941, 1.84969142, -4.55343205, -23.94362959, 49.55953891, 0.00001847, 0.00007882, -0.00813131,
    19140.30268499, 0.44441088, -0.29257343,
  ],
  Jupiter: [
    5.202887, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909, -0.00011607, -0.00013253, -0.00183714,
    3034.74612775, 0.21252668, 0.20469106,
  ],
  Saturn: [
    9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448, -0.0012506, -0.00050991, 0.00193609,
    1222.49362201, -0.41897216, -0.28867794,
  ],
};

const TINT: Record<string, [number, number, number]> = {
  Mercury: [1, 0.93, 0.85],
  Venus: [1, 0.98, 0.9],
  Mars: [1, 0.72, 0.5],
  Jupiter: [1, 0.95, 0.86],
  Saturn: [1, 0.92, 0.76],
};

function helio(name: string, T: number): [number, number, number] {
  const p = PLANETS[name];
  const a = p[0] + p[6] * T;
  const e = p[1] + p[7] * T;
  const I = (p[2] + p[8] * T) * RAD;
  const L = p[3] + p[9] * T;
  const w = p[4] + p[10] * T;
  const O = (p[5] + p[11] * T) * RAD;
  const om = w * RAD - O;
  let M = ((((L - w) % 360) + 540) % 360) - 180;
  M *= RAD;
  let E = M + e * Math.sin(M);
  for (let i = 0; i < 8; i++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
  const xp = a * (Math.cos(E) - e);
  const yp = a * Math.sqrt(1 - e * e) * Math.sin(E);
  const co = Math.cos(om);
  const so = Math.sin(om);
  const cO = Math.cos(O);
  const sO = Math.sin(O);
  const cI = Math.cos(I);
  const sI = Math.sin(I);
  return [
    (co * cO - so * sO * cI) * xp + (-so * cO - co * sO * cI) * yp,
    (co * sO + so * cO * cI) * xp + (-so * sO + co * cO * cI) * yp,
    so * sI * xp + co * sI * yp,
  ];
}

const EPS = 23.43928 * RAD;

function bvTint(bv: number): [number, number, number] {
  // A gentle colour index to tint: blue-white to orange.
  const t = Math.max(-0.3, Math.min(1.9, bv));
  const r = t < 0.4 ? 0.82 + t * 0.45 : 1;
  const g = t < 0.4 ? 0.88 + t * 0.2 : 0.96 - (t - 0.4) * 0.2;
  const b = t < 0 ? 1 : 1 - t * 0.38;
  return [r, g, Math.max(0.35, b)];
}

/** Equatorial RA/Dec (radians, of date) to an east-north-up unit vector. */
function enu(ra: number, dec: number, lst: number, lat: number): [number, number, number] {
  const H = lst - ra;
  const sl = Math.sin(lat);
  const cl = Math.cos(lat);
  const sd = Math.sin(dec);
  const cd = Math.cos(dec);
  const ch = Math.cos(H);
  const e = -cd * Math.sin(H);
  const n = sd * cl - cd * ch * sl;
  const u = sd * sl + cd * ch * cl;
  return [e, n, u];
}

/** Stars and planets for a UT instant at a site. */
export function lights(ut: number, lat: number, lon: number): Light[] {
  const jdUT = ut / 86_400_000 + 2440587.5;
  const T = (jdUT + 71.7 / 86400 - 2451545) / 36525;
  const years = T * 100;
  const gmst = (280.46061837 + 360.98564736629 * (jdUT - 2451545)) * RAD;
  const lst = gmst + lon * RAD;
  const phi = lat * RAD;
  const out: Light[] = [];
  for (const [name, raH, decD, mag, bv] of STARS) {
    // Precess from J2000 with the usual annual rates; plenty for the eye.
    const ra0 = raH * 15 * RAD;
    const dec0 = decD * RAD;
    const dra = ((3.075 + 1.336 * Math.sin(ra0) * Math.tan(dec0)) * years * 15) / 3600;
    const ddec = (20.04 * Math.cos(ra0) * years) / 3600;
    out.push({
      name,
      dir: enu(ra0 + dra * RAD, dec0 + ddec * RAD, lst, phi),
      mag,
      tint: bvTint(bv),
      planet: false,
    });
  }
  const earth = helio('Earth', T);
  const rEarth = Math.hypot(...earth);
  // General precession in longitude since J2000.
  const prec = ((50.29 * years) / 3600) * RAD;
  for (const name of ['Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn']) {
    const h = helio(name, T);
    const g = [h[0] - earth[0], h[1] - earth[1], h[2] - earth[2]];
    const r = Math.hypot(...h);
    const delta = Math.hypot(...g);
    // Phase angle, degrees.
    const i = Math.acos(Math.max(-1, Math.min(1, (r * r + delta * delta - rEarth * rEarth) / (2 * r * delta)))) / RAD;
    const l5 = 5 * Math.log10(r * delta);
    const mag =
      name === 'Mercury'
        ? -0.42 + l5 + 0.038 * i - 0.000273 * i * i + 0.000002 * i * i * i
        : name === 'Venus'
          ? -4.4 + l5 + 0.0009 * i + 0.000239 * i * i - 0.00000065 * i * i * i
          : name === 'Mars'
            ? -1.52 + l5 + 0.016 * i
            : name === 'Jupiter'
              ? -9.4 + l5 + 0.005 * i
              : -8.88 + l5;
    // Ecliptic longitude shifted by precession, then to equatorial.
    const lonE = Math.atan2(g[1], g[0]) + prec;
    const latE = Math.asin(g[2] / delta);
    const x = Math.cos(latE) * Math.cos(lonE);
    const y = Math.cos(latE) * Math.sin(lonE);
    const z = Math.sin(latE);
    const Y = y * Math.cos(EPS) - z * Math.sin(EPS);
    const Z = y * Math.sin(EPS) + z * Math.cos(EPS);
    out.push({
      name,
      dir: enu(Math.atan2(Y, x), Math.asin(Z), lst, phi),
      mag,
      tint: TINT[name],
      planet: true,
    });
  }
  return out;
}
