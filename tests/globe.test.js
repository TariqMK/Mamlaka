// Turning the globe: the land stays under the mouse, and the light map stays a map.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as d3 from 'd3-geo';
import { spun, thinned, throwSpeed, turned } from '../mamlaka/web/js/globe.js';
import { makeView, WORLD } from '../mamlaka/web/js/render.js';
import { random } from './helpers.js';

const pixel = ([x, y]) => [(x + 1) * WORLD / 2, (1 - y) * WORLD / 2];

test('the land under the mouse follows the mouse', () => {
  for (const centre of [[0, 0], [30, 40], [179, -35], [-100, 45]]) {
    for (const [from, to] of [[[0, 0], [0.1, 0.05]], [[0.3, -0.2], [0.25, -0.1]], [[-0.4, 0.3], [-0.5, 0.25]]]) {
      const place = makeView(d3, 'globe', centre).projection.invert(pixel(from)), next = turned(centre, from, to);
      const [x, y] = makeView(d3, 'globe', next).projection(place), [u, v] = pixel(to);
      assert.ok(Math.hypot(x - u, y - v) < 0.01, `${centre}: ${from} to ${to} is ${Math.hypot(x - u, y - v)} away`);
    }
  }
});

test('any drag gives a middle that a project can keep, without a jump', () => {
  const next = random(7), any = () => next() * 2.4 - 1.2;
  let centre = [0, 0];
  for (let i = 0; i < 5000; i++) {
    const from = [any(), any()], to = [from[0] + any() / 20, from[1] + any() / 20], after = turned(centre, from, to);
    assert.ok(Math.abs(after[0]) <= 180 && Math.abs(after[1]) <= 90, `${after}`);
    assert.ok(Math.abs(after[1] - centre[1]) < 25, `The globe jumped from ${centre} to ${after}`);
    centre = after;
  }
  assert.deepEqual(turned([12, 34], [0.2, 0.2], [0.2, 0.2]), [12, 34]);
});

test('only the globe has a far side', () => {
  assert.equal(makeView(d3, 'globe', [30, 40]).faces([31, 42]), true);
  assert.equal(makeView(d3, 'globe', [30, 40]).faces([-150, -40]), false);
  assert.equal(makeView(d3, 'mercator', [30, 40]).faces([-150, -40]), true);
});

test('the light map has far fewer points, and no land turns inside out', () => {
  const base = JSON.parse(readFileSync(new URL('../mamlaka/web/data/base-50m.json', import.meta.url))), count = (b) => b.land.flat(2).length;
  for (const step of [0.2, 0.06]) {
    const light = thinned(base, step);
    assert.ok(count(light) < count(base) * (step > 0.1 ? 0.3 : 0.75), `${count(light)} points`);
    assert.equal(thinned(base, step), light, 'The light map is kept');
    const area = (b) => d3.geoArea({ type: 'MultiPolygon', coordinates: b.land });
    assert.ok(Math.abs(area(light) / area(base) - 1) < 0.02, 'The area of the land changed');
    for (const coordinates of [...light.land, ...light.lakes]) assert.ok(d3.geoArea({ type: 'Polygon', coordinates }) < 2 * Math.PI);
  }
});

/** Play a spin to its end, with a number of milliseconds for each frame. Gives the middle and the time. */
const spinOut = (centre, speed, frame) => { let time = 0; while (speed) { ({ centre, speed } = spun(centre, speed, frame)); time += frame; assert.ok(time < 3000, 'The spin does not end'); } return { centre, time }; };
const path = (degrees, ms) => [0, 1, 2, 3].map((i) => ({ time: (i * ms) / 3, centre: [(degrees * i) / 3, 0] }));

test('a harder throw spins the globe further, and never more than about a quarter', () => {
  const far = [1, 5, 15, 400].map((degrees) => spinOut([0, 0], throwSpeed(path(degrees, 60), 65), 16).centre[0]);
  assert.ok(far[0] > 1 && far[1] > 2 * far[0] && far[2] > 2 * far[1], far.join());
  assert.ok(far[3] <= 90 && far[3] >= far[2], far.join());
});

test('a mouse that stops before it lets go does not spin the globe', () => {
  assert.equal(throwSpeed(path(20, 60), 200), null);
  assert.equal(throwSpeed(path(20, 60).slice(0, 1), 5), null);
  assert.equal(throwSpeed(path(0, 60), 65), null);
});

test('a spin passes 180 degrees, stops at the poles, and is the same on a slow computer', () => {
  const over = throwSpeed([{ time: 0, centre: [175, 0] }, { time: 50, centre: [-179, 0] }], 55);
  assert.ok(Math.abs(over[0] - 6 / 50) < 1e-9);
  assert.equal(spinOut([0, 85], [0, 0.2], 16).centre[1], 90);
  const [fast, slow] = [8, 90].map((frame) => spinOut([10, 20], [0.2, -0.1], frame).centre);
  assert.ok(Math.hypot(fast[0] - slow[0], fast[1] - slow[1]) < 2, `${fast} and ${slow}`);
});
