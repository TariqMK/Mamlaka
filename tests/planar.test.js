// Checks each rule of the planar map: shared borders, holes, modes, splits, the 180 degree line and poles.
import test from 'node:test';
import assert from 'node:assert/strict';
import { addLand, borderPoints, check, cutLand, deletePoint, dragTest, empiresAtPoint, emptyMap, fromJSON, insertPoint, joinNeighbours, MapError, matchingNeighbours, movePoint,
  outlines, prepareRing, regionAt, removeClaim, removeEmpire, setControl, splitLand, toGrid, toJSON, X, Y } from '../mamlaka/web/js/planar.js';
import { area, box, empireArea } from './helpers.js';

const add = (map, empire, ring, options = {}) => addLand(map, prepareRing(ring), { empire, ...options });
const cut = (map, empire, ring) => cutLand(map, prepareRing(ring), { empire });
const near = (a, b, tolerance = 1e-3) => assert.ok(Math.abs(a - b) <= tolerance, `${a} is not near ${b}`);
const nodeAt = (map, p) => [...map.nodes].find(([, q]) => q.join() === toGrid(p).join())?.[0];
const shared = (map) => [...map.borders.values()].filter((b) => b.left && b.right);

test('two neighbours use one border, and moving it changes both with no gap', () => {
  let map = add(emptyMap(), 'a', box(0, 0, 10, 10));
  map = add(map, 'b', box(10, 0, 20, 10));
  assert.equal(shared(map).length, 1);
  map = insertPoint(map, shared(map)[0].id, 0, toGrid([10, 5]));
  const moved = movePoint(map, { border: shared(map)[0].id, index: 0 }, toGrid([13, 5]));
  near(empireArea(moved, 'a'), 115); near(empireArea(moved, 'b'), 85);
  assert.deepEqual(check(moved), []);
});

test('three regions that meet at one point stay joined when the point moves', () => {
  let map = add(emptyMap(), 'a', box(0, 0, 10, 10));
  map = add(map, 'b', box(10, 0, 20, 10));
  map = add(map, 'c', box(0, 10, 20, 20));
  map = movePoint(map, { node: nodeAt(map, [10, 10]) }, toGrid([12, 11]));
  assert.equal([...map.borders.values()].filter((b) => [b.from, b.to].includes(nodeAt(map, [12, 11]))).length, 3);
  near(empireArea(map, 'a') + empireArea(map, 'b') + empireArea(map, 'c'), 400);
});

test('a region inside a different region makes a hole', () => {
  let map = add(emptyMap(), 'a', box(0, 0, 10, 10));
  map = add(map, 'b', box(4, 4, 6, 6));
  near(empireArea(map, 'a'), 96); near(empireArea(map, 'b'), 4);
  assert.equal(outlines(map).get(regionAt(map, toGrid([1, 1])))[0].holes.length, 1);
  assert.equal(map.borders.size, 2);
});

test('a ring around an existing region leaves it in place in the empty land mode', () => {
  let map = add(emptyMap(), 'b', box(4, 4, 6, 6));
  map = add(map, 'a', box(0, 0, 10, 10), { mode: 'empty' });
  near(empireArea(map, 'a'), 96); near(empireArea(map, 'b'), 4);
});

test('a new shape can cross five regions', () => {
  let map = emptyMap();
  for (let i = 0; i < 5; i++) map = add(map, `e${i}`, box(i * 10, 0, i * 10 + 10, 10));
  const before = map;
  map = add(map, 'x', box(-5, 3, 55, 6));
  near(empireArea(map, 'x'), 180);
  for (let i = 0; i < 5; i++) near(empireArea(map, `e${i}`), 70);
  assert.equal(map.regions.size, 11);
  near(empireArea(before, 'e0'), 100);
});

test('the three modes for covered land', () => {
  const a = add(emptyMap(), 'a', box(0, 0, 10, 10)), ring = box(5, 0, 15, 10);
  const take = add(a, 'b', ring);
  near(empireArea(take, 'a'), 50); near(empireArea(take, 'b'), 100);
  const dispute = add(a, 'b', ring, { mode: 'dispute' });
  near(empireArea(dispute, 'a'), 100); near(empireArea(dispute, 'b'), 100);
  near(area(dispute, (r) => Object.keys(r.claims).length === 2), 50);
  const empty = add(a, 'b', ring, { mode: 'empty' });
  near(empireArea(empty, 'a'), 100); near(empireArea(empty, 'b'), 50);
});

test('locked and hidden empires keep their land in every mode', () => {
  const a = add(emptyMap(), 'a', box(0, 0, 10, 10));
  for (const mode of ['take', 'dispute', 'empty']) {
    const map = add(a, 'b', box(5, 0, 15, 10), { mode, isProtected: (e) => e === 'a' });
    near(empireArea(map, 'a'), 100); near(empireArea(map, 'b'), 50);
  }
});

test('extending an empire makes one region, but a split line stays', () => {
  let map = add(add(emptyMap(), 'a', box(0, 0, 10, 10)), 'a', box(8, 2, 15, 8));
  assert.equal(map.regions.size, 1);
  map = splitLand(map, [[5, -1], [5, 11]], { empire: 'a' });
  assert.equal(map.regions.size, 2);
  map = add(map, 'a', box(2, 9, 8, 14));
  assert.equal(map.regions.size, 2);
  near(empireArea(map, 'a'), 100 + 30 + 24);
});

test('land with a different control type stays separate', () => {
  const map = add(add(emptyMap(), 'a', box(0, 0, 10, 10)), 'a', box(10, 0, 20, 10), { control: 'vassal' });
  assert.equal(map.regions.size, 2);
});

test('cutting through the middle leaves two regions', () => {
  const map = cut(add(emptyMap(), 'a', box(0, 0, 10, 10)), 'a', box(4, -1, 6, 11));
  assert.equal(map.regions.size, 2); near(empireArea(map, 'a'), 80);
});

test('splits: around a hole, several crossings, and lines that do not divide', () => {
  let map = cut(add(emptyMap(), 'a', box(0, 0, 10, 10)), 'a', box(4, 4, 6, 6));
  const beside = splitLand(map, [[2, -1], [2, 11]], { empire: 'a' });
  assert.equal(beside.regions.size, 2); near(empireArea(beside, 'a'), 96);
  const bendy = splitLand(map, [[2, -1], [2, 5], [-1, 5], [-1, 7], [3, 7], [3, 11]], { empire: 'a' });
  assert.equal(bendy.regions.size, 3);
  assert.throws(() => splitLand(map, [[5, -1], [5, 5]], { empire: 'a' }), MapError);
  assert.throws(() => splitLand(map, [[2, 2], [3, 3]], { empire: 'a' }), MapError);
  map = setControl(beside, regionAt(beside, toGrid([1, 5])), 'a', 'vassal');
  near(area(map, (r) => r.claims.a === 'vassal'), 20);
});

test('a shape that crosses the 180 degree line is one region with no lost land', () => {
  let map = add(emptyMap(), 'a', [[170, 60], [-160, 60], [-160, 70], [170, 70]]);
  assert.equal(map.regions.size, 1);
  near(empireArea(map, 'a'), 300);
  assert.equal(outlines(map).values().next().value.length, 2);
  map = movePoint(map, { node: nodeAt(map, [180, 60]) ?? null, ...(!nodeAt(map, [180, 60]) && find(map, [180, 60])) }, toGrid([180, 58]));
  near(empireArea(map, 'a'), 330);
  map = add(map, 'b', [[175, 62], [-175, 62], [-175, 80], [175, 80]]);
  near(empireArea(map, 'a'), 330 - 80);
  assert.equal(map.regions.size, 2);
});
const find = (map, p) => {
  for (const b of map.borders.values()) {
    const index = b.points.findIndex((q) => q.join() === toGrid(p).join());
    if (index >= 0) return { border: b.id, index };
  }
  return null;
};

test('a shape can contain a pole', () => {
  const ring = Array.from({ length: 12 }, (_, i) => [-165 + i * 30, -70]);
  for (const r of [ring, [...ring].reverse()]) {
    const map = add(emptyMap(), 'a', r);
    assert.equal(map.regions.size, 1); near(empireArea(map, 'a'), 360 * 20);
    assert.ok(regionAt(map, toGrid([40, -89])));
  }
});

test('a freehand line that crosses itself fills both loops', () => {
  const map = add(emptyMap(), 'a', [[0, 0], [10, 10], [10, 0], [0, 10]]);
  near(empireArea(map, 'a'), 50); assert.equal(map.regions.size, 2);
});

test('moves that would break the map are refused and change nothing', () => {
  let map = add(emptyMap(), 'a', box(0, 0, 10, 10));
  map = add(map, 'b', box(4, 4, 6, 6));
  const before = JSON.stringify(toJSON(map));
  const corner = (p) => (nodeAt(map, p) ? { node: nodeAt(map, p) } : find(map, p));
  assert.throws(() => movePoint(map, corner([0, 0]), toGrid([5, 5])), MapError);
  assert.throws(() => movePoint(map, corner([0, 0]), toGrid([9, 9.9])), MapError);
  assert.throws(() => movePoint(map, corner([10, 10]), toGrid([-4, -3])), MapError, 'turns the outline inside out');
  assert.equal(JSON.stringify(toJSON(map)), before);
  // The fast test used during a drag agrees about crossings.
  assert.equal(dragTest(map, corner([0, 0]))(toGrid([5, 5])), false);
  assert.equal(dragTest(map, corner([0, 0]))(toGrid([-1, 1])), true);
});

test('points can be deleted, but not until the area disappears', () => {
  let map = add(emptyMap(), 'a', box(0, 0, 10, 10));
  const id = [...map.borders.keys()][0];
  map = deletePoint(map, { border: id, index: 0 });
  near(empireArea(map, 'a'), 50);
  assert.throws(() => deletePoint(map, { border: id, index: 0 }), MapError);
});

test('removing an empire removes its borders and keeps other claims', () => {
  let map = add(emptyMap(), 'a', box(0, 0, 10, 10));
  map = add(map, 'b', box(5, 0, 15, 10), { mode: 'dispute' });
  map = removeEmpire(map, 'a');
  near(empireArea(map, 'b'), 100);
  assert.equal(removeEmpire(map, 'b').borders.size, 0);
});

test('a redraw keeps untouched borders and regions as they were', () => {
  const one = add(emptyMap(), 'a', box(0, 0, 10, 10));
  const two = add(one, 'b', box(50, 0, 60, 10));
  const [id] = one.borders.keys();
  assert.equal(two.borders.get(id), one.borders.get(id));
  assert.equal(two.regions.get('r1') ?? [...two.regions.values()][0], [...one.regions.values()][0]);
});

test('save and open gives the same map, and a damaged file is refused', () => {
  let map = add(emptyMap(), 'a', [[0.12345, 1.1], [10.98765, 2.2], [7.77777, 9.99999]]);
  map = add(map, 'b', box(5.00001, 0, 15, 10));
  const text = JSON.stringify(toJSON(map));
  assert.deepEqual(fromJSON(JSON.parse(text)), map);
  const bad = JSON.parse(text); bad.borders[0].left = 'r999';
  assert.throws(() => fromJSON(bad), MapError);
});

test('very thin leftovers join a neighbour instead of leaving a gap', () => {
  let map = add(emptyMap(), 'a', box(0, 0, 10, 10));
  map = add(map, 'b', box(10.0005, 0, 20, 10));
  map = add(map, 'c', box(9.9995, -5, 10.0003, 0));
  assert.deepEqual(check(map), []);
  const all = add(add(emptyMap(), 'a', box(0, 0, 10, 10)), 'b', box(9.9999, 0, 20, 10));
  near(empireArea(all, 'a') + empireArea(all, 'b'), 200);
  assert.throws(() => add(emptyMap(), 'a', box(0, 0, 0.0001, 0.0001)), MapError);
});

test('a nested island does not confuse the search for the region around it', () => {
  // The search used to start at the second corner, which has the island directly above it.
  let map = add(emptyMap(), 'a', [[-10, 10], [0, 0], [10, 10], [0, 20]]);
  map = add(map, 'b', box(-2, 8, 2, 12));
  map = add(map, 'c', box(20, 0, 30, 10));
  near(empireArea(map, 'a'), 200 - 16); near(empireArea(map, 'b'), 16);
});

test('join removes a split line, but not a line between different control types', () => {
  let map = splitLand(add(emptyMap(), 'a', box(0, 0, 10, 10)), [[5, -1], [5, 11]], { empire: 'a' });
  const [one, two] = map.regions.keys();
  assert.deepEqual(matchingNeighbours(map, one), [two]);
  assert.equal(joinNeighbours(map, one).regions.size, 1);
  map = setControl(map, two, 'a', 'vassal');
  assert.deepEqual(matchingNeighbours(map, one), []);
  assert.throws(() => joinNeighbours(map, one), MapError);
});

test('removing one claim ends a dispute and joins the land to its owner', () => {
  let map = add(add(emptyMap(), 'a', box(0, 0, 10, 10)), 'b', box(5, 0, 15, 10), { mode: 'dispute' });
  const disputed = [...map.regions.values()].find((r) => Object.keys(r.claims).length === 2).id;
  map = removeClaim(map, disputed, 'b');
  assert.equal(map.regions.size, 2); near(empireArea(map, 'a'), 100); near(empireArea(map, 'b'), 50);
  const only = regionAt(map, toGrid([12, 5]));
  near(empireArea(removeClaim(map, only, 'b'), 'b'), 0);
});

test('a point knows every empire that its move would change', () => {
  let map = add(add(emptyMap(), 'a', box(0, 0, 10, 10)), 'b', box(10, 0, 20, 10));
  assert.deepEqual([...empiresAtPoint(map, { node: nodeAt(map, [10, 10]) })].sort(), ['a', 'b']);
  assert.deepEqual([...empiresAtPoint(map, find(map, [0, 0]))], ['a']);
  map = add(emptyMap(), 'a', [[170, 60], [-170, 60], [-170, 70], [170, 70]]);
  map = add(map, 'b', [[-180, 50], [-170, 50], [-170, 60], [-180, 60]]);
  const east = find(map, [180, 60]) ?? { node: nodeAt(map, [180, 60]) };
  assert.deepEqual([...empiresAtPoint(map, east)].sort(), ['a', 'b']);
});
