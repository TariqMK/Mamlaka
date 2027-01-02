// Checks the dates of a project: each date keeps its own land and places of names, and the cards show the right changes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { addDate, deleteDate, deleteEmpire, datesWithLand, editDate, landChanges, landSizes, openDate, sameDates, settleDates, yearProblem, yearsBetween, yearText } from '../mamlaka/web/js/dates.js';
import { newEmpire } from '../mamlaka/web/js/empires.js';
import { addLand, check, emptyMap, prepareRing } from '../mamlaka/web/js/planar.js';
import { blankProject } from '../mamlaka/web/js/project.js';
import { areaOf } from '../mamlaka/web/js/pictures.js';
import { box } from './helpers.js';

const draw = (doc, empire, ...corners) => settleDates({ ...doc, map: addLand(doc.map, prepareRing(box(...corners)), { empire }) });
const move = (doc, id, at) => settleDates({ ...doc, empires: doc.empires.map((e) => (e.id === id ? { ...e, label: { ...e.label, at } } : e)) });
const years = (doc) => doc.dates.map((d) => d.year).join();
const two = () => ({ ...blankProject().doc, empires: [newEmpire(1), newEmpire(2)], count: 2 });
/** 1500 has one box. 1600 has one more, and a name that was moved. */
function example() {
  const first = addDate(draw(two(), 'e1', 0, 0, 10, 10), { year: 1500 });
  return move(draw(addDate(first, { year: 1600 }), 'e2', 20, 0, 30, 10), 'e1', [5, 5]);
}

test('the first date only gives the land a year, and a new date starts as a copy', () => {
  const plain = draw(two(), 'e1', 0, 0, 10, 10), one = addDate(plain, { year: 1500 }), next = addDate(one, { year: 1600 });
  assert.equal(one.map, plain.map);
  assert.equal(next.map, plain.map);
  assert.deepEqual([years(next), next.at], ['1500,1600', 1]);
  assert.deepEqual([years(addDate(next, { year: -44 })), addDate(next, { year: -44 }).at], ['-44,1500,1600', 0]);
});

test('a change on one date leaves the others alone', () => {
  const doc = example(), before = openDate(doc, 0);
  assert.equal(before.map.regions.size, 1);
  assert.equal(before.empires[0].label.at, null);
  const again = openDate(draw(before, 'e1', 40, 0, 50, 10), 1);
  assert.equal(again.map, doc.map);
  assert.deepEqual(again.empires[0].label.at, [5, 5]);
  assert.equal(openDate(again, 0).map.regions.size, 2);
});

test('opening a date loses no change, even one that was not put back in the list yet', () => {
  const doc = example(), loose = { ...doc, map: addLand(doc.map, prepareRing(box(60, 0, 70, 10)), { empire: 'e1' }) };
  assert.equal(openDate(openDate(loose, 0), 1).map, loose.map);
  assert.equal(addDate(loose, { year: 1700 }).dates[1].map, loose.map);
});

test('the text and the style of an empire are the same on every date', () => {
  const doc = example(), named = { ...doc, empires: doc.empires.map((e) => ({ ...e, fill: '#123456', label: { ...e.label, text: 'X', visible: false } })) };
  const { empires: [e] } = openDate(named, 0);
  assert.deepEqual([e.fill, e.label.text, e.label.visible, e.label.at], ['#123456', 'X', false, null]);
});

test('a new year keeps the same date open and puts the dates in order', () => {
  const doc = editDate(example(), 1, { year: 1400, label: 'x' });
  assert.deepEqual([years(doc), doc.at, doc.dates[0].label, doc.map.regions.size], ['1400,1500', 0, 'x', 2]);
  const other = editDate(example(), 0, { year: 1700, label: '' });
  assert.deepEqual([years(other), other.at, other.map.regions.size], ['1600,1700', 0, 2]);
});

test('deleting a date opens the one before it, and the last one leaves its land', () => {
  const doc = example(), one = deleteDate(doc, 1);
  assert.deepEqual([years(one), one.at, one.map.regions.size, one.empires[0].label.at], ['1500', 0, 1, null]);
  const other = deleteDate(doc, 0);
  assert.deepEqual([years(other), other.at, other.map], ['1600', 0, doc.map]);
  const none = deleteDate(other, 0);
  assert.deepEqual([none.dates, none.at, none.map, none.empires[0].label.at], [[], 0, doc.map, [5, 5]]);
});

test('deleting an empire removes its land on every date', () => {
  const doc = example();
  assert.deepEqual([datesWithLand(doc, 'e1'), datesWithLand(doc, 'e2')], [2, 1]);
  const after = deleteEmpire(doc, 'e1');
  assert.equal(after.empires.length, 1);
  assert.equal(after.map, after.dates[1].map);
  for (const d of after.dates) { assert.deepEqual(check(d.map), []); assert.ok(!('e1' in d.names) && [...d.map.regions.values()].every((r) => !('e1' in r.claims))); }
  const plain = deleteEmpire(draw(two(), 'e1', 0, 0, 10, 10), 'e1');
  assert.deepEqual([plain.map.regions.size, plain.dates], [0, []]);
});

test('undo can tell a change of one date from a change that all dates share', () => {
  const doc = example(), painted = { ...doc, empires: doc.empires.map((e) => ({ ...e, fill: '#000000' })) };
  assert.ok(sameDates(doc, painted));
  assert.ok(!sameDates(doc, draw(doc, 'e1', 60, 0, 70, 10)));
  assert.ok(!sameDates(doc, move(doc, 'e1', [6, 6])));
  assert.ok(!sameDates(doc, addDate(doc, { year: 1 })));
  assert.ok(!sameDates(doc, editDate(doc, 1, { year: 1600, label: 'x' })));
});

test('years have no year 0, and each year is used once', () => {
  const doc = example();
  assert.deepEqual([yearText(-44), yearText(44), yearsBetween(-1, 1), yearsBetween(-44, -4), yearsBetween(1500, 1600)], ['44 BCE', '44', 1, 40, 100]);
  for (const bad of [0, NaN, 1.5, 100000]) assert.match(yearProblem(doc, bad), /Type a year/);
  assert.match(yearProblem(doc, 1500), /already a date for 1500/);
  assert.equal(yearProblem(doc, 1500, 0), '');
  assert.equal(yearProblem(doc, 1501), '');
});

test('the chart counts land, not sea, and divides disputed land', () => {
  const base = { land: [[[[0, -10], [10, -10], [10, 10], [0, 10], [0, -10]], [[4, -1], [6, -1], [6, 1], [4, 1], [4, -1]]]] }, near = (a, b) => assert.ok(Math.abs(a - b) < b * 0.01, `${a}, not ${b}`);
  const map = addLand(emptyMap(), prepareRing(box(-5, -2, 20, 2)), { empire: 'e1' }), { e1 } = landSizes(map, base);
  near(e1.land, 36); near(e1.all, 100);
  const shared = landSizes(addLand(map, prepareRing(box(0, -2, 10, 2)), { empire: 'e2', mode: 'dispute' }), base);
  near(shared.e1.land, 18); near(shared.e2.land, 18); near(shared.e1.all, 80);
  // The same box is half as large at 60 degrees north.
  const north = landSizes(addLand(emptyMap(), prepareRing(box(0, 58, 10, 62)), { empire: 'e1' }), base);
  near(north.e1.all, 20); assert.equal(north.e1.land, 0);
});

test('a card shows what each empire gained or lost, the largest change first', () => {
  const base = { land: [[[[-170, -80], [-170, 80], [170, 80], [170, -80], [-170, -80]]]] };
  const before = draw(draw(two(), 'e1', 0, 0, 10, 10), 'e2', 40, 0, 44, 4), after = draw(draw(before, 'e1', 10, 0, 15, 10), 'e3', 60, 0, 90, 10);
  const empires = [...before.empires, { ...newEmpire(3), id: 'e3' }], list = (a, b, who = empires) => landChanges(a.map, b.map, who, base).map((c) => `${c.id} ${c.text}`);
  assert.deepEqual(list(before, after), ['e3 New', 'e1 +50%']);
  assert.deepEqual(list(after, before), ['e3 Gone', 'e1 \u221233%']);
  assert.deepEqual(list(before, before), []);
  assert.deepEqual(list(before, after, empires.map((e) => ({ ...e, visible: e.id !== 'e3' }))), ['e1 +50%'], 'A hidden empire is not on the card');
  assert.deepEqual(list(draw(two(), 'e1', 0, 0, 1, 1), draw(two(), 'e1', 0, 0, 20, 10)), ['e1 \u00d7199']);
});

test('the small maps hold all the land, and never leave the sides of the world', () => {
  for (const boxes of [[[10, 10, 20, 15]], [[900, 100, 990, 120]], [[0, 50, 1000, 450]], [[300, 10, 320, 480]], [[100, 100, 110, 110], [600, 300, 700, 320]]]) {
    const a = areaOf(boxes, 487);
    assert.ok(Math.abs(a.width / a.height - 16 / 9) < 1e-9 && a.x >= 0 && a.x + a.width <= 1000 + 1e-9);
    for (const [l, t, r, b] of boxes) assert.ok(l >= a.x && r <= a.x + a.width + 1e-9 && t >= a.y && b <= a.y + a.height + 1e-9, JSON.stringify([boxes, a]));
  }
  assert.equal(areaOf([], 487).width, 1000);
});
