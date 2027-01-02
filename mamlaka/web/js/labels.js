// Empire names on the map: where they go by themselves, and how they are drawn.
import { measure, textPath } from './text.js';

/** `null` means automatic. Sizes are in world units, so a name keeps its size on the land. */
export const AUTO_LABEL = Object.freeze({ text: '', at: null, size: null, rotate: 0, curve: 0, stretch: 0, visible: true });
const SMALLEST = 11, LARGEST = 58; // Pixels on a page 1280 pixels long.
const CELLS = 140, FINE = 2, BEND = 0.325;

const text = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const rings = (d) => d.split('M').slice(1).map((r) => r.replace('Z', '').split('L').map((p) => p.split(',').map(Number)));

/** Mark the cells whose centre is inside the rings. */
function fill(grid, cols, rows, shape, x0, y0, cell) {
  const crossings = Array.from({ length: rows }, () => []);
  for (const ring of shape) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      let [ax, ay] = ring[j], [bx, by] = ring[i];
      if (ay === by) continue;
      if (ay > by) [ax, ay, bx, by] = [bx, by, ax, ay];
      const last = Math.min(rows - 1, Math.ceil((by - y0) / cell - 0.5) - 1);
      for (let r = Math.max(0, Math.ceil((ay - y0) / cell - 0.5)); r <= last; r++) {
        crossings[r].push(ax + ((y0 + (r + 0.5) * cell - ay) / (by - ay)) * (bx - ax));
      }
    }
  }
  crossings.forEach((xs, r) => {
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const from = Math.max(0, Math.ceil((xs[i] - x0) / cell - 0.5)), to = Math.min(cols, Math.ceil((xs[i + 1] - x0) / cell - 0.5));
      if (to > from) grid.fill(1, r * cols + from, r * cols + to);
    }
  });
}

const landOf = new WeakMap();
function landGrid(view, d) {
  if (!landOf.has(view)) {
    const cols = 1000 * FINE, rows = Math.ceil(view.height * FINE), grid = new Uint8Array(cols * rows);
    fill(grid, cols, rows, rings(d), 0, 0, 1 / FINE);
    landOf.set(view, (x, y) => grid[Math.floor(y * FINE) * cols + Math.floor(x * FINE)] === 1);
  }
  return landOf.get(view);
}

/** The land of one empire as a grid of cells, with running totals so that any box is fast to test. */
function landMask(shapes, isLand) {
  const all = shapes.flatMap(rings);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const r of all) for (const [x, y] of r) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const cell = Math.max(x1 - x0, y1 - y0, 0.01) / CELLS, cols = Math.ceil((x1 - x0) / cell) + 1, rows = Math.ceil((y1 - y0) / cell) + 1;
  const drawn = new Uint8Array(cols * rows);
  for (const d of shapes) fill(drawn, cols, rows, rings(d), x0, y0, cell);
  const land = isLand ? drawn.map((v, i) => (v && isLand(x0 + ((i % cols) + 0.5) * cell, y0 + (Math.floor(i / cols) + 0.5) * cell) ? 1 : 0)) : drawn;
  const grid = land.some(Boolean) ? land : drawn, sum = new Int32Array((cols + 1) * (rows + 1));
  let n = 0, mx = 0, my = 0;
  for (let r = 0; r < rows; r++) for (let c = 0, row = 0; c < cols; c++) {
    const v = grid[r * cols + c];
    row += v; sum[(r + 1) * (cols + 1) + c + 1] = sum[r * (cols + 1) + c + 1] + row;
    if (v) { n++; mx += c; my += r; }
  }
  return { x0, y0, cell, cols, rows, sum, middle: n ? [mx / n + 0.5, my / n + 0.5] : [cols / 2, rows / 2] };
}

/** The place nearest the middle where a box of this size is almost all land, or null. `avoid` has boxes of cells that it must not touch. */
function place({ cols, sum }, w, h, { c0, r0, c1, r1, middle, avoid = [] }) {
  const bw = Math.max(1, Math.round(w)), bh = Math.max(1, Math.round(h)), need = 0.93 * bw * bh, at = cols + 1;
  let best = null, near = Infinity;
  for (let r = r0; r + bh <= r1; r++) for (let c = c0; c + bw <= c1; c++) {
    if (sum[(r + bh) * at + c + bw] - sum[r * at + c + bw] - sum[(r + bh) * at + c] + sum[r * at + c] < need) continue;
    if (avoid.some((b) => c < b.c1 && c + bw > b.c0 && r < b.r1 && r + bh > b.r0)) continue;
    const d = (c + bw / 2 - middle[0]) ** 2 + (r + bh / 2 - middle[1]) ** 2;
    if (d < near) { near = d; best = [c + bw / 2, r + bh / 2]; }
  }
  return best;
}

/** The cells inside the crop frame. Land that is all outside the frame has no limit. */
function inFrame({ x0, y0, cell, cols, rows, sum, middle }, f) {
  const c0 = Math.max(0, Math.ceil((f.x - x0) / cell)), r0 = Math.max(0, Math.ceil((f.y - y0) / cell)), at = cols + 1;
  const c1 = Math.min(cols, Math.floor((f.x + f.width - x0) / cell)), r1 = Math.min(rows, Math.floor((f.y + f.height - y0) / cell));
  const land = c1 > c0 && r1 > r0 && sum[r1 * at + c1] - sum[r0 * at + c1] - sum[r1 * at + c0] + sum[r0 * at + c0];
  if (!land) return { c0: 0, r0: 0, c1: cols, r1: rows, middle };
  return { c0, r0, c1, r1, middle: [Math.max(c0, Math.min(c1, middle[0])), Math.max(r0, Math.min(r1, middle[1]))] };
}

/**
 * The largest text, up to `largest`, that fits on the land. `box` is its size for a text size of 1. `covered` has the
 * boxes of the title, legend and credit. Only a name that would touch one goes to another place, if there is a good one.
 */
function bestPlace(mask, box, smallest, largest, frame, covered) {
  const limit = inFrame(mask, frame), best = fit(mask, box, smallest, largest, limit);
  const w = box.width * best.size, h = box.height * best.size;
  if (!covered.some((b) => best.x - w / 2 < b.x + b.width && best.x + w / 2 > b.x && best.y - h / 2 < b.y + b.height && best.y + h / 2 > b.y)) return best;
  const cells = (v, from) => (v - from) / mask.cell;
  const avoid = covered.map((b) => ({ c0: cells(b.x, mask.x0), c1: cells(b.x + b.width, mask.x0), r0: cells(b.y, mask.y0), r1: cells(b.y + b.height, mask.y0) }));
  const clear = fit(mask, box, 0, largest, { ...limit, avoid });
  return clear.size >= smallest ? clear : best;
}
function fit(mask, box, smallest, largest, limit) {
  const w = (box.width * 1.12) / mask.cell, h = (box.height * 1.5) / mask.cell;
  let low = 0, high = largest, at = place(mask, w * largest, h * largest, limit);
  if (at) low = largest;
  else {
    for (let i = 0; i < 9; i++) {
      const size = (low + high) / 2, found = place(mask, w * size, h * size, limit);
      if (found) { low = size; at = found; } else high = size;
    }
    // The widest place can be at one end of the land. A little smaller, the name can go to the middle.
    const roomy = at && place(mask, w * low * 0.85, h * low * 0.85, limit);
    if (roomy) { at = roomy; low *= 0.85; }
    at ??= place(mask, 1, 1, limit) ?? limit.middle;
  }
  return { x: mask.x0 + at[0] * mask.cell, y: mask.y0 + at[1] * mask.cell, size: Math.max(smallest, low) };
}

/**
 * Every name that is shown: { id, name, x, y, size, rotate, curve, spacing, width, height }.
 * `drawn` has the region shapes, `land` is the land path, `frame` is the crop, and `unit` is one page pixel in world units.
 * `covered` has the boxes of the title, legend and credit, which are in front of the names.
 */
export function placeLabels(view, { map, empires, theme }, { drawn, land, unit, frame, covered = [] }) {
  const visible = new Set(empires.filter((e) => e.visible).map((e) => e.id)), own = new Map(), shared = new Map();
  for (const [id, { claims }] of map.regions) {
    const by = Object.keys(claims).filter((e) => visible.has(e));
    for (const e of by) { const to = by.length === 1 ? own : shared; to.set(e, [...(to.get(e) ?? []), id]); }
  }
  view.masks ??= new Map();
  const places = empires.flatMap((e) => {
    const label = e.label ?? AUTO_LABEL, regions = own.get(e.id) ?? shared.get(e.id);
    if (!regions || !label.visible || !regions.some((r) => drawn.regions.get(r))) return []; // Mercator does not show the far south.
    const words = label.text || e.name, name = theme.caps ? words.toUpperCase() : words, spacing = theme.spacing + label.stretch;
    const box = measure(name, theme.font, spacing);
    if (!box.width) return [];
    const bend = BEND * label.curve * box.width; // How far the ends of a curved name drop.
    // Most changes leave the land of the other empires alone, so keep the mask until the shapes change.
    const paths = regions.map((r) => drawn.regions.get(r)), last = view.masks.get(e.id);
    const mask = last && last.trim === e.trim && last.paths.length === paths.length && paths.every((p, i) => p === last.paths[i])
      ? last.mask : landMask(paths, e.trim ? landGrid(view, land) : null);
    view.masks.set(e.id, { mask, paths, trim: e.trim });
    const auto = bestPlace(mask, { ...box, height: box.height + Math.abs(bend) }, SMALLEST * unit, LARGEST * unit, frame, covered), size = label.size ?? auto.size;
    const [x, y] = label.at ? view.projection(label.at) : [auto.x, auto.y - (bend * size) / 2];
    if (label.at && (y < 0 || y > view.height || !view.faces(label.at))) return [];
    return [{ id: e.id, free: !label.at, label: e.name, name, x, y, size, rotate: label.rotate, curve: label.curve, spacing, width: box.width * size, height: box.height * size }];
  });
  // Small names can land on each other. Move the smaller automatic one up or down.
  const set = [], meets = (a, b) => Math.abs(a.x - b.x) < (a.width + b.width) / 2 && Math.abs(a.y - b.y) < (a.height + b.height) * 0.55;
  for (const l of [...places].sort((a, b) => a.free - b.free || b.size - a.size)) {
    const y = [0, 1.4, -1.4, 2.8, -2.8].map((step) => l.y + step * l.height).find((v) => !set.some((other) => meets({ ...l, y: v }, other)));
    if (l.free && y !== undefined) l.y = y;
    set.push(l);
  }
  return places;
}

/**
 * A name for the window. `zoomed` is how much larger the map is than when the whole page fits in the window.
 * A large name then stops growing, so that it does not cover the land. `real` keeps its size for the settings. Files never use this.
 */
export function inWindow(l, zoomed, unit) {
  const real = l.real ?? l.size, size = Math.min(real, Math.max(LARGEST * unit, real) / Math.max(1, zoomed));
  // Always start from the same shape, so that rounding never adds up.
  const shape = l.shape ?? [l.width / l.size, l.height / l.size];
  return { ...l, real, shape, size, width: shape[0] * size, height: shape[1] * size };
}

/** Is this point, in world units, on the name? `reach` makes small names easier to pick. */
export function onLabel(l, [x, y], reach = 0) {
  const a = (-l.rotate * Math.PI) / 180, dx = x - l.x, dy = y - l.y, u = dx * Math.cos(a) - dy * Math.sin(a), v = dx * Math.sin(a) + dy * Math.cos(a);
  const bend = l.curve * l.width * BEND * ((2 * u) / l.width) ** 2; // A curved name drops at its ends.
  return Math.abs(u) <= l.width / 2 + reach && Math.abs(v - bend) <= l.height / 2 + reach;
}

export const labelTransform = ({ x, y, rotate, size }) => `translate(${x.toFixed(3)} ${y.toFixed(3)}) rotate(${rotate}) scale(${Number((size / 1000).toPrecision(5))})`;
/** How strong the soft edge of a name is. */
export const EDGE = 0.55;
/** Text with a soft edge in the land colour, so that it can be read on any fill. */
export const inked = (d, colour, halo, width = 150) => `<path d="${d}" fill="none" stroke="${halo}" stroke-opacity="${EDGE}" stroke-width="${width}" stroke-linejoin="round"/><path d="${d}" fill="${colour}"/>`;

export function drawLabels(places, theme) {
  return places.map((l) => `<g id="label-${l.id}" inkscape:label="${text(l.label)}" transform="${labelTransform(l)}">${inked(textPath(l.name, theme.font, { spacing: l.spacing, curve: l.curve, align: 'middle' }), theme.text, theme.land)}</g>`).join('');
}
