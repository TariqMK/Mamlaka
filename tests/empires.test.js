// Checks the empire list: distinct colours, copies and order.
import test from 'node:test';
import assert from 'node:assert/strict';
import { difference, duplicateEmpire, moveEmpire, newEmpire } from '../mamlaka/web/js/empires.js';

const many = (n) => { const list = []; for (let i = 1; i <= n; i++) list.push(newEmpire(i, list)); return list; };

test('every new empire looks different from the others, also after the colours run out', () => {
  const list = many(40), looks = new Set(list.map((e) => `${e.fill} ${e.pattern}`));
  assert.equal(looks.size, 40);
  const [a, b, c] = list;
  for (const [x, y] of [[a, b], [b, c], [a, c]]) assert.ok(difference(x.fill, y.fill) > 150);
});

test('a copy has the same style, its own id, and does not share its border style', () => {
  const list = many(2); list[1].locked = true; list[1].border.width = 4;
  const next = duplicateEmpire(list, 'e2', 3);
  assert.deepEqual(next.map((e) => e.id), ['e1', 'e3', 'e2']);
  assert.equal(next[1].border.width, 4); assert.notEqual(next[1].border, list[1].border); assert.equal(next[1].locked, false);
});

test('moving an empire stops at the ends of the list', () => {
  const list = many(3), ids = (l) => l.map((e) => e.id).join();
  assert.equal(ids(moveEmpire(list, 'e1', 2)), 'e2,e3,e1');
  assert.equal(ids(moveEmpire(list, 'e3', 0)), 'e3,e1,e2');
  assert.equal(moveEmpire(list, 'e1', -1), list);
  assert.equal(moveEmpire(list, 'e3', 9), list);
});
