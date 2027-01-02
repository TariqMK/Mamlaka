// Checks the play between two dates: when land changes hands, how the picture changes, and where the names go.
import test from 'node:test';
import assert from 'node:assert/strict';
import { arrivals } from '../mamlaka/web/js/spread.js';
import { movingNames, startFront } from '../mamlaka/web/js/front.js';
import { pace } from '../mamlaka/web/js/change.js';
import { planChange } from '../mamlaka/web/js/plan.js';

const rect = (x, y, w, h) => `M${x},${y}L${x + w},${y}L${x + w},${y + h}L${x},${y + h}Z`;
const land = (empire, ...box) => ({ path: rect(...box), claims: { [empire]: 'core' } });
const spread = (before, after) => arrivals({ before, after, width: 200, height: 100, uneven: false, cells: 20000 });
const at = (f, x, y) => { const i = Math.floor((y - f.y0) / f.cell) * f.w + Math.floor((x - f.x0) / f.cell); return { time: f.time[i], changed: f.changed[i], by: f.empires[f.owner[i]] }; };

test('land grows from the land that the empire has', () => {
  const f = spread([land('e1', 10, 10, 20, 50)], [land('e1', 10, 10, 120, 50)]);
  const times = [35, 60, 90, 125].map((x) => at(f, x, 35).time);
  assert.ok(times.every((t, i) => t >= 0 && t <= 1 && (!i || t > times[i - 1])), times.join());
  assert.deepEqual([at(f, 60, 35).changed, at(f, 60, 35).by], [1, 'e1']);
});

test('land that is given up shrinks back to the land that stays', () => {
  const f = spread([land('e1', 10, 10, 120, 50)], [land('e1', 10, 10, 20, 50)]);
  assert.ok(at(f, 125, 35).time < at(f, 60, 35).time);
});

test('taken land belongs to the winner, and grows from its side', () => {
  const f = spread([land('e1', 10, 10, 60, 50), land('e2', 70, 10, 60, 50)], [land('e1', 10, 10, 20, 50), land('e2', 30, 10, 100, 50)]);
  assert.equal(at(f, 40, 35).by, 'e2');
  assert.ok(at(f, 65, 35).time < at(f, 35, 35).time);
});

test('land across the sea starts on the near side, and a new empire starts in its middle', () => {
  const over = spread([land('e1', 10, 10, 20, 50)], [land('e1', 10, 10, 20, 50), land('e1', 80, 10, 40, 50)]);
  assert.ok(at(over, 82, 35).time < at(over, 118, 35).time);
  const fresh = spread([], [land('e1', 50, 10, 60, 60)]);
  assert.ok(at(fresh, 80, 40).time < at(fresh, 52, 12).time);
});

test('many islands each get a time', () => {
  const islands = Array.from({ length: 60 }, (_, i) => land('e1', 60 + (i % 10) * 12, 5 + Math.floor(i / 10) * 15, 6, 6));
  const f = spread([land('e1', 10, 10, 20, 50)], [land('e1', 10, 10, 20, 50), ...islands]);
  for (let i = 0; i < 60; i++) { const { time } = at(f, 63 + (i % 10) * 12, 8 + Math.floor(i / 10) * 15); assert.ok(time >= 0 && time <= 1); }
});

test('the same land has nothing to play, and a new control type has', () => {
  assert.equal(spread([land('e1', 10, 10, 20, 50)], [land('e1', 10, 10, 20, 50)]), null);
  assert.ok(spread([land('e1', 10, 10, 20, 50)], [{ ...land('e1', 10, 10, 20, 50), claims: { e1: 'vassal' } }]));
});

const W = 200, H = 100, EDGE = [{ rgb: [255, 255, 255], half: 1 }];
function picture(...boxes) {
  const data = new Uint8ClampedArray(W * H * 4);
  for (const [x, y, w, h, colour] of boxes) for (let r = y; r < y + h; r++) for (let c = x; c < x + w; c++) data.set(colour, (r * W + c) * 4);
  return data;
}
const RED = [200, 0, 0, 255], colourAt = (data, x, y) => [...data.subarray((y * W + x) * 4, (y * W + x) * 4 + 4)];
const front = (from, to, field) => startFront({ from, to, width: W, height: H, field, view: { x: 0, y: 0, unit: 1 }, edges: EDGE });

test('the picture starts as the first date and ends as the second, exactly', () => {
  const from = picture([10, 10, 20, 50, RED]), to = picture([10, 10, 120, 50, RED]), first = from.slice();
  const f = front(from, to, spread([land('e1', 10, 10, 20, 50)], [land('e1', 10, 10, 120, 50)]));
  assert.deepEqual(from, first);
  let last = 0;
  for (const t of [0.1, 0.3, 0.5, 0.8]) {
    f.advance(t);
    let red = 0;
    for (let x = 30; x < 130; x++) if (colourAt(from, x, 35).join() === RED.join()) red++;
    assert.ok(red > last && red < 100, `${red} pixels at ${t}`);
    last = red;
  }
  assert.ok(Array.from({ length: 100 }, (_, i) => colourAt(from, 30 + i, 35)).some(([r, g]) => r > 200 && g > 200), 'There is no moving border');
  f.advance(1);
  assert.deepEqual(from, to);
});

test('every pixel that changes is in the areas to draw again', () => {
  const from = picture([10, 10, 20, 50, RED]), to = picture([10, 10, 120, 50, RED]), seen = from.slice();
  const f = front(from, to, spread([land('e1', 10, 10, 20, 50)], [land('e1', 10, 10, 120, 50)]));
  for (let i = 1; i <= 50; i++) {
    for (const [x, y, w, h] of f.advance(i / 50)) for (let r = y; r < y + h; r++) { const s = (r * W + x) * 4; seen.set(from.subarray(s, s + w * 4), s); }
    assert.deepEqual(seen, from, `frame ${i}`);
  }
});

test('the pictures fade when there are no times, and clear pixels do not turn dark', () => {
  const from = picture(), to = picture([10, 10, 20, 20, RED]), f = front(from, to, null);
  f.advance(0.5);
  const [r, g, b, a] = colourAt(from, 15, 15);
  assert.ok(r >= 199 && !g && !b && Math.abs(a - 127) < 2, [r, g, b, a].join());
});

test('a name on both dates moves, and other names fade', () => {
  const name = (id, values) => ({ id, name: id, x: 0, y: 0, size: 10, rotate: 0, curve: 0, spacing: 0, width: 50, height: 10, ...values });
  const moves = movingNames([name('e1'), name('e2'), name('e4')], [name('e1', { x: 100, size: 40, rotate: 20 }), name('e3'), name('e4', { curve: 0.5, y: 30 })]);
  const show = (t) => Object.fromEntries(moves.at(t).map(({ key, place, opacity }) => [key, { ...place, opacity }]));
  const half = show(0.5);
  assert.deepEqual([half.e1.x, half.e1.size, half.e1.rotate, half.e1.opacity], [50, 20, 10, 1]);
  assert.deepEqual(Object.entries(show(0)).filter(([, n]) => n.opacity).map(([k]) => k).sort(), ['e1', 'e2-old', 'e4-old']);
  assert.deepEqual(Object.entries(show(1)).filter(([, n]) => n.opacity).map(([k]) => k).sort(), ['e1', 'e3-new', 'e4-new']);
  assert.deepEqual([half['e4-old'].y, half['e4-new'].y], [15, 15]);
});

test('the land passes a date without a stop, and only the first and last date are slow', () => {
  const speed = (p, ...ends) => (pace(p + 1e-4, ...ends) - pace(p, ...ends)) / 1e-4, near = (a, b) => assert.ok(Math.abs(a - b) < 0.01, `${a} is not ${b}`);
  for (const ends of [[true, false], [false, false], [false, true], [true, true]]) {
    assert.deepEqual([pace(0, ...ends), pace(1, ...ends)], [0, 1]);
    near(speed(0, ...ends), ends[0] ? 0 : 1); near(speed(1 - 1e-4, ...ends), ends[1] ? 0 : 1);
    for (let p = 0; p < 1; p += 0.01) assert.ok(pace(p + 0.01, ...ends) > pace(p, ...ends));
  }
});

test('a plan that was made in a worker gives the same pictures', () => {
  const pictures = () => ({ from: picture([10, 10, 20, 50, RED]), to: picture([10, 10, 120, 50, RED]) }), one = pictures(), two = pictures();
  const sides = { before: [land('e1', 10, 10, 20, 50)], after: [land('e1', 10, 10, 120, 50)], width: W, height: H, uneven: false, cells: 20000 };
  const job = { land: sides, edges: { e1: EDGE[0] }, pictures: [null, two], width: W, height: H, view: { x: 0, y: 0, unit: 1 } };
  const [none, plan] = structuredClone(planChange(structuredClone(job)));
  assert.equal(none, null);
  const here = front(one.from, one.to, arrivals(sides)), there = startFront({ ...two, width: W, height: H, plan });
  for (const t of [0.2, 0.6, 1]) { assert.deepEqual(here.advance(t), there.advance(t)); assert.deepEqual(one.from, two.from); }
});
