// Checks text shapes, label places, themes, the legend, the crop frame and the finished SVG.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as geo from 'd3-geo';
import { geoStitch } from 'd3-geo-projection';
import { addLand, emptyMap, prepareRing } from '../mamlaka/web/js/planar.js';
import { newEmpire } from '../mamlaka/web/js/empires.js';
import { AUTO_LABEL, inWindow, onLabel } from '../mamlaka/web/js/labels.js';
import { cropFrame, labelPlaces, legendRows, newPage, pageUnit, svgFile, WORDS } from '../mamlaka/web/js/page.js';
import { makeView } from '../mamlaka/web/js/render.js';
import { loadFonts, measure, missing, textPath, wrap } from '../mamlaka/web/js/text.js';
import { COLOURS, resolveTheme, THEMES } from '../mamlaka/web/js/themes.js';
import { box } from './helpers.js';

const d3 = { ...geo, geoStitch }, view = makeView(d3);
const land = [[...box(-60, -30, 60, 60)]].map((r) => [...r, r[0]].reverse());
const base = { land: [land], lakes: [], rivers: [], borders: [] };
const draw = (map, e, ring, mode = 'take', control = 'core') => addLand(map, prepareRing(ring), { empire: e, mode, control });
const empire = (n, more) => ({ ...newEmpire(n), ...more });
const scene = (map, empires, page = newPage()) => ({ map, empires, base, page, theme: resolveTheme(page) });
const places = (map, empires, page = newPage()) => labelPlaces(view, scene(map, empires, page), cropFrame(view, page.crop));
const svg = (map, empires, page, width = 1280) => svgFile(view, { map, empires, base, page: { ...newPage(), ...page } }, width).svg;

before(() => loadFonts(async (name) => { const b = await readFile(new URL(`../mamlaka/web/fonts/${name}`, import.meta.url)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }));

test('Urdu letters are joined, and mixed text has the right order', () => {
  const wide = (t) => measure(t, 'EBGaramond').width;
  // A zero-width non-joiner between the letters shows them apart.
  for (const word of ['مملکت', 'الدولة']) assert.ok(wide(word) < 0.8 * wide([...word].join('\u200c')), 'The letters are not joined');
  const first = (t, part) => textPath(t, 'AlegreyaSans').startsWith(textPath(part, 'AlegreyaSans'));
  assert.ok(first('مملکت Mamlaka', 'Mamlaka'), 'In Urdu text, later words go to the left');
  assert.ok(first('Mamlaka مملکت', 'Mamlaka'));
  assert.ok(first('سن 1550', '1550'), 'A number keeps its own order');
});

test('a curve keeps every letter, its size and the joins', () => {
  for (const words of ['OTTOMAN EMPIRE', 'سلطنتِ عثمانیہ', 'الدولة العباسية']) {
    const points = (curve) => textPath(words, 'EBGaramond', { curve, align: 'middle' }).split('M').slice(1).map((c) => c.match(/-?[\d.]+ -?[\d.]+/g).map((p) => p.split(' ').map(Number)));
    const area = (c) => Math.abs(c.reduce((s, [x, y], i) => { const [u, v] = c[(i + 1) % c.length]; return s + x * v - y * u; }, 0) / 2);
    const flat = points(0), bent = points(0.6);
    assert.equal(bent.length, flat.length);
    const sum = (all) => all.reduce((s, c) => s + area(c), 0);
    assert.ok(Math.abs(sum(bent) / sum(flat) - 1) < 0.25, words);
    assert.doesNotMatch(textPath(words, 'EBGaramond', { curve: 1 }), /NaN|Infinity/);
  }
});

test('the user can choose the style of Urdu and Arabic letters', () => {
  const draws = (script, words) => textPath(words, resolveTheme({ ...newPage(), script }).font);
  for (const words of ['مملکت', 'الدولة']) assert.notEqual(draws('NotoNastaliq', words), draws('NotoNaskh', words));
  assert.equal(draws('auto', 'مملکت'), draws('NotoNastaliq', 'مملکت'));
  assert.equal(draws('auto', 'الدولة'), draws('NotoNaskh', 'الدولة'));
  const urdu = (script) => resolveTheme({ ...newPage(), words: 'ur', script }).font;
  assert.equal(textPath('متنازع', urdu('auto')), draws('NotoNastaliq', 'متنازع'), 'An Urdu map has one style');
  assert.equal(textPath('متنازع', urdu('NotoNaskh')), draws('NotoNaskh', 'متنازع'), 'The choice of the user wins');
  assert.equal(draws('NotoNaskh', 'Rome'), draws('auto', 'Rome'), 'Latin letters do not change');
  assert.deepEqual(missing('متنازع، ۱۵۵۰ ١٥٥٠ مُحَمَّد ـ ؟'), []);
});

test('an Urdu or Arabic legend has its own words and reads from the right', () => {
  let map = draw(draw(emptyMap(), 'e1', box(0, 0, 10, 10)), 'e2', box(20, 0, 30, 10), 'take', 'vassal');
  const boxes = (words) => {
    const part = svg(map, [empire(1), empire(2)], { words }).match(/id="map-legend".*?<\/svg>/s)[0];
    return { width: Number(part.match(/<rect width="([\d.]+)"/)[1]), keys: [...part.matchAll(/<rect x="([\d.]+)" y="[\d.]+" width="30"/g)].map((m) => Number(m[1])) };
  };
  const en = boxes('en'), ur = boxes('ur');
  assert.ok(en.keys.length === 3 && en.keys.every((x) => x === 16));
  assert.ok(ur.keys.length === 3 && ur.keys.every((x) => Math.abs(x - (ur.width - 46)) < 0.1));
  for (const words of Object.values(WORDS)) assert.deepEqual(missing(words.vassal + words.uncertain + words.disputed), []);
  assert.equal(legendRows(scene(map, [empire(1), empire(2)], { ...newPage(), words: 'ur' })).types[0].name, WORDS.ur.vassal);
});

test('characters that no font has are reported, and long text is broken into lines', () => {
  assert.deepEqual(missing('Roma é Ελλάς Россия مملکت الدولة 1'), []);
  assert.deepEqual(missing('a 中 b'), ['中']);
  const lines = wrap('The quick brown fox jumps over the lazy dog', 'Marcellus', 8);
  assert.ok(lines.length > 2 && lines.every((l) => measure(l, 'Marcellus').width <= 8));
  assert.equal(textPath('', 'Marcellus'), '');
});

test('a name goes on the land of the largest area, not on the sea or a small island', () => {
  let map = draw(emptyMap(), 'e1', box(-20, 0, 120, 30)); // Most of this is sea: land ends at 60.
  map = draw(map, 'e1', box(-55, -25, -50, -20));
  const [l] = places(map, [empire(1)]), edge = view.projection([60, 15])[0];
  assert.ok(l.x + l.width / 2 < edge && l.x - l.width / 2 > view.projection([-20, 15])[0], 'The name is not on the land');
  const moved = draw(map, 'e1', box(-20, 30, 60, 55));
  assert.ok(places(moved, [empire(1)])[0].y < l.y, 'The name must follow when the land changes');
  const free = places(map, [empire(1, { trim: false })])[0];
  assert.ok(free.width > l.width, 'Without the trim, the name can use the sea');
});

test('the user can move, turn, bend, stretch, resize, rename and hide a name', () => {
  const map = draw(emptyMap(), 'e1', box(-20, 0, 20, 30)), set = (more) => places(map, [empire(1, { label: { ...AUTO_LABEL, ...more } })])[0];
  const [x, y] = view.projection([5, 50]), moved = set({ at: [5, 50], size: 20, rotate: 30 }), plain = set({});
  assert.deepEqual([moved.x, moved.y, moved.size, moved.rotate], [x, y, 20, 30]);
  assert.ok(set({ size: 20, stretch: 0.5 }).width > set({ size: 20 }).width * 1.2);
  assert.equal(set({ text: 'Rum' }).name, 'RUM');
  assert.equal(set({ visible: false }), undefined);
  assert.ok(onLabel(plain, [plain.x, plain.y]) && !onLabel(plain, [plain.x, plain.y + plain.height * 3]));
  assert.ok(onLabel(moved, [x + 0.4 * moved.width * Math.cos(Math.PI / 6), y + 0.4 * moved.width * Math.sin(Math.PI / 6)]), 'A turned name is not found');
});

test('an automatic name stays inside the crop frame', () => {
  const map = draw(emptyMap(), 'e1', box(-50, 0, 50, 30)), page = { ...newPage(), crop: { shape: '1:1', at: [45, 15], width: 120, ratio: 1 } };
  const f = cropFrame(view, page.crop), [l] = places(map, [empire(1)], page);
  assert.ok(l.x - l.width / 2 >= f.x && l.x + l.width / 2 <= f.x + f.width, 'The crop cuts the name');
});

test('small names do not cover each other, and hidden or landless empires have none', () => {
  let map = emptyMap();
  for (let i = 1; i <= 4; i++) map = draw(map, `e${i}`, box(i * 2, 20, i * 2 + 2, 22));
  const empires = [1, 2, 3, 4, 5].map((i) => empire(i, i === 4 ? { visible: false } : {})), all = places(map, empires);
  assert.deepEqual(all.map((l) => l.id), ['e1', 'e2', 'e3']);
  all.forEach((a, i) => all.slice(i + 1).forEach((b) => assert.ok(Math.abs(a.y - b.y) >= a.height || Math.abs(a.x - b.x) >= (a.width + b.width) / 2)));
});

test('the legend has only what the map shows', () => {
  let map = draw(draw(emptyMap(), 'e1', box(0, 0, 10, 10)), 'e2', box(20, 0, 30, 10), 'take', 'vassal');
  const names = (empires) => { const { rows, types } = legendRows(scene(map, empires)); return [rows.map((r) => r.name), types.map((t) => t.name)]; };
  assert.deepEqual(names([empire(1), empire(2), empire(3)]), [['Empire 1', 'Empire 2'], ['Vassal']]);
  assert.deepEqual(names([empire(1), empire(2, { visible: false })]), [['Empire 1'], []]);
  map = draw(map, 'e2', box(5, 0, 12, 10), 'dispute', 'uncertain');
  assert.deepEqual(names([empire(1), empire(2)])[1], ['Vassal', 'Uncertain', 'Disputed']);
  assert.doesNotMatch(svg(map, [empire(1)], { legend: false }), /id="map-legend"/);
});

test('crop frames have the chosen shape, and every width gives the same picture', () => {
  const map = draw(emptyMap(), 'e1', box(-20, 0, 20, 30)), crop = { shape: '4:5', at: [0, 15], width: 200, ratio: 0.8 };
  const f = cropFrame(view, crop), middle = view.projection([0, 15]);
  assert.ok(Math.abs(f.width / f.height - 0.8) < 1e-9 && Math.abs(f.x + f.width / 2 - middle[0]) < 1e-9);
  assert.equal(pageUnit(f), 250 / 1280);
  const small = svg(map, [empire(1)], { crop, title: 'Test' }, 1000), large = svg(map, [empire(1)], { crop, title: 'Test' }, 4000);
  assert.match(large, /width="4000" height="5000"/);
  const same = (s) => s.replace(/(width|height)="\d+"/g, '').replace(/viewBox="[^"]+"/, '').replace(/scale\([\d.]+\) translate/g, 'translate');
  assert.equal(same(small), same(large));
});

test('the file has named groups, shapes in place of text, safe names and real colours', () => {
  const map = draw(emptyMap(), 'e1', box(-20, 0, 20, 30)), bad = '<script>"&';
  const out = svg(map, [empire(1, { name: bad, dates: bad })], { title: bad, subtitle: bad, credit: bad });
  for (const id of ['sea', 'land', 'empires', 'labels', 'label-e1', 'map-title', 'map-legend', 'map-credit']) assert.ok(out.includes(`id="${id}"`), id);
  assert.doesNotMatch(out, /<script|<text|var\(|NaN|undefined|vector-effect/);
  const ids = [...out.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length, 'Two parts of the file have the same id');
});

test('themes change the whole map, and only new empires follow the border colour', () => {
  const map = draw(emptyMap(), 'e1', box(-20, 0, 20, 30)), own = { ...newEmpire(1), border: { color: '#123456', width: 1, style: 'solid' } };
  for (const [theme, t] of Object.entries(THEMES)) {
    const out = svg(map, [empire(1)], { theme, title: 'Test', show: { ...newPage().show, graticule: true } });
    for (const c of ['sea', 'land', 'borders', 'rivers', 'coast', 'background', 'text', 'accent', 'graticule', 'edge']) assert.ok(out.includes(t[c]), `${theme}: ${c}`);
    assert.ok(svg(map, [own], { theme }).includes('#123456'));
  }
  assert.ok(svg(map, [empire(1)], { colours: { sea: '#ABCDEF' } }).includes('#ABCDEF'));
});

test('lettering has enough contrast in every theme', () => {
  const light = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  for (const [name, t] of Object.entries(THEMES)) for (const on of ['land', 'sea', 'background']) for (const ink of ['text', 'accent']) assert.ok(contrast(t[ink], t[on]) >= 4.5, `${name}: ${ink} on ${on} is ${contrast(t[ink], t[on]).toFixed(1)}`);
  assert.ok(Object.keys(COLOURS).every((c) => Object.values(THEMES).every((t) => /^#[0-9A-F]{6}$/.test(t[c]))));
});

test('Mercator stops north of Antarctica, and land beyond the cut does no harm', () => {
  for (const centre of [[0, 0], [150, 0]]) {
    const view = makeView(d3, 'mercator', centre), y = (lat) => view.projection([centre[0] + 20, lat])[1];
    assert.ok(Math.abs(y(84)) < 0.01 && Math.abs(y(-60) - view.height) < 0.01, `The map goes from ${y(84)} to ${y(-60)}, its height is ${view.height}`);
    assert.ok(view.height > 650 && view.height < 700);
    const [[x0, y0], [x1, y1]] = view.path.bounds({ type: 'Sphere' });
    assert.deepEqual([x0, y0, x1].map(Math.round), [0, 0, 1000]); assert.ok(Math.abs(y1 - view.height) < 0.01);
  }
  // Empire 1 is only in the far south. Empire 2 crosses the cut.
  const map = draw(draw(emptyMap(), 'e1', box(0, -80, 20, -70)), 'e2', box(30, -75, 50, -40)), cut = makeView(d3, 'mercator');
  const file = (v, more) => svgFile(v, { map, empires: [empire(1), empire(2, more)], base, page: newPage() }, 1000).svg;
  const out = file(cut), moved = file(cut, { label: { ...AUTO_LABEL, at: [40, -72] } });
  assert.doesNotMatch(out, /NaN|Infinity|undefined/);
  assert.ok(!out.includes('id="label-e1"') && out.includes('id="label-e2"') && !moved.includes('id="label-e2"'));
  const id = [...map.regions].find(([, r]) => r.claims.e2)[0], [, d] = out.match(new RegExp(`data-region="${id}" d="([^"]+)"`));
  assert.ok(d.match(/-?[\d.]+,-?[\d.]+/g).every((p) => Number(p.split(',')[1]) <= cut.height + 0.001), 'Land is drawn beyond the cut');
  assert.ok(file(view).includes('id="label-e1"'), 'Equal Earth must show the far south');
  const frame = cropFrame(cut, { shape: '1:1', at: [0, -80], width: 100, ratio: 1 });
  assert.ok(Math.abs(frame.y + 50 - cut.height) < 0.01, 'The crop frame is outside the map');
});

test('a large name stops growing in the window when the map is zoomed in, and comes back', () => {
  const l = { id: 'e1', x: 1, y: 2, size: 20, width: 100, height: 15 }, same = inWindow(l, 1, 0.8), close = inWindow(same, 10, 0.8), small = inWindow({ ...l, size: 2, width: 10, height: 1.5 }, 10, 0.8);
  assert.deepEqual([same.size, same.real, same.width, same.height], [20, 20, 100, 15]);
  assert.ok(Math.abs(close.size - 4.64) < 1e-9 && Math.abs(close.width / close.size - 5) < 1e-9 && close.real === 20);
  assert.equal(small.size, 2, 'A small name grows with the map until it is easy to read');
  assert.deepEqual(inWindow(close, 1, 0.8), same);
  assert.equal(inWindow({ ...l, size: 90 }, 1, 0.8).size, 90, 'A size that the user chose stays when the page fits the window');
});
