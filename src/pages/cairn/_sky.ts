// Light and weather. The hill sits at 57 degrees north, in the Highlands, and keeps the visitor's
// own clock: the sun's height comes from the hour and the day of the year as it would there, so a
// December visit at four in the afternoon finds it already setting. Weather is the same for
// everyone on a given day (it is seeded by the UTC date), so people on the hill together see the
// same sky.

import { hashSeed, rng } from './_shape';

export type Weather = 'clear' | 'broken' | 'overcast' | 'mist' | 'snow';

export interface Sky {
  /** Sun altitude, degrees. */
  alt: number;
  /** Where the sun sits across the view, 0 left to 1 right; outside that range it is off screen. */
  sunX: number;
  moonAlt: number;
  moonX: number;
  /** 0 new to 1 full, and whether it is waxing. */
  moonLit: number;
  waxing: boolean;
  /** 0 day to 1 deep night. */
  night: number;
  /** 0 midsummer to 1 midwinter. */
  winter: number;
  weather: Weather;
  /** Snow lying on the summit, 0 to 1. */
  snow: number;
  /** Where snow lies on distant hills, 0 (all) to 1 (none), as a share of ridge height. */
  snowline: number;
  /** Cloud cover, 0 to 1. */
  cloud: number;
  wind: number;
  top: string;
  mid: string;
  horizon: string;
  haze: string;
  /** Multiply tint for everything on the ground. */
  ambient: string;
  sunColor: string;
  light: { dx: number; dy: number; hi: string; lo: string; shade: string };
  /** Text over the sky reads dark or light. */
  ink: 'dark' | 'light';
}

const LAT = (57.1 * Math.PI) / 180;
const D2R = Math.PI / 180;

type RGB = [number, number, number];
const hex = (h: string): RGB => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const css = (c: RGB) => `rgb(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])})`;
const mix = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

interface Key {
  alt: number;
  top: string;
  mid: string;
  horizon: string;
  haze: string;
  ambient: string;
  sun: string;
}

// Sky keyframes by sun altitude, from deep night to high summer noon.
const KEYS: Key[] = [
  {
    alt: -18,
    top: '#060a15',
    mid: '#0b1324',
    horizon: '#16203a',
    haze: '#1a2436',
    ambient: '#46547a',
    sun: '#ffffff',
  },
  {
    alt: -9,
    top: '#0f1730',
    mid: '#232c4c',
    horizon: '#4f4766',
    haze: '#3f425c',
    ambient: '#6c7196',
    sun: '#ffd0a0',
  },
  {
    alt: -3,
    top: '#26345c',
    mid: '#62628a',
    horizon: '#de9374',
    haze: '#8d8094',
    ambient: '#ad98a0',
    sun: '#ff9a5a',
  },
  {
    alt: 2,
    top: '#3f5a8c',
    mid: '#9298b8',
    horizon: '#f2ae7e',
    haze: '#b3a3ab',
    ambient: '#e6bea3',
    sun: '#ffb070',
  },
  {
    alt: 8,
    top: '#587db3',
    mid: '#a6bad6',
    horizon: '#eed9c2',
    haze: '#b8bfcb',
    ambient: '#f4e2cf',
    sun: '#ffe2b8',
  },
  {
    alt: 22,
    top: '#4c7cbd',
    mid: '#9bbbe0',
    horizon: '#dde7ee',
    haze: '#b2c3d4',
    ambient: '#fff9f0',
    sun: '#fff6e6',
  },
  {
    alt: 55,
    top: '#3c71b8',
    mid: '#8db1dc',
    horizon: '#d6e4ef',
    haze: '#abc0d5',
    ambient: '#ffffff',
    sun: '#ffffff',
  },
];

function keyAt(alt: number) {
  let i = 0;
  while (i < KEYS.length - 2 && alt > KEYS[i + 1].alt) i++;
  const a = KEYS[i];
  const b = KEYS[i + 1];
  const t = Math.max(0, Math.min(1, (alt - a.alt) / (b.alt - a.alt)));
  const f = (k: keyof Omit<Key, 'alt'>) => mix(hex(a[k]), hex(b[k]), t);
  return {
    top: f('top'),
    mid: f('mid'),
    horizon: f('horizon'),
    haze: f('haze'),
    ambient: f('ambient'),
    sun: f('sun'),
  };
}

function dayOfYear(d: Date): number {
  const start = new Date(d.getFullYear(), 0, 1);
  return Math.floor((d.getTime() - start.getTime()) / 86400000) + 1;
}

/** Altitude and azimuth (from south, positive west) for a body at hour angle H and declination dec. */
function altAz(H: number, dec: number): { alt: number; az: number } {
  const sinAlt = Math.sin(LAT) * Math.sin(dec) + Math.cos(LAT) * Math.cos(dec) * Math.cos(H);
  const alt = Math.asin(sinAlt);
  const az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(LAT) - Math.tan(dec) * Math.cos(LAT));
  return { alt: alt / D2R, az: az / D2R };
}

// The view looks roughly south-west across the hills, so the sun crosses from left to right and
// the low winter sun stays in the picture.
const azToX = (az: number) => 0.5 + (az - 18) / 150;

export function utcDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function weatherFor(day: string, winter: number): { weather: Weather; cloud: number; wind: number } {
  const r = rng(hashSeed('cairn-wx-' + day));
  const roll = r();
  let weather: Weather;
  if (roll < 0.28) weather = 'clear';
  else if (roll < 0.6) weather = 'broken';
  else if (roll < 0.74) weather = 'overcast';
  else if (roll < 0.88) weather = 'mist';
  else weather = winter > 0.45 ? 'snow' : 'broken';
  const cloud = { clear: 0.12, broken: 0.45, overcast: 0.9, mist: 0.6, snow: 0.85 }[weather] * (0.8 + r() * 0.4);
  return { weather, cloud: Math.min(1, cloud), wind: 0.4 + r() * 1.2 };
}

export function skyAt(now: Date, force?: { hour?: number; weather?: Weather; doy?: number }): Sky {
  const doy = force?.doy ?? dayOfYear(now);
  const hour = force?.hour ?? now.getHours() + now.getMinutes() / 60 + now.getSeconds() / 3600;
  const dec = -23.44 * D2R * Math.cos((2 * Math.PI * (doy + 10)) / 365.25);
  const H = (hour - 12) * 15 * D2R;
  const sun = altAz(H, dec);
  const winter = 0.5 + 0.5 * Math.cos((2 * Math.PI * (doy + 10)) / 365.25);

  // Moon: phase from a known new moon, placed opposite the sun as it fills.
  const synodic = 29.530588;
  const days = (now.getTime() - Date.UTC(2000, 0, 6, 18, 14)) / 86400000;
  const phase = (((days / synodic) % 1) + 1) % 1;
  const moonLit = 0.5 - 0.5 * Math.cos(phase * 2 * Math.PI);
  const moonH = H - phase * 2 * Math.PI;
  const moon = altAz(moonH, dec * Math.cos(phase * 2 * Math.PI));

  const wx = weatherFor(utcDay(now), winter);
  const weather = force?.weather ?? wx.weather;
  const cloud = force?.weather
    ? { clear: 0.12, broken: 0.45, overcast: 0.9, mist: 0.6, snow: 0.85 }[weather]
    : wx.cloud;

  const k = keyAt(sun.alt);
  // Overcast and mist flatten the sky toward grey at the same brightness.
  const grey = (c: RGB): RGB => {
    const l = c[0] * 0.3 + c[1] * 0.55 + c[2] * 0.15;
    return [l * 1.02, l * 1.02, l * 1.05];
  };
  const dull = weather === 'overcast' || weather === 'snow' ? 0.75 : weather === 'mist' ? 0.6 : cloud * 0.25;
  const top = mix(k.top, grey(k.top), dull);
  const mid = mix(k.mid, grey(k.mid), dull);
  const horizon = mix(k.horizon, grey(k.horizon), dull * 0.9);
  const haze = mix(k.haze, grey(k.haze), dull);
  const ambient = mix(k.ambient, grey(k.ambient), dull * 0.6);

  const night = Math.max(0, Math.min(1, (-sun.alt - 2) / 10));
  const moonUp = moon.alt > 0 ? Math.min(1, moon.alt / 10) * moonLit * (1 - cloud * 0.7) : 0;

  // Light on the stones: from the sun's side by day, from the moon (or the sky) at night.
  const srcX = night > 0.5 ? azToX(moon.az) : azToX(sun.az);
  const side = Math.max(-1, Math.min(1, (srcX - 0.5) * 1.6));
  const altUse = night > 0.5 ? Math.max(moon.alt, 25) : Math.max(sun.alt, 4);
  let dx = -side * Math.cos(altUse * D2R);
  let dy = 0.55 + Math.sin(altUse * D2R) * 0.6;
  const l = Math.hypot(dx, dy);
  dx /= l;
  dy /= l;
  const contrast = (1 - dull * 0.55) * (night > 0.5 ? 0.45 + moonUp * 0.4 : 1);
  const warm = sun.alt < 8 && night < 0.5;
  const hi =
    night > 0.5
      ? `rgba(180,198,236,${0.5 * contrast})`
      : warm
        ? `rgba(255,196,140,${0.9 * contrast})`
        : `rgba(255,246,226,${0.82 * contrast})`;
  const lo = `rgba(8,12,30,${0.55 + 0.3 * contrast})`;
  const shade = `rgba(10,10,16,${0.25 + 0.25 * contrast})`;

  const ink: 'dark' | 'light' = sun.alt > 6 && dull < 0.7 ? 'dark' : sun.alt > 10 ? 'dark' : 'light';

  return {
    alt: sun.alt,
    sunX: azToX(sun.az),
    moonAlt: moon.alt,
    moonX: azToX(moon.az),
    moonLit,
    waxing: phase < 0.5,
    night,
    winter,
    weather,
    snow: weather === 'snow' ? 0.9 : 0,
    snowline: Math.max(0.05, Math.min(1, 1.15 - winter * 0.95)),
    cloud,
    wind: wx.wind,
    top: css(top),
    mid: css(mid),
    horizon: css(horizon),
    haze: css(haze),
    ambient: css(ambient),
    sunColor: css(k.sun),
    light: { dx, dy, hi, lo, shade },
    ink,
  };
}

export { hex, mix, css };
export type { RGB };
