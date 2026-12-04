// The pictures on the bench: public-domain works from the Art Institute of Chicago, fetched through
// its IIIF image server, and a drawing made here for when the museum can't be reached.

import type { Style } from './_lay';

export interface Picture {
  id: string;
  title: string;
  /** A word for the thumbnail when its image can't be fetched. */
  short: string;
  artist: string;
  date: string;
  /** IIIF image identifier. */
  image: string;
  /** Artwork number on artic.edu. */
  artwork: number;
  /** The setting it suits best, chosen when it is picked. */
  style: Style;
}

export const PICTURES: Picture[] = [
  {
    id: 'wave',
    title: 'Under the Wave off Kanagawa',
    short: 'Wave',
    artist: 'Katsushika Hokusai',
    date: '1830/33',
    image: 'b3974542-b9b4-7568-fc4b-966738f61d78',
    artwork: 24645,
    style: 'wall',
  },
  {
    id: 'self-portrait',
    title: 'Self-Portrait',
    short: 'Portrait',
    artist: 'Vincent van Gogh',
    date: '1887',
    image: '47c5bcb8-62ef-e5d7-55e7-f5121f409a30',
    artwork: 80607,
    style: 'gold',
  },
  {
    id: 'bass',
    title: 'Life-Size Black Bass',
    short: 'Bass',
    artist: 'Winslow Homer',
    date: '1904',
    image: '2a4794cd-a78e-b43d-06e8-65573bf812e9',
    artwork: 189152,
    style: 'floor',
  },
  {
    id: 'cat',
    title: 'Winter: Cat on a Cushion',
    short: 'Cat',
    artist: 'Théophile-Alexandre Steinlen',
    date: '1909',
    image: 'e8e67721-bbb1-d007-82bd-c430ea73db70',
    artwork: 51719,
    style: 'floor',
  },
  {
    id: 'bedroom',
    title: 'The Bedroom',
    short: 'Bedroom',
    artist: 'Vincent van Gogh',
    date: '1889',
    image: '6644829f-f292-c5c4-a73c-0356a6fdbf0d',
    artwork: 28560,
    style: 'wall',
  },
];

const IIIF = 'https://www.artic.edu/iiif/2';

/** 843 pixels wide is the size the museum's image server keeps cached. */
export const imageUrl = (p: Picture, width = 843) => `${IIIF}/${p.image}/full/${width},/0/default.jpg`;
export const artworkUrl = (p: Picture) => `https://www.artic.edu/artworks/${p.artwork}`;

export function loadImage(url: string, timeout = 12000): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    const timer = setTimeout(() => reject(new Error('timed out')), timeout);
    img.onload = () => {
      clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      clearTimeout(timer);
      reject(new Error('failed'));
    };
    img.src = url;
  });
}

/** A boat under a low sun, drawn in flat shapes the way a mosaicist would want them. */
export function drawnPicture(): HTMLCanvasElement {
  const w = 900;
  const h = 680;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  const sky = g.createLinearGradient(0, 0, 0, h * 0.62);
  sky.addColorStop(0, '#2f4b7c');
  sky.addColorStop(0.55, '#c9714a');
  sky.addColorStop(1, '#f2c27a');
  g.fillStyle = sky;
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#fbe3a0';
  g.beginPath();
  g.arc(w * 0.66, h * 0.5, 64, 0, Math.PI * 2);
  g.fill();
  const bands = ['#1d3d66', '#24507d', '#2e6491', '#1a3558'];
  for (let i = 0; i < 9; i++) {
    const y0 = h * 0.6 + i * 34;
    g.fillStyle = bands[i % bands.length];
    g.beginPath();
    g.moveTo(0, y0);
    for (let x = 0; x <= w; x += 20) g.lineTo(x, y0 + Math.sin(x / 55 + i * 1.7) * 9);
    g.lineTo(w, h);
    g.lineTo(0, h);
    g.closePath();
    g.fill();
  }
  g.fillStyle = '#f6d9a0';
  g.fillRect(w * 0.6, h * 0.6, w * 0.12, 6);
  g.fillStyle = '#3a2418';
  g.beginPath();
  g.moveTo(w * 0.2, h * 0.58);
  g.lineTo(w * 0.46, h * 0.58);
  g.lineTo(w * 0.42, h * 0.65);
  g.lineTo(w * 0.24, h * 0.65);
  g.closePath();
  g.fill();
  g.fillStyle = '#efe6d2';
  g.beginPath();
  g.moveTo(w * 0.33, h * 0.24);
  g.lineTo(w * 0.33, h * 0.56);
  g.lineTo(w * 0.44, h * 0.56);
  g.closePath();
  g.fill();
  g.fillStyle = '#b8462e';
  g.beginPath();
  g.moveTo(w * 0.32, h * 0.3);
  g.lineTo(w * 0.32, h * 0.56);
  g.lineTo(w * 0.23, h * 0.56);
  g.closePath();
  g.fill();
  g.fillStyle = '#3a2418';
  g.fillRect(w * 0.325, h * 0.22, 5, h * 0.37);
  return c;
}
