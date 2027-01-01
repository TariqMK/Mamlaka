// Checks the SVG: no gaps in shared borders, the 180 degree line, the trim and the layer names.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as geo from 'd3-geo';
import { geoStitch } from 'd3-geo-projection';
import { addLand, emptyMap, outlines, prepareRing } from '../mamlaka/web/js/planar.js';
import { borderPath, layers, makeView, regionGeometry, swatch } from '../mamlaka/web/js/render.js';
import { AUTO_LABEL } from '../mamlaka/web/js/labels.js';
import { newPage, svgFile } from '../mamlaka/web/js/page.js';
import { box } from './helpers.js';

const d3 = { ...geo, geoStitch };
const square = [box(-20, -20, 40, 40)].map((r) => [...r, r[0]].reverse());
const base = { land: [square], lakes: [], rivers: [], borders: [] };
const empire = (id, more) => ({ id, name: id, fill: '#AA0000', pattern: 'solid', border: { color: '#FFFFFF', width: 1.5, style: 'solid' }, opacity: 0.8, trim: true, visible: true, ...more });
const add = (map, e, ring, mode, control) => addLand(map, prepareRing(ring), { empire: e, mode, control });
const numbers = (d) => new Set(d.match(/-?[\d.]+,-?[\d.]+/g));

test('every point of a shared border is in both region shapes', () => {
  const map = add(add(emptyMap(), 'a', box(0, 0, 10, 30)), 'b', [[10, 0], [35, 5], [33, 28], [10, 30]]);
  for (const name of ['equal-earth', 'natural-earth', 'mercator', 'globe']) {
    const view = makeView(d3, name), svg = layers(view, { map, empires: [empire('a'), empire('b')], base }).empires;
    const line = [...map.borders.values()].find((b) => b.left && b.right);
    const shapes = [...svg.matchAll(/data-region="\w+" d="([^"]+)"/g)].map((m) => numbers(m[1]));
    assert.equal(shapes.length, 2);
    for (const p of numbers(borderPath(view, map, line))) assert.ok(shapes.every((s) => s.has(p)), `${name}: ${p}`);
  }
});

test('regions cover the right part of the globe, also over the 180 degree line and a pole', () => {
  const size = (ring) => {
    const map = add(emptyMap(), 'a', ring);
    return geo.geoArea(regionGeometry(d3, map, [...outlines(map).values()][0])) / (4 * Math.PI);
  };
  const band = (south, north, lon) => ((Math.sin(north * Math.PI / 180) - Math.sin(south * Math.PI / 180)) / 2) * (lon / 360);
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-4, `${a} is not near ${b}`);
  near(size(box(0, 0, 10, 10)), band(0, 10, 10));
  near(size([[170, 50], [-160, 50], [-160, 70], [170, 70]]), band(50, 70, 30));
  near(size(Array.from({ length: 36 }, (_, i) => [-175 + i * 10, -70])), band(-90, -70, 360));
});

test('the 180 degree line is never drawn as a border', () => {
  const map = add(emptyMap(), 'a', [[170, 50], [-160, 50], [-160, 70], [170, 70]]);
  const view = makeView(d3, 'equal-earth', [180, 0]), middle = view.projection([180, 60])[0];
  for (const b of map.borders.values()) {
    const points = [...numbers(borderPath(view, map, b))].map((p) => p.split(',').map(Number)).filter((p) => Math.abs(p[0] - middle) < 0.01);
    assert.ok(points.every(([, y]) => [50, 70].some((lat) => Math.abs(view.projection([180, lat])[1] - y) < 0.01)));
  }
});

test('the trim, hidden empires, disputed stripes and untrimmed empires', () => {
  const map = add(add(emptyMap(), 'a', box(0, 0, 10, 10)), 'b', box(5, 0, 15, 10), 'dispute');
  const view = makeView(d3), draw = (empires) => layers(view, { map, empires, base });
  const both = draw([empire('a'), empire('b')]);
  assert.match(both.patterns, /disputed-a-b/);
  assert.doesNotMatch(both.empires, /clip-path/);
  const noSea = layers(view, { map, empires: [empire('a')], base, show: { sea: false } });
  assert.match(noSea.empires, /clip-path="url\(#land-clip\)"><g id="empire-a"/);
  assert.equal(noSea.sea, '');
  assert.doesNotMatch(draw([empire('a'), empire('b', { visible: false })]).patterns, /disputed/);
  const free = draw([empire('a', { trim: false }), empire('b', { trim: false })]);
  assert.doesNotMatch(free.empires, /data-region/);
  assert.match(free.untrimmed, /id="empire-a-untrimmed"/);
});

test('control types: solid, diagonal stripes, and a lighter fill with a dashed border', () => {
  const view = makeView(d3), draw = (control, more) => {
    const l = layers(view, { map: add(emptyMap(), 'a', box(0, 0, 10, 10), 'take', control), empires: [empire('a', more)], base });
    return { ...l, region: l.empires.match(/<path data-region[^>]+>/)[0], border: l.empires.match(/<path data-border[^>]+>/)[0] };
  };
  const core = draw('core'), vassal = draw('vassal'), uncertain = draw('uncertain');
  assert.match(core.region, /fill="#AA0000" fill-opacity="0.8"/); assert.doesNotMatch(core.border, /dasharray/);
  assert.match(vassal.region, /url\(#vassal-a\)/); assert.match(vassal.patterns, /id="vassal-a"[^>]*rotate\(45\)/);
  assert.match(uncertain.region, /fill-opacity="0.36"/); assert.match(uncertain.border, /dasharray/);
  for (const pattern of ['lines', 'dots', 'grid']) assert.match(draw('core', { pattern }).patterns, new RegExp(`id="${pattern}-a"`));
  assert.match(draw('core', { border: { color: '#112233', width: 4, style: 'dotted' } }).border, /stroke="#112233".*stroke-width="4".*dasharray="0 /);
});

test('the higher empire sets the style of a shared border, and only all-uncertain sides are dashed', () => {
  let map = add(emptyMap(), 'a', box(0, 0, 10, 10));
  map = add(map, 'b', box(10, 0, 20, 10), 'take', 'uncertain');
  const a = empire('a', { border: { color: '#111111', width: 1, style: 'solid' } }), b = empire('b', { border: { color: '#222222', width: 2, style: 'solid' } });
  const line = [...map.borders.values()].find((x) => x.left && x.right).id;
  const style = (empires) => layers(makeView(d3), { map, empires, base }).empires.match(new RegExp(`<path data-border="${line}"[^>]+>`))[0];
  assert.match(style([a, b]), /#111111/); assert.doesNotMatch(style([a, b]), /dasharray/);
  assert.match(style([b, a]), /#222222/); assert.match(style([b, a]), /dasharray/);
});

test('line widths stay exact at a very close zoom, and list keys use safe text', () => {
  const map = add(emptyMap(), 'a', box(0, 0, 10, 10)), page = { ...newPage(), legend: false, credit: '', crop: { shape: 'custom', at: [5, 5], width: 3, ratio: 1.5 } };
  const { svg } = svgFile(makeView(d3), { map, empires: [empire('a', { label: { ...AUTO_LABEL, visible: false } })], base, page }, 3000);
  const width = Number(svg.match(/data-border[^>]+stroke-width="([^"]+)"/)[1]);
  assert.ok(Math.abs((width * 1280) / 3 - 1.5) < 0.001, String(width));
  assert.doesNotMatch(swatch(empire('a', { fill: '"><script>' })), /<script>/);
});

test('border lines are drawn above every fill', () => {
  const map = add(add(emptyMap(), 'a', box(0, 0, 10, 10)), 'b', box(10, 0, 20, 10));
  const svg = layers(makeView(d3), { map, empires: [empire('a'), empire('b')], base }).empires;
  assert.ok(svg.indexOf('data-border') > svg.lastIndexOf('data-region'));
});

test('the SVG file has one named group for each layer and safe names', () => {
  const map = add(emptyMap(), 'a', box(0, 0, 10, 10)), view = makeView(d3);
  const { svg } = svgFile(view, { map, empires: [empire('a', { name: 'A <b> & "c"', label: { ...AUTO_LABEL, visible: false } })], base, page: { ...newPage(), legend: false, credit: '' } }, 2000);
  for (const id of ['sea', 'land', 'empires', 'empire-a', 'modern-borders', 'rivers', 'lakes', 'coastline']) assert.ok(svg.includes(`<g id="${id}"`), id);
  assert.doesNotMatch(svg, /vector-effect|NaN|undefined|<b>/);
});

test('no id in the page is also the id of a map layer', async () => {
  const { readFile } = await import('node:fs/promises');
  const page = await readFile(new URL('../mamlaka/web/index.html', import.meta.url), 'utf8');
  const map = add(emptyMap(), 'a', box(0, 0, 10, 10)), l = layers(makeView(d3), { map, empires: [empire('a')], base, show: { graticule: true } });
  const ids = (s) => [...s.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]), used = new Set(ids(Object.values(l).join('')));
  assert.deepEqual(ids(page).filter((id) => used.has(id)), []);
});
