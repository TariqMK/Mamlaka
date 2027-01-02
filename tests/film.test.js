// Checks the plan of a video: its size, its length, where the date goes, and that names keep clear of the legend.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as geo from 'd3-geo';
import { geoStitch } from 'd3-geo-projection';
import { addLand, emptyMap, prepareRing } from '../mamlaka/web/js/planar.js';
import { newEmpire } from '../mamlaka/web/js/empires.js';
import { filmPlan, filmSize } from '../mamlaka/web/js/film.js';
import { cropFrame, labelPlaces, newPage, pageParts } from '../mamlaka/web/js/page.js';
import { makeView } from '../mamlaka/web/js/render.js';
import { loadFonts } from '../mamlaka/web/js/text.js';
import { resolveTheme } from '../mamlaka/web/js/themes.js';
import { box } from './helpers.js';

const view = makeView({ ...geo, geoStitch }), ring = [...box(-170, -80, 170, 80)];
const base = { land: [[[...ring, ring[0]].reverse()]], lakes: [], rivers: [], borders: [] };
const land = (...b) => addLand(emptyMap(), prepareRing(box(...b)), { empire: 'e1', mode: 'take', control: 'core' });
const scene = (more, map = land(-40, -20, 40, 20)) => { const page = { ...newPage(), ...more }; return { map, empires: [{ ...newEmpire(1), name: 'Amber Crown' }], base, page, theme: resolveTheme(page) }; };
const frameOf = (s) => cropFrame(view, s.page.crop);
const meets = (a, b) => a.x < b.x + b.width - 1e-9 && b.x < a.x + a.width - 1e-9 && a.y < b.y + b.height - 1e-9 && b.y < a.y + a.height - 1e-9;

before(() => loadFonts(async (name) => { const b = await readFile(new URL(`../mamlaka/web/fonts/${name}`, import.meta.url)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }));

test('every shape gets a usual video size with even numbers', () => {
  const size = (w, h, short = 1080) => filmSize({ width: w, height: h }, short);
  assert.deepEqual([size(16, 9), size(1, 1), size(4, 5), size(9, 16)], [[1920, 1080], [1080, 1080], [1080, 1350], [1080, 1920]]);
  assert.deepEqual([size(16, 9, 2160), size(4, 1)], [[3840, 2160], [1920, 480]]);
  for (let w = 1; w < 9; w += 0.37) for (const [a, b] of [size(w, 3), size(w, 3, 2160)]) assert.ok(a % 2 === 0 && b % 2 === 0 && Math.max(a, b) <= 3840, `${a} × ${b}`);
});

test('the length counts the start, every change and the end, and no stop between them', () => {
  assert.deepEqual(filmPlan(5, 3), { fps: 30, change: 90, start: 21, end: 60, frames: 441, seconds: 14.7 });
  assert.equal(filmPlan(2, 1).frames, 30 + 21 + 60);
});

test('the date has its own corner and touches no other part of the page', () => {
  const corners = ['top-left', 'top', 'top-right', 'bottom-left', 'bottom', 'bottom-right'];
  for (const ratio of [16 / 9, 9 / 16]) for (const title of corners) for (const legend of corners) for (const credit of corners) {
    const crop = { shape: 'custom', at: [0, 0], width: ratio < 1 ? 250 : 800, ratio };
    const s = scene({ title: 'Three crowns', subtitle: 'An invented history', places: { title, legend, credit }, crop }), frame = frameOf(s);
    const { date, boxes } = pageParts(s, frame, 'Treaty of Salt'), mine = boxes.at(-1), where = `${ratio} ${title} ${legend} ${credit}`;
    assert.ok(date.includes('map-date') && boxes.length === 4, where);
    for (const other of boxes.slice(0, -1)) assert.ok(!meets(mine, other), `${where}: the date touches another part`);
    assert.ok(mine.x >= frame.x && mine.x + mine.width <= frame.x + frame.width && mine.y >= frame.y && mine.y + mine.height <= frame.y + frame.height, `${where}: the date is cut off`);
  }
  const s = scene({});
  assert.equal(pageParts(s, frameOf(s)).date, '', 'Only a video shows the date');
});

test('a name goes beside the legend when there is room, and stays when there is not', () => {
  const crop = { shape: 'custom', at: [0, 0], width: 300, ratio: 16 / 9 }, name = (s, parts) => { const [l] = labelPlaces(view, s, frameOf(s), parts); return { ...l, x: l.x - l.width / 2, y: l.y - l.height / 2 }; };
  const open = scene({ crop, legend: false, credit: '' }, land(-50, -28, 20, -5)), free = name(open);
  // A box over the middle of the name. The land on both sides is free.
  const cover = { boxes: [{ x: free.x, y: free.y - 5, width: free.width / 2, height: free.height + 10 }] }, moved = name(open, cover);
  assert.ok(!meets(moved, cover.boxes[0]), 'The name is still behind the box');
  const all = { boxes: [{ x: -2000, y: -2000, width: 9000, height: 9000 }] };
  assert.deepEqual(name(open, all), free);
  const away = { boxes: [{ x: free.x + free.width + 1, y: free.y, width: 5, height: 5 }] };
  assert.deepEqual(name(open, away), free, 'A box that does not touch the name must change nothing');
});
