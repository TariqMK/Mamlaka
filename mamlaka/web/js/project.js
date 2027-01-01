// The project file: what is written, and every check before a file is trusted.
// A file can come from another person, so nothing in it reaches the page unchecked.
import { BORDER_STYLES, CONTROLS, newEmpire, PATTERNS } from './empires.js';
import { AUTO_LABEL } from './labels.js';
import { CORNERS, CROPS, newPage, WORDS } from './page.js';
import { SCRIPTS } from './text.js';
import { emptyMap, fromJSON, MapError, toJSON } from './planar.js';
import { PROJECTIONS, WORLD } from './render.js';
import { COLOURS, THEMES } from './themes.js';

export const SCHEMA = 1;
export const UNTITLED = 'Untitled map';

/** `damaged` is false when the file is fine but this version of the app cannot open it. */
export class ProjectError extends Error {
  constructor(message, damaged = true) { super(message); this.damaged = damaged; }
}

export const blankProject = () => ({
  title: UNTITLED, projection: 'equal-earth', centre: [0, 0], doc: { map: emptyMap(), empires: [newEmpire(1)], count: 1, page: newPage() },
});

export function writeProject({ title, projection, centre, doc }) {
  const { seq, nodes, borders, regions } = toJSON(doc.map), { theme, colours, show, crop, title: heading, subtitle, credit, legend, places, words, script } = doc.page;
  return JSON.stringify({
    schema_version: SCHEMA, title, next_id: seq,
    map: { projection, center: centre, crop: crop.shape, crop_frame: { center: crop.at, width: crop.width, ratio: crop.ratio }, theme, theme_overrides: colours, show },
    elements: { title: heading, subtitle, credit, legend, places, legend_language: words, arabic_style: script },
    empires: doc.empires.map(({ id, name, dates, fill, pattern, opacity, border, trim, visible, locked }) => (
      { id, name, dates, fill, pattern, opacity, border, trim_to_coast: trim, visible, locked })),
    labels: doc.empires.map(({ id, label: { text, at, size, rotate, curve, stretch, visible } }) => ({ empire: id, text, at, size, rotate, curve, stretch, visible })),
    regions, nodes, borders,
  });
}

export function readProject(text) {
  const need = (ok, what) => { if (!ok) throw new ProjectError(`The file is damaged: ${what}.`); };
  let data;
  try { data = JSON.parse(text); } catch { need(false, 'it is not complete'); }
  const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  need(isObject(data) && Number.isInteger(data.schema_version), 'it is not a Mamlaka project');
  if (data.schema_version > SCHEMA) throw new ProjectError('A newer version of Mamlaka made this file. Update Mamlaka to open it.', false);

  const isId = (v) => typeof v === 'string' && /^[a-z]\d{1,9}$/.test(v);
  const isNumber = (v, min, max) => typeof v === 'number' && v >= min && v <= max;
  const isPlace = (v) => Array.isArray(v) && v.length === 2 && isNumber(v[0], -180, 180) && isNumber(v[1], -90, 90);
  const isColour = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
  const list = (name, test) => {
    need(Array.isArray(data[name]) && data[name].every((v) => isObject(v) && isId(v.id) && test(v)), `the ${name} are wrong`);
    need(new Set(data[name].map((v) => v.id)).size === data[name].length, `two ${name} have the same id`);
    return data[name];
  };
  const isBoolean = (v) => typeof v === 'boolean';

  need(typeof data.title === 'string', 'it has no title');
  const { map: view } = data;
  need(isObject(view) && Object.hasOwn(PROJECTIONS, view.projection) && isPlace(view.center), 'the map settings are wrong');
  const page = readPage(data, need, { isObject, isNumber, isPlace, isColour, isBoolean });
  const labels = new Map((data.labels ?? []).map?.((l) => {
    need(isObject(l) && isId(l.empire) && typeof l.text === 'string' && (l.at === null || isPlace(l.at)) && (l.size === null || isNumber(l.size, 0.01, WORLD)) &&
      isNumber(l.rotate, -180, 180) && isNumber(l.curve, -1, 1) && isNumber(l.stretch, 0, 5) && isBoolean(l.visible), 'the labels are wrong');
    return [l.empire, { text: l.text, at: l.at, size: l.size, rotate: l.rotate, curve: l.curve, stretch: l.stretch, visible: l.visible }];
  }) ?? need(false, 'the labels are wrong'));
  const empires = list('empires', (e) => typeof e.name === 'string' && typeof e.dates === 'string' && isColour(e.fill) &&
    Object.hasOwn(PATTERNS, e.pattern) && isNumber(e.opacity, 0, 1) && isObject(e.border) && isColour(e.border.color) &&
    isNumber(e.border.width, 0, 50) && Object.hasOwn(BORDER_STYLES, e.border.style) &&
    [e.trim_to_coast, e.visible, e.locked].every(isBoolean))
    .map((e) => ({ label: labels.get(e.id) ?? AUTO_LABEL, id: e.id, name: e.name, dates: e.dates, fill: e.fill, pattern: e.pattern, opacity: e.opacity,
      border: { color: e.border.color, width: e.border.width, style: e.border.style }, trim: e.trim_to_coast, visible: e.visible, locked: e.locked }));
  const known = new Set(empires.map((e) => e.id));
  const nodes = list('nodes', (n) => isPlace(n.at)), isSide = (v) => v === null || isId(v);
  const borders = list('borders', (b) => isId(b.from) && isId(b.to) && isSide(b.left) && isSide(b.right) && Array.isArray(b.points) && b.points.every(isPlace))
    .map(({ id, from, to, points, left, right }) => ({ id, from, to, points, left, right }));
  const regions = list('regions', (r) => isObject(r.claims) &&
    Object.entries(r.claims).every(([e, control]) => known.has(e) && Object.hasOwn(CONTROLS, control)));

  const numbers = (items) => items.reduce((top, { id }) => Math.max(top, Number(id.slice(1))), 0);
  const last = Math.max(numbers(nodes), numbers(borders), numbers(regions));
  const seq = Number.isSafeInteger(data.next_id) && data.next_id > last ? data.next_id : last + 1;
  try {
    const map = fromJSON({ seq, nodes, borders, regions });
    return { title: data.title.trim() || UNTITLED, projection: view.projection, centre: [...view.center], doc: { map, empires, count: numbers(empires), page } };
  } catch (error) {
    if (error instanceof MapError) throw new ProjectError(error.message);
    throw error;
  }
}

/** The theme, the crop frame and the texts. Files from before these existed get the defaults. */
function readPage({ map, elements = {} }, need, { isObject, isNumber, isPlace, isColour, isBoolean }) {
  const first = newPage(), only = (v, names, test) => isObject(v) && Object.entries(v).every(([k, x]) => Object.hasOwn(names, k) && test(x));
  const { theme = first.theme, theme_overrides: colours = {}, show = {}, crop = 'world', crop_frame: frame = { center: [0, 0], width: WORLD, ratio: 16 / 9 } } = map;
  need(typeof theme === 'string' && Object.hasOwn(THEMES, theme) && only(colours, COLOURS, isColour) && only(show, first.show, isBoolean), 'the theme is wrong');
  need(typeof crop === 'string' && Object.hasOwn(CROPS, crop) && isObject(frame) && isPlace(frame.center) && isNumber(frame.width, 0.1, 3 * WORLD) && isNumber(frame.ratio, 0.05, 20), 'the crop frame is wrong');
  need(isObject(elements), 'the map texts are wrong');
  const { title = '', subtitle = '', credit = first.credit, legend = true, places = {}, legend_language: words = 'en', arabic_style: script = 'auto' } = elements;
  need([title, subtitle, credit].every((t) => typeof t === 'string') && isBoolean(legend) && [[words, WORDS], [script, SCRIPTS]].every(([v, names]) => typeof v === 'string' && Object.hasOwn(names, v)) && only(places, first.places, (p) => typeof p === 'string' && Object.hasOwn(CORNERS, p)), 'the map texts are wrong');
  return { theme, colours: { ...colours }, show: { ...first.show, ...show }, title, subtitle, credit, legend, words, script, places: { ...first.places, ...places },
    crop: { shape: crop, at: [...frame.center], width: frame.width, ratio: frame.ratio } };
}
