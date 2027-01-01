// Draws the maps on the product page with the app's own map code, and writes them into docs/index.html.
// Usage: node scripts/build_site_map.mjs
// Run it again after a change to the themes, the base map or the lettering. All empires are invented.
import { readFile, writeFile } from 'node:fs/promises';
import * as geo from 'd3-geo';
import { geoStitch } from 'd3-geo-projection';
import { detailPaths, unpack } from '../mamlaka/web/js/detail.js';
import { newEmpire } from '../mamlaka/web/js/empires.js';
import { AUTO_LABEL, drawLabels } from '../mamlaka/web/js/labels.js';
import { furniture, labelPlaces, newPage } from '../mamlaka/web/js/page.js';
import { addLand, emptyMap, prepareRing } from '../mamlaka/web/js/planar.js';
import { layers, makeView } from '../mamlaka/web/js/render.js';
import { loadFonts, measure, textPath } from '../mamlaka/web/js/text.js';
import { liveTheme, THEMES } from '../mamlaka/web/js/themes.js';

const d3 = { ...geo, geoStitch };
/** The themes that use each set of letters on the page. */
const LETTERS = { 'modern-dark': 'modern-dark', parchment: 'parchment print', atlas: 'atlas', print: 'print' };
const PAGE = new URL('../docs/index.html', import.meta.url);
const read = (path) => readFile(new URL(`../mamlaka/web/${path}`, import.meta.url));
const json = async (path) => JSON.parse(await read(path));
await loadFonts(async (name) => { const b = await read(`fonts/${name}`); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); });
const base = await json('data/base-50m.json');
const detailed = unpack(await json('data/base-10m.json'));
const countries = new Map((await json('data/countries.json')).map((c) => [c.name, c.rings]));
const world = makeView(d3);
const live = (theme) => liveTheme(THEMES[theme]);

// ---------------------------------------------------------------- the invented empires

const empires = [['Amber Crown', '1480 to 1610'], ['Sultanate of the Straits', '1453 to 1720'], ['Steppe League', '1502 to 1650']]
  .reduce((list, [name, dates], i) => [...list, { ...newEmpire(i + 1, list), name, dates }], []);
const add = (map, number, names, mode = 'take', control = 'core') => names.reduce((m, name) => {
  if (!countries.has(name)) throw new Error(`There is no country ${name}.`);
  return addLand(m, countries.get(name), { empire: `e${number}`, mode, control });
}, map);

let before = add(emptyMap(), 1, ['Spain', 'Portugal', 'Italy', 'Switzerland', 'Austria', 'Germany', 'Slovenia', 'Croatia']);
before = add(before, 1, ['Algeria', 'Tunisia'], 'take', 'vassal');
before = add(before, 2, ['Turkey', 'Greece', 'Bulgaria', 'Syria', 'Iraq', 'Jordan', 'Israel', 'Lebanon']);
before = add(before, 2, ['Egypt'], 'take', 'vassal');
before = add(before, 3, ['Ukraine', 'Poland', 'Belarus', 'Lithuania', 'Moldova', 'Romania']);
before = add(before, 2, ['Romania'], 'dispute');
/** The shape that the pen draws in the large preview, in longitude and latitude. */
const PEN = [[12.4, 50.3], [14.3, 53.5], [19.6, 53.3], [21.4, 50.7], [18.8, 48.3], [14.0, 48.5]];
const after = addLand(before, prepareRing(PEN), { empire: 'e1', mode: 'take', control: 'core' });

// ---------------------------------------------------------------- drawing

/** Drop points that are too close to see, and islands smaller than a pixel. */
function thin(d, least) {
  return d.split('M').slice(1).map((part) => {
    const closed = part.endsWith('Z'), points = part.replace('Z', '').split('L').map((p) => p.split(',').map(Number));
    const kept = points.filter((p, i, all) => {
      if (i === 0 || i === all.length - 1) { all.last = p; return true; }
      if (Math.hypot(p[0] - all.last[0], p[1] - all.last[1]) < least) return false;
      all.last = p; return true;
    });
    const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
    if (closed && Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) < 1.6) return '';
    return `M${kept.map((p) => p.join(',')).join('L')}${closed ? 'Z' : ''}`;
  }).join('');
}
/** Take out what only the app and drawing programs use. `name` keeps pattern ids apart. */
const tidy = (svg, name) => svg.replace(/ (?:inkscape:\w+|data-\w+|class)="[^"]*"/g, '').replace(/<g id="[^"]*"/g, '<g')
  .replace(/(id="|url\(#)((?:vassal|lines|dots|grid|disputed|legend)-)/g, `$1${name}-$2`).replaceAll('xlink:href', 'href');
/** Letters are drawn 1000 units high. Make the units `size` times larger, which is still exact enough, and draw the soft edge and the letter as one shape. */
const letters = (svg, size) => svg.replace(/<path d="([^"]*)" fill="none" (stroke="[^"]*" stroke-opacity="[^"]*") stroke-width="(\d+)" stroke-linejoin="round"\/><path d="\1" fill="([^"]*)"\/>/g,
  (all, d, stroke, width, fill) => `<path d="${d}" fill="${fill}" ${stroke} stroke-width="${width}" stroke-linejoin="round" paint-order="stroke"/>`)
  .replace(/<path d="(M[^"]{60,})"([^>]*)\/>/g, (all, d, more) => `<path transform="scale(${size})" d="${d.replace(/-?\d+(\.\d+)?/g, (v) => String(Math.round(v / size)))}"${more.replace(/stroke-width="(\d+)"/, (w, v) => `stroke-width="${v / size}"`)}/>`);

/** The same shape with steps in place of positions, which needs far fewer characters. */
function short(d) {
  let at = [0, 0], start = [0, 0];
  const number = (v) => String(Math.round(v * 10) / 10).replace(/^(-?)0\./, '$1.');
  return d.replace(/([MLQC])([^MLQCZ]*)|Z/g, (all, type, values) => {
    if (!type) { at = start; return 'z'; }
    const v = values.match(/-?\d*\.?\d+/g).map(Number), out = v.map((n, i) => number(n - at[i % 2]));
    at = v.slice(-2);
    if (type === 'M') start = at;
    return type.toLowerCase() + out.join(' ').replace(/ -/g, '-');
  });
}
/** Keep each shape once, however often the page draws it. */
function share(parts) {
  const all = Object.values(parts).join(''), ids = new Map(), times = new Map();
  for (const [, d] of all.matchAll(/ d="([^"]{200,})"/g)) times.set(d, (times.get(d) ?? 0) + 1);
  const shapes = [];
  for (const [d, n] of times) if (n > 1) { ids.set(d, `s${ids.size + 1}`); shapes.push(`<path id="${ids.get(d)}" d="${short(d)}"/>`); }
  for (const name of Object.keys(parts)) parts[name] = parts[name].replace(/<path([^>]*?) d="([^"]+)"/g, (whole, more, d) => (ids.has(d) ? `<use${more} href="#${ids.get(d)}"` : d.length > 60 ? `<path${more} d="${short(d)}"` : whole));
  parts.shapes = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${shapes.join('')}</defs></svg>`;
}

/** One part of the world, `width` units wide. One unit is about one pixel on the page. `more` is how far it continues to the left. `close` uses the detailed map. */
function stage(name, middle, span, width, height, more = 20, close = false) {
  const [cx, cy] = world.projection(middle), k = width / span, left = cx - span / 2, top = cy - (span * height) / width / 2;
  const view = { ...makeView(d3), paths: new WeakMap(), shapes: new WeakMap() }, [tx, ty] = view.projection.translate();
  view.projection.scale(view.projection.scale() * k).translate([(tx - left) * k, (ty - top) * k]).clipExtent([[-more, -20], [width + 20, height + 20]]);
  view.path = d3.geoPath(view.projection).digits(1);
  const theme = live('modern-dark'), ground = layers(view, { map: emptyMap(), empires: [], base, theme });
  const d = (part, least = 1.4) => thin(part.match(/ d="([^"]*)"/)?.[1] ?? '', least);
  // The app picks the detailed map in world units. Move it to the pixels of this picture.
  const fine = close && detailPaths(world, detailed, { x: left - 20 / k, y: top - 20 / k, width: span + 40 / k, height: (height + 40) / k }, k);
  const moved = (part) => thin(fine[part].replace(/(-?[\d.]+),(-?[\d.]+)/g, (all, x, y) => `${Math.round((x - left) * k * 10) / 10},${Math.round((y - top) * k * 10) / 10}`), 1);
  const land = fine ? moved('land') : d(ground.defs, 1.1);
  const layer = (label) => ground.above.split('<g ').find((g) => g.includes(`id="${label}"`)) ?? '';
  const line = (label, more) => `<path d="${fine ? moved(label.replace('modern-', '')) : d(layer(label))}" ${more}/>`;
  return {
    view, width, height, place: (p) => { const [x, y] = world.projection(p); return [(x - left) * k, (y - top) * k].map((v) => Math.round(v * 10) / 10); },
    below: `<rect x="${-more}" width="${width + more}" height="${height}" fill="${theme.land}"/>`,
    above: line('modern-borders', `fill="none" stroke="${theme.borders}" stroke-opacity="0.7" stroke-width="0.6" stroke-dasharray="3 2"`)
      + line('rivers', `fill="none" stroke="${theme.rivers}" stroke-width="0.7"`)
      + line('lakes', `fill="${theme.lakes}" stroke="${theme.coast}" stroke-width="0.5"`)
      + '',
    // Everything except the land. Its edge is the coast, so one shape is enough for both.
    sea: `<path d="M${-more - 10},-30L${width + 30},-30L${width + 30},${height + 30}L${-more - 10},${height + 30}Z${land}" fill="${theme.sea}" fill-rule="evenodd" stroke="${theme.coast}" stroke-width="0.8" stroke-linejoin="round"/>`,
    lands: (map, list, id) => { const l = layers(view, { map, empires: list, base, theme }); return tidy(`<defs>${l.patterns}</defs>${l.empires.replace(/ d="([^"]*)"/g, (all, shape) => ` d="${thin(shape, 1)}"`)}`, id); },
    labels(map, list, lettering) {
      const scene = { map, empires: list, base, theme: live(lettering), page: newPage(), show: {} };
      const frame = { x: left, y: top, width: span, height: (span * height) / width };
      return `<g transform="scale(${k.toFixed(4)}) translate(${(-left).toFixed(3)} ${(-top).toFixed(3)})">${letters(tidy(drawLabels(labelPlaces(world, scene, frame), scene.theme), name), 2)}</g>`;
    },
  };
}

/** The title or the legend of a finished map, as a picture of its own. */
/** Parchment and Plain print have the same font, so they share the title and the legend. */
function card(theme, page, name) {
  const scene = { map: before, empires, base, theme: live(theme), page: { ...newPage(), credit: '', legend: false, ...page } };
  scene.page.places = { title: 'top-left', legend: 'top-left', credit: 'bottom-right' };
  const svg = letters(tidy(furniture(scene, { x: 0, y: 0, width: 1280, height: 720 }), name), page.legend ? 4 : 2).replace('<g id="map-page"', '<g');
  const size = svg.match(/<rect width="([\d.]+)" height="([\d.]+)"/), [w, h] = page.legend ? [Number(size[1]), Number(size[2])] : [560, 92];
  return `<svg class="${page.legend ? 'legend' : 'map-title'}" data-letters="${LETTERS[theme]}" viewBox="31 31 ${Math.ceil(w) + 2} ${Math.ceil(h) + 2}" width="${Math.ceil(w) + 2}" height="${Math.ceil(h) + 2}" aria-hidden="true">${svg}</svg>`;
}

// ---------------------------------------------------------------- the parts of the page

const parts = {};
const PLACES = { e2: { text: 'The Straits', at: [35.5, 38.9], size: 3.1 }, e3: { at: [28.4, 50.7], size: 3.1 } };
const named = empires.map((e) => ({ ...e, label: { ...AUTO_LABEL, ...PLACES[e.id] } }));
const whole = stage('w', [22, 43], 205, 1280, 860, 190);
const svg = (id, s, label, body, more = '', left = 0) => `<svg id="${id}" viewBox="${left} 0 ${s.width} ${s.height}" preserveAspectRatio="xMidYMid slice" role="img" aria-label="${label}"${more}>${body}</svg>`;

parts.hero = svg('hero-map', whole, 'A dark map of Europe and the Near East with three invented empires. The pen is drawing new land for Amber Crown.',
  `<defs><g id="w-above">${whole.sea}${whole.above}</g></defs>${whole.below}`
  + `<g id="land-before">${whole.lands(before, named, 'b')}</g><g id="land-after">${whole.lands(after, named, 'a')}</g><use href="#w-above"/>`
  + `<g class="labels" id="labels-before">${whole.labels(before, named, 'modern-dark')}</g><g class="labels" id="labels-after">${whole.labels(after, named, 'modern-dark')}</g>`
  + `<g id="sketch">${PEN.map((p, i) => { const [x, y] = whole.place(p), [nx, ny] = whole.place(PEN[(i + 1) % PEN.length]); return `<path d="M${x} ${y}L${nx} ${ny}"/><circle cx="${x}" cy="${y}" r="4.5"/>`; }).join('')}</g>`
  + `<g id="pointer"><path class="back" d="M-11 0H11M0-11V11"/><path d="M-11 0H11M0-11V11"/></g>`);

parts.themes = svg('theme-map', whole, 'One map with three invented empires, in the theme that you choose',
  `${whole.below}<g>${whole.lands(before, named, 't')}</g><use href="#w-above"/>`
  + Object.keys(THEMES).map((t) => `<g class="labels" data-letters="${LETTERS[t]}">${whole.labels(before, named, t)}</g>`).join(''), '', -165)
  + ['modern-dark', 'parchment', 'atlas'].map((t) => card(t, { title: 'Three crowns', subtitle: 'An invented world, around 1550' }, `c-${t}`) + card(t, { legend: true }, `l-${t}`)).join('');

// A small area, where the app changes to the detailed map.
const aegean = stage('d', [28.2, 38.1], 43, 1280, 640, 20, true);
const straits = empires.map((e) => (e.id === 'e2' ? { ...e, label: { ...AUTO_LABEL, text: 'The Straits', at: [30.4, 39.2], size: 1.15 } } : e));
const south = add(emptyMap(), 2, ['Turkey', 'Greece', 'Bulgaria']);
parts.detail = svg('detail-map', aegean, 'A close view of the Aegean Sea with many small islands, bays and rivers', `${aegean.below}<g>${aegean.lands(south, straits, 'd')}</g>${aegean.sea}${aegean.above}<g class="labels">${aegean.labels(south, straits, 'modern-dark')}</g>`);

// Two empires share Iberia. The page moves their border, so only the outside shape is drawn here.
const iberia = stage('i', [-3.6, 40.1], 46, 900, 640);
const peninsula = add(emptyMap(), 1, ['Spain']), joined = add(peninsula, 1, ['Portugal']);
const outside = [...iberia.lands(joined, empires, 'i').matchAll(/<path d="([^"]*)" fill="#/g)].map((m) => m[1]).sort((a, b) => b.length - a.length)[0]; // The mainland, not the islands.
const LINE = [[-4.3, 44.6], [-3.4, 42.9], [-4.9, 41.6], [-3.3, 40.3], [-4.4, 38.9], [-2.9, 37.8], [-3.5, 36.0]].map(iberia.place);
parts.border = svg('border-map', iberia, 'Two invented empires that share one border', `<defs><clipPath id="i-clip"><path d="${outside}"/></clipPath></defs>${iberia.below}`
  + `<g clip-path="url(#i-clip)"><path id="west" fill="${empires[0].fill}" fill-opacity="0.8"/><path id="east" fill="${empires[1].fill}" fill-opacity="0.8"/></g>`
  + `<path class="edge" d="${outside}"/><path class="edge" id="shared"/>${iberia.sea}${iberia.above}<g id="handles"></g>`, ` data-line="${LINE.map((p) => p.join(',')).join(' ')}"`);

// One piece of land, held in four ways.
const nile = stage('n', [29, 28.2], 72, 640, 520);
const around = add(add(emptyMap(), 1, ['Libya']), 2, ['Jordan', 'Israel', 'Lebanon', 'Syria', 'Turkey', 'Iraq', 'Greece']);
const held = { core: add(around, 2, ['Egypt']), vassal: add(around, 2, ['Egypt'], 'take', 'vassal'), uncertain: add(around, 2, ['Egypt'], 'take', 'uncertain') };
held.disputed = add(held.core, 1, ['Egypt'], 'dispute');
parts.kinds = svg('kind-map', nile, 'The same land drawn as core, vassal, uncertain or disputed', nile.below
  + Object.entries(held).map(([kind, map]) => `<g data-kind="${kind}">${nile.lands(map, empires, `k-${kind}`)}</g>`).join('') + nile.sea + nile.above);

// "Three crowns" in Urdu, drawn with the app's own lettering.
const URDU = 'تین سلطنتیں', size = measure(URDU, 'Marcellus');
parts.urdu = `<svg class="urdu" viewBox="0 ${Math.floor(-size.top * 1000)} ${Math.ceil(size.width * 1000)} ${Math.ceil(size.height * 1000)}" role="img" aria-label="Three crowns, in Urdu">${letters(`<path d="${textPath(URDU, 'Marcellus')}" fill="currentColor"/>`, 4)}</svg>`;

share(parts);
let page = await readFile(PAGE, 'utf8');
for (const [name, body] of Object.entries(parts)) {
  const open = `<!-- map:${name} -->`, close = `<!-- /map:${name} -->`, from = page.indexOf(open), to = page.indexOf(close);
  if (from < 0 || to < from) throw new Error(`docs/index.html has no place for the ${name} map.`);
  page = page.slice(0, from + open.length) + body + page.slice(to);
  console.log(`${name}: ${Math.round(body.length / 1024)} KB`);
}
await writeFile(PAGE, page);
console.log(`Wrote docs/index.html, ${Math.round(page.length / 1024)} KB.`);
console.log(`Colours: ${empires.map((e) => e.fill).join(' ')}`);
