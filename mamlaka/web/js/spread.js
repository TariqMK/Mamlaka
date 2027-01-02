// Works out WHEN each place on the map changes hands between two dates, as a time from 0 to 1.
// Land spreads from the land that the empire already has. Nothing is drawn here. player.js shows the result.

const EMPTY = 1e9;

/** The rings of an SVG path that has only M, L and Z. */
function rings(d) {
  return d.split('M').slice(1).map((part) => part.replace('Z', '').split('L').map((p) => p.split(',').map(Number)));
}

/** Paint the inside of some rings into a grid (even-odd rule). */
function paint(grid, { x0, y0, cell, w, h }, list, value) {
  const rows = new Map();
  for (const ring of list) {
    for (let i = 0; i < ring.length; i++) {
      let [ax, ay] = ring[i], [bx, by] = ring[(i + 1) % ring.length];
      if (ay > by) [ax, ay, bx, by] = [bx, by, ax, ay];
      const from = Math.max(0, Math.ceil((ay - y0) / cell - 0.5)), to = Math.min(h - 1, Math.ceil((by - y0) / cell - 0.5) - 1);
      for (let r = from; r <= to; r++) {
        const y = y0 + (r + 0.5) * cell, x = ax + ((y - ay) / (by - ay)) * (bx - ax);
        if (!rows.has(r)) rows.set(r, []);
        rows.get(r).push((x - x0) / cell - 0.5);
      }
    }
  }
  for (const [r, xs] of rows) {
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const a = Math.max(0, Math.ceil(xs[i])), b = Math.min(w - 1, Math.ceil(xs[i + 1]) - 1);
      if (b >= a) grid.fill(value, r * w + a, r * w + b + 1);
    }
  }
}

/** Distance from the start cells through the open cells. The front stays round (fast marching). */
function march(w, h, starts, open, slowness) {
  const dist = new Float32Array(w * h).fill(EMPTY), done = new Uint8Array(w * h);
  const heap = [], keys = [];
  const push = (cell, key) => {
    let i = heap.length;
    heap.push(cell); keys.push(key);
    while (i) { const p = (i - 1) >> 1; if (keys[p] <= key) break; heap[i] = heap[p]; keys[i] = keys[p]; i = p; }
    heap[i] = cell; keys[i] = key;
  };
  const pop = () => {
    const top = heap[0], cell = heap.pop(), key = keys.pop(), n = heap.length;
    if (n) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && keys[c + 1] < keys[c]) c++;
        if (keys[c] >= key) break;
        heap[i] = heap[c]; keys[i] = keys[c]; i = c;
      }
      heap[i] = cell; keys[i] = key;
    }
    return top;
  };
  for (const s of starts) { dist[s] = 0; push(s, 0); }
  while (heap.length) {
    const c = pop();
    if (done[c]) continue;
    done[c] = 1;
    const cx = c % w;
    for (const n of [cx ? c - 1 : -1, cx < w - 1 ? c + 1 : -1, c - w, c + w]) {
      if (n < 0 || n >= w * h || done[n] || !open(n)) continue;
      const x = n % w;
      const a = Math.min(x ? dist[n - 1] : EMPTY, x < w - 1 ? dist[n + 1] : EMPTY);
      const b = Math.min(n >= w ? dist[n - w] : EMPTY, n < w * (h - 1) ? dist[n + w] : EMPTY);
      const f = slowness(n), gap = Math.abs(a - b);
      const d = gap >= f ? Math.min(a, b) + f : (a + b + Math.sqrt(2 * f * f - gap * gap)) / 2;
      if (d < dist[n]) { dist[n] = d; push(n, d); }
    }
  }
  return dist;
}

/** Smooth noise from -1 to 1, fixed to the land, so that the front moves unevenly. */
function noise(x, y) {
  const at = (i, j) => { const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return (s - Math.floor(s)) * 2 - 1; };
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, s = u * u * (3 - 2 * u), t = v * v * (3 - 2 * v);
  return (at(i, j) * (1 - s) + at(i + 1, j) * s) * (1 - t) + (at(i, j + 1) * (1 - s) + at(i + 1, j + 1) * s) * t;
}

/** Cells that touch each other, as lists. */
function groups(w, h, member) {
  const seen = new Uint8Array(w * h), found = [];
  for (let s = 0; s < w * h; s++) {
    if (seen[s] || !member(s)) continue;
    const list = [s];
    seen[s] = 1;
    for (let i = 0; i < list.length; i++) {
      const c = list[i], x = c % w;
      for (const n of [x ? c - 1 : -1, x < w - 1 ? c + 1 : -1, c - w, c + w]) if (n >= 0 && n < w * h && !seen[n] && member(n)) { seen[n] = 1; list.push(n); }
    }
    found.push(list);
  }
  return found;
}

const thin = (list, most) => { const step = Math.max(1, Math.floor(list.length / most)); return list.filter((_, i) => i % step === 0); };

/**
 * `before` and `after` are lists of regions: { path, claims }. Claims has only visible empires: { e1: 'core' }.
 * `width` and `height` are the size of the world. Returns null when no land changes, or a grid:
 * { x0, y0, cell, w, h } is its place, and each cell has
 * - time: when the land changes, or -1 where nothing is known
 * - pace: how much later the next cell changes, so that a border line keeps its width
 * - changed: 1 when the land changes. Times also go a few cells further, because border lines are wider than the land
 * - owner: the place in `empires` of the empire whose border moves here.
 */
export function arrivals({ before, after, width, height, uneven = true, cells = 500000 }) {
  const keyOf = (claims) => JSON.stringify(Object.entries(claims).sort());
  const states = [{}], ids = new Map([[keyOf({}), 0]]);
  const sides = [before, after].map((regions) => regions.map(({ path, claims }) => {
    const key = keyOf(claims);
    if (!ids.has(key)) { ids.set(key, states.length); states.push(claims); }
    return { rings: rings(path), state: ids.get(key), claims };
  }));
  const draw = (frame) => sides.map((side) => {
    const grid = new Uint16Array(frame.w * frame.h);
    for (const r of side) paint(grid, frame, r.rings, r.state);
    return grid;
  });

  // First a rough look at the whole world, to find the area that changes. Then a fine grid for that area only.
  const rough = { x0: 0, y0: 0, cell: 0.5, w: Math.ceil(width * 2), h: Math.ceil(height * 2) }, [p, q] = draw(rough);
  let left = Infinity, top = Infinity, right = -1, bottom = -1;
  for (let i = 0; i < p.length; i++) {
    if (p[i] === q[i]) continue;
    const x = i % rough.w, y = Math.floor(i / rough.w);
    left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
  }
  if (right < 0) return null;
  const box = { x: left / 2 - 1, y: top / 2 - 1, w: (right - left) / 2 + 2.5, h: (bottom - top) / 2 + 2.5 };
  const cell = Math.max(0.02, Math.sqrt((box.w * box.h) / cells));
  const frame = { x0: box.x, y0: box.y, cell, w: Math.ceil(box.w / cell), h: Math.ceil(box.h / cell) }, { w, h } = frame, size = w * h;
  const [a, b] = draw(frame);

  const slowness = uneven
    ? (n) => { const x = frame.x0 + (n % w) * cell, y = frame.y0 + Math.floor(n / w) * cell; return Math.exp(0.55 * noise(x / 9, y / 9) + 0.35 * noise(x / 3.1 + 50, y / 3.1)); }
    : () => 1;
  const time = new Float32Array(size).fill(EMPTY), pace = new Float32Array(size), owner = new Uint16Array(size);
  const empires = [...new Set(states.flatMap((s) => Object.keys(s)))];
  // For each pair of states: does this empire gain the land, or is it lost to nobody?
  const gains = (e, i) => states[b[i]][e] !== undefined && states[a[i]][e] !== states[b[i]][e];
  const nobodyGains = (i) => Object.keys(states[b[i]]).every((e) => states[a[i]][e] === states[b[i]][e]);
  const farthest = (list, dist) => list.reduce((m, c) => Math.max(m, dist[c]), 1);

  const jobs = [];
  for (const e of empires) {
    for (const grow of [true, false]) {
      const member = new Uint8Array(size);
      let any = false;
      for (let i = 0; i < size; i++) {
        if (a[i] === b[i]) continue;
        if (grow ? gains(e, i) : states[a[i]][e] !== undefined && states[b[i]][e] === undefined && nobodyGains(i)) member[i] = any = 1;
      }
      if (!any) continue;
      // Growing land starts at the old land. Land that is given up shrinks back to the land that stays.
      const home = grow ? a : b, starts = [];
      for (let i = 0; i < size; i++) {
        if (member[i] || states[home[i]][e] === undefined) continue;
        const x = i % w;
        if ((x && member[i - 1]) || (x < w - 1 && member[i + 1]) || member[i - w] || member[i + w]) starts.push(i);
      }
      const dist = march(w, h, starts, (n) => member[n], slowness), near = [];
      for (let i = 0; i < size; i++) if (member[i] && dist[i] < EMPTY) near.push(i);
      if (near.length) jobs.push({ e, grow, list: near, dist, far: farthest(near, dist), wait: 0 });

      // Land across the sea, or a new empire: start at the point nearest to the old land, or in the middle.
      const old = thin(sides[grow ? 0 : 1].filter((r) => e in r.claims).flatMap((r) => r.rings.flat()), 600);
      const apart = groups(w, h, (i) => member[i] && dist[i] === EMPTY), first = [];
      for (const list of apart) {
        const some = thin(list, 3000), at = (c) => [frame.x0 + ((c % w) + 0.5) * cell, frame.y0 + (Math.floor(c / w) + 0.5) * cell];
        const middle = at(list[0]).map((_, k) => some.reduce((sum, c) => sum + at(c)[k], 0) / some.length), goals = old.length ? old : [middle];
        let best = list[0], gap = Infinity;
        for (const c of some) { const [x, y] = at(c); for (const g of goals) { const d = (x - g[0]) ** 2 + (y - g[1]) ** 2; if (d < gap) { gap = d; best = c; } } }
        first.push(best);
      }
      if (!apart.length) continue;
      // The groups do not touch, so one pass is enough for all of them.
      const reach = march(w, h, first, (n) => member[n] && dist[n] === EMPTY, slowness);
      for (const list of apart) jobs.push({ e, grow, list, dist: reach, far: farthest(list, reach), wait: grow && old.length ? 0.2 : 0 });
    }
  }
  const most = jobs.reduce((m, j) => Math.max(m, j.far), 1);
  for (const { e, grow, list, dist, far, wait } of jobs) {
    // Small changes finish earlier, but not in a blink.
    const end = wait + (1 - wait) * Math.max(0.45, (far / most) ** 0.5), span = (grow ? end - wait : end) / far, by = empires.indexOf(e);
    for (const i of list) {
      const t = grow ? wait + span * dist[i] : end - span * dist[i];
      if (t < time[i]) { time[i] = t; pace[i] = span * slowness(i); owner[i] = by; }
    }
  }

  // Carry the times a few cells past the edge. Border lines are drawn half outside the land that changes.
  const changed = new Uint8Array(size);
  let edge = [];
  for (let i = 0; i < size; i++) if (time[i] === EMPTY) time[i] = -1; else { changed[i] = 1; edge.push(i); }
  for (let step = 0; step < 6; step++) {
    const next = [];
    for (const c of edge) {
      const x = c % w;
      for (const n of [x ? c - 1 : -1, x < w - 1 ? c + 1 : -1, c - w, c + w]) {
        if (n < 0 || n >= size || time[n] >= 0) continue;
        time[n] = time[c]; pace[n] = pace[c]; owner[n] = owner[c]; next.push(n);
      }
    }
    edge = next;
  }
  return { ...frame, time, pace, changed, owner, empires };
}
