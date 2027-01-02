// Changes one picture of the map into another along the moving borders. Only the pixels near a border are worked out
// for each frame, so this is quick without a graphics card. It works the same on every computer.

const ROWS = 32; // Height of the strips that are drawn again.
const SLOTS = 2048; // Steps of time in which the pixels are sorted.
const between = (v, low, high) => Math.max(low, Math.min(high, v));
const slotAt = (time) => between(Math.floor(time * SLOTS), 0, SLOTS - 1);

/**
 * When each pixel changes. This is the slow part, so it can run in a worker (plan.js).
 * `from` and `to` are the pixels (RGBA) of two pictures of the same size.
 * `field` comes from spread.js. Without it, or where it knows no time, the pictures fade.
 * `view` is { x, y, unit }: the world position of the top left corner, and the size of one pixel.
 * `edges` has the moving border of each empire in `field.empires`: { rgb: [r, g, b], half }, with half its width in pixels.
 */
export function planFront({ from, to, width, height, field, view, edges = [] }) {
  const a = new Uint32Array(from.buffer), b = new Uint32Array(to.buffer);
  let count = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) count++;
  // For each pixel that differs: where it is, whose border moves over it (-1 fades), when the border is here, and when it comes and goes.
  const pixel = new Uint32Array(count), owner = new Int32Array(count).fill(-1), part = new Uint8Array(count);
  const time = new Float32Array(count), step = new Float32Array(count), comes = new Float32Array(count), goes = new Float32Array(count).fill(1);
  for (let i = 0, k = 0; k < count; i++) {
    if (a[i] === b[i]) continue;
    pixel[k] = i;
    if (field) look(k, view.x + ((i % width) + 0.5) * view.unit, view.y + (Math.floor(i / width) + 0.5) * view.unit);
    k++;
  }
  function look(k, x, y) {
    const { w, h } = field, u = (x - field.x0) / field.cell - 0.5, v = (y - field.y0) / field.cell - 0.5, c = Math.floor(u), r = Math.floor(v), s = u - c, t = v - r;
    let sum = 0, all = 0, land = 0, best = 0, near = -1;
    for (let j = 0; j < 4; j++) {
      const cx = c + (j & 1), cy = r + (j >> 1);
      if (cx < 0 || cy < 0 || cx >= w || cy >= h) continue;
      const n = cy * w + cx, share = (j & 1 ? s : 1 - s) * (j >> 1 ? t : 1 - t);
      if (field.time[n] < 0) continue;
      sum += share * field.time[n]; all += share; land += share * field.changed[n];
      if (share > best) { best = share; near = n; }
    }
    if (near < 0) return;
    const reach = edges[field.owner[near]].half + 0.5;
    owner[k] = field.owner[near]; time[k] = sum / all; step[k] = Math.max(1e-7, (field.pace[near] * view.unit) / field.cell);
    part[k] = Math.round(255 * between((land - 0.3) / 0.4, 0, 1)); // No moving line beside the land.
    comes[k] = time[k] - reach * step[k]; goes[k] = time[k] + reach * step[k];
  }

  // The pixels in the order in which the border comes.
  const slotOf = (k) => slotAt(comes[k]), starts = new Uint32Array(SLOTS + 1), order = new Uint32Array(count);
  for (let k = 0; k < count; k++) starts[slotOf(k) + 1]++;
  for (let s = 0; s < SLOTS; s++) starts[s + 1] += starts[s];
  const put = starts.slice();
  for (let k = 0; k < count; k++) order[put[slotOf(k)]++] = k;
  return { count, edges, pixel, owner, part, time, step, comes, goes, order };
}

/** `from` is changed and always holds the picture of now. `plan` comes from planFront, which also explains the other values. */
export function startFront(options) {
  const { from, to, width, height, plan = planFront(options) } = options;
  const { count, edges, pixel, owner, part, time, step, comes, goes, order } = plan, a = new Uint32Array(from.buffer), b = new Uint32Array(to.buffer);
  const active = new Uint32Array(count);
  let busy = 0, next = 0;
  const strips = Math.ceil(height / ROWS), left = new Int32Array(strips), right = new Int32Array(strips);

  const first = new Uint32Array(count); // The pixels of the first picture, because `from` changes.
  for (let k = 0; k < count; k++) first[k] = a[pixel[k]];

  function mix(k, t) {
    const i = pixel[k] * 4, known = owner[k] >= 0, ahead = known ? (t - time[k]) / step[k] : 0; // Pixels behind the border.
    const m = known ? between(ahead + 0.5, 0, 1) : t, edge = known ? edges[owner[k]] : null;
    const line = edge ? (between(edge.half + 0.5 - Math.abs(ahead), 0, 1) * part[k]) / 255 : 0;
    const start = first[k], p = ((start >>> 24) * (1 - m) * (1 - line)) / 255, q = (to[i + 3] * m * (1 - line)) / 255, alpha = p + q + line;
    for (let c = 0; c < 3; c++) from[i + c] = alpha ? (((start >>> (8 * c)) & 255) * p + to[i + c] * q + (edge ? edge.rgb[c] * line : 0)) / alpha : 0;
    from[i + 3] = alpha * 255;
  }
  /** Move the picture to a time from 0 to 1. Time only goes forward. Returns the areas that changed: [x, y, width, height]. */
  function advance(t) {
    if (t >= 1) { a.set(b); busy = 0; next = count; return [[0, 0, width, height]]; }
    left.fill(width); right.fill(-1);
    while (next < count && slotAt(comes[order[next]]) <= t * SLOTS) active[busy++] = order[next++];
    let kept = 0;
    for (let n = 0; n < busy; n++) {
      const k = active[n], i = pixel[k];
      if (t >= goes[k]) a[i] = b[i];
      else { active[kept++] = k; if (t <= comes[k]) continue; mix(k, t); }
      const x = i % width, s = Math.floor(i / width / ROWS);
      if (x < left[s]) left[s] = x;
      if (x > right[s]) right[s] = x;
    }
    busy = kept;
    const areas = [];
    for (let s = 0; s < strips; s++) if (right[s] >= 0) areas.push([left[s], s * ROWS, right[s] - left[s] + 1, Math.min(ROWS, height - s * ROWS)]);
    return areas;
  }
  return { advance, count };
}

/**
 * The names between two dates. `before` and `after` are lists from placeLabels. Returns { at(t) }, with for each name
 * { key, place, opacity }. A name on both dates moves. Other names fade in or out while the land changes.
 */
export function movingNames(before, after) {
  const ease = (t, start, end) => { const p = between((t - start) / (end - start), 0, 1); return p * p * (3 - 2 * p); };
  const old = new Map(before.map((l) => [l.id, l])), now = new Map(after.map((l) => [l.id, l])), names = [];
  const onTheWay = (p, q, t, l) => {
    const mix = (key) => p[key] + (q[key] - p[key]) * t, size = p.size * (q.size / p.size) ** t;
    return { ...l, x: mix('x'), y: mix('y'), rotate: mix('rotate'), size };
  };
  for (const id of new Set([...old.keys(), ...now.keys()])) {
    const p = old.get(id), q = now.get(id);
    if (!q) names.push({ key: `${id}-old`, place: () => p, opacity: (t) => 1 - ease(t, 0.25, 0.65) });
    else if (!p) names.push({ key: `${id}-new`, place: () => q, opacity: (t) => ease(t, 0.35, 0.75) });
    // Letters with another curve or stretch cannot change shape, so one name fades into the other on the way.
    else if (p.name === q.name && p.curve === q.curve && p.spacing === q.spacing) names.push({ key: id, place: (t) => onTheWay(p, q, t, p), opacity: () => 1 });
    else {
      names.push({ key: `${id}-old`, place: (t) => onTheWay(p, q, t, p), opacity: (t) => 1 - ease(t, 0.4, 0.7) });
      names.push({ key: `${id}-new`, place: (t) => onTheWay(p, q, t, q), opacity: (t) => ease(t, 0.3, 0.6) });
    }
  }
  return { at: (t) => names.map(({ key, place, opacity }) => ({ key, place: place(t), opacity: opacity(t) })) };
}
