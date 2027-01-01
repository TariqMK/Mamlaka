// Turning the globe: the land stays under the mouse, and the light map stays a map.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as d3 from 'd3-geo';
import { thinned, turned } from '../mamlaka/web/js/globe.js';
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
