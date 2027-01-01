// The detailed map for small areas. It has ten times more points than the map of the world, so only
// the part near the window or the crop frame is drawn, and points that nobody could see apart are left out.

/** The detailed map is used when the longest side of what is shown has at most this many world units (36 degrees at the equator). */
const SMALL_AREA = 100;
const UNIT = 1e-4, EDGE = 1e-4, TINY = 0.3; // Degrees in the file, degrees from the cut of the map, and pixels.

export const isSmall = ({ width, height }) => Math.max(width, height) <= SMALL_AREA;
export const contains = (a, b) => a.x <= b.x && a.y <= b.y && a.x + a.width >= b.x + b.width && a.y + a.height >= b.y + b.height;
export const grown = ({ x, y, width, height }, part) => ({ x: x - width * part, y: y - height * part, width: width * (1 + 2 * part), height: height * (1 + 2 * part) });

/** The file has a first point and then steps. Keep the box of every line, so that far lines are skipped fast. */
export function unpack(data) {
  const open = (steps) => {
    const points = new Float64Array(steps.length), box = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0, x = 0, y = 0; i < steps.length; i += 2) {
      x += steps[i]; y += steps[i + 1];
      const lon = points[i] = x * UNIT, lat = points[i + 1] = y * UNIT;
      if (lon < box[0]) box[0] = lon; if (lon > box[2]) box[2] = lon;
      if (lat < box[1]) box[1] = lat; if (lat > box[3]) box[3] = lat;
    }
    return { points, box };
  };
  return Object.fromEntries(Object.entries(data).map(([name, lines]) => [name, lines.map(open)]));
}

/** The longitudes, from the middle of the map, and latitudes around an area. Null when the edge of the globe is in it. */
function degreesOf(view, area) {
  const { projection, height } = view, middle = -projection.rotate()[0], globe = projection.clipAngle?.() > 0, N = 12;
  const turn = (lon) => ((((lon - middle) % 360) + 540) % 360) - 180;
  const place = (x, y) => {
    const p = projection.invert([x, y]), back = p && p.every(Number.isFinite) && projection(p);
    return back && Math.hypot(back[0] - x, back[1] - y) < 0.01 && y >= 0 && y <= height ? p : null;
  };
  let west = Infinity, south = Infinity, east = -Infinity, north = -Infinity;
  for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
    const p = place(area.x + (area.width * i) / N, area.y + (area.height * j) / N);
    if (!p) { if (globe) return null; continue; }
    const lon = turn(p[0]);
    west = Math.min(west, lon); east = Math.max(east, lon); south = Math.min(south, p[1]); north = Math.max(north, p[1]);
  }
  if (west > east) return null;
  // The area can reach a little further between the places that were tried.
  const dx = (east - west) / N + 0.01, dy = (north - south) / N + 0.01;
  let limits = [-90, 90];
  if (!globe) limits = [projection.invert([500, height])[1], projection.invert([500, 0])[1]].map((v) => (Math.abs(v) > 89.9 ? Math.sign(v) * 90 : v));
  for (const pole of globe ? [-90, 90] : []) {
    const [x, y] = projection([middle, pole]), p = projection.invert([x, y]);
    if (p && Math.abs(p[1] - pole) < 0.01 && contains(area, { x, y, width: 0, height: 0 })) return { middle, box: pole < 0 ? [-180 + EDGE, -90, 180 - EDGE, north + dy] : [-180 + EDGE, south - dy, 180 - EDGE, 90] };
  }
  return { middle, box: [Math.max(-180 + EDGE, west - dx), Math.max(limits[0], south - dy), Math.min(180 - EDGE, east + dx), Math.min(limits[1], north + dy)] };
}

/** Cut a ring at one side of the box. `axis` is 0 for longitude and 1 for latitude. */
function cutSide(ring, axis, limit, sign) {
  const out = [], n = ring.length, other = 1 - axis;
  for (let i = 0; i < n; i += 2) {
    const j = (i + 2) % n, a = ring[i + axis], b = ring[j + axis], inA = sign * (a - limit) >= 0, inB = sign * (b - limit) >= 0;
    if (inA) out.push(ring[i], ring[i + 1]);
    if (inA !== inB) {
      const across = ring[i + other] + ((ring[j + other] - ring[i + other]) * (limit - a)) / (b - a);
      if (axis) out.push(across, limit); else out.push(limit, across);
    }
  }
  return out;
}

/** Paths of the detailed map in one area, for `k` pixels in each world unit. Null when the area cannot have them. */
export function detailPaths(view, data, area, k) {
  const degrees = degreesOf(view, area);
  if (!degrees) return null;
  const { projection } = view, { middle, box } = degrees, [west, south, east, north] = box, near = (TINY / k) ** 2;
  const write = (points, closed) => {
    let text = '', count = 0, px = 0, py = 0;
    const put = (lon, lat, always) => {
      const [x, y] = projection([lon + middle, lat]);
      if (count && !always && (x - px) ** 2 + (y - py) ** 2 < near) return;
      text += `${count ? 'L' : 'M'}${Math.round(x * 1e4) / 1e4},${Math.round(y * 1e4) / 1e4}`; px = x; py = y; count++;
    };
    const n = points.length;
    for (let i = 0; i < n; i += 2) {
      put(points[i], points[i + 1], !closed && i === n - 2);
      if (!closed && i === n - 2) break;
      // A long piece is straight in longitude and latitude, as the borders of empires are.
      const j = (i + 2) % n, dx = points[j] - points[i], dy = points[j + 1] - points[i + 1], steps = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)));
      for (let s = 1; s < steps; s++) put(points[i] + (dx * s) / steps, points[i + 1] + (dy * s) / steps);
    }
    return count < (closed ? 3 : 2) ? '' : closed ? `${text}Z` : text;
  };
  const draw = (lines, closed) => {
    let out = '';
    for (const { points, box: b } of lines) {
      if (b[3] < south || b[1] > north) continue;
      for (const shift of [-middle - 360, -middle, -middle + 360]) {
        if (b[2] + shift < west || b[0] + shift > east) continue;
        let moved = Array.from(points, (v, i) => (i % 2 ? v : v + shift));
        if (closed) {
          moved.length -= 2; // The last point repeats the first.
          if (b[0] + shift < west) moved = cutSide(moved, 0, west, 1);
          if (b[2] + shift > east) moved = cutSide(moved, 0, east, -1);
          if (b[1] < south) moved = cutSide(moved, 1, south, 1);
          if (b[3] > north) moved = cutSide(moved, 1, north, -1);
          if (moved.length > 4) out += write(moved, true);
          continue;
        }
        // Keep the pieces of a line that can reach the box.
        let run = [];
        for (let i = 0; i + 3 < moved.length; i += 2) {
          const [x, y, u, v] = [moved[i], moved[i + 1], moved[i + 2], moved[i + 3]];
          const seen = Math.max(x, u) >= west && Math.min(x, u) <= east && Math.max(y, v) >= south && Math.min(y, v) <= north && Math.min(x, u) > -180 && Math.max(x, u) < 180;
          if (seen) { if (!run.length) run.push(x, y); run.push(u, v); } else if (run.length) { out += write(run, false); run = []; }
        }
        if (run.length) out += write(run, false);
      }
    }
    return out;
  };
  return { sphere: view.outline(area), land: draw(data.land, true), lakes: draw(data.lakes, true), rivers: draw(data.rivers, false), borders: draw(data.borders, false) };
}
