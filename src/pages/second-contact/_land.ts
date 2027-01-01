// Build time only: Natural Earth's land at 1:110m (through world-atlas),
// decoded from TopoJSON into rings of tenths of a degree, longitudes unwrapped
// so rings that cross the antimeridian stay whole. The globe fetches the result
// as /second-contact/land.json, so no other page's bundle shares this data.

import topo from 'world-atlas/land-110m.json';

interface Topology {
  transform: { scale: [number, number]; translate: [number, number] };
  arcs: [number, number][][];
  objects: { land: { geometries: { type: string; arcs: number[][][] | number[][] }[] } };
}

/** Each ring as a flat list: lon×10, lat×10, lon×10, lat×10, ... */
export function landRings(): number[][] {
  const t = topo as unknown as Topology;
  const [sx, sy] = t.transform.scale;
  const [tx, ty] = t.transform.translate;
  const arcs = t.arcs.map((arc) => {
    let x = 0;
    let y = 0;
    return arc.map(([dx, dy]) => {
      x += dx;
      y += dy;
      return [x * sx + tx, y * sy + ty] as [number, number];
    });
  });
  const rings: number[][] = [];
  for (const g of t.objects.land.geometries) {
    const polys = (g.type === 'Polygon' ? [g.arcs] : g.arcs) as number[][][];
    for (const poly of polys) {
      for (const ids of poly) {
        const ring: [number, number][] = [];
        for (const id of ids) {
          const a = id < 0 ? arcs[~id].slice().reverse() : arcs[id];
          ring.push(...(ring.length ? a.slice(1) : a));
        }
        let prev = ring[0][0];
        let shift = 0;
        const flat: number[] = [];
        for (const [lon, lat] of ring) {
          if (lon - prev > 180) shift -= 360;
          else if (prev - lon > 180) shift += 360;
          prev = lon;
          flat.push(Math.round((lon + shift) * 10), Math.round(lat * 10));
        }
        rings.push(flat);
      }
    }
  }
  return rings;
}
