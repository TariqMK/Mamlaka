// The dates of a project. Every date has its own land and its own places for the names. All else is shared.
// `doc.map` and the labels in `doc.empires` are always those of the open date, `doc.dates[doc.at]`, so the
// tools know nothing about dates. A project without dates has an empty list. Nothing here changes a doc in place.
import { AUTO_LABEL } from './labels.js';
import { GRID, outlines, removeEmpire, ringPoints, X, Y } from './planar.js';

const LAST_YEAR = 99999;
export const isYear = (v) => Number.isInteger(v) && v !== 0 && Math.abs(v) <= LAST_YEAR;
/** Years before the year 1 are below zero: -44 is 44 BCE. There is no year 0. */
export const yearText = (year) => (year < 0 ? `${-year} BCE` : String(year));
export const dateText = ({ year, label }) => label || yearText(year);
/** The years between two dates. There is no year 0, so 1 BCE to 1 is one year. */
export const yearsBetween = (a, b) => b - a - (a < 0 && b > 0 ? 1 : 0);

// The text of a name, and whether it is shown, are the same on every date.
const PLACE = ['at', 'size', 'rotate', 'curve', 'stretch'];
export const placeOf = (label) => Object.fromEntries(PLACE.map((k) => [k, label[k]]));
const AUTO_PLACE = placeOf(AUTO_LABEL);
const samePlace = (a, b) => JSON.stringify(placeOf(a)) === JSON.stringify(placeOf(b));
/** Where each name is, without the names that are placed automatically. */
const namesOf = (empires) => Object.fromEntries(empires.filter((e) => !samePlace(e.label, AUTO_PLACE)).map((e) => [e.id, placeOf(e.label)]));
/** The empires with their names in the places of one date. */
export const withNames = (empires, names) => empires.map((e) => {
  const place = names[e.id] ?? AUTO_PLACE;
  return samePlace(e.label, place) ? e : { ...e, label: { ...e.label, ...place } };
});

/** Put the land and the names that the tools changed back into the list of dates. */
export function settleDates(doc) {
  if (!doc.dates.length) return doc;
  const here = doc.dates[doc.at], names = namesOf(doc.empires);
  if (here.map === doc.map && JSON.stringify(here.names) === JSON.stringify(names)) return doc;
  return { ...doc, dates: doc.dates.with(doc.at, { ...here, map: doc.map, names }) };
}
const open = (doc, dates, at) => ({ ...doc, dates, at, map: dates[at].map, empires: withNames(doc.empires, dates[at].names) });
export function openDate(doc, at) {
  if (at === doc.at || !doc.dates[at]) return doc;
  const now = settleDates(doc);
  return open(now, now.dates, at);
}

const sorted = (dates) => dates.toSorted((a, b) => a.year - b.year);
/** Why this year cannot be used, in words, or an empty text. `own` is the date that is being edited. */
export function yearProblem(doc, year, own = -1) {
  if (!isYear(year)) return 'Type a year, such as 1450.';
  return doc.dates.some((d, i) => i !== own && d.year === year) ? `There is already a date for ${yearText(year)}.` : '';
}
/** Add a date with a copy of the land that is open. The first date only gives the land that is there a year. */
export function addDate(doc, { year, label = '' }) {
  const now = settleDates(doc), date = { year, label, map: now.map, names: namesOf(now.empires) }, dates = sorted([...now.dates, date]);
  return open(now, dates, dates.indexOf(date));
}
export function editDate(doc, at, { year, label }) {
  const now = settleDates(doc), date = { ...now.dates[at], year, label }, dates = sorted(now.dates.with(at, date));
  return { ...now, dates, at: dates.indexOf(at === now.at ? date : now.dates[now.at]) };
}
/** Delete a date and its land. The land stays when it was the only date. */
export function deleteDate(doc, at) {
  const now = settleDates(doc), dates = now.dates.toSpliced(at, 1);
  if (!dates.length) return { ...now, dates, at: 0 };
  if (at !== now.at) return { ...now, dates, at: now.at - (at < now.at ? 1 : 0) };
  return open(now, dates, Math.max(0, at - 1));
}

const hasLand = (map, id) => [...map.regions.values()].some((r) => id in r.claims);
/** On how many dates this empire has land. */
export const datesWithLand = (doc, id) => (doc.dates.length ? settleDates(doc).dates.filter((d) => hasLand(d.map, id)).length : Number(hasLand(doc.map, id)));
/** Delete an empire and its land on every date. */
export function deleteEmpire(doc, id) {
  const now = settleDates(doc), cut = (map) => (hasLand(map, id) ? removeEmpire(map, id) : map);
  const dates = now.dates.map((d) => { const { [id]: _, ...names } = d.names; return { ...d, map: cut(d.map), names }; });
  return { ...now, dates, map: dates[now.at]?.map ?? cut(now.map), empires: now.empires.filter((e) => e.id !== id) };
}

/** True when two docs differ only in what every date shares, such as a colour or the theme. */
export function sameDates(a, b) {
  const [p, q] = [settleDates(a), settleDates(b)];
  return p.map === q.map && p.at === q.at && p.dates.length === q.dates.length && JSON.stringify(namesOf(p.empires)) === JSON.stringify(namesOf(q.empires)) &&
    p.dates.every((d, i) => d.map === q.dates[i].map && d.year === q.dates[i].year && d.label === q.dates[i].label);
}

// ---------------------------------------------------------------- how much land

const CELL = 0.25, COLS = 360 / CELL, ROWS = 180 / CELL;
/** Call `run(row, from, to)` for every row of cells inside some rings of [lon, lat]. The ends are parts of cells. */
function eachRun(rings, run) {
  const rows = new Map();
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      let [ax, ay] = ring[i], [bx, by] = ring[(i + 1) % ring.length];
      if (ay === by) continue;
      if (ay > by) [ax, ay, bx, by] = [bx, by, ax, ay];
      const last = Math.min(ROWS - 1, Math.ceil((by + 90) / CELL - 0.5) - 1);
      for (let r = Math.max(0, Math.ceil((ay + 90) / CELL - 0.5)); r <= last; r++) {
        const lat = (r + 0.5) * CELL - 90;
        if (!rows.has(r)) rows.set(r, []);
        rows.get(r).push((ax + ((lat - ay) / (by - ay)) * (bx - ax) + 180) / CELL);
      }
    }
  }
  for (const [r, xs] of rows) {
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) run(r, Math.max(0, xs[i]), Math.min(COLS, xs[i + 1]));
  }
}

const masks = new WeakMap();
/** For each row, how much land there is to the left of each cell. Any stretch of a row is then fast to measure. */
function landMask(base) {
  if (!masks.has(base)) {
    const cells = new Uint8Array(COLS * ROWS), sums = new Uint16Array((COLS + 1) * ROWS);
    for (const shape of base.land) eachRun(shape, (r, a, b) => cells.fill(1, r * COLS + Math.ceil(a - 0.5), r * COLS + Math.ceil(b - 0.5)));
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) sums[r * (COLS + 1) + c + 1] = sums[r * (COLS + 1) + c] + cells[r * COLS + c];
    masks.set(base, sums);
  }
  return masks.get(base);
}

const measured = new WeakMap();
/**
 * The size of the land of each empire, in square degrees at the equator: { e1: { land, all } }.
 * `all` also counts the sea that was drawn over. Empires share disputed land equally.
 */
export function landSizes(map, base) {
  if (!measured.has(map)) {
    const sums = landMask(base), sizes = {};
    const before = (r, x) => { const c = Math.min(COLS - 1, Math.floor(x)), at = r * (COLS + 1) + c; return sums[at] + (x - c) * (sums[at + 1] - sums[at]); };
    for (const [id, parts] of outlines(map)) {
      let land = 0, all = 0;
      const rings = parts.flatMap((p) => [p.outer, ...p.holes]).map((r) => ringPoints(map, r).map(([x, y]) => [Math.max(-X, Math.min(X, x)) / GRID, Math.max(-Y, Math.min(Y, y)) / GRID]));
      eachRun(rings, (r, a, b) => {
        const size = CELL * CELL * Math.cos((((r + 0.5) * CELL - 90) * Math.PI) / 180);
        land += size * (before(r, b) - before(r, a)); all += size * (b - a);
      });
      const claims = Object.keys(map.regions.get(id).claims);
      for (const e of claims) { const s = (sizes[e] ??= { land: 0, all: 0 }); s.land += land / claims.length; s.all += all / claims.length; }
    }
    measured.set(map, sizes);
  }
  return measured.get(map);
}

/**
 * What changed for each visible empire from one date to the next, the largest change first: { id, name, fill, text, size }.
 * The text is "New", "Gone", or how much the land grew or shrank. Changes below half a percent are left out.
 */
export function landChanges(before, after, empires, base) {
  const [a, b] = [before, after].map((map) => landSizes(map, base)), found = [];
  for (const e of empires.filter((x) => x.visible)) {
    const [old, now] = [a, b].map((sizes) => sizes[e.id]?.[e.trim ? 'land' : 'all'] ?? 0), part = old ? (now - old) / old : 0;
    const text = !old && now ? 'New' : old && !now ? 'Gone' : Math.abs(part) < 0.005 ? '' : part >= 9.95 ? `\u00d7${Math.round(part + 1)}` : `${part > 0 ? '+' : '\u2212'}${Math.round(Math.abs(part) * 100)}%`;
    if (text) found.push({ id: e.id, name: e.name, fill: e.fill, text, size: Math.abs(now - old) });
  }
  return found.sort((x, y) => y.size - x.size);
}
