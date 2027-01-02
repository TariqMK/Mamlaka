// Checks the project file: exact round trips, damaged files and files made to attack the page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { addLand, emptyMap, prepareRing } from '../mamlaka/web/js/planar.js';
import { AUTO_LABEL } from '../mamlaka/web/js/labels.js';
import { newPage } from '../mamlaka/web/js/page.js';
import { newEmpire } from '../mamlaka/web/js/empires.js';
import { blankProject, ProjectError, readProject, writeProject } from '../mamlaka/web/js/project.js';
import { addDate, openDate } from '../mamlaka/web/js/dates.js';
import { blob, box, random } from './helpers.js';

function example() {
  const rand = random(42), empires = [];
  let map = emptyMap();
  for (let i = 1; i <= 5; i++) {
    empires.push({ ...newEmpire(i, empires), name: i === 1 ? 'سلطنتِ عثمانیہ "<b>"' : `Empire ${i}`, dates: '1299 to 1922', locked: i === 2 });
    map = addLand(map, prepareRing(blob(rand, { lon: 160 + i * 8, lat: 10, size: 25, points: 40 })), { empire: `e${i}`, mode: ['take', 'dispute'][i % 2], control: ['core', 'vassal', 'uncertain'][i % 3] });
  }
  empires[2].label = { text: 'مملکت', at: [12.5, -3.25], size: 14.25, rotate: -20, curve: 0.35, stretch: 0.4, visible: true };
  const page = { ...newPage(), theme: 'parchment', colours: { sea: '#C9D6D3' }, title: 'Title', subtitle: 'زیریں', credit: '', legend: false, words: 'ur', script: 'NotoNaskh', show: { borders: false, lakes: true, rivers: true, graticule: true },
    places: { title: 'top', legend: 'top-right', credit: 'bottom' }, crop: { shape: '16:9', at: [170, 12], width: 321.5, ratio: 16 / 9 } };
  return { title: 'The Pacific, 1550 / مملکت', projection: 'mercator', centre: [150, 0], doc: { map, empires, count: 5, page, dates: [], at: 0 } };
}

test('save and open gives exactly the same project, again and again', () => {
  const before = example(), text = writeProject(before), after = readProject(text);
  assert.deepEqual(after, before);
  assert.equal(writeProject(after), text);
  assert.deepEqual(readProject(writeProject(blankProject())), blankProject());
});

test('new shapes after opening never reuse an id', () => {
  const data = JSON.parse(writeProject(example()));
  data.next_id = 1;
  const { doc } = readProject(JSON.stringify(data)), known = [...doc.map.borders.keys(), ...doc.map.regions.keys(), ...doc.map.nodes.keys()];
  assert.ok(known.every((id) => Number(id.slice(1)) < doc.map.seq));
});

test('a project from before themes and labels existed still opens, with the defaults', () => {
  const data = JSON.parse(writeProject(example())), before = readProject(JSON.stringify(data)).doc;
  delete data.labels; delete data.elements;
  for (const key of ['crop', 'crop_frame', 'theme', 'theme_overrides', 'show']) delete data.map[key];
  const { doc } = readProject(JSON.stringify(data));
  assert.deepEqual(doc.page, newPage());
  assert.ok(doc.empires.every((e) => e.label === AUTO_LABEL));
  assert.deepEqual(doc.map, before.map);
});

test('a file cut off at any point is refused', () => {
  const text = writeProject(example());
  for (let i = 0; i < text.length; i += Math.ceil(text.length / 40)) assert.throws(() => readProject(text.slice(0, i)), ProjectError);
});

test('wrong or hostile values are refused and named', () => {
  const bad = (change) => {
    const data = JSON.parse(writeProject(example()));
    change(data);
    assert.throws(() => readProject(JSON.stringify(data)), (e) => e instanceof ProjectError && e.damaged, String(change));
  };
  bad((d) => { d.empires[0].id = 'e1"><img src=x onerror=alert(1)>'; });
  bad((d) => { d.empires[0].fill = 'red;}'; });
  bad((d) => { d.empires[0].border.color = '"/><script>'; });
  bad((d) => { d.empires[0].border.width = '1" onload="x'; });
  bad((d) => { d.empires[0].pattern = 'constructor'; });
  bad((d) => { d.map.projection = '__proto__'; });
  bad((d) => { d.regions[0].id = '<script>'; });
  bad((d) => { d.regions[0].claims = { e99: 'core' }; });
  bad((d) => { d.regions[0].claims = {}; });
  bad((d) => { d.borders[0].left = 'r999'; });
  bad((d) => { d.borders[0].from = 'n999'; });
  bad((d) => { d.borders[0].points = [[999, 0]]; });
  bad((d) => { d.nodes.push(d.nodes[0]); });
  bad((d) => { d.borders.pop(); });
  bad((d) => { delete d.empires; });
  bad((d) => { d.title = 5; });
  bad((d) => { d.map.theme = 'constructor'; });
  bad((d) => { d.map.theme_overrides = { sea: 'url(x)' }; });
  bad((d) => { d.map.theme_overrides = { onload: '#FFFFFF' }; });
  bad((d) => { d.map.crop = ['world']; });
  bad((d) => { d.map.crop_frame.width = 0; });
  bad((d) => { d.map.show.lakes = 1; });
  bad((d) => { d.elements = null; });
  bad((d) => { d.elements.title = {}; });
  bad((d) => { d.elements.places.title = 'middle'; });
  bad((d) => { d.elements.legend_language = 'constructor'; });
  bad((d) => { d.elements.arabic_style = 1; });
  bad((d) => { d.labels = {}; });
  bad((d) => { d.labels[0].rotate = '1)"'; });
  bad((d) => { d.labels[0].at = [500, 0]; });
  bad((d) => { d.labels[0].size = -1; });
  for (const text of ['null', '[]', '{}', '"x"', '{"schema_version":"1"}']) assert.throws(() => readProject(text), ProjectError);
});

test('a file from a newer version is not called damaged', () => {
  assert.throws(() => readProject('{"schema_version":3}'), (e) => e instanceof ProjectError && !e.damaged && /newer version/.test(e.message));
});

/** Three dates. The land and the place of one name change on the second date. */
function dated() {
  const project = example();
  let doc = addDate(addDate(project.doc, { year: -44 }), { year: 1550, label: '957 ہجری "<b>"' });
  doc = { ...doc, map: addLand(doc.map, prepareRing(box(-40, -20, -20, 0)), { empire: 'e2' }), empires: doc.empires.map((e) => (e.id === 'e3' ? { ...e, label: { ...e.label, at: [1, 2], rotate: 5 } } : e)) };
  return { ...project, doc: addDate(doc, { year: 1700 }) };
}

test('a project with dates comes back exactly, on the date that was open', () => {
  for (const at of [0, 1, 2]) {
    const before = { ...dated() };
    before.doc = openDate(before.doc, at);
    const text = writeProject(before), after = readProject(text);
    assert.equal(JSON.parse(text).schema_version, 2);
    assert.deepEqual(after, before);
    assert.equal(writeProject(after), text);
  }
});

test('a project with one date or none keeps the format that version 1.1.0 can open', () => {
  const plain = example(), none = JSON.parse(writeProject(plain));
  assert.equal(none.schema_version, 1);
  assert.deepEqual(Object.keys(none), ['schema_version', 'title', 'next_id', 'map', 'elements', 'empires', 'labels', 'regions', 'nodes', 'borders']);
  const one = { ...plain, doc: addDate(plain.doc, { year: 1550, label: 'x' }) }, { date, ...rest } = JSON.parse(writeProject(one));
  assert.deepEqual(date, { year: 1550, label: 'x' });
  assert.deepEqual(rest, none);
  assert.deepEqual(readProject(writeProject(one)), one);
});

test('damaged dates are refused', () => {
  const good = writeProject(dated()), bad = (change) => {
    const data = JSON.parse(good);
    change(data);
    assert.throws(() => readProject(JSON.stringify(data)), ProjectError, String(change));
  };
  bad((d) => { d.dates = {}; });
  bad((d) => { d.dates = [d.dates[0]]; });
  bad((d) => { d.dates.reverse(); });
  bad((d) => { d.dates[1].year = d.dates[0].year; });
  bad((d) => { d.dates[0].year = 0; });
  bad((d) => { d.dates[0].year = '1550'; });
  bad((d) => { d.dates[0].year = 1.5; });
  bad((d) => { d.dates[0].label = null; });
  bad((d) => { d.open_date = 3; });
  bad((d) => { d.open_date = '0'; });
  bad((d) => { d.dates[2].regions[0].claims = { e99: 'core' }; });
  bad((d) => { d.dates[2].borders.pop(); });
  bad((d) => { d.dates[1].names[0].empire = '__proto__'; });
  bad((d) => { d.dates[1].names[0].rotate = '1)"'; });
  const one = JSON.parse(writeProject({ ...example(), doc: addDate(example().doc, { year: 5 }) }));
  assert.throws(() => readProject(JSON.stringify({ ...one, date: { year: 0, label: '' } })), ProjectError);
});
