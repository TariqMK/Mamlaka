// The finished page: the crop frame, title, legend and credit, and the complete SVG and PNG files.
import { detailPaths, grown, isSmall } from './detail.js';
import { inked, drawLabels, placeLabels } from './labels.js';
import { disputes, keyShape, layers, shapes, basePaths, WORLD } from './render.js';
import { measure, textPath, wrap } from './text.js';
import { FIRST_THEME, resolveTheme } from './themes.js';

export const CROPS = { world: 'World', '16:9': '16:9', '4:5': '4:5', '1:1': '1:1', custom: 'Custom' };
export const CORNERS = { 'top-left': 'Top left', top: 'Top', 'top-right': 'Top right', 'bottom-left': 'Bottom left', bottom: 'Bottom', 'bottom-right': 'Bottom right' };
/** The words that the legend adds itself. Urdu and Arabic legends read from right to left. */
export const WORDS = {
  en: { name: 'English', vassal: 'Vassal', uncertain: 'Uncertain', disputed: 'Disputed' },
  ur: { name: 'اردو', rtl: true, vassal: 'باج گزار', uncertain: 'غیر یقینی', disputed: 'متنازع' },
  ar: { name: 'العربية', rtl: true, vassal: 'تابع', uncertain: 'غير مؤكد', disputed: 'متنازع عليه' },
};
const PAGE = 1280, MARGIN = 32, GAP = 16;

export const newPage = () => ({
  theme: FIRST_THEME, colours: {}, show: { borders: true, lakes: true, rivers: true, graticule: false },
  title: '', subtitle: '', credit: 'Base map: Natural Earth', legend: true, words: 'en', script: 'auto',
  places: { title: 'top-left', legend: 'bottom-left', credit: 'bottom-right' },
  crop: { shape: 'world', at: [0, 0], width: WORLD, ratio: 16 / 9 },
});
export const ratioOf = (shape) => { const [w, h] = shape.split(':').map(Number); return w / h; };

/** The part of the world that the page shows, in world units. */
export function cropFrame(view, { shape, at, width, ratio }) {
  if (shape === 'world') return { x: -25, y: -25, width: WORLD + 50, height: view.height + 50 };
  const [x, down] = view.projection(at), height = width / ratio;
  const y = Math.max(0, Math.min(view.height, down)); // Another projection can show less of the far south.
  return { x: x - width / 2, y: y - height / 2, width, height };
}
/** One page pixel in world units. The long side of a page is always 1280 page pixels. */
export const pageUnit = (frame) => Math.max(frame.width, frame.height) / PAGE;

const group = (id, label, body, more = '') => `<g id="${id}" inkscape:label="${label}" inkscape:groupmode="layer"${more}>${body}</g>`;
const n = (v) => String(Math.round(v * 100) / 100);
const write = (words, font, size, x, y, align, colour, halo) => {
  const d = textPath(words, font, { align }), t = `<g transform="translate(${n(x)} ${n(y)}) scale(${n(size) / 1000})">`;
  return `${t}${halo ? inked(d, colour, halo, 120) : `<path d="${d}" fill="${colour}"/>`}</g>`;
};

/** Lines of text as one block. The height of each line comes from its letters, which Urdu needs. */
function textBlock(parts, font, width, halo) {
  const lines = parts.filter((p) => p.words.trim()).flatMap(({ words, size, colour, space = 0 }) => wrap(words, font, width / size)
    .map((l, i) => { const m = measure(l, font); const fit = Math.min(size, width / (m.width || 1)); return { words: l, size: fit, colour, m, space: i ? 0 : space }; }));
  let y = 0;
  const set = lines.map((l, i) => {
    const up = Math.max(0.68, l.m.top) * l.size, top = y + (i ? l.size * 0.34 + l.space : 0);
    y = top + up + Math.max(0, -l.m.bottom) * l.size;
    return { ...l, base: top + up };
  });
  return lines.length ? { width: Math.max(...lines.map((l) => l.m.width * l.size)), height: y,
    draw: (x, top, align) => set.map((l) => write(l.words, font, l.size, x, top + l.base, align, l.colour, halo)).join('') } : null;
}

/** The legend: empires with land on the map, then the control types that the map uses. */
export function legendRows({ map, empires, theme, page }) {
  const words = WORDS[page.words];
  const visible = new Map(empires.filter((e) => e.visible).map((e) => [e.id, e])), used = new Set(), controls = new Set();
  for (const { claims } of map.regions.values()) for (const [id, control] of Object.entries(claims)) if (visible.has(id)) { used.add(id); controls.add(control); }
  const neutral = { id: 'type', fill: theme.text, pattern: 'solid', opacity: 0.6, border: { color: theme.text, width: 1, style: 'solid' } };
  const rows = [...visible.values()].filter((e) => used.has(e.id)).map((e) => ({ name: e.name, more: e.dates, empires: [e], control: 'core' }));
  const types = [];
  if (controls.has('vassal')) types.push({ name: words.vassal, empires: [neutral], control: 'vassal' });
  if (controls.has('uncertain')) types.push({ name: words.uncertain, empires: [neutral], control: 'uncertain' });
  const [pair] = disputes(map, empires);
  if (pair) types.push({ name: words.disputed, empires: pair, control: 'core' });
  return { rows, types };
}
function legendBlock(scene, pageHeight) {
  const { theme } = scene, { rows, types } = legendRows(scene), all = [...rows, ...types.map((t, i) => ({ ...t, first: i === 0 && rows.length > 0 }))];
  if (!all.length) return null;
  const SIZE = 16, SMALL = 12.5, KEY = 30, PAD = 16, most = Math.max(3, Math.floor((pageHeight * 0.66) / 26));
  const columns = [], items = [], { rtl } = WORDS[scene.page.words];
  for (let i = 0; i < all.length; i += most) columns.push(all.slice(i, i + most));
  // Place everything from the start side. The width is known only at the end, and then the
  // whole legend can be turned around for Urdu and Arabic.
  const text = (words, size, x, y) => items.push((side) => write(words, theme.font, size, side(x), y, rtl ? 'right' : 'left', theme.text));
  let x = PAD, height = 0;
  columns.forEach((column, c) => {
    let y = PAD, wide = 0;
    column.forEach((row, i) => {
      const lines = wrap(row.name, theme.font, 240 / SIZE), m = lines.map((l) => measure(l, theme.font)), left = x, tx = x + KEY + 10;
      const more = row.more && measure(row.more, theme.font);
      if (row.first && i) { const top = y + 3; items.push((side) => `<path d="M${n(side(left, KEY))} ${top}h${KEY}" stroke="${theme.text}" stroke-opacity="0.35" fill="none"/>`); y += 10; }
      const top = y + 2;
      items.push((side) => { const key = keyShape(`legend-${c}-${i}`, row.empires, row.control, { x: n(side(left, KEY)), y: top, width: KEY, height: 18, theme }); return `<defs>${key.defs}</defs>${key.body}`; });
      lines.forEach((l, k) => {
        // Put the middle of the letters, not the baseline, level with the key. Urdu sits lower.
        const level = /\p{Script=Arabic}/u.test(l) ? (m[k].top + m[k].bottom) / 2 : 0.33, line = y + 11 + k * 22;
        const size = Math.min(SIZE, 240 / m[k].width, 24 / m[k].height);
        text(l, size, tx, line + level * size);
        let end = m[k].width * size;
        if (more && k === lines.length - 1) {
          const s = Math.min(SMALL, 200 / more.width), from = tx + end + 9;
          items.push((side) => `<g opacity="0.75">${write(row.more, theme.font, s, side(from), line + 0.33 * SIZE, rtl ? 'right' : 'left', theme.text)}</g>`);
          end += 9 + more.width * s;
        }
        wide = Math.max(wide, KEY + 10 + end);
      });
      y += 4 + lines.length * 22;
    });
    height = Math.max(height, y + PAD - 4); x += wide + 24;
  });
  const width = x - 24 + PAD, body = items.map((draw) => draw((at, size = 0) => (rtl ? width - at - size : at))).join('');
  return { width, height, draw: (left, top, align) => `<g transform="translate(${n(left - { left: 0, middle: width / 2, right: width }[align])} ${n(top)})"><rect width="${n(width)}" height="${n(height)}" rx="3" fill="${theme.background}" fill-opacity="0.9" stroke="${theme.coast}" stroke-opacity="0.6"/>${body}</g>` };
}

const DATE_PLACES = ['top-right', 'top-left', 'bottom-right', 'bottom-left'];
/**
 * Title, legend and credit for a frame, as SVG in world units. Blocks in one corner are stacked. `date` is the year or its
 * name, which only a video shows. It goes in a free corner. `boxes` has the place of every block, so that names can avoid them.
 */
export function pageParts(scene, frame, date = '') {
  const { page, theme } = scene, unit = pageUnit(frame), width = frame.width / unit, height = frame.height / unit, room = width - 2 * MARGIN;
  const blocks = [
    ['title', 'Title', textBlock([{ words: page.title, size: 46, colour: theme.accent }, { words: page.subtitle, size: 22, colour: theme.text, space: 6 }], theme.font, room * 0.7, theme.sea)],
    ['legend', 'Legend', page.legend ? legendBlock(scene, height) : null],
    ['credit', 'Credit', textBlock([{ words: page.credit, size: 13, colour: theme.text }], theme.font, room * 0.5, theme.background)],
  ].filter(([, , b]) => b);
  const corners = {}, boxes = [];
  for (const b of blocks) (corners[page.places[b[0]]] ??= []).push(b);
  const body = Object.entries(corners).flatMap(([corner, list]) => {
    const align = corner.endsWith('left') ? 'left' : corner.endsWith('right') ? 'right' : 'middle';
    const x = { left: MARGIN, middle: width / 2, right: width - MARGIN }[align], total = list.reduce((s, [, , b]) => s + b.height + GAP, -GAP);
    let y = corner.startsWith('top') ? MARGIN : height - MARGIN - total;
    return list.map(([id, label, b]) => { const out = put(id, label, b, x, y, align); y += b.height + GAP; return out; });
  }).join('');
  const inWorld = (id, svg) => `<g id="${id}" transform="translate(${frame.x} ${frame.y}) scale(${unit})">${svg}</g>`;
  return { page: inWorld('map-page', body), date: date ? inWorld('map-date-page', drawDate()) : '', boxes };

  function put(id, label, b, x, y, align) {
    const left = x - { left: 0, middle: b.width / 2, right: b.width }[align];
    boxes.push({ x: frame.x + left * unit, y: frame.y + y * unit, width: b.width * unit, height: b.height * unit });
    return group(`map-${id}`, label, b.draw(x, y, align));
  }
  function drawDate() {
    // The corner depends only on the choices for the page, so the date stays in one place for the whole video.
    const place = DATE_PLACES.find((c) => !corners[c] && !(page.legend && page.places.legend === c)), [edge, side] = place.split('-');
    // Keep clear of the other blocks on the same edge. A long name gets more lines.
    const taken = blocks.filter(([id]) => page.places[id].startsWith(edge)).map(([id, , b]) => (page.places[id] === edge ? (room + b.width) / 2 : b.width) + 2 * GAP);
    const b = textBlock([{ words: date, size: 54, colour: theme.accent }], theme.font, Math.max(room * 0.15, room - Math.max(0, ...taken)), theme.sea);
    return put('date', 'Date', b, side === 'left' ? MARGIN : width - MARGIN, edge === 'top' ? MARGIN : height - MARGIN - b.height, side);
  }
}
export const furniture = (scene, frame) => pageParts(scene, frame).page;

export function labelPlaces(view, scene, frame, { boxes } = pageParts(scene, frame)) {
  return placeLabels(view, scene, { drawn: shapes(view, scene.map), land: basePaths(view, scene.base).land, unit: pageUnit(frame), frame, covered: boxes });
}

/** A complete SVG file, `width` pixels wide. Every size follows the page, so all widths look the same. `detail` is the detailed map. `date` shows the date, as in a video. */
export function svgFile(view, { map, empires, base, detail, page, transparent, date }, width) {
  const theme = resolveTheme(page), scene = { map, empires, base, page, theme, show: page.show }, frame = cropFrame(view, page.crop);
  const height = Math.round((width * frame.height) / frame.width), unit = pageUnit(frame), fine = detail && isSmall(frame) && detailPaths(view, detail, grown(frame, 0.05), Math.max(width, 4000) / frame.width);
  const l = layers(view, { ...scene, detail: fine, k: 1 / unit }), parts = pageParts(scene, frame, date);
  // The clip is on its own group. Some viewers, such as macOS Preview, ignore the transform otherwise.
  const at = `transform="scale(${Number((width / frame.width).toPrecision(8))}) translate(${n(-frame.x * 100) / 100} ${n(-frame.y * 100) / 100})"`;
  const background = transparent ? '' : `<rect id="background" width="${width}" height="${height}" fill="${theme.background}"/>`;
  return { width, height, svg: `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><defs>${l.defs}${l.patterns}</defs>${background}<g id="map" ${at}><g id="map-layers" clip-path="url(#world-clip)">${l.below}${l.empires}${l.sea}${l.untrimmed}${l.above}</g></g><g id="map-text" ${at}>${group('labels', 'Labels', drawLabels(labelPlaces(view, scene, frame, parts), theme))}${parts.page}${parts.date}</g></svg>` };
}

/** Draw an SVG file into a PNG. Larger images are refused, because a web view then returns a blank. */
export async function pngFile({ svg, width, height }) {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const image = new Image();
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(new Error('The web view could not draw the map.'));
      image.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('This image is too large. Choose a smaller size.');
    context.drawImage(image, 0, 0, width, height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('This image is too large. Choose a smaller size.');
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}
