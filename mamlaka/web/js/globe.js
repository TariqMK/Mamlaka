// Turning the globe with the mouse: where its middle goes, and a light map that is quick enough to draw for each frame.

const RAD = Math.PI / 180;
const between = (v, low, high) => Math.max(low, Math.min(high, v));
const round = (v) => Math.round(v * 1e5) / 1e5;
/** A longitude from -180 to 180. */
const around = (lon) => ((((lon + 180) % 360) + 360) % 360) - 180;

/**
 * The new middle of the globe after a drag from one place to another. North stays up.
 * Places are [right, up] from the middle of the globe, and its edge is at 1.
 * The land under the mouse stays under the mouse. Near a pole or the edge that is not always possible, and the globe then turns evenly.
 */
export function turned([lon, lat], from, to) {
  const even = [(from[0] - to[0]) / RAD, (from[1] - to[1]) / RAD], result = ([x, y]) => [round(around(lon + x)), round(between(lat + y, -90, 90))];
  const depth = ([x, y]) => Math.sqrt(1 - x * x - y * y), a = depth(from), b = depth(to), tilt = lat * RAD;
  if (!(a > 0 && b > 0)) return result(even);
  const height = from[1] * Math.cos(tilt) + a * Math.sin(tilt), reach = Math.hypot(to[1], b); // The height of the land over the equator.
  if (Math.abs(height) > reach) return result(even);
  const lean = Math.atan2(to[1], b), up = Math.asin(height / reach);
  const [next] = [up - lean, Math.PI - up - lean].map((v) => Math.atan2(Math.sin(v), Math.cos(v))).sort((p, q) => Math.abs(p - tilt) - Math.abs(q - tilt));
  const side = (x, y, z, t) => Math.atan2(x, z * Math.cos(t) - y * Math.sin(t)) / RAD;
  const exact = [around(side(from[0], from[1], a, tilt) - side(to[0], to[1], b, next)), (next - tilt) / RAD];
  const most = 4 * Math.hypot(...even) + 1e-9;
  return result(Math.abs(next) <= Math.PI / 2 && Math.hypot(...exact) <= most ? exact : even);
}

// After a quick drag the globe spins on and slows down. Speeds are [right, up] in degrees for each millisecond.
const SLOWING = 300; // Milliseconds. A spin goes as far as its first speed would in this time.
const FASTEST = 0.3, SLOWEST = 0.004; // So the hardest throw turns the globe about a quarter.
const limited = (speed) => { const size = Math.hypot(...speed); return size > FASTEST ? speed.map((v) => (v * FASTEST) / size) : speed; };
/** The speed when the mouse lets go, or null when it was still. `path` has the last places of the middle: { time, centre }. */
export function throwSpeed(path, now) {
  const last = path.at(-1), first = path.find((p) => now - p.time <= 100);
  if (!first || first === last || now - last.time > 50) return null;
  const time = last.time - first.time, speed = [around(last.centre[0] - first.centre[0]) / time, (last.centre[1] - first.centre[1]) / time];
  return Math.hypot(...speed) > SLOWEST ? limited(speed) : null;
}
/** The middle of the globe and its speed after some milliseconds of a spin. The speed is null when the spin is over. */
export function spun([lon, lat], speed, time) {
  const left = Math.exp(-time / SLOWING), way = SLOWING * (1 - left), up = between(lat + speed[1] * way, -90, 90), next = [speed[0] * left, Math.abs(up) === 90 ? 0 : speed[1] * left];
  return { centre: [round(around(lon + speed[0] * way)), round(up)], speed: Math.hypot(...next) > SLOWEST ? next : null };
}

const kept = new WeakMap();
/** The base map without points closer than `step` degrees and without very small islands and lakes. */
export function thinned(base, step) {
  const all = kept.get(base) ?? new Map();
  kept.set(base, all);
  if (all.has(step)) return all.get(step);
  const line = (points) => {
    let last = points[0];
    return points.filter((p, i) => {
      // The cut of the map at 180 degrees and the poles must stay straight.
      const keep = i === 0 || i === points.length - 1 || Math.abs(p[0]) > 179.99 || Math.abs(p[1]) > 89.9
        || Math.max(Math.abs(p[0] - last[0]) * Math.cos(p[1] * RAD), Math.abs(p[1] - last[1])) > step;
      if (keep) last = p;
      return keep;
    });
  };
  // A ring that is nearly flat could turn inside out and cover the world, so leave it out.
  const large = (ring) => {
    let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [x, y] of ring) { west = Math.min(west, x); east = Math.max(east, x); south = Math.min(south, y); north = Math.max(north, y); }
    return Math.max((east - west) * Math.cos(((south + north) / 2) * RAD), north - south) > 4 * step;
  };
  const areas = (list) => list.filter(([outer]) => large(outer)).map((rings) => rings.filter(large).map(line));
  const result = { land: areas(base.land), lakes: areas(base.lakes), rivers: base.rivers.map(line), borders: base.borders.map(line) };
  all.set(step, result);
  return result;
}
