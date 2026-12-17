// The promise. The letter is written before the first trick, salted so nobody can guess it from its fingerprint, and
// the SHA-256 of its exact text goes on the front of the envelope.

import { SUITS, type Suit } from './_tricks';

export interface Sealed {
  text: string;
  hash: string;
  /** The predictions, one to a trick, as they stand in the text. */
  lines: string[];
  written: string;
  salt: string;
}

const hex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');

export async function fingerprint(text: string): Promise<string> {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))));
}

export async function seal(word: string, royal: Suit, now = new Date()): Promise<Sealed> {
  const day = now.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  const time = now.toLocaleTimeString('en-GB', { hour12: false });
  const salt = hex(crypto.getRandomValues(new Uint8Array(8)));
  const written = `Written at ${time} on ${day}, before you touched a card.`;
  const lines = [
    `You will stop on the word "${word}".`,
    'However you cut, deal and shuffle, every two cards will be a red and a black, every four will hold all four suits, and every thirteen will run from ace to king.',
    `However you muddle the ten cards, five will finish face up: the ten, jack, queen, king and ace of ${SUITS[royal]}.`,
    'Of the eight torn halves, the last one left will belong to the one you put aside.',
  ];
  const text = [written, ...lines.map((l, i) => `${i + 1}. ${l}`), `Salt: ${salt}`].join('\n');
  return { text, hash: await fingerprint(text), lines, written, salt };
}
