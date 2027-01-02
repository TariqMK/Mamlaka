// The small map on the card of each date. All cards show the same part of the world, so that the steps are easy to compare.
import { regionPath, WORLD } from './render.js';
import { thinned } from './globe.js';
import { edgeColour } from './themes.js';

const RATIO = 16 / 9, LEAST = 120; // The smallest part of the world in a picture, in world units.

/** The area that holds all the land, with some room around it. `boxes` are [left, top, right, bottom] in world units. */
export function areaOf(boxes, height) {
  if (!boxes.length) return { x: 0, y: (height - WORLD / RATIO) / 2, width: WORLD, height: WORLD / RATIO };
  const edge = (i, best) => best(...boxes.map((b) => b[i])), [l, t, r, b] = [edge(0, Math.min), edge(1, Math.min), edge(2, Math.max), edge(3, Math.max)];
  const width = Math.min(WORLD, Math.max(LEAST, (r - l) * 1.2, (b - t) * 1.2 * RATIO));
  // The land of the world fits in the width, so only the sides can need a move.
  return { x: Math.max(0, Math.min(WORLD - width, (l + r - width) / 2)), y: (t + b - width / RATIO) / 2, width, height: width / RATIO };
}
/** The corners of an SVG path that has only M, L and Z. */
function boxOf(d) {
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [, x, y] of d.matchAll(/(-?[\d.]+),(-?[\d.]+)/g)) { box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y); }
  return box;
}

/** `view` is a flat map of the world. Returns { ready(map), prepare(map), draw(canvas, map, all, style) }. */
export function startPictures(view, base) {
  view.projection.precision(0.5); // The pictures are small.
  const kept = new WeakMap(), light = thinned(base, 0.2);
  const land = new Path2D(view.path({ type: 'MultiPolygon', coordinates: light.land })), sea = new Path2D(view.path({ type: 'Sphere' }));
  sea.addPath(land);
  let ground = null;

  /** Work out the shapes of one date. Slow for a large map, so each date does this only once. */
  function prepare(map) {
    const regions = [...map.regions].map(([id, { claims }]) => { const d = regionPath(view, map, id); return { claims, path: new Path2D(d), box: boxOf(d) }; });
    kept.set(map, { regions, boxes: regions.map((r) => r.box).filter((b) => b[2] >= b[0]) });
  }
  function put(canvas, area, work) {
    const context = canvas.getContext('2d'), scale = canvas.width / area.width;
    context.setTransform(scale, 0, 0, scale, -area.x * scale, -area.y * scale);
    work(context);
    context.setTransform(1, 0, 0, 1, 0, 0);
  }
  /** The land below the empires, and the sea above them, which cuts them at the coast. They are the same on every card. */
  function groundFor(size, area, theme) {
    const key = JSON.stringify([size, area, theme.land, theme.sea, theme.coast, theme.background]);
    if (ground?.key === key) return ground;
    const layer = (work) => { const c = document.createElement('canvas'); [c.width, c.height] = size; put(c, area, work); return c; };
    ground = {
      key,
      below: layer((c) => { c.fillStyle = theme.land; c.fill(land); }),
      above: layer((c) => { c.fillStyle = theme.sea; c.fill(sea, 'evenodd'); c.strokeStyle = theme.coast; c.lineWidth = (0.5 * area.width) / size[0]; c.stroke(land); }),
    };
    return ground;
  }
  /** Draw one date. `all` are the maps of every date, which set the area. Draws nothing when the canvas already shows it. */
  function draw(canvas, map, all, { empires, theme }) {
    const area = areaOf(all.flatMap((m) => kept.get(m).boxes), view.height), shown = empires.filter((e) => e.visible);
    const key = JSON.stringify([canvas.width, canvas.height, area, theme, shown.map((e) => [e.id, e.fill, e.opacity, e.trim, edgeColour(e, theme)])]);
    if (canvas.shows?.key === key && canvas.shows.map === map) return;
    canvas.shows = { key, map };
    const { below, above } = groundFor([canvas.width, canvas.height], area, theme), context = canvas.getContext('2d');
    const empiresOf = (trim) => put(canvas, area, (c) => {
      // The last empire in the list is below the others, as on the map.
      for (const e of shown.toReversed()) for (const { claims, path } of kept.get(map).regions) {
        const by = shown.filter((s) => s.id in claims);
        if (by[0] !== e || by.some((s) => s.trim) !== trim) continue;
        // Land that two or more empires claim has the colour of each of them.
        by.forEach((s, i) => { c.globalAlpha = (s.opacity * (claims[s.id] === 'core' ? 1 : 0.6)) / (i + 1); c.fillStyle = s.fill; c.fill(path, 'evenodd'); });
        c.globalAlpha = 0.8; c.strokeStyle = edgeColour(e, theme); c.lineWidth = area.width / canvas.width; c.stroke(path);
      }
      c.globalAlpha = 1;
    });
    context.fillStyle = theme.background; context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(below, 0, 0); empiresOf(true); context.drawImage(above, 0, 0); empiresOf(false);
  }
  return { ready: (map) => kept.has(map), prepare, draw };
}
