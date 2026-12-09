// The cairn as it stood before anyone visited this page: big lichened stones on the bedrock slab,
// dropped one at a time through the same physics in Node and frozen here, so every browser starts from
// the same footing however its floating point rounds. Re-bake if _shape.ts, _hill.ts, or _physics.ts
// change how stones are made or settle.

export const FOOTING_SIZE: [number, number] = [0.26, 0.48];

export const FOOTING: { seed: number; x: number; y: number; a: number }[] = [
  { seed: 2056429982, x: -0.1494, y: 0.3307, a: -0.119 },
  { seed: 1759216124, x: 0.7708, y: 0.2215, a: -0.4266 },
  { seed: 1003736115, x: 0.4969, y: 0.2725, a: -0.1416 },
  { seed: 796134786, x: -0.5588, y: 0.2663, a: 3.3399 },
  { seed: 1695680919, x: -0.8252, y: 0.23, a: 0.7383 },
  { seed: 109476355, x: -0.6277, y: 0.4342, a: 0.2399 },
  { seed: 1021879809, x: 0.6666, y: 0.3894, a: -0.0901 },
  { seed: 968646595, x: -0.7046, y: 0.6223, a: 0.2948 },
  { seed: 528225306, x: 0.7101, y: 0.6323, a: -0.5992 },
  { seed: 777159802, x: 0.2465, y: 0.344, a: -2.8803 },
  { seed: 233573792, x: -0.5573, y: 0.8338, a: 0.1482 },
  { seed: 727837796, x: 0.3866, y: 0.5459, a: -0.2359 },
  { seed: 902801842, x: -0.5637, y: 1.0867, a: 0.0672 },
  { seed: 1760515074, x: 0.0235, y: 0.4345, a: -0.8568 },
  { seed: 1040574698, x: -0.0278, y: 0.6254, a: -0.3043 },
  { seed: 1101885003, x: 0.1081, y: 0.7584, a: -0.9711 },
  { seed: 289997773, x: 0.453, y: 0.7546, a: -2.8041 },
  { seed: 2035390114, x: -0.2498, y: 0.812, a: 1.4876 },
  { seed: 407821596, x: -0.2989, y: 1.1712, a: -1.545 },
  { seed: 1207301517, x: 0.0564, y: 0.9762, a: 0.0165 },
  { seed: 2118615234, x: -0.2541, y: 1.3971, a: -0.251 },
  { seed: 5945451, x: 0.2872, y: 0.9035, a: 0.1254 },
  { seed: 2107144966, x: 0.0921, y: 1.1263, a: 0.0315 },
  { seed: 544059143, x: -0.3079, y: 1.5859, a: -0.1384 },
];
