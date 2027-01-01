// Draws the layers of the map as SVG text. The window, the SVG export and the PNG export all use this file.
// Shapes are drawn once at a fixed world size. Pan and zoom only change one transform.
import { borderPoints, GRID, onFrame, outlines, ringPoints, X, Y } from './planar.js';
import { edgeColour, liveTheme, THEMES } from './themes.js';

export const WORLD = 1000;
const STEP = 1; // Longest straight piece, in degrees, before a line is projected.

export const PROJECTIONS = {
  'equal-earth': { name: 'Equal Earth', make: (d3) => d3.geoEqualEarth() },
  'natural-earth': { name: 'Natural Earth', make: (d3) => d3.geoNaturalEarth1() },
  // Mercator stretches the far north and south without end. Show from the top of Greenland to just north of Antarctica.
  mercator: { name: 'Mercator', make: (d3) => d3.geoMercator(), north: 84, south: -60 },
  globe: { name: 'Globe', make: (d3) => d3.geoOrthographic() },
};

/** Line widths and pattern sizes get very small in world units, so keep five significant digits. */
const fine = (v) => String(Number(v.toPrecision(5)));
const text = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** A projection with its path maker. The map goes from 0 to WORLD across and from 0 to `height` down. */
export function makeView(d3, name = 'equal-earth', centre = [0, 0]) {
  const { make, north, south } = PROJECTIONS[name], projection = make(d3);
  projection.rotate([-centre[0], name === 'globe' ? -centre[1] : 0]).precision(0.05);
  projection.fitWidth(WORLD, { type: 'Sphere' });
  if (north) {
    const [left, down] = projection.translate(), edge = (lat) => projection([centre[0], lat])[1], top = edge(north), bottom = edge(south);
    projection.translate([left, down - top]).clipExtent([[0, 0], [WORLD, bottom - top]]);
  }
  const path = d3.geoPath(projection).digits(3);
  const [[, top], [, bottom]] = path.bounds({ type: 'Sphere' });
  /** The outline of the part of the map inside an area. */
  const outline = ({ x, y, width, height }) => {
    const whole = projection.clipExtent(), [[x0, y0], [x1, y1]] = whole ?? [[-Infinity, -Infinity], [Infinity, Infinity]];
    try {
      projection.precision(0.002).clipExtent([[Math.max(x, x0), Math.max(y, y0)], [Math.min(x + width, x1), Math.min(y + height, y1)]]);
      return d3.geoPath(projection).digits(4)({ type: 'Sphere' }) ?? '';
    } finally { projection.precision(0.05).clipExtent(whole); }
  };
  /** Is this longitude and latitude on the side that faces the user? Only the globe has a far side. */
  const faces = (place) => name !== 'globe' || d3.geoDistance(place, centre) < Math.PI / 2;
  return { d3, projection, path, outline, faces, height: bottom - top, paths: new WeakMap(), shapes: new WeakMap() };
}

// Lines between two points are straight in longitude and latitude. Add points so that they stay so.
function degrees(points, closed) {
  const out = [], n = points.length;
  for (let i = 0; i < n; i++) {
    const a = points[i];
    out.push([a[0] / GRID, a[1] / GRID]);
    if (i === n - 1 && !closed) break;
    const b = points[(i + 1) % n];
    const steps = Math.ceil(Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])) / GRID / STEP);
    for (let k = 1; k < steps; k++) out.push([(a[0] + ((b[0] - a[0]) * k) / steps) / GRID, (a[1] + ((b[1] - a[1]) * k) / steps) / GRID]);
  }
  if (closed) out.push(out[0]);
  return out;
}

export function regionGeometry(d3, map, parts) {
  let frame = false;
  const ring = (r) => {
    const points = ringPoints(map, r);
    frame ||= points.some((p) => Math.abs(p[0]) === X || Math.abs(p[1]) === Y);
    return degrees(points, true).reverse(); // d3 wants the area on the right.
  };
  const shape = { type: 'MultiPolygon', coordinates: parts.map((p) => [ring(p.outer), ...p.holes.map(ring)]) };
  return frame ? d3.geoStitch(shape) : shape;
}

/** Shapes depend only on the map and the view, so a change of style does not draw them again. */
export function shapes(view, map) {
  let kept = view.shapes.get(map);
  if (!kept) {
    view.shapes.set(map, kept = { regions: new Map(), borders: new Map() });
    for (const id of map.regions.keys()) kept.regions.set(id, regionPath(view, map, id));
    for (const b of map.borders.values()) kept.borders.set(b.id, borderPath(view, map, b));
  }
  return kept;
}

/** While a point is dragged, pass the outlines from before the drag. Only coordinates change. */
export const regionPath = (view, map, id, from = outlines(map)) => view.path(regionGeometry(view.d3, map, from.get(id))) ?? '';

export function borderPath(view, map, border) {
  const lines = [];
  let line = [];
  borderPoints(map, border).forEach((p, i, all) => {
    if (i && onFrame(all[i - 1], p)) { if (line.length > 1) lines.push(line); line = []; }
    line.push(p);
  });
  if (line.length > 1) lines.push(line);
  return view.path({ type: 'MultiLineString', coordinates: lines.map((l) => degrees(l, false)) }) ?? '';
}

export const linePath = (view, points) => view.path({ type: 'LineString', coordinates: degrees(points, false) }) ?? '';

/** Base map shapes for one view. Slow, so the result is kept for each view and data file. */
export function basePaths(view, base) {
  let paths = view.paths.get(base);
  if (!paths) {
    const { path, d3 } = view;
    view.paths.set(base, paths = {
      sphere: path({ type: 'Sphere' }),
      graticule: path(d3.geoGraticule10()),
      land: path({ type: 'MultiPolygon', coordinates: base.land }),
      lakes: path({ type: 'MultiPolygon', coordinates: base.lakes }),
      rivers: path({ type: 'MultiLineString', coordinates: base.rivers }),
      borders: path({ type: 'MultiLineString', coordinates: base.borders }),
    });
  }
  return paths;
}

// ---------------------------------------------------------------- empire styles

const darker = (hex) => `#${[1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * 0.62).toString(16).padStart(2, '0')).join('')}`;
const TILE = 8;
const block = (width, height, fill, more = '') => `<rect width="${width}" height="${height}" fill="${fill}"${more}/>`;
/** Each pattern is a tile in screen pixels: how far it turns, and what is on it. */
const TILES = {
  vassal: [45, (fill) => block(TILE, TILE, fill, ' fill-opacity="0.3"') + block(TILE / 2, TILE, fill)],
  lines: [0, (fill) => block(TILE, TILE, fill) + block(TILE, 2, darker(fill))],
  dots: [0, (fill) => `${block(TILE, TILE, fill)}<circle cx="4" cy="4" r="1.7" fill="${darker(fill)}"/>`],
  grid: [45, (fill) => block(TILE, TILE, fill) + block(TILE, 1.5, darker(fill)) + block(1.5, TILE, darker(fill))],
};
/** Patterns keep their size on screen. `data-turn` lets the window update them when the zoom changes. */
export const patternTransform = (k, turn) => `scale(${fine(1 / k)}) rotate(${turn})`;
const pattern = (id, size, turn, body, k) => `<pattern id="${id}" class="map-pattern" data-turn="${turn}" patternUnits="userSpaceOnUse" width="${size}" height="${size}" patternTransform="${patternTransform(k, turn)}">${body}</pattern>`;

/** How one empire fills land of one control type. `name` is the pattern, or null for a plain colour. */
function fillStyle(empire, control) {
  return {
    name: control === 'vassal' ? 'vassal' : empire.pattern === 'solid' ? null : empire.pattern,
    opacity: fine(empire.opacity * (control === 'uncertain' ? 0.45 : 1)),
  };
}
/** The dashes of a border line, from its style and width. Uncertain land is always dashed. */
function dashes({ style, width }, uncertain) {
  if (uncertain || style === 'dashed') return [Math.max(4, width * 3), Math.max(3, width * 2)];
  return style === 'dotted' ? [0, Math.max(3, width * 2.2)] : null;
}
const cap = ({ style }, uncertain) => (uncertain || style === 'dashed' ? 'butt' : 'round');

/** Stripes in the colour of every empire that claims the land. */
const STRIPE = 6;
function stripes(id, claims, k) {
  const size = STRIPE * claims.length;
  return pattern(id, size, 45, claims.map((c, i) => block(STRIPE, size, text(c.fill), ` x="${i * STRIPE}"`)).join(''), k);
}
/** Each group of visible empires that claims the same land, in the order of the list. */
export function disputes(map, empires) {
  const found = new Map();
  for (const { claims } of map.regions.values()) {
    const by = empires.filter((e) => e.visible && e.id in claims);
    if (by.length > 1) found.set(by.map((e) => e.id).join('-'), by);
  }
  return [...found.values()];
}

/** A small key with the same fill and border as on the map, for the lists and the legend. */
export function keyShape(id, empires, control, { x = 0, y = 0, width, height, theme }) {
  const [empire] = empires, { border } = empire, { name, opacity } = fillStyle(empire, control);
  const line = Math.min(border.width, 2), uncertain = control === 'uncertain', dash = dashes({ ...border, width: line }, uncertain);
  const fill = text(empire.fill), tile = name && TILES[name], striped = empires.length > 1;
  const defs = (striped ? stripes(id, empires, 1) : tile ? pattern(id, TILE, tile[0], tile[1](fill), 1) : '').replace(' class="map-pattern"', '');
  return { defs, body: `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="2" fill="${defs ? `url(#${id})` : fill}" fill-opacity="${opacity}" stroke="${text(edgeColour(empire, theme))}" stroke-width="${line}" stroke-linecap="${cap(border, uncertain)}"${dash ? ` stroke-dasharray="${dash.join(' ')}"` : ''}/>` };
}
let keys = 0;
export function swatch(empire, control = 'core', width = 30, height = 20) {
  const { defs, body } = keyShape(`key-${++keys}`, [empire], control, { x: 2, y: 2, width: width - 4, height: height - 4, theme: liveTheme({}) });
  return `<svg class="key" width="${width}" height="${height}" aria-hidden="true">${defs ? `<defs>${defs}</defs>` : ''}${body}</svg>`;
}

/**
 * The layers of the map, each as SVG text.
 * k is the zoom. Live drawings keep line widths with vector-effect; files use plain widths,
 * because vector-effect does not work in every editor.
 * `detail` has the paths of the detailed map, for a small area.
 */
export function layers(view, { map, empires, base, detail, theme = THEMES['modern-dark'], show = {}, k = 1, live = false }) {
  const shown = { rivers: true, lakes: true, borders: true, graticule: false, sea: true, ...show };
  const p = { ...basePaths(view, base), ...detail };
  const line = (width, dash) => (live
    ? `stroke-width="${width}" vector-effect="non-scaling-stroke"${dash ? ` stroke-dasharray="${dash.join(' ')}"` : ''}`
    : `stroke-width="${fine(width / k)}"${dash ? ` stroke-dasharray="${dash.map((d) => fine(d / k)).join(' ')}"` : ''}`);
  const thin = (width, dash) => line(fine(width * theme.lines), dash);
  const byId = new Map(empires.map((e, i) => [e.id, { ...e, order: i }]));
  const claimants = (id) => (id === null ? [] : Object.keys(map.regions.get(id).claims).map((e) => byId.get(e))
    .filter((e) => e?.visible).sort((a, b) => a.order - b.order));

  // Borders go above every fill. Otherwise the next empire covers half of a shared line.
  const patterns = new Map(), trimmed = [], whole = [], lines = { true: [], false: [] };
  const drawn = shapes(view, map);
  const fillOf = (claims, region) => {
    const [e] = claims;
    if (claims.length === 1) {
      const { name, opacity } = fillStyle(e, map.regions.get(region).claims[e.id]), fill = text(e.fill);
      if (!name) return `fill="${fill}" fill-opacity="${opacity}"`;
      const id = `${name}-${e.id}`, [turn, body] = TILES[name];
      if (!patterns.has(id)) patterns.set(id, pattern(id, TILE, turn, body(fill), k));
      return `fill="url(#${id})" fill-opacity="${opacity}"`;
    }
    const id = `disputed-${claims.map((c) => c.id).join('-')}`;
    if (!patterns.has(id)) patterns.set(id, stripes(id, claims, k));
    return `fill="url(#${id})" fill-opacity="${fine(Math.max(...claims.map((c) => c.opacity)))}"`;
  };
  for (const e of empires) {
    const own = { true: [], false: [] }, edge = { true: [], false: [] };
    for (const [id] of map.regions) {
      const claims = claimants(id);
      if (claims[0]?.id !== e.id) continue;
      own[claims.some((c) => c.trim)].push(`<path data-region="${id}" d="${drawn.regions.get(id)}" ${fillOf(claims, id)}/>`);
    }
    for (const b of map.borders.values()) {
      // The higher empire in the list sets the style of a shared border.
      const all = [...claimants(b.left), ...claimants(b.right)];
      const first = all.sort((x, y) => x.order - y.order)[0];
      if (first?.id !== e.id) continue;
      // Dashed only when every side that this empire claims is uncertain.
      const uncertain = [b.left, b.right].map((r) => r !== null && map.regions.get(r).claims[e.id]).filter(Boolean).every((c) => c === 'uncertain');
      edge[all.some((c) => c.trim)].push(`<path data-border="${b.id}" d="${drawn.borders.get(b.id)}" fill="none" stroke="${text(edgeColour(e, theme))}" stroke-linejoin="round" stroke-linecap="${cap(e.border, uncertain)}" ${line(e.border.width, dashes(e.border, uncertain))}/>`);
    }
    const group = (list, name, label = '') => `<g id="empire-${e.id}${name}" inkscape:label="${text(e.name)}${label}" inkscape:groupmode="layer">${list.join('')}</g>`;
    if (own.true.length) trimmed.push(group(own.true, ''));
    if (own.false.length) whole.push(group(own.false, '-untrimmed'));
    if (edge.true.length) lines.true.push(group(edge.true, '-borders', ' borders'));
    if (edge.false.length) lines.false.push(group(edge.false, '-untrimmed-borders', ' borders'));
  }
  trimmed.push(...lines.true); whole.push(...lines.false);

  const layer = (id, label, body) => `<g id="${id}" inkscape:label="${label}" inkscape:groupmode="layer">${body}</g>`;
  const coast = `fill="none" stroke="${theme.coast}" stroke-linejoin="round" ${thin(0.8)}`;
  const land = (attributes) => `<use xlink:href="#land-shape" ${attributes}/>`;
  return {
    defs: `<path id="land-shape" d="${p.land}"/>${shown.sea ? '' : `<clipPath id="land-clip">${land('')}</clipPath>`}<clipPath id="world-clip"><path d="${p.sphere}"/></clipPath>`,
    patterns: [...patterns.values()].join(''),
    below: [
      layer('land', 'Land', land(`fill="${theme.land}"`)),
    ].filter(Boolean).join(''),
    // The sea covers the empires, which trims them to the coast. A land mask does the same
    // but is far too slow in a web view, so it is used only when the sea is hidden.
    empires: layer('empires', 'Empires', shown.sea ? trimmed.join('') : `<g id="empires-on-land" clip-path="url(#land-clip)">${trimmed.join('')}</g>`),
    sea: [
      shown.sea && layer('sea', 'Sea', `<path d="${p.sphere}${p.land}" fill="${theme.sea}" fill-rule="evenodd"/>`),
      shown.graticule && layer('graticule', 'Grid lines', `<path d="${p.graticule}" fill="none" stroke="${theme.graticule}" ${thin(0.6)}/>`),
    ].filter(Boolean).join(''),
    untrimmed: layer('empires-untrimmed', 'Empires without trim', whole.join('')),
    above: [
      shown.borders && layer('modern-borders', 'Modern borders', `<path d="${p.borders}" fill="none" stroke="${theme.borders}" stroke-opacity="0.7" ${thin(0.6, [3, 2])}/>`),
      shown.rivers && layer('rivers', 'Rivers', `<path d="${p.rivers}" fill="none" stroke="${theme.rivers}" ${thin(0.7)}/>`),
      shown.lakes && layer('lakes', 'Lakes', `<path d="${p.lakes}" fill="${theme.lakes}" stroke="${theme.coast}" ${thin(0.5)}/>`),
      // WebKit ignores vector-effect on <use>, so a live coastline needs its own path.
      layer('coastline', 'Coastline', live ? `<path d="${p.land}" ${coast}/>` : land(coast)),
    ].filter(Boolean).join(''),
  };
}
