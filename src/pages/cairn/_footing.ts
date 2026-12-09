// The cairn as it stood before anyone visited this page: big lichened stones on the bedrock slab,
// dropped one at a time through the same physics in Node and frozen here, so every browser starts from
// the same footing however its floating point rounds. Re-bake if _shape.ts, _hill.ts, or _physics.ts
// change how stones are made or settle.

export const FOOTING_SIZE: [number, number] = [0.3, 0.52];

export const FOOTING: { seed: number; x: number; y: number; a: number }[] = [
  { seed: 2056429982, x: -0.176, y: 0.4868, a: 0.1861 },
  { seed: 1759216124, x: 0.7957, y: 0.3409, a: -0.6226 },
  { seed: 1003736115, x: 0.4958, y: 0.4194, a: -0.0414 },
  { seed: 796134786, x: -0.7553, y: 0.4205, a: 4.5495 },
  { seed: 1695680919, x: -0.9168, y: 0.3478, a: 1.2687 },
  { seed: 109476355, x: -0.5308, y: 0.509, a: -0.8303 },
  { seed: 1021879809, x: 0.7451, y: 0.5409, a: -0.02 },
  { seed: 968646595, x: -0.8367, y: 0.6504, a: 0.6508 },
  { seed: 528225306, x: 0.1967, y: 0.5484, a: 3.4648 },
  { seed: 777159802, x: -0.0929, y: 0.7011, a: 0.2838 },
  { seed: 233573792, x: -0.7491, y: 0.933, a: 0.4848 },
  { seed: 727837796, x: 0.5767, y: 0.7316, a: 0.2151 },
  { seed: 902801842, x: -0.7256, y: 1.221, a: -0.1465 },
  { seed: 1760515074, x: -0.051, y: 0.9185, a: -0.037 },
  { seed: 1040574698, x: -0.3683, y: 0.6991, a: 1.9771 },
];
