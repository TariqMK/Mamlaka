// Random draw, cut, split, move and undo operations, checked three independent ways:
// the map's own checks, sample points, and the JSTS geometry library.
// Two runs of 250 operations, which the test runner can start at the same time.
import test from 'node:test';
import assert from 'node:assert/strict';
import Coordinate from 'jsts/org/locationtech/jts/geom/Coordinate.js';
import GeometryFactory from 'jsts/org/locationtech/jts/geom/GeometryFactory.js';
import Polygonizer from 'jsts/org/locationtech/jts/operation/polygonize/Polygonizer.js';
import IsValidOp from 'jsts/org/locationtech/jts/operation/valid/IsValidOp.js';
import { addLand, borderPoints, check, cutLand, emptyMap, fromJSON, MapError, movePoint, outlines, prepareRing,
  regionAt, ringPoints, splitLand, toGrid, toJSON } from '../mamlaka/web/js/planar.js';
import { blob, insideDrawn, random } from './helpers.js';

const factory = new GeometryFactory();
const coords = (ps) => ps.map(([x, y]) => new Coordinate(x, y));

function checkWithJsts(map) {
  const polygonizer = new Polygonizer();
  for (const b of map.borders.values()) {
    const p = borderPoints(map, b);
    for (let i = 1; i < p.length; i++) polygonizer.add(factory.createLineString(coords([p[i - 1], p[i]])));
  }
  assert.equal(polygonizer.getDangles().size(), 0, 'JSTS found loose ends');
  let total = 0, mine = 0;
  const faces = polygonizer.getPolygons().iterator();
  while (faces.hasNext()) total += faces.next().getArea();
  for (const [id, parts] of outlines(map)) for (const part of parts) {
    const ring = (r) => { const p = ringPoints(map, r); return factory.createLinearRing(coords([...p, p[0]])); };
    const polygon = factory.createPolygon(ring(part.outer), part.holes.map(ring));
    // A region may touch itself at one point, which JSTS calls invalid. Crossings are always wrong.
    const error = new IsValidOp(polygon).getValidationError();
    if (error) assert.match(error.getMessage(), /Ring Self-intersection|Interior is disconnected/, `region ${id}`);
    mine += polygon.getArea();
  }
  // JSTS also fills empty land that is fully surrounded, so its total can only be larger.
  assert.ok(total >= mine * (1 - 1e-9), 'regions overlap');
}

// Set SEEDS=3,4,5 to try other runs.
for (const seed of (process.env.SEEDS ?? '1,2').split(',').map(Number)) test(`250 random operations, run ${seed}`, () => {
  const rand = random(seed * 7919), pick = (list) => list[Math.floor(rand() * list.length)];
  const empires = ['a', 'b', 'c', 'd', 'e'];
  const samples = Array.from({ length: 300 }, () => [rand() * 359.9 - 179.95, rand() * 160 - 80]);
  let map = emptyMap(), expected = samples.map(() => ({}));
  const history = [], counts = { draw: 0, cut: 0, split: 0, move: 0, undo: 0, refused: 0 }, reasons = {};

  for (let i = 0; i < 250; i++) {
    const kind = pick(['draw', 'draw', 'draw', 'cut', 'split', 'move', 'move', 'undo']);
    if (kind === 'undo' && history.length) {
      const past = history.pop();
      assert.equal(JSON.stringify(toJSON(past.map)), past.text, 'undo gives the exact map');
      ({ map, expected } = past); counts.undo++;
      continue;
    }
    const empire = pick(empires), before = { map, expected, text: JSON.stringify(toJSON(map)) };
    const ring = blob(rand, { lon: rand() * 360 - 180, lat: rand() * 130 - 65, size: 4 + rand() * 40, points: 4 + Math.floor(rand() * 40) });
    try {
      if (kind === 'draw') {
        const mode = pick(['take', 'dispute', 'empty']), control = pick(['core', 'vassal', 'uncertain']);
        map = addLand(map, prepareRing(ring), { empire, mode, control });
        expected = expected.map((c, k) => {
          const others = Object.keys(c).some((e) => e !== empire);
          if (!insideDrawn(ring, samples[k]) || (mode === 'empty' && others)) return c;
          return mode === 'dispute' ? { ...c, [empire]: control } : { [empire]: control };
        });
      } else if (kind === 'cut') {
        map = cutLand(map, prepareRing(ring), { empire });
        expected = expected.map((c, k) => {
          if (!insideDrawn(ring, samples[k])) return c;
          const { [empire]: _, ...rest } = c; return rest;
        });
      } else if (kind === 'split') {
        // A bent line through a real region, long enough to leave it on both sides.
        const own = [...map.regions.values()].filter((r) => empire in r.claims);
        const [x, y] = own.length ? ringPoints(map, outlines(map).get(pick(own).id)[0].outer)[0].map((v) => v / 1e5) : [0, 0];
        const lon = Math.max(-140, Math.min(140, x)), lat = Math.max(-60, Math.min(60, y)), a = rand() * Math.PI;
        const end = (d) => [lon + d * Math.cos(a), Math.max(-89, Math.min(89, lat + d * Math.sin(a)))];
        map = splitLand(map, [end(-35), [lon + rand() * 4 - 2, lat + rand() * 4 - 2], end(35)], { empire });
      } else if (map.borders.size) {
        const b = pick([...map.borders.values()]);
        const ref = b.points.length ? { border: b.id, index: Math.floor(rand() * b.points.length) } : { node: b.from };
        const p = ref.node ? map.nodes.get(ref.node) : b.points[ref.index];
        map = movePoint(map, ref, [p[0] + Math.round((rand() - 0.5) * 3e5), p[1] + Math.round((rand() - 0.5) * 3e5)]);
        // A move changes land by hand, so take the samples again from the map.
        expected = samples.map((s) => map.regions.get(regionAt(map, toGrid(s)))?.claims ?? {});
      }
      counts[kind]++;
    } catch (error) {
      if (!(error instanceof MapError)) throw error;
      assert.doesNotMatch(error.message, /check failed: (?!borders|regions overlap|region \w+ has no area|border \w+ repeats|node)/);
      if (kind !== 'move') assert.doesNotMatch(error.message, /check failed|do not fit|too close|no outline|no region around/, `${kind} ${i}`);
      assert.equal(JSON.stringify(toJSON(before.map)), before.text);
      map = before.map; expected = before.expected; counts.refused++;
      reasons[error.message] = (reasons[error.message] ?? 0) + 1;
      continue;
    }
    history.push(before);
    assert.deepEqual(check(map), []);
    const wrong = samples.filter((s, k) => JSON.stringify(Object.entries(map.regions.get(regionAt(map, toGrid(s)))?.claims ?? {}).sort()) !==
      JSON.stringify(Object.entries(expected[k]).sort()));
    assert.equal(wrong.length, 0, `${kind} ${i}: wrong claims at ${wrong.slice(0, 3).join(' | ')}`);
    if (i % 5 === 0) { checkWithJsts(map); assert.deepEqual(fromJSON(JSON.parse(JSON.stringify(toJSON(map)))), map); }
  }
  console.log(`run ${seed}:`, counts, process.env.SEEDS ? reasons : '', `${map.regions.size} regions, ${map.borders.size} borders`);
});
