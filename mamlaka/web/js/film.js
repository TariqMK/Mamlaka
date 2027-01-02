// Draws the frames of a video, one after the other, as the page that a PNG shows. Nothing here follows a clock:
// a slow computer needs more time, but the video is the same.
import { emptyMap } from './planar.js';
import { detailPaths, grown, isSmall } from './detail.js';
import { dateText } from './dates.js';
import { EDGE } from './labels.js';
import { cropFrame, labelPlaces, pageParts, pageUnit } from './page.js';
import { layers } from './render.js';
import { textPath } from './text.js';
import { resolveTheme } from './themes.js';
import { clipped, flat, startChange, TIMES, turnOver } from './change.js';

/** The size in pixels. `short` is the short side, such as 1080. The long side is never longer than in a 16:9 video. Video needs even numbers. */
export function filmSize(frame, short) {
  const scale = Math.min(short / Math.min(frame.width, frame.height), (short * 16) / 9 / Math.max(frame.width, frame.height));
  return [frame.width, frame.height].map((side) => Math.max(2, Math.round((side * scale) / 2) * 2));
}
/** How many frames each part of the video has. Only the first and the last date stand still. */
export function filmPlan(dates, change, fps = 30) {
  const plan = { fps, change: Math.round(change * fps), start: Math.round(TIMES.start * fps), end: Math.round(TIMES.end * fps) };
  const frames = plan.start + (dates - 1) * plan.change + plan.end;
  return { ...plan, frames, seconds: frames / fps };
}

/** `docs` has the open project on each of its dates. `date` shows the date on the map. Returns { canvas, prepare(i), draw(change, t), pixels() }. */
export async function startFilm({ docs, view, base, detail, short, date }) {
  const [{ page, empires }] = docs, frame = cropFrame(view, page.crop), theme = resolveTheme(page), k = 1 / pageUnit(frame);
  const [width, height] = filmSize(frame, short), scale = width / frame.width, area = { x: frame.x, y: frame.y, width, height, scale };
  const fine = (detail && isSmall(frame) && detailPaths(view, detail, grown(frame, 0.05), Math.max(width, 4000) / frame.width)) || undefined;
  const canvas = document.createElement('canvas'), context = canvas.getContext('2d', { willReadFrequently: true, alpha: false });
  canvas.width = width; canvas.height = height;
  // The land, the sea and the lines stay the same in the whole video, so they are drawn once.
  const still = layers(view, { map: emptyMap(), empires, base, detail: fine, theme, show: page.show, k });
  const map = { below: await flat(clipped(still.below), area, still.defs), sea: await flat(clipped(still.sea), area, still.defs), above: await flat(clipped(still.above), area, still.defs) };
  const scene = (doc) => ({ map: doc.map, empires, base, page, theme, show: page.show });
  const words = docs.map((doc) => (date ? dateText(doc.dates[doc.at]) : '')), parts = docs.map((doc, i) => pageParts(scene(doc), frame, words[i]));
  const names = docs.map((doc, i) => labelPlaces(view, scene(doc), frame, parts[i])), letters = new Map();

  /** The change from date `i` to the next one. After the last date, nothing changes. */
  async function prepare(i) {
    const pair = [i, Math.min(i + 1, docs.length - 1)], two = (key) => { const [a, b] = pair.map((j) => parts[j][key]); return Promise.all((a === b ? [a] : [a, b]).map((svg) => flat(svg, area))); };
    const change = await startChange({ docs: pair.map((j) => docs[j]), names: pair.map((j) => names[j]), view, base, detail: fine, area, k, clip: true });
    for (const front of change.fronts) if (front) {
      front.canvas = document.createElement('canvas'); front.canvas.width = width; front.canvas.height = height;
      front.context = front.canvas.getContext('2d', { willReadFrequently: true }); front.context.putImageData(front.image, 0, 0);
    }
    return { ...change, pages: await two('page'), dates: date ? await two('date') : [] };
  }
  function drawName({ x, y, rotate, size, name, spacing, curve }, opacity) {
    const key = `${name}|${spacing}|${curve}`;
    if (!letters.has(key)) letters.set(key, new Path2D(textPath(name, theme.font, { spacing, curve, align: 'middle' })));
    const path = letters.get(key), s = (size / 1000) * scale;
    context.setTransform(1, 0, 0, 1, (x - frame.x) * scale, (y - frame.y) * scale); context.rotate((rotate * Math.PI) / 180); context.scale(s, s);
    Object.assign(context, { lineJoin: 'round', strokeStyle: theme.land, fillStyle: theme.text, lineWidth: 150, globalAlpha: EDGE * opacity });
    context.stroke(path); context.globalAlpha = opacity; context.fill(path);
  }
  /** Draw one frame. `t` goes from 0 to 1, and only forward. */
  function draw({ fronts, moves, pages, dates }, t) {
    const put = (picture, opacity = 1) => { if (opacity > 0) { context.globalAlpha = opacity; context.drawImage(picture, 0, 0); } };
    const land = (front) => { if (!front) return; for (const box of front.advance(t)) front.context.putImageData(front.image, 0, 0, ...box); put(front.canvas); };
    context.globalAlpha = 1; context.fillStyle = theme.background; context.fillRect(0, 0, width, height);
    put(map.below); land(fronts[0]); put(map.sea); land(fronts[1]); put(map.above);
    for (const { place, opacity } of moves.at(t)) if (opacity > 0) drawName(place, opacity);
    context.setTransform(1, 0, 0, 1, 0, 0);
    pages.forEach((p, i) => put(p, pages.length === 1 ? 1 : turnOver(t, i === 1)));
    dates.forEach((p, i) => put(p, dates.length === 1 ? 1 : turnOver(t, i === 1) * 2 - 1)); // One goes before the other comes.
    context.globalAlpha = 1;
  }
  return { canvas, width, height, prepare, draw, pixels: () => context.getImageData(0, 0, width, height).data };
}
