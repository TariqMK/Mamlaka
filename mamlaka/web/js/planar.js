// The planar map: every border is stored once and knows the region on each side.
// Coordinates are whole numbers on a 0.00001 degree grid, so side tests are exact.
// Maps are never changed in place. Each operation returns a new map or throws MapError.

export const GRID = 1e5;
export const X = 180 * GRID;
export const Y = 90 * GRID;
// Areas thinner than this (in grid units, about 200 m) are drawing noise.
const MIN_WIDTH = 200;
const MAX_SPLITS = 400000;

export class MapError extends Error {}

export const emptyMap = () => ({ seq: 1, nodes: new Map(), borders: new Map(), regions: new Map() });

export const toGrid = ([lon, lat]) => [Math.round(lon * GRID), Math.round(lat * GRID)];
export const toDegrees = ([x, y]) => [x / GRID, y / GRID];

const samePoint = (p, q) => p[0] === q[0] && p[1] === q[1];
const pointKey = (x, y) => (x + X) * (2 * Y + 1) + (y + Y);
// Above 0 when c is left of the line a to b. Exact: every product stays below 2^53.
const side = (ax, ay, bx, by, cx, cy) => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);

/** Every point of a border, in order, including its two end nodes. */
export function borderPoints(map, border) {
  return [map.nodes.get(border.from), ...border.points, map.nodes.get(border.to)];
}

/** True for a line that lies on the 180 degree line or on a pole. These are never drawn. */
export const onFrame = (a, b) =>
  (a[0] === b[0] && Math.abs(a[0]) === X) || (a[1] === b[1] && Math.abs(a[1]) === Y);

// ---------------------------------------------------------------- segment index

const CELL = 2 * GRID;
const COLS = Math.ceil((2 * X) / CELL) + 1;

class SegmentIndex {
  constructor() { this.cells = new Map(); this.mark = 0; }

  *keys(s) {
    let { ax, ay, bx, by } = s;
    if (ax > bx) [ax, ay, bx, by] = [bx, by, ax, ay];
    const c0 = Math.floor((ax + X - 1) / CELL), c1 = Math.floor((bx + X + 1) / CELL);
    const slope = bx === ax ? 0 : (by - ay) / (bx - ax);
    for (let c = c0; c <= c1; c++) {
      let y0 = ay, y1 = by;
      if (c1 > c0 && bx !== ax) {
        y0 = ay + slope * (Math.max(ax, c * CELL - X - 1) - ax);
        y1 = ay + slope * (Math.min(bx, (c + 1) * CELL - X + 1) - ax);
      }
      if (y0 > y1) [y0, y1] = [y1, y0];
      const r1 = Math.floor((y1 + Y + 2) / CELL);
      for (let r = Math.floor((y0 + Y - 2) / CELL); r <= r1; r++) yield (r + 1) * (COLS + 2) + c + 1;
    }
  }

  add(s) {
    for (const k of this.keys(s)) {
      const cell = this.cells.get(k);
      if (cell) cell.push(s); else this.cells.set(k, [s]);
    }
  }

  near(s) {
    const found = [], mark = ++this.mark;
    const x0 = Math.min(s.ax, s.bx) - 1, x1 = Math.max(s.ax, s.bx) + 1;
    const y0 = Math.min(s.ay, s.by) - 1, y1 = Math.max(s.ay, s.by) + 1;
    for (const k of this.keys(s)) {
      const cell = this.cells.get(k);
      if (!cell) continue;
      for (const t of cell) {
        if (t.dead || t.mark === mark || t === s) continue;
        t.mark = mark;
        if (Math.max(t.ax, t.bx) < x0 || Math.min(t.ax, t.bx) > x1 ||
            Math.max(t.ay, t.by) < y0 || Math.min(t.ay, t.by) > y1) continue;
        found.push(t);
      }
    }
    return found;
  }
}

// ---------------------------------------------------------------- splitting lines where they meet

/** Does the segment pass through the grid square around a point that is not one of its ends? */
function passesThrough(s, px, py) {
  if ((px === s.ax && py === s.ay) || (px === s.bx && py === s.by)) return false;
  if (px < Math.min(s.ax, s.bx) || px > Math.max(s.ax, s.bx) ||
      py < Math.min(s.ay, s.by) || py > Math.max(s.ay, s.by)) return false;
  const dx = s.bx - s.ax, dy = s.by - s.ay;
  // Twice the side value at the centre, against the most it can change inside the square.
  const centre = 2 * (dx * (py - s.ay) - dy * (px - s.ax));
  return Math.abs(centre) <= Math.abs(dx) + Math.abs(dy);
}

function crossing(s, t) {
  const t1 = side(s.ax, s.ay, s.bx, s.by, t.ax, t.ay), t2 = side(s.ax, s.ay, s.bx, s.by, t.bx, t.by);
  if (!((t1 > 0 && t2 < 0) || (t1 < 0 && t2 > 0))) return null;
  const s1 = side(t.ax, t.ay, t.bx, t.by, s.ax, s.ay), s2 = side(t.ax, t.ay, t.bx, t.by, s.bx, s.by);
  if (!((s1 > 0 && s2 < 0) || (s1 < 0 && s2 > 0))) return null;
  const f = s1 / (s1 - s2);
  return [Math.round(s.ax + f * (s.bx - s.ax)), Math.round(s.ay + f * (s.by - s.ay))];
}

const isEnd = (s, p) => (p[0] === s.ax && p[1] === s.ay) || (p[0] === s.bx && p[1] === s.by);

/** Split segments until they meet only at their ends. `old` must already meet only at ends. */
function splitAtCrossings(old, added) {
  const index = new SegmentIndex();
  for (const s of old) index.add(s);
  for (const s of added) index.add(s);
  const all = [...old, ...added], queue = [...added];
  let splits = 0;

  const splitAt = (s, points) => {
    const dx = s.bx - s.ax, dy = s.by - s.ay;
    points.sort((p, q) => (p[0] - q[0]) * dx + (p[1] - q[1]) * dy);
    s.dead = true;
    let from = [s.ax, s.ay];
    for (const to of [...points, [s.bx, s.by]]) {
      if (samePoint(from, to)) continue;
      const piece = { ...s, ax: from[0], ay: from[1], bx: to[0], by: to[1], dead: false, mark: 0 };
      index.add(piece); all.push(piece); queue.push(piece);
      from = to;
    }
    if ((splits += points.length) > MAX_SPLITS) throw new MapError('This shape is too complex.');
  };

  while (queue.length) {
    const s = queue.pop();
    if (s.dead) continue;
    const onS = [];
    for (const t of index.near(s)) {
      const onT = [];
      if (passesThrough(s, t.ax, t.ay)) onS.push([t.ax, t.ay]);
      if (passesThrough(s, t.bx, t.by)) onS.push([t.bx, t.by]);
      if (passesThrough(t, s.ax, s.ay)) onT.push([s.ax, s.ay]);
      if (passesThrough(t, s.bx, s.by)) onT.push([s.bx, s.by]);
      const c = crossing(s, t);
      if (c) {
        if (!isEnd(s, c)) onS.push(c);
        if (!isEnd(t, c)) onT.push(c);
      }
      if (onT.length) splitAt(t, onT);
    }
    if (onS.length) splitAt(s, onS);
  }
  return all.filter((s) => !s.dead);
}

// ---------------------------------------------------------------- tracing outlines

/**
 * Link edges into outlines. Edge i has halves 2i (u to v) and 2i+1 (v to u).
 * Each outline keeps its area on the left: above 0 for an outer line, below 0 around a group.
 */
function trace(pts, edges) {
  const n = edges.length, out = new Map();
  const tail = (h) => (h & 1 ? edges[h >> 1].v : edges[h >> 1].u);
  for (let h = 0; h < 2 * n; h++) {
    const list = out.get(tail(h));
    if (list) list.push(h); else out.set(tail(h), [h]);
  }
  const next = new Int32Array(2 * n);
  for (const [v, list] of out) {
    const [vx, vy] = pts[v];
    const dir = list.map((h) => { const p = pts[tail(h ^ 1)]; return { h, x: p[0] - vx, y: p[1] - vy }; });
    const lower = (d) => (d.y < 0 || (d.y === 0 && d.x < 0) ? 1 : 0);
    dir.sort((a, b) => lower(a) - lower(b) || b.x * a.y - b.y * a.x);
    for (let i = 0; i < dir.length; i++) {
      // Arriving along the twin of dir[i], leave by the next line clockwise.
      next[dir[i].h ^ 1] = dir[(i + dir.length - 1) % dir.length].h;
    }
  }
  const cycleOf = new Int32Array(2 * n).fill(-1), cycles = [];
  for (let start = 0; start < 2 * n; start++) {
    if (cycleOf[start] >= 0) continue;
    const halves = [], [ox, oy] = pts[tail(start)];
    let area = 0, length = 0;
    for (let h = start; cycleOf[h] < 0; h = next[h]) {
      cycleOf[h] = cycles.length;
      halves.push(h);
      const a = pts[tail(h)], b = pts[tail(h ^ 1)];
      area += (a[0] - ox) * (b[1] - oy) - (a[1] - oy) * (b[0] - ox);
      length += Math.hypot(b[0] - a[0], b[1] - a[1]);
    }
    cycles.push({ halves, area: area / 2, length });
  }
  // Connected groups of lines.
  const parent = pts.map((_, i) => i);
  const find = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  for (const e of edges) parent[find(e.u)] = find(e.v);
  return { out, cycleOf, cycles, tail, group: (v) => find(v) };
}

/**
 * The highest point of an outer line. Looking up from here can only meet lines outside the group.
 * From a lower point, an area nested inside the group could be in the way.
 */
const highest = (pts, tail, cycle) =>
  cycle.halves.map(tail).reduce((best, v) => (pts[v][1] > pts[best][1] ? v : best));

/** The label directly above a point, from edges that carry sides. */
function labelAbove(pts, edges, [px, py], skip) {
  let best = Infinity, bestSlope = Infinity, label = null;
  for (const e of edges) {
    if (e.L === undefined) continue;
    let a = pts[e.u], b = pts[e.v], under = e.R;
    if (a[0] > b[0]) { [a, b] = [b, a]; under = e.L; }
    if (!(a[0] <= px && px < b[0]) || skip(e)) continue;
    const slope = (b[1] - a[1]) / (b[0] - a[0]), y = a[1] + slope * (px - a[0]);
    if (y > py && (y < best || (y === best && slope < bestSlope))) { best = y; bestSlope = slope; label = under; }
  }
  return label;
}

/** How many times the new shape winds around a point. */
function windingAt(pts, edges, [px, py], skip) {
  let w = 0;
  for (const e of edges) {
    if (!e.w) continue;
    const a = pts[e.u], b = pts[e.v];
    if ((a[0] <= px) === (b[0] <= px) || skip(e)) continue;
    const left = a[0] < b[0] ? side(...a, ...b, px, py) < 0 : side(...b, ...a, px, py) < 0;
    if (left) w += a[0] < b[0] ? -e.w : e.w;
  }
  return w;
}

function insideRing(pts, ring, [px, py]) {
  let inside = false;
  for (const [u, v] of ring) {
    const a = pts[u], b = pts[v];
    if ((a[0] <= px) === (b[0] <= px)) continue;
    const below = a[0] < b[0] ? side(...a, ...b, px, py) < 0 : side(...b, ...a, px, py) < 0;
    if (below) inside = !inside;
  }
  return inside;
}

// ---------------------------------------------------------------- the one redraw function

const claimsKey = (claims) => JSON.stringify(Object.entries(claims).sort(([a], [b]) => (a < b ? -1 : 1)));

function mapSegments(map) {
  const segs = [];
  for (const b of map.borders.values()) {
    const p = borderPoints(map, b);
    for (let i = 1; i < p.length; i++) {
      segs.push({ ax: p[i - 1][0], ay: p[i - 1][1], bx: p[i][0], by: p[i][1],
        L: b.left, R: b.right, w: 0, src: b.id, dead: false, mark: 0 });
    }
  }
  return segs;
}

/** Turn segments into unique edges. Sides that cancel out (a strip that closed up) disappear. */
function toEdges(segs) {
  const ids = new Map(), pts = [], byKey = new Map();
  const vertex = (x, y) => {
    const k = pointKey(x, y);
    let id = ids.get(k);
    if (id === undefined) { ids.set(k, id = pts.length); pts.push([x, y]); }
    return id;
  };
  for (const s of segs) {
    const a = vertex(s.ax, s.ay), b = vertex(s.bx, s.by), flip = a > b;
    const u = flip ? b : a, v = flip ? a : b, key = u * 67108864 + v;
    let e = byKey.get(key);
    if (!e) byKey.set(key, e = { u, v, lefts: [], rights: [], w: 0, src: undefined, srcFlip: false });
    if (s.L !== undefined) {
      e.lefts.push(flip ? s.R : s.L); e.rights.push(flip ? s.L : s.R);
      if (e.src === undefined) { e.src = s.src; e.srcFlip = flip; }
    }
    e.w += flip ? -s.w : s.w;
  }
  const edges = [];
  for (const e of byKey.values()) {
    const rights = [...e.rights], lefts = e.lefts.filter((l) => {
      const i = rights.indexOf(l);
      if (i >= 0) rights.splice(i, 1);
      return i < 0;
    });
    if (lefts.length > 1) throw new MapError('The borders here are too close together.');
    if (lefts.length) { e.L = lefts[0]; e.R = rights[0]; }
    if (lefts.length || e.w) edges.push(e);
  }
  return { pts, edges };
}

/**
 * Lay closed rings over the map and label the result.
 * `classify(region, inside)` returns a region id, null (no claim), or { key, claims } for a new region.
 */
function redraw(map, rings, classify, { join = true } = {}) {
  const added = [];
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      if (!samePoint(a, b)) {
        added.push({ ax: a[0], ay: a[1], bx: b[0], by: b[1], L: undefined, R: undefined, w: 1, dead: false, mark: 0 });
      }
    }
  }
  const { pts, edges } = toEdges(splitAtCrossings(mapSegments(map), added));
  const { cycles, cycleOf, tail, group } = trace(pts, edges);

  // 1. Which old region is each area in, and is it inside the new shape?
  const parent = cycles.map((_, i) => i);
  const find = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  edges.forEach((e, i) => { if (e.L === undefined) parent[find(cycleOf[2 * i])] = find(cycleOf[2 * i + 1]); });
  const oldLabel = new Map();
  const setOld = (c, label) => {
    const root = find(c);
    if (oldLabel.has(root) && oldLabel.get(root) !== label) throw new MapError('The borders here do not fit together.');
    oldLabel.set(root, label);
  };
  edges.forEach((e, i) => { if (e.L !== undefined) { setOld(cycleOf[2 * i], e.L); setOld(cycleOf[2 * i + 1], e.R); } });
  const winding = new Array(cycles.length);
  cycles.forEach((cycle, c) => {
    if (cycle.area > 0) return;
    const v = highest(pts, tail, cycle), g = group(v), skip = (e) => group(e.u) === g;
    winding[c] = windingAt(pts, edges, pts[v], skip);
    if (!oldLabel.has(find(c))) oldLabel.set(find(c), labelAbove(pts, edges, pts[v], skip));
    const queue = [c];
    while (queue.length) {
      const k = queue.pop();
      for (const h of cycles[k].halves) {
        const other = cycleOf[h ^ 1], w = edges[h >> 1].w;
        if (winding[other] === undefined) { winding[other] = winding[k] + (h & 1 ? w : -w); queue.push(other); }
      }
    }
  });

  // 2. What does each area become?
  const fresh = new Map();
  const label = cycles.map((_, c) => {
    const result = classify(oldLabel.get(find(c)), winding[c] !== 0);
    if (result === null || typeof result === 'string') return result;
    const key = `+${result.key}`;
    if (!fresh.has(key)) fresh.set(key, result.claims);
    return key;
  });
  const claimsOf = (l) => fresh.get(l) ?? map.regions.get(l).claims;

  // 3. Give thin leftovers to the neighbour with the longest shared border.
  const thin = cycles.map((cycle, c) => ({ cycle, c }))
    .filter(({ cycle }) => cycle.area > 0 && (2 * cycle.area) / cycle.length < MIN_WIDTH &&
      cycle.halves.some((h) => edges[h >> 1].w))
    .sort((a, b) => a.cycle.area - b.cycle.area);
  for (const { cycle, c } of thin) {
    const shared = new Map();
    for (const h of cycle.halves) {
      const a = pts[tail(h)], b = pts[tail(h ^ 1)], other = label[cycleOf[h ^ 1]];
      shared.set(other, (shared.get(other) ?? 0) + Math.hypot(a[0] - b[0], a[1] - b[1]));
    }
    label[c] = [...shared].sort((a, b) => b[1] - a[1])[0][0];
  }

  // 4. A new area joins the region it touches when the claims are the same.
  const joined = new Map();
  const final = (l) => { while (joined.has(l)) l = joined.get(l); return l; };
  if (join) {
    const touching = new Map(), link = (a, b) => {
      if (!touching.has(a)) touching.set(a, new Set());
      touching.get(a).add(b);
    };
    edges.forEach((_, i) => {
      const a = label[cycleOf[2 * i]], b = label[cycleOf[2 * i + 1]];
      if (a !== b && a !== null && b !== null && claimsKey(claimsOf(a)) === claimsKey(claimsOf(b))) { link(a, b); link(b, a); }
    });
    for (const f of fresh.keys()) {
      const taken = [];
      for (const r of touching.get(f) ?? []) {
        // Two old regions that already touch were split on purpose. Keep their line.
        if (fresh.has(r) || taken.some((t) => touching.get(r).has(t))) continue;
        taken.push(r);
        const from = final(taken.length === 1 ? f : r), to = final(taken[0]);
        if (from !== to) joined.set(from, to);
      }
    }
  }

  // 5. Drop lines with the same region on both sides, then rebuild.
  const kept = [];
  edges.forEach((e, i) => {
    const L = final(label[cycleOf[2 * i]]), R = final(label[cycleOf[2 * i + 1]]);
    if (L !== R) kept.push({ u: e.u, v: e.v, L, R, src: e.src, srcFlip: e.srcFlip });
  });
  return assemble(map, pts, kept, claimsOf);
}

/** Group outer lines into connected areas. Areas that meet across the 180 degree line are one. */
function connectedAreas(pts, edges, traced) {
  const { cycles, tail } = traced, byLabel = new Map();
  cycles.forEach((cycle, c) => {
    const h = cycle.halves[0], label = h & 1 ? edges[h >> 1].R : edges[h >> 1].L;
    cycle.label = label;
    if (label === null) return;
    if (!byLabel.has(label)) byLabel.set(label, { outers: [], holes: [] });
    byLabel.get(label)[cycle.area > 0 ? 'outers' : 'holes'].push(c);
  });
  const ringOf = (c) => cycles[c].halves.map((h) => [tail(h), tail(h ^ 1)]);
  const result = new Map();
  for (const [label, { outers, holes }] of byLabel) {
    if (!outers.length) throw new MapError('A region has no outline.');
    const parts = outers.map((c) => ({ outer: c, holes: [], group: c }));
    if (parts.length === 1) parts[0].holes = holes;
    else {
      for (const hole of holes) {
        const p = pts[tail(cycles[hole].halves[0])];
        const around = parts.filter((part) => insideRing(pts, ringOf(part.outer), p))
          .sort((a, b) => cycles[a.outer].area - cycles[b.outer].area)[0];
        if (!around) throw new MapError('A hole has no region around it.');
        around.holes.push(hole);
      }
      const seam = (part, x) => [part.outer, ...part.holes].flatMap(ringOf)
        .filter(([u, v]) => pts[u][0] === x && pts[v][0] === x)
        .map(([u, v]) => [Math.min(pts[u][1], pts[v][1]), Math.max(pts[u][1], pts[v][1])]);
      const east = parts.map((p) => seam(p, X)), west = parts.map((p) => seam(p, -X));
      parts.forEach((a, i) => parts.forEach((b, j) => {
        if (a.group !== b.group && east[i].some((s) => west[j].some((t) => s[0] < t[1] && t[0] < s[1]))) {
          const from = b.group, to = a.group;
          for (const p of parts) if (p.group === from) p.group = to;
        }
      }));
    }
    result.set(label, parts);
  }
  return result;
}

function assemble(old, pts, edges, claimsOf) {
  let seq = old.seq;
  const regions = new Map(), finalLabel = new Map();
  const traced = trace(pts, edges), { cycles, cycleOf, out, tail } = traced;
  const areas = connectedAreas(pts, edges, traced);
  for (const [label, parts] of areas) {
    const groups = new Map();
    for (const p of parts) groups.set(p.group, (groups.get(p.group) ?? 0) + cycles[p.outer].area);
    [...groups].sort((a, b) => b[1] - a[1]).forEach(([g], i) => {
      const before = old.regions.get(label);
      const id = i === 0 && before ? label : `r${seq++}`;
      regions.set(id, i === 0 && before ? before : { id, claims: { ...claimsOf(label) } });
      for (const p of parts) if (p.group === g) for (const c of [p.outer, ...p.holes]) finalLabel.set(c, id);
    });
  }
  const sideOf = (h) => finalLabel.get(cycleOf[h]) ?? null;

  const oldNodes = new Map();
  for (const [id, p] of old.nodes) oldNodes.set(pointKey(...p), id);
  const nodes = new Map(), nodeIds = new Map();
  const node = (v) => {
    if (!nodeIds.has(v)) {
      const id = oldNodes.get(pointKey(...pts[v])) ?? `n${seq++}`;
      nodeIds.set(v, id);
      nodes.set(id, old.nodes.get(id) ?? pts[v]);
    }
    return nodeIds.get(v);
  };

  const borders = new Map(), used = new Uint8Array(edges.length);
  const isNode = (v) => out.get(v).length !== 2;
  const walk = (first) => {
    const halves = [first], start = tail(first);
    used[first >> 1] = 1;
    let v = tail(first ^ 1);
    while (v !== start && !isNode(v)) {
      const h = out.get(v).find((k) => !used[k >> 1]);
      used[h >> 1] = 1; halves.push(h); v = tail(h ^ 1);
    }
    const e = edges[first >> 1];
    let chain = [start, ...halves.map((h) => tail(h ^ 1))], left = sideOf(first), right = sideOf(first ^ 1);
    if (e.src !== undefined && !!(first & 1) !== e.srcFlip) { chain.reverse(); [left, right] = [right, left]; }
    const before = old.borders.get(e.src), from = node(chain[0]), to = node(chain[chain.length - 1]);
    const points = chain.slice(1, -1).map((i) => pts[i]);
    if (before && before.from === from && before.to === to && before.left === left && before.right === right &&
        before.points.length === points.length && before.points.every((p, i) => samePoint(p, points[i]))) {
      borders.set(before.id, before);
      return;
    }
    const id = before && !borders.has(before.id) ? before.id : `b${seq++}`;
    borders.set(id, { id, from, to, points, left, right });
  };
  for (const [v, list] of out) if (isNode(v)) for (const h of list) if (!used[h >> 1]) walk(h);
  for (const [v, list] of out) if (oldNodes.has(pointKey(...pts[v]))) for (const h of list) if (!used[h >> 1]) walk(h);
  for (let i = 0; i < edges.length; i++) if (!used[i]) walk(2 * i);
  return { seq, nodes, borders, regions };
}

// ---------------------------------------------------------------- outlines for drawing

const outlineCache = new WeakMap();

/** Region id to a list of { outer, holes }. Each ring lists { border, reversed }, area on the left. */
export function outlines(map) {
  let result = outlineCache.get(map);
  if (result) return result;
  // Work on whole borders: one edge for each border, with its end directions.
  result = new Map();
  const { pts, edges } = toEdges(mapSegments(map));
  const traced = trace(pts, edges), { cycles, tail } = traced;
  for (const [label, parts] of connectedAreas(pts, edges, traced)) {
    const ring = (c) => {
      const steps = [];
      for (const h of cycles[c].halves) {
        const e = edges[h >> 1], reversed = !!(h & 1) !== e.srcFlip, b = map.borders.get(e.src);
        const startsHere = samePoint(pts[tail(h)], map.nodes.get(reversed ? b.to : b.from));
        const last = steps[steps.length - 1];
        if (!last || last.border !== e.src || last.reversed !== reversed || startsHere) steps.push({ border: e.src, reversed });
      }
      // The walk can start in the middle of a border.
      const a = steps[0], z = steps[steps.length - 1];
      if (steps.length > 1 && a.border === z.border && a.reversed === z.reversed) steps.pop();
      return steps;
    };
    result.set(label, parts.map((p) => ({ outer: ring(p.outer), holes: p.holes.map(ring) })));
  }
  outlineCache.set(map, result);
  return result;
}

/** The points of one ring, without repeating the first point. */
export function ringPoints(map, ring) {
  const points = [];
  for (const { border, reversed } of ring) {
    const p = borderPoints(map, map.borders.get(border));
    if (reversed) p.reverse();
    p.pop();
    for (const q of p) points.push(q);
  }
  return points;
}

const inRing = (ring, [px, py]) => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[i], [bx, by] = ring[j];
    if ((ax <= px) !== (bx <= px) && ay + ((px - ax) / (bx - ax)) * (by - ay) > py) inside = !inside;
  }
  return inside;
};

/** The region at a grid point, or null. */
export function regionAt(map, p) {
  for (const [id, parts] of outlines(map)) {
    for (const part of parts) {
      if (inRing(ringPoints(map, part.outer), p) && !part.holes.some((h) => inRing(ringPoints(map, h), p))) return id;
    }
  }
  return null;
}

// ---------------------------------------------------------------- shapes from the user

/**
 * Turn a drawn ring of [lon, lat] into grid rings inside the world frame.
 * Handles rings that cross the 180 degree line and rings that go around a pole.
 */
export function prepareRing(lonlat) {
  let ring = [], shift = 0;
  lonlat.forEach(([lon, lat], i) => {
    if (i) {
      const d = lon - lonlat[i - 1][0];
      if (d > 180) shift -= 360; else if (d < -180) shift += 360;
    }
    const p = toGrid([lon + shift, Math.max(-90, Math.min(90, lat))]);
    if (!ring.length || !samePoint(ring[ring.length - 1], p)) ring.push(p);
  });
  if (ring.length < 3) throw new MapError('Add at least three points.');
  const back = lonlat[0][0] - lonlat[lonlat.length - 1][0];
  const turn = shift + (back > 180 ? -360 : back < -180 ? 360 : 0);
  if (turn) {
    const pole = ring.reduce((sum, p) => sum + p[1], 0) > 0 ? Y : -Y, start = ring[0];
    ring.push([start[0] + turn * GRID, start[1]], [start[0] + turn * GRID, pole], [start[0], pole]);
  }
  const xs = ring.map((p) => p[0]), rings = [];
  const first = Math.floor((Math.min(...xs) + X) / (2 * X)), last = Math.ceil((Math.max(...xs) - X) / (2 * X));
  for (let k = first; k <= Math.max(first, last); k++) {
    const middle = 2 * X * k;
    let part = clipSide(ring, middle + X, 1);
    part = clipSide(part, middle - X, -1);
    if (part.length > 2) rings.push(part.map(([x, y]) => [x - middle, y]));
  }
  return rings;
}

function clipSide(ring, x, sign) {
  const out = [], keep = (p) => (x - p[0]) * sign >= 0;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length];
    if (keep(a)) out.push(a);
    if (keep(a) !== keep(b) && a[0] !== x && b[0] !== x) {
      // Order the ends so that both sides of the 180 degree line get the same crossing.
      const [p, q] = a[0] < b[0] ? [a, b] : [b, a];
      out.push([x, Math.round(p[1] + ((x - p[0]) / (q[0] - p[0])) * (q[1] - p[1]))]);
    }
  });
  return out;
}

const changed = (before, after) =>
  before.borders.size !== after.borders.size || before.regions.size !== after.regions.size ||
  [...after.borders].some(([id, b]) => before.borders.get(id) !== b) ||
  [...after.regions].some(([id, r]) => before.regions.get(id) !== r);

function commit(before, after, message) {
  if (message && !changed(before, after)) throw new MapError(message);
  const problems = check(after);
  if (problems.length) throw new MapError(`The map check failed: ${problems[0]}`);
  return after;
}

/**
 * Add land to an empire. `rings` come from prepareRing.
 * mode: 'take', 'dispute' or 'empty'. `isProtected(empireId)` marks locked and hidden empires.
 */
export function addLand(map, rings, { empire, control = 'core', mode = 'take', isProtected = () => false }) {
  const classify = (region, inside) => {
    if (!inside) return region;
    const claims = region === null ? {} : map.regions.get(region).claims;
    const others = Object.keys(claims).filter((id) => id !== empire);
    if (others.some(isProtected) || (mode === 'empty' && others.length)) return region;
    const next = mode === 'dispute' ? { ...claims, [empire]: control } : { [empire]: control };
    if (claimsKey(next) === claimsKey(claims)) return region;
    return { key: mode === 'dispute' ? `${region}${claimsKey(next)}` : claimsKey(next), claims: next };
  };
  return commit(map, redraw(map, rings, classify), 'This shape adds no new land.');
}

/** Cut an area out of one empire. Other claims on it stay. */
export function cutLand(map, rings, { empire }) {
  const classify = (region, inside) => {
    if (!inside || region === null || !(empire in map.regions.get(region).claims)) return region;
    const { [empire]: _, ...rest } = map.regions.get(region).claims;
    return Object.keys(rest).length ? { key: `${region}${claimsKey(rest)}`, claims: rest } : null;
  };
  return commit(map, redraw(map, rings, classify), 'This shape does not cover land of this empire.');
}

/** Remove every claim of one empire. */
export function removeEmpire(map, empire) {
  const classify = (region) => {
    if (region === null || !(empire in map.regions.get(region).claims)) return region;
    const { [empire]: _, ...rest } = map.regions.get(region).claims;
    return Object.keys(rest).length ? { key: `${region}${claimsKey(rest)}`, claims: rest } : null;
  };
  return commit(map, redraw(map, [], classify));
}

/** Remove the claim of one empire on one region. */
export function removeClaim(map, region, empire) {
  const classify = (id) => {
    if (id !== region) return id;
    const { [empire]: _, ...rest } = map.regions.get(id).claims;
    return Object.keys(rest).length ? { key: 'rest', claims: rest } : null;
  };
  return commit(map, redraw(map, [], classify));
}

/** Regions that touch this one and have the same claims, for example after a split. */
export function matchingNeighbours(map, region) {
  const key = (id) => claimsKey(map.regions.get(id).claims), found = new Set();
  for (const { left, right } of map.borders.values()) {
    if (left === null || right === null || (left !== region && right !== region)) continue;
    const other = left === region ? right : left;
    if (key(other) === key(region)) found.add(other);
  }
  return [...found];
}

/** Remove the lines between a region and its matching neighbours. */
export function joinNeighbours(map, region) {
  const others = new Set(matchingNeighbours(map, region));
  return commit(map, redraw(map, [], (id) => (others.has(id) ? region : id)), 'No neighbour has the same claims.');
}

/** The empires whose land changes when a point moves. */
export function empiresAtPoint(map, ref) {
  const from = ref.node ? map.nodes.get(ref.node) : map.borders.get(ref.border)?.points[ref.index], found = new Set();
  if (!from) return found;
  // A point on the 180 degree line moves together with its copy on the other side.
  const places = Math.abs(from[0]) === X ? [from, [-from[0], from[1]]] : [from];
  for (const b of map.borders.values()) {
    if (!borderPoints(map, b).some((p) => places.some((q) => samePoint(p, q)))) continue;
    for (const r of [b.left, b.right]) if (r !== null) for (const e of Object.keys(map.regions.get(r).claims)) found.add(e);
  }
  return found;
}

export function setControl(map, region, empire, control) {
  const before = map.regions.get(region);
  if (!before || !(empire in before.claims)) throw new MapError('This empire does not claim this region.');
  const regions = new Map(map.regions);
  regions.set(region, { ...before, claims: { ...before.claims, [empire]: control } });
  return { ...map, regions };
}

// ---------------------------------------------------------------- split

/** Divide the regions of one empire along a line of [lon, lat] points. */
export function splitLand(map, lonlat, { empire }) {
  let shift = 0;
  const line = lonlat.map(([lon, lat], i) => {
    if (i) { const d = lon - lonlat[i - 1][0]; if (d > 180) shift -= 360; else if (d < -180) shift += 360; }
    return toGrid([lon + shift, lat]);
  });
  if (line.some((p) => Math.abs(p[0]) > X)) throw new MapError('A split line cannot cross the 180° line.');
  const parts = [];
  for (const [id, areas] of outlines(map)) {
    if (!(empire in map.regions.get(id).claims)) continue;
    for (const area of areas) {
      const rings = [area.outer, ...area.holes].map((r) => ringPoints(map, r)), hits = [];
      for (let i = 1; i < line.length; i++) {
        const s = { ax: line[i - 1][0], ay: line[i - 1][1], bx: line[i][0], by: line[i][1] };
        for (const ring of rings) ring.forEach((a, j) => {
          const b = ring[(j + 1) % ring.length];
          const d1 = side(s.ax, s.ay, s.bx, s.by, ...a), d2 = side(s.ax, s.ay, s.bx, s.by, ...b);
          const e1 = side(...a, ...b, s.ax, s.ay), e2 = side(...a, ...b, s.bx, s.by);
          if ((d1 > 0) === (d2 > 0) || (e1 > 0) === (e2 > 0)) return;
          const f = e1 / (e1 - e2);
          hits.push({ at: i - 1 + f, p: [Math.round(s.ax + f * (s.bx - s.ax)), Math.round(s.ay + f * (s.by - s.ay))] });
        });
      }
      hits.sort((a, b) => a.at - b.at);
      for (let i = 1; i < hits.length; i++) {
        const a = hits[i - 1], b = hits[i], mid = (a.at + b.at) / 2, k = Math.min(Math.floor(mid), line.length - 2);
        const m = [0, 1].map((d) => line[k][d] + (mid - k) * (line[k + 1][d] - line[k][d]));
        if (!inRing(rings[0], m) || rings.slice(1).some((r) => inRing(r, m))) continue;
        parts.push({ middle: m, points: [a.p, ...line.slice(Math.floor(a.at) + 1, Math.floor(b.at) + 1), b.p] });
      }
    }
  }
  if (!parts.length) throw new MapError('Draw the line all the way across a region.');
  let result = map, done = 0;
  for (const part of parts) {
    const id = regionAt(result, part.middle);
    const ring = id && closeAlongEdge(result, id, part);
    if (!ring) continue;
    const claims = result.regions.get(id).claims;
    result = redraw(result, [ring], (r, inside) => (r === id && inside ? { key: 'split', claims } : r), { join: false });
    done++;
  }
  if (!done) throw new MapError('The line must join two points on the same edge of the region.');
  return commit(map, result, 'The line does not divide the region.');
}

/** Close a split line by following the region's own edge. Null when the ends are on different edges. */
function closeAlongEdge(map, id, { middle, points }) {
  for (const area of outlines(map).get(id)) {
    if (!inRing(ringPoints(map, area.outer), middle)) continue;
    for (const r of [area.outer, ...area.holes]) {
      const ring = ringPoints(map, r), n = ring.length;
      const edgeAt = (p) => ring.findIndex((a, i) => {
        const b = ring[(i + 1) % n], s = { ax: a[0], ay: a[1], bx: b[0], by: b[1] };
        return isEnd(s, p) || passesThrough(s, ...p);
      });
      const from = edgeAt(points[0]), to = edgeAt(points[points.length - 1]);
      if (from < 0 || to < 0) continue;
      const back = [];
      if (from !== to) for (let i = (to + 1) % n; ; i = (i + 1) % n) { back.push(ring[i]); if (i === from) break; }
      return [...points, ...back];
    }
  }
  return null;
}

// ---------------------------------------------------------------- moving points

/** Points stay inside the world. Points on the 180 degree line or a pole stay on it. */
const allowedPlace = (from, to) => [
  Math.abs(from[0]) === X ? from[0] : Math.max(-X + 1, Math.min(X - 1, to[0])),
  Math.abs(from[1]) === Y ? from[1] : Math.max(-Y + 1, Math.min(Y - 1, to[1])),
];

/**
 * A fast test for use while a point is dragged: would its lines cross or touch another border?
 * movePoint still runs the full check when the point is released.
 */
export function dragTest(map, ref) {
  const from = ref.node ? map.nodes.get(ref.node) : map.borders.get(ref.border).points[ref.index];
  const index = new SegmentIndex(), moving = [];
  for (const s of mapSegments(map)) if (isEnd(s, from)) moving.push(s); else index.add(s);
  return (to) => {
    const [x, y] = allowedPlace(from, to);
    const lines = moving.map((s) => (s.ax === from[0] && s.ay === from[1] ? { ...s, ax: x, ay: y } : { ...s, bx: x, by: y }));
    return lines.every((s, i) => !(s.ax === s.bx && s.ay === s.by) &&
      [...index.near(s), ...lines.slice(i + 1)].every((t) => !crossing(s, t) && !touches(s, t)));
  };
}

/** A point is { node } or { border, index }. Returns the changed map without the full check. */
export function movePointUnchecked(map, ref, to) {
  const from = ref.node ? map.nodes.get(ref.node) : map.borders.get(ref.border).points[ref.index];
  if (!from) throw new MapError('This point does not exist.');
  const target = allowedPlace(from, to);
  const nodes = new Map(map.nodes), borders = new Map(map.borders);
  const put = (at, value) => {
    for (const [id, p] of map.nodes) if (samePoint(p, at)) nodes.set(id, value);
    for (const [id, b] of map.borders) {
      const i = b.points.findIndex((p) => samePoint(p, at));
      if (i >= 0) borders.set(id, { ...b, points: b.points.with(i, value) });
    }
  };
  if (Math.abs(from[0]) === X) {
    // Both copies of a point on the 180 degree line move together.
    put(from, target); put([-from[0], from[1]], [-from[0], target[1]]);
  } else if (ref.node) nodes.set(ref.node, target);
  else borders.set(ref.border, { ...map.borders.get(ref.border), points: map.borders.get(ref.border).points.with(ref.index, target) });
  return { ...map, nodes, borders };
}

export const movePoint = (map, ref, to) => commit(map, movePointUnchecked(map, ref, to));

/** Add a point to a border, before the point at `index`. */
export function insertPoint(map, border, index, at) {
  const b = map.borders.get(border), points = [...b.points];
  points.splice(index, 0, at);
  return commit(map, { ...map, borders: new Map(map.borders).set(border, { ...b, points }) });
}

export function deletePoint(map, { border, index }) {
  const b = map.borders.get(border);
  return commit(map, { ...map, borders: new Map(map.borders).set(border, { ...b, points: b.points.toSpliced(index, 1) }) });
}

// ---------------------------------------------------------------- checks

/** Every problem in the map, as text. An empty list means that the map is sound. */
export function check(map) {
  const problems = [], places = new Set(), claimed = new Set();
  for (const [id, p] of map.nodes) {
    if (places.has(pointKey(...p))) problems.push(`node ${id} is in the same place as another node`);
    places.add(pointKey(...p));
  }
  for (const b of map.borders.values()) {
    if (!map.nodes.has(b.from) || !map.nodes.has(b.to)) return [`border ${b.id} has no start or end node`];
    if (b.left === b.right) problems.push(`border ${b.id} has the same region on both sides`);
    for (const r of [b.left, b.right]) {
      if (r !== null && !map.regions.has(r)) problems.push(`border ${b.id} names a region that does not exist`);
      claimed.add(r);
    }
  }
  for (const [id, r] of map.regions) {
    if (!claimed.has(id)) problems.push(`region ${id} has no border`);
    if (!Object.keys(r.claims).length) problems.push(`region ${id} has no claim`);
  }
  const segs = mapSegments(map), index = new SegmentIndex();
  for (const s of segs) {
    if (s.ax === s.bx && s.ay === s.by) return [`border ${s.src} repeats a point`];
    for (const t of index.near(s)) {
      if (crossing(s, t) || touches(s, t)) return [`borders ${s.src} and ${t.src} cross`];
    }
    index.add(s);
  }
  if (problems.length) return problems;
  const { pts, edges } = toEdges(segs);
  const { cycles, tail, group } = trace(pts, edges);
  for (const cycle of cycles) {
    const label = (h) => (h & 1 ? edges[h >> 1].R : edges[h >> 1].L), first = label(cycle.halves[0]);
    if (cycle.halves.some((h) => label(h) !== first)) return [`regions overlap near region ${first}`];
    if (cycle.area === 0) return [`region ${first} has no area`];
    if (cycle.area < 0) {
      const v = highest(pts, tail, cycle), g = group(v);
      if (labelAbove(pts, edges, pts[v], (e) => group(e.u) === g) !== first) return [`regions overlap near region ${first}`];
    }
  }
  return problems;
}

/** Does an end of one segment lie on the other, or do they cover the same line? */
function touches(s, t) {
  const on = (a, px, py) => !isEnd(a, [px, py]) && side(a.ax, a.ay, a.bx, a.by, px, py) === 0 &&
    px >= Math.min(a.ax, a.bx) && px <= Math.max(a.ax, a.bx) && py >= Math.min(a.ay, a.by) && py <= Math.max(a.ay, a.by);
  return on(s, t.ax, t.ay) || on(s, t.bx, t.by) || on(t, s.ax, s.ay) || on(t, s.bx, s.by) ||
    (isEnd(s, [t.ax, t.ay]) && isEnd(s, [t.bx, t.by]));
}

// ---------------------------------------------------------------- project file

export const toJSON = (map) => ({
  seq: map.seq,
  nodes: [...map.nodes].map(([id, p]) => ({ id, at: toDegrees(p) })),
  borders: [...map.borders.values()].map((b) => ({ ...b, points: b.points.map(toDegrees) })),
  regions: [...map.regions.values()].map((r) => ({ id: r.id, claims: { ...r.claims } })),
});

export function fromJSON(data) {
  const map = {
    seq: data.seq,
    nodes: new Map(data.nodes.map((n) => [n.id, toGrid(n.at)])),
    borders: new Map(data.borders.map((b) => [b.id, { ...b, points: b.points.map(toGrid) }])),
    regions: new Map(data.regions.map((r) => [r.id, { id: r.id, claims: { ...r.claims } }])),
  };
  const problems = check(map);
  if (problems.length) throw new MapError(`This map is damaged: ${problems[0]}`);
  return map;
}
