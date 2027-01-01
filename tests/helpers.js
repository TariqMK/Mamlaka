// Shared helpers for the geometry tests: simple shapes, repeatable random numbers and areas.
import { GRID, X, outlines, ringPoints } from '../mamlaka/web/js/planar.js';

export const box = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

export function random(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A wobbly closed shape, like a freehand drawing. */
export function blob(rand, { lon, lat, size, points }) {
  return Array.from({ length: points }, (_, i) => {
    const a = (i / points) * 2 * Math.PI, r = size * (0.5 + 0.5 * rand());
    return [((lon + r * Math.cos(a) + 540) % 360) - 180, Math.max(-89, Math.min(89, lat + r * Math.sin(a) * 0.7))];
  });
}

const ringArea = (ring) => ring.reduce((sum, a, i) => {
  const b = ring[(i + 1) % ring.length];
  return sum + (a[0] / GRID) * (b[1] / GRID) - (a[1] / GRID) * (b[0] / GRID);
}, 0) / 2;

/** Square degrees of one region, or of every region that an empire claims. */
export function area(map, filter) {
  let total = 0;
  for (const [id, parts] of outlines(map)) {
    if (!filter(map.regions.get(id))) continue;
    for (const p of parts) for (const r of [p.outer, ...p.holes]) total += ringArea(ringPoints(map, r));
  }
  return total;
}
export const empireArea = (map, e) => area(map, (r) => e in r.claims);

/** Is a [lon, lat] inside a drawn ring? Counts turns, so it is independent of the planar map. */
export function insideDrawn(ring, [lon, lat]) {
  const open = [];
  ring.forEach(([x, y], i) => {
    let d = i ? x - open[i - 1][0] : 0;
    d -= 360 * Math.round(d / 360);
    open.push([i ? open[i - 1][0] + d : x, y]);
  });
  let turns = 0;
  for (const shift of [-360, 0, 360]) {
    const px = lon + shift;
    open.forEach((a, i) => {
      const b = open[(i + 1) % open.length];
      if ((a[0] <= px) === (b[0] <= px)) return;
      if (a[1] + ((px - a[0]) / (b[0] - a[0])) * (b[1] - a[1]) > lat) turns += a[0] < b[0] ? -1 : 1;
    });
    if (turns) return true;
  }
  return false;
}
export { GRID, X };
