// Checks the detailed map for small areas: the right land in every projection, its speed limits and the export.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as geo from 'd3-geo';
import { geoStitch } from 'd3-geo-projection';
import { contains, detailPaths, grown, isSmall, unpack } from '../mamlaka/web/js/detail.js';
import { newPage, svgFile } from '../mamlaka/web/js/page.js';
import { addLand, check, emptyMap } from '../mamlaka/web/js/planar.js';
import { makeView } from '../mamlaka/web/js/render.js';
import { loadFonts } from '../mamlaka/web/js/text.js';

const d3 = { ...geo, geoStitch }, file = (name) => readFile(new URL(`../mamlaka/web/${name}`, import.meta.url));
let data, base, countries;
before(async () => {
  [data, base, countries] = (await Promise.all(['base-10m', 'base-50m', 'countries'].map((n) => file(`data/${n}.json`)))).map((b) => JSON.parse(b));
  data = unpack(data);
  await loadFonts(async (name) => { const b = await file(`fonts/${name}`); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); });
});
const around = (view, [lon, lat], width) => { const [x, y] = view.projection([lon, lat]); return { x: x - width / 2, y: y - width * 0.3, width, height: width * 0.6 }; };
/** Is a point inside rings of flat numbers? */
const inside = (rings, x, y) => rings.reduce((odd, r) => {
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if ((r[i + 1] > y) !== (r[j + 1] > y) && x < ((r[j] - r[i]) * (y - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) odd = !odd;
  return odd;
}, false);

test('the detailed land is in the right place in every projection, also at the 180 degree line', () => {
  for (const [name, centre] of [['equal-earth', [0, 0]], ['equal-earth', [150, 0]], ['natural-earth', [-100, 0]], ['mercator', [0, 0]], ['mercator', [180, 0]], ['globe', [30, 40]], ['globe', [180, 0]]]) {
    for (const [place, width] of [[[25.5, 38.5], 40], [[178, -17.5], 30], [[-179, 66], 60], [[-70, -53], 40], [[30, 88], 50]]) {
      const view = makeView(d3, name, centre), area = around(view, place, width), paths = detailPaths(view, data, area, 20);
      if (name === 'globe' && geo.geoDistance(place, centre) > 1.2) continue;
      if (area.y > view.height || area.y + area.height < 0) { assert.equal(paths, null); continue; }
      assert.doesNotMatch(Object.values(paths).join(''), /NaN|Infinity/);
      const drawn = paths.land.split('Z').filter(Boolean).map((r) => r.match(/-?[\d.]+/g).map(Number));
      let wrong = 0, tried = 0;
      for (let i = 0.5; i < 20; i++) for (let j = 0.5; j < 20; j++) {
        const x = area.x + (area.width * i) / 20, y = area.y + (area.height * j) / 20, p = view.projection.invert([x, y]), back = p && view.projection(p);
        if (!back || Math.hypot(back[0] - x, back[1] - y) > 0.001 || y < 0 || y > view.height) continue;
        tried++;
        const real = data.land.some(({ box: [a, b, c, d] }) => p[0] >= a && p[0] <= c && p[1] >= b && p[1] <= d) && inside(data.land.filter(({ box: [a, b, c, d] }) => p[0] >= a && p[0] <= c && p[1] >= b && p[1] <= d).map((l) => l.points), ...p);
        if (real !== inside(drawn, x, y)) wrong++;
      }
      assert.ok(tried > 50 && wrong <= tried * 0.01, `${name} ${centre} at ${place}: ${wrong} of ${tried} places are wrong`);
    }
  }
});

test('only the area near the window is drawn, and less detail when it is further away', () => {
  const view = makeView(d3), small = around(view, [25.5, 38.5], 10), size = (area, k) => detailPaths(view, data, area, k).land.length;
  assert.ok(size(small, 50) < size(grown(small, 2), 50) / 3 && size(small, 10) < size(small, 200));
  assert.ok(contains(grown(small, 0.1), small) && !contains(small, grown(small, 0.1)));
  assert.ok(isSmall(small) && !isSmall({ width: 1000, height: 500 }));
  assert.equal(detailPaths(makeView(d3, 'globe', [30, 40]), data, { x: -50, y: 300, width: 100, height: 60 }, 10), null, 'The edge of the globe needs the other map');
});

test('an export of a small area has the detailed coast, and one of the world does not', () => {
  const view = makeView(d3), crop = { shape: '16:9', at: [25.5, 38.5], width: 40, ratio: 16 / 9 };
  const save = (page, detail) => svgFile(view, { map: emptyMap(), empires: [], base, detail, page: { ...newPage(), ...page } }, 2000).svg;
  const near = (svg) => svg.match(/id="land-shape" d="([^"]+)"/)[1];
  assert.notEqual(near(save({ crop }, data)), near(save({ crop })));
  assert.equal(save({}, data), save({}));
  assert.match(save({ crop }, data), /id="world-clip"><path d="M[^"]+Z"/);
});

test('every country can be added, and neighbours fit exactly', () => {
  const pick = ['Italy', 'Vatican', 'San Marino', 'France', 'Monaco', 'Switzerland', 'Liechtenstein', 'Austria', 'Slovenia', 'Cyprus', 'Northern Cyprus'];
  let map = emptyMap();
  pick.forEach((name, i) => { map = addLand(map, countries.find((c) => c.name === name).rings, { empire: `e${i + 1}`, mode: 'empty' }); });
  assert.deepEqual(check(map), []);
  assert.equal(new Set([...map.regions.values()].flatMap((r) => Object.keys(r.claims))).size, pick.length);
});
