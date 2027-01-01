// Places to stand, west to east along the track and then around it. Offsets are
// the clocks each place keeps in August 2027.

export interface Place {
  id: string;
  name: string;
  country: string;
  lat: number;
  lon: number;
  /** Metres above sea level. */
  h: number;
  /** Hours ahead of UT in August 2027. */
  utc: number;
}

export const PLACES: Place[] = [
  { id: 'cadiz', name: 'Cádiz', country: 'Spain', lat: 36.5271, lon: -6.2886, h: 10, utc: 2 },
  { id: 'tarifa', name: 'Tarifa', country: 'Spain', lat: 36.0143, lon: -5.6044, h: 10, utc: 2 },
  { id: 'gibraltar', name: 'Gibraltar', country: 'Gibraltar', lat: 36.1408, lon: -5.3536, h: 10, utc: 2 },
  { id: 'malaga', name: 'Málaga', country: 'Spain', lat: 36.7213, lon: -4.4214, h: 10, utc: 2 },
  { id: 'tangier', name: 'Tangier', country: 'Morocco', lat: 35.7595, lon: -5.834, h: 20, utc: 1 },
  { id: 'oran', name: 'Oran', country: 'Algeria', lat: 35.6971, lon: -0.6308, h: 100, utc: 1 },
  { id: 'sfax', name: 'Sfax', country: 'Tunisia', lat: 34.7406, lon: 10.7603, h: 15, utc: 1 },
  { id: 'benghazi', name: 'Benghazi', country: 'Libya', lat: 32.1167, lon: 20.0667, h: 20, utc: 2 },
  { id: 'luxor', name: 'Luxor', country: 'Egypt', lat: 25.6872, lon: 32.6396, h: 76, utc: 3 },
  { id: 'jeddah', name: 'Jeddah', country: 'Saudi Arabia', lat: 21.4858, lon: 39.1925, h: 12, utc: 3 },
  { id: 'mecca', name: 'Mecca', country: 'Saudi Arabia', lat: 21.4225, lon: 39.8262, h: 277, utc: 3 },
  { id: 'sanaa', name: 'Sana’a', country: 'Yemen', lat: 15.3694, lon: 44.191, h: 2250, utc: 3 },
  { id: 'bosaso', name: 'Bosaso', country: 'Somalia', lat: 11.2842, lon: 49.1816, h: 5, utc: 3 },
  { id: 'lisbon', name: 'Lisbon', country: 'Portugal', lat: 38.7223, lon: -9.1393, h: 50, utc: 1 },
  { id: 'london', name: 'London', country: 'United Kingdom', lat: 51.5072, lon: -0.1276, h: 20, utc: 1 },
  { id: 'madrid', name: 'Madrid', country: 'Spain', lat: 40.4168, lon: -3.7038, h: 650, utc: 2 },
  { id: 'algiers', name: 'Algiers', country: 'Algeria', lat: 36.7538, lon: 3.0588, h: 50, utc: 1 },
  { id: 'tunis', name: 'Tunis', country: 'Tunisia', lat: 36.8065, lon: 10.1815, h: 10, utc: 1 },
  { id: 'rome', name: 'Rome', country: 'Italy', lat: 41.9028, lon: 12.4964, h: 30, utc: 2 },
  { id: 'athens', name: 'Athens', country: 'Greece', lat: 37.9838, lon: 23.7275, h: 100, utc: 3 },
  { id: 'istanbul', name: 'Istanbul', country: 'Türkiye', lat: 41.0082, lon: 28.9784, h: 40, utc: 3 },
  { id: 'cairo', name: 'Cairo', country: 'Egypt', lat: 30.0444, lon: 31.2357, h: 23, utc: 3 },
  { id: 'aswan', name: 'Aswan', country: 'Egypt', lat: 24.0889, lon: 32.8998, h: 90, utc: 3 },
  { id: 'dubai', name: 'Dubai', country: 'United Arab Emirates', lat: 25.2048, lon: 55.2708, h: 5, utc: 4 },
  { id: 'nairobi', name: 'Nairobi', country: 'Kenya', lat: -1.2921, lon: 36.8219, h: 1795, utc: 3 },
  { id: 'mumbai', name: 'Mumbai', country: 'India', lat: 19.076, lon: 72.8777, h: 10, utc: 5.5 },
];

/** The first thirteen stand in the path of totality. */
export const IN_PATH = 13;
