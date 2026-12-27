// The data page's fields and its machine-readable zone (ICAO 9303, TD3: two
// lines of 44 characters, A to Z, 0 to 9, and the filler <), worked out from
// the probe and the fingerprint hash.

import type { Probe } from './_probe';

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
export const ISSUER = 'XSB';
const BORN_KEY = 'distinguishing-marks:born';

export interface Passport {
  number: string;
  personal: string;
  surname: string;
  given: string;
  nationality: string;
  born: Date;
  bornStored: boolean;
  place: string;
  issued: Date;
  expires: Date;
  authority: string;
  height: string;
  eyes: string;
  signature: string;
  mrz: [string, string];
}

export function viz(d: Date): string {
  return `${String(d.getDate()).padStart(2, '0')} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

function yymmdd(d: Date): string {
  return `${String(d.getFullYear() % 100).padStart(2, '0')}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
}

/** The 7-3-1 check digit: digits count as themselves, A to Z as 10 to 35, the filler as 0. */
export function checkDigit(s: string): string {
  const weights = [7, 3, 1];
  let sum = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    const v = c === '<' ? 0 : c >= '0' && c <= '9' ? c.charCodeAt(0) - 48 : c.charCodeAt(0) - 55;
    sum += v * weights[i % 3];
  }
  return String(sum % 10);
}

/** Letters and digits only, spaces and punctuation as fillers, apostrophes dropped, as the standard asks. */
function mrzText(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[\u0300-\u036f']/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '<')
    .replace(/^<+|<+$/g, '');
}

function pad(s: string, n: number): string {
  return (s + '<'.repeat(n)).slice(0, n);
}

/** Turn hash bytes into passport-number characters: two letters, then seven digits. */
function numberFrom(hash: string): string {
  const bytes = hash.match(/../g)!.map((h) => parseInt(h, 16));
  const letters = 'ABCDEFGHJKLMNPRSTUVWXYZ';
  let out = letters[bytes[0] % letters.length] + letters[bytes[1] % letters.length];
  const n = ((bytes[2] << 24) | (bytes[3] << 16) | (bytes[4] << 8) | bytes[5]) >>> 0;
  out += String(n % 10_000_000).padStart(7, '0');
  return out;
}

function firstSeen(): { date: Date; stored: boolean } {
  const today = new Date();
  try {
    const kept = localStorage.getItem(BORN_KEY);
    if (kept && /^\d{4}-\d{2}-\d{2}$/.test(kept)) {
      const [y, m, d] = kept.split('-').map(Number);
      return { date: new Date(y, m - 1, d), stored: true };
    }
    const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    localStorage.setItem(BORN_KEY, iso);
  } catch {
    // Storage refused: the passport is born today, every day.
  }
  return { date: today, stored: false };
}

export function issue(p: Probe, hash: string): Passport {
  const number = numberFrom(hash);
  const personal = hash.slice(12, 26).toUpperCase();
  const issued = new Date();
  const expires = new Date(issued.getFullYear(), issued.getMonth(), issued.getDate() + 28);
  const { date: born, stored } = firstSeen();
  const city = p.timeZone.split('/').at(-1)?.replace(/_/g, ' ') ?? p.timeZone;
  const surname = p.engine.toUpperCase();
  const given = p.brand.toUpperCase();
  const nationality = [p.os, p.osVersion].filter(Boolean).join(' ').toUpperCase();
  const w = Math.round(p.screenW * p.dpr);
  const h = Math.round(p.screenH * p.dpr);

  const name = pad(`${mrzText(surname)}<<${mrzText(given)}`, 39);
  const line1 = `P<${ISSUER}${name}`;
  const nat = pad(p.osCode, 3);
  const num = pad(number, 9);
  const dob = yymmdd(born);
  const exp = yymmdd(expires);
  const pers = pad(personal, 14);
  const body = `${num}${checkDigit(num)}${nat}${dob}${checkDigit(dob)}<${exp}${checkDigit(exp)}${pers}${checkDigit(pers)}`;
  const composite = checkDigit(body.slice(0, 10) + body.slice(13, 20) + body.slice(21, 43));
  const line2 = body + composite;

  return {
    number,
    personal,
    surname,
    given,
    nationality,
    born,
    bornStored: stored,
    place: city.toUpperCase(),
    issued,
    expires,
    authority: location.host.toUpperCase(),
    height: `${w} × ${h}`,
    eyes: `${p.gamut}${p.hdr ? ' · HDR' : ''}`.toUpperCase(),
    signature: p.brand,
    mrz: [line1, line2],
  };
}
