// One change, from a date to the next one: the empires as pixels, and where the names go. Play and the video both use this.
import { layers, shapes, WORLD } from './render.js';
import { edgeColour, resolveTheme } from './themes.js';
import { arrivals } from './spread.js';
import { movingNames, startFront } from './front.js';

/** An SVG drawing in world units as a canvas. `area` is { x, y, width, height, scale }: its corner in the world, its size in pixels, and pixels for each world unit. */
export async function flat(body, { x, y, width, height, scale }, defs = '') {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="${width}" height="${height}" viewBox="${x} ${y} ${width / scale} ${height / scale}" preserveAspectRatio="none"><defs>${defs}</defs>${body}</svg>`;
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })), image = new Image(), canvas = document.createElement('canvas');
  try { image.src = url; await image.decode(); } finally { URL.revokeObjectURL(url); }
  canvas.width = width; canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('This size is too large for this computer. Choose a smaller size.');
  context.drawImage(image, 0, 0, width, height);
  return canvas;
}
export const clipped = (body) => `<g clip-path="url(#world-clip)">${body}</g>`;

/**
 * `docs` are the two dates, and `names` their lists of names. `k` is the zoom that sets how wide lines are on the land.
 * `fade` makes the land fade instead of spread. `clip` cuts the land at the edge of the world, as in files.
 * Returns { fronts, moves }: the empires below and above the sea, each { image, advance } or null, and the names.
 */
export async function startChange({ docs, view, base, detail, names, area, k, fade = false, clip = false }) {
  const [{ page, empires }] = docs, theme = resolveTheme(page), { width, height, scale } = area;
  const shown = empires.filter((e) => e.visible), ids = new Set(shown.map((e) => e.id));
  const regions = ({ map }) => { const drawn = shapes(view, map).regions; return [...map.regions].map(([id, r]) => ({ path: drawn.get(id), claims: Object.fromEntries(Object.entries(r.claims).filter(([e]) => ids.has(e))) })); };
  const field = fade ? null : arrivals({ before: regions(docs[0]), after: regions(docs[1]), width: WORLD, height: view.height });
  const edges = (field?.empires ?? []).map((id) => {
    const e = shown.find((s) => s.id === id), rgb = parseInt(edgeColour(e, theme).slice(1), 16);
    return { rgb: [rgb >> 16, (rgb >> 8) & 255, rgb & 255], half: (e.border.width * scale) / k / 2 };
  });
  await new Promise((done) => setTimeout(done, 0)); // Let the window answer.
  const pixels = async (doc, part) => {
    const l = layers(view, { map: doc.map, empires: doc.empires, base, detail, theme, show: page.show, k });
    const canvas = await flat(clip ? clipped(l[part]) : l[part], area, (clip || page.show.sea === false ? l.defs : '') + l.patterns);
    const image = canvas.getContext('2d').getImageData(0, 0, width, height);
    canvas.width = canvas.height = 0; // Gives the memory back.
    return image;
  };
  const fronts = [];
  for (const [i, part] of ['empires', 'untrimmed'].entries()) {
    if (!shown.some((e) => e.trim === !i)) { fronts.push(null); continue; }
    const image = await pixels(docs[0], part), to = await pixels(docs[1], part);
    fronts.push({ ...startFront({ from: image.data, to: to.data, width, height, field, view: { x: area.x, y: area.y, unit: 1 / scale }, edges }), image });
  }
  return { fronts, moves: movingNames(...names) };
}
/** How strong the title and legend of the next date (`next`) or of this one are, while they change over. */
export const turnOver = (t, next) => Math.max(0, Math.min(1, 0.5 + (next ? 1 : -1) * (t - 0.5) * 5));
export const ease = (p) => p * p * (3 - 2 * p);
/** Seconds: for each change, on each date before the next change, and on the last date of a video. */
export const TIMES = { change: 3, rest: 0.7, end: 2 };
