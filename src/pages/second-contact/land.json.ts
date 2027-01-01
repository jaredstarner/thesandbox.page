// The globe's coastlines, written out at build time as /second-contact/land.json.

import type { APIRoute } from 'astro';
import { landRings } from './_land';

export const GET: APIRoute = () =>
  new Response(JSON.stringify(landRings()), { headers: { 'Content-Type': 'application/json' } });
