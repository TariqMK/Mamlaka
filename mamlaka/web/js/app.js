// The interface: tools, pan and zoom, the empire list and its settings, undo, and export.
import { addLand, borderPoints, cutLand, deletePoint, dragTest, empiresAtPoint, GRID, insertPoint, joinNeighbours, MapError, matchingNeighbours, movePoint,
  movePointUnchecked, outlines, prepareRing, regionAt, removeClaim, setControl, splitLand, toGrid } from './planar.js';
import { borderPath, layers, linePath, makeView, patternTransform, PROJECTIONS, regionPath, shapes, swatch, WORLD } from './render.js';
import { CORNERS, CROPS, WORDS, cropFrame, furniture, labelPlaces, pageUnit, pngFile, ratioOf, svgFile } from './page.js';
import { contains, detailPaths, grown, isSmall, unpack } from './detail.js';
import { spun, thinned, throwSpeed, turned } from './globe.js';
import { AUTO_LABEL, drawLabels, inWindow, labelTransform, onLabel } from './labels.js';
import { COLOURS, edgeColour, isTheme, liveTheme, resolveTheme, setVariables, THEMES } from './themes.js';
import { loadFonts, missing, SCRIPTS } from './text.js';
import { readPart } from './load.js';
import { openShortcuts } from './help.js';
import { startLibrary } from './library.js';
import { blankProject, writeProject } from './project.js';
import { dateText, datesWithLand, deleteEmpire, openDate, sameDates, settleDates } from './dates.js';
import { startDateBar } from './datebar.js';
import { startPictures } from './pictures.js';
import { startPlayer } from './player.js';
import { startVideo } from './video.js';
import { BORDER_STYLES, CONTROLS, duplicateEmpire, moveEmpire, newEmpire, PATTERNS } from './empires.js';

const $ = (s) => document.querySelector(s), stage = $('#stage');
const SNAP = 8;

const data = (name) => readPart(`data/${name}.json`, 'json');
const [base, countries] = await Promise.all([data('base-50m'), data('countries'), loadFonts((name) => readPart(`fonts/${name}`, 'arrayBuffer'))]);
$('#help').textContent = 'Click on the map to draw your first border.';

const state = {
  title: '', doc: blankProject().doc, past: [], future: [],
  empire: 'e1', tool: 'pen', effect: 'add', mode: 'take', control: 'core', region: null,
  projection: 'equal-earth', centre: [0, 0], k: 1, x: 0, y: 0, view: null,
};

// ---------------------------------------------------------------- drawing the map

// Each part has its own SVG, so the browser keeps its picture. A change to one empire then
// does not draw the coastline again, which is the slowest part of the map.
const PARTS = ['below', 'middle', 'over', 'whole', 'above', 'words'];
stage.insertAdjacentHTML('beforeend', `<svg width="0" height="0"><defs id="defs"></defs><defs id="patterns"></defs></svg>
  <div id="world">${PARTS.map((id) => `<svg class="part"><g id="${id}"></g></svg>`).join('')}</div><svg id="overlay"></svg>`);
const world = $('#world'), overlay = $('#overlay'), groups = PARTS.map((id) => $(`#${id}`)), parts = groups.map((g) => g.parentNode);
const scene = (doc = state.doc) => {
  const { map, empires, page } = doc;
  return { map, empires, page, base, detail: near?.paths, show: page.show, theme: liveTheme(resolveTheme(page)), k: state.k, live: true };
};
const frame = () => cropFrame(state.view, state.doc.page.crop);

// What the window shows now. Only the parts that changed are drawn again.
let shown = {}, places = [];
function drawBase() { clearTimeout(turnTimer); stopSpin(); state.view = makeView(d3, state.projection, state.centre); shown = {}; near = null; draw(); }

// Small areas use the detailed map. Its file is large, so it is loaded when it is first needed.
let near = null, detail = null, detailLoading = null;
const loadDetail = () => (detailLoading ??= data('base-10m').then((d) => { detail = unpack(d); }, (error) => { detailLoading = null; throw error; }));
/** Draw the land, sea and lines again when the window needs more or less detail, or another part of it. */
function updateDetail() {
  const { w, h, mx, my, x, y, k } = painted, area = { x: -(x + mx) / k, y: -(y + my) / k, width: (w + 2 * mx) / k, height: (h + 2 * my) / k };
  if (!isSmall({ width: w / k, height: h / k })) { if (near) { near = null; drawGround(); } return; }
  if (gliding && (!near || contains(near.area, area))) return; // New detail takes time, so it waits for the end of the zoom.
  if (!detail) {
    loadDetail().then(updateDetail, (error) => window.logLine('warning', 'map', `The detailed map could not be loaded. ${error.message}`));
    return;
  }
  const sharp = k * devicePixelRatio;
  if (near && contains(near.area, area) && sharp < near.k * 2 && sharp > near.k / 4) return;
  const started = performance.now(), wide = grown(area, 0.15);
  near = { area: wide, k: sharp, paths: detailPaths(state.view, detail, wide, sharp) };
  drawGround();
  const took = performance.now() - started;
  if (took > 300) window.logLine('warning', 'map', `The detailed map was slow: ${Math.round(took)} ms`);
}
function drawGround(l = layers(state.view, { ...scene(), empires: [] })) { $('#defs').innerHTML = l.defs; $('#below').innerHTML = l.below; $('#over').innerHTML = l.sea; $('#above').innerHTML = l.above; }
function drawLand(l) { $('#patterns').innerHTML = l.patterns; $('#middle').innerHTML = l.empires; $('#whole').innerHTML = l.untrimmed; }
function draw() {
  const { map, empires, page } = state.doc, theme = resolveTheme(page), ground = JSON.stringify([page.show, theme.lines]), colours = JSON.stringify(theme);
  if (colours !== shown.colours) setVariables(document.documentElement.style, theme);
  if (ground !== shown.ground || map !== shown.map || empires !== shown.empires) {
    const l = layers(state.view, scene());
    if (ground !== shown.ground) drawGround(l);
    drawLand(l);
  }
  shown = { ground, colours, map, empires };
  drawWords(); drawOverlay();
}
const placesOf = (s, f) => labelPlaces(state.view, s, f).map((l) => inWindow(l, state.k / fitZoom(f), pageUnit(f)));
function drawWords() {
  const s = scene(), f = frame();
  turning = null;
  places = placesOf(s, f);
  $('#words').innerHTML = `<g id="labels">${drawLabels(places, s.theme)}</g>${furniture(s, f)}`;
}
/** Change the size of the names after a zoom. */
function sizeWords() {
  const f = frame(), zoomed = state.k / fitZoom(f), unit = pageUnit(f);
  places = places.map((l) => inWindow(l, zoomed, unit));
  for (const l of places) $(`#label-${l.id}`).setAttribute('transform', labelTransform(l));
}
/** Draw the empires again after a cancelled drag, which changed their shapes directly. */
function drawEmpires() { shown.map = null; draw(); }

// Redrawing every line for each frame is slow. While the map moves, slide and stretch the last
// picture, which is larger than the window. Draw it sharp again when the movement stops.
let painted = null, settleTimer;
let gliding = 0, toZoom = 0, glideAt = null, glideSmooth = false; // See glide().
const worldTransform = () => `translate(${state.x} ${state.y}) scale(${state.k})`;
function place() {
  clearTimeout(settleTimer);
  const { clientWidth: w, clientHeight: h } = stage, p = painted;
  if (p && p.w === w && p.h === h) {
    const f = state.k / p.k, x = state.x + p.mx - f * (p.mx + p.x), y = state.y + p.my - f * (p.my + p.y);
    const covers = x <= p.mx && y <= p.my && x + f * (w + 2 * p.mx) >= w + p.mx && y + f * (h + 2 * p.my) >= h + p.my;
    if (covers && f < 2.5) {
      for (const svg of parts) svg.style.transform = `translate(${x}px, ${y}px) scale(${f})`;
      settleTimer = setTimeout(settle, f === 1 ? 120 : 200);
      drawOverlay();
      return;
    }
  }
  settle();
}
function settle() {
  clearTimeout(settleTimer);
  const { clientWidth: w, clientHeight: h } = stage, mx = Math.round(w * 0.3), my = Math.round(h * 0.3);
  painted = { w, h, mx, my, x: state.x, y: state.y, k: state.k };
  for (const svg of parts) Object.assign(svg.style, { left: `${-mx}px`, top: `${-my}px`, width: `${w + 2 * mx}px`, height: `${h + 2 * my}px`, transform: 'none' });
  for (const g of groups) g.setAttribute('transform', `translate(${state.x + mx} ${state.y + my}) scale(${state.k})`);
  for (const p of document.querySelectorAll('#patterns .map-pattern')) p.setAttribute('patternTransform', patternTransform(state.k, p.dataset.turn));
  updateDetail(); sizeWords();
  drawOverlay();
}

// A new side of the globe needs new shapes. While it turns, draw a light map for each frame.
// Draw the complete map when the movement stops.
let turnTimer, turning = null; // The names, each with its place on the globe.
function turnGlobe(from, to) {
  const half = WORLD / 2, spot = (p) => { const [x, y] = inWorld(p); return [x / half - 1, 1 - y / half]; };
  return turnTo(turned(state.centre, spot(from), spot(to)));
}
/** Show another side of the globe. Gives false when the crop frame would go out of view. */
function turnTo(centre) {
  const { crop } = state.doc.page, view = makeView(d3, 'globe', centre);
  if (crop.shape !== 'world' && state.view.faces(crop.at) && !view.faces(crop.at)) { say('The middle of the crop frame must stay in view.'); return false; }
  turning ??= places.map((l) => ({ ...l, place: state.view.projection.invert([l.x, l.y]) }));
  state.centre = centre; state.view = view; near = null; shown = {};
  const f = frame(), zoomed = state.k / fitZoom(f), unit = pageUnit(f), light = makeView(d3, 'globe', centre);
  // Only the part in the window, and a little more so that the cut edge is not seen.
  light.projection.precision(0.3).clipExtent([inWorld([-60, -60]), inWorld([stage.clientWidth + 60, stage.clientHeight + 60])]);
  const l = layers(light, { ...scene(), base: thinned(base, zoomed < 2 ? 0.2 : 0.06) });
  drawGround(l); drawLand(l);
  places = turning.filter((t) => view.faces(t.place)).map((t) => { const [x, y] = view.projection(t.place); return inWindow({ ...t, x, y }, zoomed, unit); });
  $('#labels').innerHTML = drawLabels(places, scene().theme);
  $('#map-page').setAttribute('transform', `translate(${f.x} ${f.y}) scale(${unit})`);
  drawOverlay(); drawCentre(); library.changed();
  clearTimeout(turnTimer); turnTimer = setTimeout(() => { drawBase(); updateDetail(); }, 150);
  return true;
}
// Let go of the globe while it turns, and it spins on for a moment. A harder throw goes further.
let spinning = 0;
function spin(speed) {
  let last = performance.now();
  const step = (now) => {
    const next = spun(state.centre, speed, Math.max(0, now - last));
    last = now; speed = next.speed;
    spinning = turnTo(next.centre) && speed ? requestAnimationFrame(step) : 0;
  };
  spinning = requestAnimationFrame(step);
}
function stopSpin() { cancelAnimationFrame(spinning); spinning = 0; }
// Everything that the user does next stops the spin, so that the map is still.
// A key that is still held, such as Space for the drag, does not count.
for (const type of ['pointerdown', 'wheel', 'keydown']) addEventListener(type, (e) => { if (!e.repeat) stopSpin(); }, { capture: true, passive: true });
/** The zoom that shows the whole page. */
const fitZoom = (f) => Math.min(stage.clientWidth / f.width, stage.clientHeight / f.height) * (state.doc.page.crop.shape === 'world' ? 0.99 : 0.9);
function fit() {
  stopGlide();
  const { clientWidth: w, clientHeight: h } = stage;
  const f = frame();
  state.k = fitZoom(f);
  state.x = w / 2 - (f.x + f.width / 2) * state.k; state.y = h / 2 - (f.y + f.height / 2) * state.k;
  place();
}

/** A place on the far side of the globe is nowhere on the screen: NaN is never near the mouse or in the window. */
const toScreen = (gridPoint) => {
  const at = [gridPoint[0] / GRID, gridPoint[1] / GRID], p = state.view.faces(at) ? state.view.projection(at) : [NaN, NaN];
  return [p[0] * state.k + state.x, p[1] * state.k + state.y];
};
/** Longitude and latitude under the pointer, or null outside the world. */
function toLonLat([sx, sy]) {
  const at = [(sx - state.x) / state.k, (sy - state.y) / state.k], p = state.view.projection.invert(at);
  if (!p || !p.every(Number.isFinite) || at[1] < 0 || at[1] > state.view.height) return null;
  const back = state.view.projection(p);
  return Math.hypot(back[0] - at[0], back[1] - at[1]) < 0.01 ? p : null;
}
const pointer = (e) => { const r = stage.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };

// Points of the selected region that are on screen.
function handles() {
  const { map } = state.doc, { clientWidth: w, clientHeight: h } = stage, found = [], seen = new Set();
  if (state.tool !== 'select' || !state.region || !map.regions.has(state.region)) return found;
  const push = (ref, p) => {
    const [x, y] = toScreen(p);
    if (x > -5 && y > -5 && x < w + 5 && y < h + 5) found.push({ ref, x, y });
  };
  for (const b of map.borders.values()) {
    if (b.left !== state.region && b.right !== state.region) continue;
    for (const n of [b.from, b.to]) if (!seen.has(n)) { seen.add(n); push({ node: n }, map.nodes.get(n)); }
    b.points.forEach((p, index) => push({ border: b.id, index }, p));
  }
  return found.length > 1500 ? [] : found;
}
const sameRef = (a, b) => a && b && a.node === b.node && a.border === b.border && a.index === b.index;
let overLabel = null; // The name under the mouse.
let sketch = [], hover = null, chosen = null, visibleHandles = [];

function drawOverlay() {
  visibleHandles = handles();
  let html = drawCrop();
  const boxed = (l) => state.tool === 'select' && (l.id === overLabel || (state.labelling && l.id === state.empire));
  for (const label of places.filter(boxed)) html += `<g transform="${worldTransform()} ${labelTransform({ ...label, size: 1000 })}"><rect class="label-box" vector-effect="non-scaling-stroke" x="${-label.width / 2 - label.size * 0.2}" y="${-label.height / 2 - label.size * 0.2}" width="${label.width + label.size * 0.4}" height="${label.height * (1 + Math.abs(label.curve) * 0.4) + label.size * 0.4}"/></g>`;
  html += visibleHandles.map((h) => `<circle cx="${h.x}" cy="${h.y}" r="${h.ref.node ? 4.5 : 3.5}" class="${h.ref.node ? 'node' : ''} ${sameRef(h.ref, chosen) ? 'chosen' : ''}"/>`).join('');
  if (sketch.length) {
    const points = (hover ? [...sketch, hover] : sketch).map(toGrid);
    // Show the short way across the 180 degree line.
    for (let i = 1; i < points.length; i++) {
      while (points[i][0] - points[i - 1][0] > 180 * GRID) points[i][0] -= 360 * GRID;
      while (points[i][0] - points[i - 1][0] < -180 * GRID) points[i][0] += 360 * GRID;
    }
    html += `<g transform="${worldTransform()}"><path vector-effect="non-scaling-stroke" d="${linePath(state.view, points)}"/></g>`;
    html += sketch.length < 200 ? sketch.filter(state.view.faces).map((p) => { const [x, y] = toScreen(toGrid(p)); return `<circle cx="${x}" cy="${y}" r="3"/>`; }).join('') : '';
  }
  if (cursor) { const [x, y] = cursor, d = `M${x - 12} ${y}H${x - 3}M${x + 3} ${y}H${x + 12}M${x} ${y - 12}V${y - 3}M${x} ${y + 3}V${y + 12}`; html += `<path class="crosshair back" d="${d}"/><path class="crosshair" d="${d}"/>`; }
  overlay.innerHTML = html;
}

// ---------------------------------------------------------------- changes, undo and redo

let beforePreview = null;
/** Show a change while a slider or colour moves. The next setDoc makes it one undo step. */
function preview(doc) { beforePreview ??= state.doc; state.doc = doc; onFrame(() => { draw(); drawKeys(); }); }
/** Each undo step keeps the project before and after it. Opening another date is not a step. */
function setDoc(doc) {
  const before = beforePreview ?? state.doc, after = settleDates(doc);
  state.past.push({ before, after }); beforePreview = null; state.future = [];
  if (state.past.length > 500) state.past.shift();
  state.doc = after; refresh(); library.changed();
}
const dropPreview = () => { if (beforePreview) { state.doc = beforePreview; beforePreview = null; } };
function travel(from, to, side) {
  dropPreview();
  if (!from.length) return;
  const change = from.pop(), { at } = state.doc, doc = change[side];
  to.push(change);
  // Show the date that changed. A change of something that all dates share, such as a colour, stays on the open date.
  const shared = sameDates(change.before, change.after);
  state.doc = shared ? openDate(doc, at) : doc; refresh(); library.changed();
  say(!shared && state.doc.at !== at && state.doc.dates.length ? `Now at ${dateText(state.doc.dates[state.doc.at])}.` : '');
}
/** Open another date. A drawing that is not finished belongs to the old date, so it is cancelled. */
function goToDate(at) {
  if (at === state.doc.at) return;
  dropPreview(); action = null; sketch = []; hover = null; chosen = null; state.region = null;
  stage.classList.remove('panning'); overlay.classList.remove('bad');
  state.doc = openDate(state.doc, at); refresh(); say('');
}
const undo = () => travel(state.past, state.future, 'before'), redo = () => travel(state.future, state.past, 'after');

let statusTimer;
function say(message, keep) {
  $('#status').textContent = message;
  clearTimeout(statusTimer);
  if (!keep) statusTimer = setTimeout(() => { $('#status').textContent = ''; }, 5000);
}
/** Run one map operation. A refused operation changes nothing and explains itself. */
function change(operation) {
  const started = performance.now(), how = `${state.tool}, ${state.effect}, ${state.mode}, ${state.control}`;
  try {
    const map = operation(state.doc.map);
    setDoc({ ...state.doc, map });
    window.logLine('info', 'map', `Changed (${how}): ${map.regions.size} regions, ${Math.round(performance.now() - started)} ms`);
    $('#help').hidden = true; say('');
    return true;
  } catch (error) {
    if (!(error instanceof MapError)) throw error;
    window.logLine('warning', 'map', `Refused (${how}): ${error.message}`);
    say(error.message.startsWith('The map check failed') ? 'Borders cannot cross or touch here. Nothing was changed.' : error.message);
    return false;
  }
}
const empireOf = (id) => state.doc.empires.find((x) => x.id === id);
const isProtected = (id) => { const e = empireOf(id); return !!e && (e.locked || !e.visible); };
/** Locked and hidden empires keep their land, also when a neighbour's border is moved. */
function pointIsFree(ref) {
  const id = [...empiresAtPoint(state.doc.map, ref)].find(isProtected);
  if (id) say(`This border belongs to ${empireOf(id).name}, which is ${empireOf(id).locked ? 'locked' : 'hidden'}.`);
  return !id;
}
function currentEmpire() {
  const e = empireOf(state.empire);
  if (!e) { say('Add an empire first.'); return null; }
  if (e.locked || !e.visible) { say(`${e.name} is ${e.locked ? 'locked' : 'hidden'}.`); return null; }
  return e;
}
function applyRings(rings) {
  const e = currentEmpire();
  if (!e) return false;
  return change((map) => (state.effect === 'cut' ? cutLand(map, rings, { empire: e.id })
    : addLand(map, rings, { empire: e.id, mode: state.mode, control: state.control, isProtected })));
}
function finishSketch() {
  const points = sketch;
  cancelSketch();
  if (state.tool === 'split') {
    const e = currentEmpire();
    if (e) change((map) => splitLand(map, points, { empire: e.id }));
    return;
  }
  try { applyRings(prepareRing(points)); } catch (error) {
    if (!(error instanceof MapError)) throw error;
    say(error.message);
  }
}
function cancelSketch() { sketch = []; hover = null; drawOverlay(); }

// ---------------------------------------------------------------- snapping and simplifying

/** The nearest existing point, or else the nearest place on a border, within reach of the pointer. */
function snap(screen, event) {
  const plain = toLonLat(screen);
  if (!plain || event.altKey) return plain;
  const { map } = state.doc, reach = 2 * SNAP;
  let point = null, pointAt = SNAP, line = null, lineAt = SNAP;
  const g = toGrid(plain), near = [[-reach, 0], [reach, 0], [0, reach], [0, -reach]]
    .map(([dx, dy]) => toLonLat([screen[0] + dx, screen[1] + dy])).filter(Boolean).map(toGrid);
  const span = Math.max(...near.map((p) => Math.max(Math.abs(p[0] - g[0]), Math.abs(p[1] - g[1])) % (180 * GRID)), 1);
  for (const b of map.borders.values()) {
    const points = borderPoints(map, b);
    for (let i = 1; i < points.length; i++) {
      const p = points[i - 1], q = points[i];
      if (Math.min(p[0], q[0]) > g[0] + span || Math.max(p[0], q[0]) < g[0] - span ||
          Math.min(p[1], q[1]) > g[1] + span || Math.max(p[1], q[1]) < g[1] - span) continue;
      const a = toScreen(p), c = toScreen(q);
      for (const [s, at] of [[a, p], [c, q]]) {
        const d = Math.hypot(s[0] - screen[0], s[1] - screen[1]);
        if (d < pointAt) { pointAt = d; point = at; }
      }
      const dx = c[0] - a[0], dy = c[1] - a[1], t = ((screen[0] - a[0]) * dx + (screen[1] - a[1]) * dy) / (dx * dx + dy * dy || 1);
      if (t <= 0 || t >= 1) continue;
      const d = Math.hypot(a[0] + t * dx - screen[0], a[1] + t * dy - screen[1]);
      if (d < lineAt) { lineAt = d; line = [p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]; }
    }
  }
  const hit = point ?? line;
  return hit ? [hit[0] / GRID, hit[1] / GRID] : plain;
}

/** Drop points that change a drawn line by less than `tolerance` pixels. */
export function simplify(points, tolerance) {
  const keep = new Uint8Array(points.length), stack = [[0, points.length - 1]];
  keep[0] = keep[points.length - 1] = 1;
  while (stack.length) {
    const [i, j] = stack.pop(), [ax, ay] = points[i], [bx, by] = points[j], length = Math.hypot(bx - ax, by - ay);
    let worst = tolerance, at = -1;
    for (let k = i + 1; k < j; k++) {
      const [x, y] = points[k];
      const d = length ? Math.abs((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / length : Math.hypot(x - ax, y - ay);
      if (d > worst) { worst = d; at = k; }
    }
    if (at > 0) { keep[at] = 1; stack.push([i, at], [at, j]); }
  }
  return points.filter((_, i) => keep[i]);
}

// ---------------------------------------------------------------- pointer

let action = null, space = false;

function zoom(factor, [x, y]) {
  const k = Math.max(0.3, Math.min(400, state.k * factor)), f = k / state.k;
  state.x = x - (x - state.x) * f; state.y = y - (y - state.y) * f; state.k = k;
  place();
}
// One notch of a mouse wheel is a large step, so the map glides there over several frames.
// A touchpad sends many small steps, which need no help. Both move the map once for each frame.
const GLIDE = 45, calm = matchMedia('(prefers-reduced-motion: reduce)');
function glide(amount, at, smooth) {
  toZoom += amount; glideAt = at; glideSmooth = smooth && !calm.matches;
  if (gliding) return;
  let last = null;
  const step = (now) => {
    const part = glideSmooth ? 1 - Math.exp(-(last === null ? 16 : now - last) / GLIDE) : 1, all = Math.abs(toZoom * (1 - part)) < 0.002;
    const amount = all ? toZoom : toZoom * part;
    last = now; toZoom -= amount;
    gliding = all ? 0 : requestAnimationFrame(step); // First, because the last step may draw the detailed map.
    zoom(Math.exp(amount), glideAt);
  };
  gliding = requestAnimationFrame(step);
}
function stopGlide() { cancelAnimationFrame(gliding); gliding = 0; toZoom = 0; stopSpin(); }
stage.addEventListener('wheel', (e) => {
  e.preventDefault();
  glide(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0025), pointer(e), Math.abs(e.deltaY) >= 50);
}, { passive: false });

// The mouse and the keyboard crosshair both use press, move and release.
let cursor = null, lastPointer = null;
stage.addEventListener('pointerdown', (e) => {
  const at = pointer(e);
  cursor = null; stopGlide();
  if (e.button === 1 || space) { action = { kind: 'pan', at }; stage.classList.add('panning'); }
  else if (e.button === 0) press(at, e);
  if (action) stage.setPointerCapture(e.pointerId);
});
function press(at, e) {
  if (state.tool === 'freehand') { action = { kind: 'freehand', points: [at] }; return; }
  if (state.tool === 'pen' || state.tool === 'split') {
    const p = snap(at, e);
    if (p && e.detail < 2) { sketch.push(p); drawOverlay(); }
    return;
  }
  if (state.tool === 'crop') {
    const grip = cropGrip(at);
    action = grip ? { kind: 'crop', grip, from: at, frame: frame() } : { kind: 'pan', at };
    return;
  }
  const lonlat = toLonLat(at);
  if (state.tool === 'country') {
    const g = lonlat && toGrid(lonlat), c = g && countries.find((x) => insideRings(x.rings, g));
    if (c) { if (applyRings(c.rings)) say(`${state.effect === 'cut' ? 'Cut' : 'Added'} ${c.name}.`); } else say('There is no country here.');
    return;
  }
  const handle = nearestHandle(at);
  chosen = handle?.ref ?? null;
  const label = !handle && labelAt(at);
  if (label) {
    if (empireOf(label.id).locked) { say(`${empireOf(label.id).name} is locked.`); return; }
    state.region = null; state.labelling = true; selectEmpire(label.id);
    action = { kind: 'label', label: { ...label }, from: at, to: null };
    drawOverlay();
    return;
  }
  if (handle && !pointIsFree(handle.ref)) { drawOverlay(); return; }
  if (handle) {
    action = { kind: 'drag', ref: handle.ref, from: at, to: null, before: state.doc.map };
   
  } else {
    const id = lonlat ? regionAt(state.doc.map, toGrid(lonlat)) : null;
    const owners = id ? state.doc.empires.filter((x) => x.visible && x.id in state.doc.map.regions.get(id).claims) : [];
    state.region = owners.length ? id : null; state.labelling = false;
    if (owners.length && !owners.some((x) => x.id === state.empire)) selectEmpire(owners[0].id);
    drawOptions();
    action = { kind: 'pan', at };
  }
  drawOverlay();
}
const labelAt = (at) => places.findLast((l) => onLabel(l, inWorld(at), 4 / state.k));
/** Show that the name under the mouse can be dragged. */
function showGrip(at) {
  const label = at && state.tool === 'select' && !space && !nearestHandle(at) ? labelAt(at) : null, id = label && !empireOf(label.id).locked ? label.id : null;
  if (id === overLabel) return;
  overLabel = id; stage.classList.toggle('over-label', !!id); drawOverlay();
}
const nearestHandle = (at) => visibleHandles.map((h) => ({ ...h, d: Math.hypot(h.x - at[0], h.y - at[1]) }))
  .filter((h) => h.d < 9).sort((a, b) => a.d - b.d)[0];
function insideRings(rings, [px, py]) {
  let inside = false;
  for (const ring of rings) ring.forEach(([ax, ay], i) => {
    const [bx, by] = ring[(i + 1) % ring.length];
    if ((ax <= px) !== (bx <= px) && ay + ((px - ax) / (bx - ax)) * (by - ay) > py) inside = !inside;
  });
  return inside;
}

const inWorld = ([x, y]) => [(x - state.x) / state.k, (y - state.y) / state.k];
function moveLabel(screen) {
  const { label, from } = action, x = label.x + (screen[0] - from[0]) / state.k, y = label.y + (screen[1] - from[1]) / state.k;
  const at = toLonLat([x * state.k + state.x, y * state.k + state.y]);
  if (!at) return; // A label stays on the world.
  action.to = at.map((v) => Math.round(v * 1e5) / 1e5);
  Object.assign(places.find((l) => l.id === label.id), { x, y });
  $(`#label-${label.id}`).setAttribute('transform', labelTransform({ ...label, x, y }));
  drawOverlay();
}

// ---------------------------------------------------------------- crop frame

const setPage = (values) => ({ ...state.doc, page: { ...state.doc.page, ...values } });
const cropOf = (f, shape) => {
  const at = state.view.projection.invert([f.x + f.width / 2, f.y + f.height / 2]), back = at && state.view.projection(at);
  if (!back || back[1] < 0 || back[1] > state.view.height || Math.hypot(back[0] - f.x - f.width / 2, back[1] - f.y - f.height / 2) > 0.01) return null;
  return { shape, at: at.map((v) => Math.round(v * 1e5) / 1e5), width: f.width, ratio: f.width / f.height };
};
const screenBox = (f) => [f.x * state.k + state.x, f.y * state.k + state.y, (f.x + f.width) * state.k + state.x, (f.y + f.height) * state.k + state.y];
function drawCrop() {
  const { shape } = state.doc.page.crop, editing = state.tool === 'crop';
  if (shape === 'world') return '';
  const [x0, y0, x1, y1] = screenBox(frame()), { clientWidth: w, clientHeight: h } = stage, box = `M${x0} ${y0}H${x1}V${y1}H${x0}Z`;
  return `<path class="outside" fill-rule="evenodd" d="M-10 -10H${w + 10}V${h + 10}H-10Z${box}"/><path class="crop" d="${box}"/>${editing
    ? [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => `<rect class="corner" x="${x - 4}" y="${y - 4}" width="8" height="8" rx="1"/>`).join('') : ''}`;
}
/** The corner under the pointer as [x, y], each 0 or 1, or 'move' inside the frame. */
function cropGrip([x, y]) {
  if (state.doc.page.crop.shape === 'world') return null;
  const [x0, y0, x1, y1] = screenBox(frame());
  const corner = [[0, 0], [1, 0], [1, 1], [0, 1]].find(([i, j]) => Math.hypot(x - (i ? x1 : x0), y - (j ? y1 : y0)) < 14);
  return corner ?? (x > x0 && x < x1 && y > y0 && y < y1 ? 'move' : null);
}
function dragCrop(screen) {
  const { grip, from, frame: f } = action, { shape } = state.doc.page.crop, dx = (screen[0] - from[0]) / state.k, dy = (screen[1] - from[1]) / state.k;
  let next;
  if (grip === 'move') next = { ...f, x: f.x + dx, y: f.y + dy };
  else {
    const [right, low] = grip, limit = (v) => Math.max(8, Math.min(1.5 * WORLD, v));
    let width = limit(f.width + (right ? dx : -dx)), height = limit(f.height + (low ? dy : -dy));
    if (shape !== 'custom') { width = limit(Math.max(width, (height * f.width) / f.height)); height = (width * f.height) / f.width; }
    else { width = Math.min(width, height * 5); height = Math.min(height, width * 5); }
    next = { x: right ? f.x : f.x + f.width - width, y: low ? f.y : f.y + f.height - height, width, height };
  }
  const crop = cropOf(next, shape);
  if (crop) preview(setPage({ crop })); else say('The middle of the frame must stay on the world.');
}
/** A frame around all empires on the map, or around the window when there are none. */
function frameFor(shape, ratio) {
  const { map, empires } = state.doc, seen = new Set(empires.filter((e) => e.visible).map((e) => e.id)), drawn = shapes(state.view, map).regions;
  let box = null;
  for (const [id, { claims }] of map.regions) {
    if (!Object.keys(claims).some((e) => seen.has(e))) continue;
    for (const p of drawn.get(id).match(/-?[\d.]+,-?[\d.]+/g) ?? []) {
      const [x, y] = p.split(',').map(Number);
      box = box ? [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)] : [x, y, x, y];
    }
  }
  const [a, b] = [inWorld([0, 0]), inWorld([stage.clientWidth, stage.clientHeight])];
  const [x0, y0, x1, y1] = box ?? [Math.max(0, a[0]), Math.max(0, a[1]), Math.min(WORLD, b[0]), Math.min(state.view.height, b[1])];
  const room = box ? 1.3 : 0.9, width = Math.max(8, (x1 - x0) * room, (y1 - y0) * room * ratio);
  const centre = [(x0 + x1) / 2, (y0 + y1) / 2], f = { width, height: width / ratio };
  return cropOf({ ...f, x: centre[0] - f.width / 2, y: centre[1] - f.height / 2 }, shape) ?? { shape, at: state.centre, width, ratio };
}
function chooseCrop(shape) {
  const { crop } = state.doc.page;
  if (shape === crop.shape) return;
  const ratio = shape === 'world' || shape === 'custom' ? crop.ratio : ratioOf(shape);
  // Keep the area that the user already chose. The first frame goes around the empires.
  const next = shape === 'world' ? { ...crop, shape } : crop.shape === 'world' ? frameFor(shape, ratio) : { ...crop, shape, ratio, width: crop.width * Math.sqrt(ratio / crop.ratio) };
  setDoc(setPage({ crop: next })); fit();
}

/** Show a dragged point at once. Only the shapes that use it are drawn again. */
function dragTo(screen) {
  const lonlat = toLonLat(screen);
  if (!lonlat) return;
  const map = movePointUnchecked(action.before, action.ref, toGrid(lonlat));
  action.to = toGrid(lonlat);
  const regions = new Set();
  for (const [id, b] of map.borders) {
    const moved = b !== action.before.borders.get(id) || [b.from, b.to].some((n) => map.nodes.get(n) !== action.before.nodes.get(n));
    if (!moved) continue;
    world.querySelector(`[data-border="${id}"]`)?.setAttribute('d', borderPath(state.view, map, b));
    regions.add(b.left).add(b.right);
  }
  for (const id of regions) if (id) world.querySelector(`[data-region="${id}"]`)?.setAttribute('d', regionPath(state.view, map, id, outlines(action.before)));
  action.fits ??= dragTest(action.before, action.ref);
  action.bad = !action.fits(action.to);
  overlay.classList.toggle('bad', action.bad);
  const dot = overlay.querySelector('.chosen');
  dot?.setAttribute('cx', screen[0]); dot?.setAttribute('cy', screen[1]);
}

let frameWaiting = null;
const onFrame = (work) => {
  if (!frameWaiting) requestAnimationFrame(() => { const w = frameWaiting; frameWaiting = null; w(); });
  frameWaiting = work;
};
stage.addEventListener('pointermove', (e) => {
  lastPointer = pointer(e);
  if (cursor && !action) { cursor = null; drawOverlay(); }
  move(lastPointer, e);
});
function move(at, e) {
  if (!action) {
    if (sketch.length) { const p = snap(at, e); onFrame(() => { hover = sketch.length ? p : null; drawOverlay(); }); }
    else showGrip(at);
  } else if (action.kind === 'pan' && (action.turns ??= state.projection === 'globe' && !!toLonLat(action.at))) {
    // A drag on the globe turns it. A drag beside it moves it, as on the other maps.
    const pan = action;
    onFrame(() => {
      if (action !== pan) return;
      turnGlobe(pan.at, at); pan.at = at;
      pan.path = [...(pan.path ?? []).slice(-20), { time: performance.now(), centre: state.centre }];
    });
  } else if (action.kind === 'pan') {
    state.x += at[0] - action.at[0]; state.y += at[1] - action.at[1]; action.at = at;
    onFrame(place);
  } else if (action.kind === 'freehand') {
    const all = e.getCoalescedEvents?.() ?? [];
    for (const c of all.length ? all : [e]) action.points.push(pointer(c));
    const points = action.points;
    onFrame(() => { overlay.innerHTML = `<path d="M${points.map((p) => p.join(',')).join('L')}"/>`; });
  } else if (action.kind === 'drag' && Math.hypot(at[0] - action.from[0], at[1] - action.from[1]) > 2) {
    onFrame(() => { if (action?.kind === 'drag') dragTo(at); });
  } else if (action.kind === 'label' && Math.hypot(at[0] - action.from[0], at[1] - action.from[1]) > 2) {
    onFrame(() => { if (action?.kind === 'label') moveLabel(at); });
  } else if (action.kind === 'crop') dragCrop(at);
}
stage.addEventListener('pointerup', (e) => release(e));
stage.addEventListener('pointerleave', () => { if (!action) showGrip(null); });
function release(e) {
  const done = action;
  action = null; stage.classList.remove('panning'); overlay.classList.remove('bad');
  if (done?.kind === 'freehand') {
    const line = simplify(done.points, 0.8), last = line.length - 1;
    sketch = line.map((p, i) => (i === 0 || i === last ? snap(p, e) : toLonLat(p))).filter(Boolean);
    if (sketch.length > 2) finishSketch(); else cancelSketch();
  } else if (done?.kind === 'drag' && done.to) {
    if (!change((map) => movePoint(map, done.ref, done.to))) drawEmpires();
  } else if (done?.kind === 'label' && done.to) setDoc(editLabel(done.label.id, { at: done.to }));
  else if (done?.kind === 'crop' && beforePreview) setDoc(state.doc);
  else if (done?.path && !calm.matches) { const speed = throwSpeed(done.path, performance.now()); if (speed) spin(speed); }
}
stage.addEventListener('pointercancel', () => { action = null; stage.classList.remove('panning'); dropPreview(); drawEmpires(); });
stage.addEventListener('dblclick', (e) => {
  if (sketch.length) finishSketch(); else addPointAt(pointer(e));
});
/** Add a point where the border of the selected region was double-clicked. */
function addPointAt(at) {
  if (state.tool !== 'select' || !state.region) return;
  const { map } = state.doc;
  let best = null, reach = SNAP;
  for (const b of map.borders.values()) {
    if (b.left !== state.region && b.right !== state.region) continue;
    const s = borderPoints(map, b).map(toScreen);
    for (let i = 1; i < s.length; i++) {
      const [ax, ay] = s[i - 1], dx = s[i][0] - ax, dy = s[i][1] - ay;
      const t = Math.max(0, Math.min(1, ((at[0] - ax) * dx + (at[1] - ay) * dy) / (dx * dx + dy * dy || 1)));
      const d = Math.hypot(ax + t * dx - at[0], ay + t * dy - at[1]);
      if (d < reach) { reach = d; best = { border: b.id, index: i - 1 }; }
    }
  }
  const p = toLonLat(at);
  if (best && p && pointIsFree({ border: best.border, index: Math.min(best.index, map.borders.get(best.border).points.length - 1) }) && change((m) => insertPoint(m, best.border, best.index, toGrid(p)))) { chosen = best; drawOverlay(); }
}

/** Move the crosshair. Near the edge the map moves instead, unless something is picked up. */
function moveCursor(dx, dy, e) {
  const { clientWidth: w, clientHeight: h } = stage, inside = (v, size) => Math.max(24, Math.min(size - 24, v));
  if (!cursor) cursor = (lastPointer ?? [w / 2, h / 2]).map((v, i) => inside(v, [w, h][i]));
  else {
    const x = inside(cursor[0] + dx, w), y = inside(cursor[1] + dy, h);
    if (!action) { state.x -= cursor[0] + dx - x; state.y -= cursor[1] + dy - y; place(); }
    cursor = [x, y];
  }
  if (action || sketch.length) move(cursor, e);
  drawOverlay();
}
/** Space: click at the crosshair. Things that the mouse drags are picked up, then put down. */
function pressCursor(e) {
  if (action) { const { kind } = action; release(e); drawOverlay(); if (kind !== 'freehand') say('Put down.'); return; }
  press(cursor, { altKey: e.altKey, detail: 1 });
  if (action?.kind === 'pan') action = null;
  if (action) say(action.kind === 'freehand' ? 'Drawing. Move with the arrow keys. Press Space to finish.' : 'Picked up. Move with the arrow keys. Press Space to put down, or Esc to cancel.', true);
}

// ---------------------------------------------------------------- keyboard and panels

const KEYS = { v: 'select', p: 'pen', f: 'freehand', c: 'country', s: 'split', k: 'crop' };
const ARROWS = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] };
/** The Latin key at this place, also when the keyboard is set to Urdu, Arabic or another script. */
function keyOf(e) {
  if (e.key.length > 1 || /^[ -~]$/.test(e.key)) return e.key.toLowerCase();
  const [, name] = /^(?:Key|Digit)(.)$/.exec(e.code ?? '') ?? [];
  return name?.toLowerCase() ?? (e.code === 'Slash' && e.shiftKey ? '?' : e.key.toLowerCase());
}
const COMMANDS = {
  z: (e) => (e.shiftKey ? redo : undo)(), y: () => redo(), e: () => openExport(), o: () => library.open(),
  s: async () => { if (await library.flush()) say('All changes are saved.'); },
};
addEventListener('keydown', (e) => {
  if (document.querySelector('dialog[open]')) return;
  const key = keyOf(e), command = e.metaKey || e.ctrlKey, { target } = e, typing = target.matches('input[type=text]');
  if (command) {
    if (!Object.hasOwn(COMMANDS, key) || e.altKey || (typing && 'zy'.includes(key))) return;
    e.preventDefault();
    if (typing) target.blur(); // Keep the text that is being typed.
    COMMANDS[key](e);
    return;
  }
  if (typing || target.matches('select')) return;
  // Space and Enter press a button, and arrow keys move a slider, as everywhere else.
  if ([' ', 'enter'].includes(key) && target.matches('button, input, summary')) return;
  const onMap = target === stage;
  if (key === ' ') { e.preventDefault(); if (!onMap || !cursor) space = true; else if (!e.repeat) pressCursor(e); }
  else if (ARROWS[key]) {
    if (!onMap) return;
    e.preventDefault();
    const step = e.altKey ? 1 : e.shiftKey ? 50 : 10;
    moveCursor(ARROWS[key][0] * step, ARROWS[key][1] * step, e);
  } else if (key === 'escape') {
    if (action) { action = null; dropPreview(); drawEmpires(); say('Cancelled.'); } else if (!sketch.length) cursor = null;
    overlay.classList.remove('bad'); cancelSketch();
  } else if (key === 'enter') {
    e.preventDefault();
    if (sketch.length) finishSketch(); else if (cursor && !action) addPointAt(cursor);
  } else if (key === 'delete' || key === 'backspace') {
    if (!chosen || action) return;
    if (chosen.node) say('This point joins borders, so it cannot be deleted.');
    else if (pointIsFree(chosen) && change((map) => deletePoint(map, chosen))) { chosen = null; drawOverlay(); }
  } else if (key === '?') openShortcuts();
  else if (key === '+' || key === '=') glide(Math.log(1.25), cursor ?? [stage.clientWidth / 2, stage.clientHeight / 2], true);
  else if (key === '-') glide(Math.log(0.8), cursor ?? [stage.clientWidth / 2, stage.clientHeight / 2], true);
  else if (key === '0') fit();
  else if (KEYS[key] && !action) { state.tool = KEYS[key]; cancelSketch(); refresh(); }
});
addEventListener('keyup', (e) => { if (e.key === ' ') space = false; });
addEventListener('blur', () => { space = false; });
addEventListener('error', () => { action = null; }); // js/errors.js explains it. Here, only let go.

const mark = (selector, key, value) => document.querySelectorAll(selector).forEach((b) => b.setAttribute('aria-pressed', b.dataset[key] === value));
function refresh() {
  player.changed();
  if (!sameRefExists(chosen)) chosen = null;
  if (!empireOf(state.empire)) state.empire = state.doc.empires[0]?.id ?? null;
  if (state.region && !state.doc.map.regions.has(state.region)) state.region = null;
  mark('[data-tool]', 'tool', state.tool);
  stage.dataset.tool = state.tool;
  if (state.tool !== 'select') showGrip(null);
  $('#undo').disabled = !state.past.length; $('#redo').disabled = !state.future.length;
  draw(); drawPanels(); dateBar.draw();
}
function drawPanels() { drawOptions(); drawList(); drawSettings(); drawMapPanel(); }
const sameRefExists = (r) => r && (r.node ? state.doc.map.nodes.has(r.node) : state.doc.map.borders.get(r.border)?.points[r.index]);

// Line icons from Lucide (ISC licence).
const ICONS = {
  locked: '<rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  unlocked: '<rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/>',
  shown: '<path d="M2.06 12.35a1 1 0 0 1 0-.7 10.75 10.75 0 0 1 19.88 0 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-19.88 0"/><circle cx="12" cy="12" r="3"/>',
  hidden: '<path d="M10.73 5.08a10.74 10.74 0 0 1 11.2 6.57 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-1.44 2.49M14.08 14.16a3 3 0 0 1-4.24-4.24M17.48 17.5a10.75 10.75 0 0 1-15.42-5.15 1 1 0 0 1 0-.7 10.75 10.75 0 0 1 4.45-5.14M2 2l20 20"/>',
  copy: '<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  trash: '<path d="M3 6h18M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2M10 11v6M14 11v6"/>',
};
const icon = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
const element = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstChild; };
const edit = (id, values) => ({ ...state.doc, empires: state.doc.empires.map((e) => (e.id === id ? { ...e, ...values } : e)) });
const editLabel = (id, values) => edit(id, { label: { ...empireOf(id).label, ...values } });

/** The choices for the current tool: how to draw, or what the selected region is. */
function drawOptions() {
  const { tool, doc } = state, e = empireOf(state.empire), drawing = ['pen', 'freehand', 'country'].includes(tool);
  const region = tool === 'select' && state.region ? doc.map.regions.get(state.region) : null;
  $('#draw-options').hidden = !drawing || !e; $('#region-options').hidden = !region;
  const cropping = tool === 'crop', { shape } = doc.page.crop;
  $('#crop-options').hidden = !cropping; $('#crop-fit').disabled = shape === 'world'; $('#crop-help').hidden = shape === 'world';
  mark('[data-crop]', 'crop', shape);
  $('#hint').hidden = (drawing && !!e) || !!region || cropping;
  $('#hint').textContent = !e ? 'Add an empire to start drawing.'
    : tool === 'split' ? `Draw a line across a region of ${e.name}. Press Enter to finish.` : 'Click a region to see its claims and points. Drag a name to move it.';
  mark('[data-effect]', 'effect', state.effect); mark('[data-mode]', 'mode', state.mode);
  document.querySelectorAll('.adding').forEach((x) => { x.hidden = state.effect === 'cut'; });
  if (drawing && e) {
    $('#draw-control').replaceChildren(...controlButtons(e, state.control, (control) => { state.control = control; drawOptions(); }));
  }
  if (!region) return;
  const rows = doc.empires.filter((x) => x.id in region.claims).map((x) => {
    const row = element('<div class="claim"><b></b><div class="segments" role="group"></div></div>'), fixed = isProtected(x.id);
    row.querySelector('b').textContent = x.name;
    const group = row.querySelector('.segments');
    group.setAttribute('aria-label', `Control type of ${x.name}`);
    group.append(...controlButtons(x, region.claims[x.id], (control) => {
      if (control !== region.claims[x.id]) change((map) => setControl(map, region.id, x.id, control));
    }, fixed));
    const remove = element('<button>Remove claim</button>');
    remove.disabled = fixed;
    remove.setAttribute('aria-label', `Remove the claim of ${x.name}`);
    remove.onclick = () => change((map) => removeClaim(map, region.id, x.id));
    row.append(remove);
    return row;
  });
  if (matchingNeighbours(doc.map, region.id).length && !Object.keys(region.claims).some(isProtected)) {
    const join = element('<button title="Remove the lines to neighbours with the same claims">Join neighbours</button>');
    join.onclick = () => change((map) => joinNeighbours(map, region.id));
    rows.push(join);
  }
  $('#region-options').replaceChildren(...rows);
}
function controlButtons(e, current, choose, disabled = false) {
  return Object.entries(CONTROLS).map(([control, name]) => {
    const b = element(`<button aria-pressed="${control === current}" data-control="${control}">${swatch(e, control, 24, 16)}${name}</button>`);
    b.disabled = disabled;
    b.onclick = () => {
      const group = b.parentNode.id || b.parentNode.getAttribute('aria-label');
      choose(control);
      // The buttons are new after a change, so put the keyboard focus back.
      [...document.querySelectorAll('.segments')].find((g) => (g.id || g.getAttribute('aria-label')) === group)?.querySelector(`[data-control=${control}]`)?.focus();
    };
    return b;
  });
}

function selectEmpire(id) { state.empire = id; drawPanels(); }

function drawList() {
  const list = $('#empire-list'), focus = list.contains(document.activeElement) ? [document.activeElement.closest('li').dataset.id, document.activeElement.dataset.part] : null;
  list.replaceChildren(...state.doc.empires.map((e) => {
    const li = element(`<li data-id="${e.id}"><button class="pick" data-part="pick" title="Drag to reorder. Option or Alt with the arrow keys also works.">${swatch(e)}<span></span></button>
      <button class="icon" data-part="locked" aria-pressed="${e.locked}">${icon(e.locked ? 'locked' : 'unlocked')}</button>
      <button class="icon" data-part="visible" aria-pressed="${!e.visible}">${icon(e.visible ? 'shown' : 'hidden')}</button></li>`);
    const [pick, lock, show] = li.querySelectorAll('button'), name = pick.querySelector('span');
    li.setAttribute('aria-current', e.id === state.empire); li.classList.toggle('off', !e.visible);
    name.textContent = e.name;
    for (const [b, label] of [[lock, `Lock ${e.name}`], [show, `Hide ${e.name}`]]) { b.setAttribute('aria-label', label); b.title = label; }
    lock.onclick = () => setDoc(edit(e.id, { locked: !e.locked }));
    show.onclick = () => setDoc(edit(e.id, { visible: !e.visible }));
    pick.onclick = () => { if (state.empire !== e.id) selectEmpire(e.id); };
    pick.ondblclick = () => { $('#e-name').focus(); $('#e-name').select(); };
    pick.onkeydown = (k) => {
      const step = { ArrowUp: -1, ArrowDown: 1 }[k.key];
      if (!step) return;
      k.preventDefault();
      const at = state.doc.empires.findIndex((x) => x.id === e.id);
      if (k.altKey) reorder(e.id, at + step);
      else list.children[at + step]?.querySelector('.pick').focus();
    };
    pick.onpointerdown = (p) => { if (p.button === 0) startReorder(e.id, p); };
    return li;
  }));
  if (focus) list.querySelector(`[data-id="${focus[0]}"] [data-part=${focus[1]}]`)?.focus();
}
/** Update the small keys during a preview, without building the list again. */
function drawKeys() {
  const e = empireOf(state.empire), key = e && document.querySelector(`#empire-list [data-id="${e.id}"] .key`);
  key?.replaceWith(element(swatch(e)));
  drawSettings();
}
function reorder(id, to) {
  const empires = moveEmpire(state.doc.empires, id, to);
  if (empires !== state.doc.empires) setDoc({ ...state.doc, empires });
}
function startReorder(id, down) {
  const rows = [...$('#empire-list').children], from = rows.findIndex((r) => r.dataset.id === id);
  let to = null;
  const clear = () => rows.forEach((r) => r.classList.remove('moving', 'drop-before', 'drop-after'));
  const move = (e) => {
    if (to === null && Math.abs(e.clientY - down.clientY) < 5) return;
    const over = rows.findIndex((r) => e.clientY < r.getBoundingClientRect().bottom);
    to = over < 0 ? rows.length - 1 : over;
    clear(); rows[from].classList.add('moving');
    if (to !== from) rows[to].classList.add(to < from ? 'drop-before' : 'drop-after');
  };
  const stop = (e) => {
    removeEventListener('pointermove', move); removeEventListener('pointerup', stop); removeEventListener('pointercancel', stop);
    clear();
    if (e.type === 'pointerup' && to !== null) reorder(id, to);
  };
  addEventListener('pointermove', move); addEventListener('pointerup', stop); addEventListener('pointercancel', stop);
}

const FIELDS = [
  ['#e-name', (e) => e.name, (v, e) => ({ name: v.trim() || e.name })],
  ['#e-dates', (e) => e.dates, (v) => ({ dates: v.trim() })],
  ['#e-fill', (e) => e.fill.toLowerCase(), (v) => ({ fill: v })],
  ['#e-pattern', (e) => e.pattern, (v) => ({ pattern: v })],
  ['#e-opacity', (e) => String(e.opacity), (v) => ({ opacity: Number(v) })],
  ['#e-border', (e) => edgeColour(e, resolveTheme(state.doc.page)).toLowerCase(), (v, e) => ({ border: { ...e.border, color: v } })],
  ['#e-border-style', (e) => e.border.style, (v, e) => ({ border: { ...e.border, style: v } })],
  ['#e-width', (e) => String(e.border.width), (v, e) => ({ border: { ...e.border, width: Number(v) } })],
];
/** The size on the page, in page pixels. An automatic size shows the size that was found. */
const labelSize = (e) => { const unit = pageUnit(frame()); return (e.label.size ?? places.find((l) => l.id === e.id)?.real ?? 24 * unit) / unit; };
const signed = (v, unit) => `${v > 0 ? '+' : ''}${v}${unit}`;
const LABEL_FIELDS = [
  ['#l-text', (e) => e.label.text, (v) => ({ text: v.trim() })],
  ['#l-size', (e) => String(Math.round(Math.max(8, Math.min(120, labelSize(e))))), (v) => ({ size: Number(v) * pageUnit(frame()) }), (e) => `${Math.round(labelSize(e))} px`],
  ['#l-rotate', (e) => String(e.label.rotate), (v) => ({ rotate: Number(v) }), (e) => signed(e.label.rotate, '°')],
  ['#l-curve', (e) => String(e.label.curve), (v) => ({ curve: Number(v) }), (e) => signed(Math.round(e.label.curve * 100), '%')],
  ['#l-stretch', (e) => String(e.label.stretch), (v) => ({ stretch: Number(v) }), (e) => `${Math.round(e.label.stretch * 100)}%`],
];
function drawSettings() {
  const e = empireOf(state.empire);
  $('#settings').hidden = !e;
  if (!e) return;
  for (const [id, read] of FIELDS) if ($(id).value !== read(e)) $(id).value = read(e);
  $('#e-opacity-value').textContent = `${Math.round(e.opacity * 100)}%`; $('#e-width-value').textContent = `${e.border.width} px`;
  for (const [id, read, , show] of LABEL_FIELDS) { if ($(id).value !== read(e)) $(id).value = read(e); if (show) $(`${id}-value`).textContent = show(e); }
  $('#l-text').placeholder = e.name; $('#l-visible').checked = e.label.visible; $('#l-auto').disabled = e.label.at === null && e.label.size === null;
  $('#style-fields').hidden = state.labelling; $('#label-fields').hidden = !state.labelling;
  mark('[data-part-of]', 'partOf', state.labelling ? 'label' : 'style');
  $('#e-trim').checked = e.trim; $('#delete').disabled = e.locked;
  $('#delete').title = e.locked ? 'Unlock this empire to delete it' : '';
  $('#delete').textContent = datesWithLand(state.doc, e.id) > 1 ? 'Delete from all dates' : 'Delete';
}
const options = (names) => Object.entries(names).map(([value, name]) => new Option(name, value));
$('#e-pattern').replaceChildren(...options(PATTERNS)); $('#e-border-style').replaceChildren(...options(BORDER_STYLES));
/** A name or title with letters that no font here has would have gaps on the map. */
function warnMissing(text) {
  const lost = missing(text);
  if (lost.length) say(`The map fonts do not have ${lost.slice(0, 6).join(' ')}, so the map cannot show ${lost.length > 1 ? 'these characters' : 'this character'}.`);
}
function bind([id, read, write], apply) {
  const field = $(id);
  if (field.type === 'range' || field.type === 'color') field.oninput = () => preview(apply(state.empire, write(field.value, empireOf(state.empire))));
  field.onchange = () => {
    const e = empireOf(state.empire);
    if (beforePreview || read(e) !== field.value) setDoc(apply(e.id, write(field.value, e)));
    if (field.type === 'text') warnMissing(field.value);
  };
}
FIELDS.forEach((f) => bind(f, edit)); LABEL_FIELDS.forEach((f) => bind(f, editLabel));
document.querySelectorAll('[data-part-of]').forEach((b) => { b.onclick = () => { state.labelling = b.dataset.partOf === 'label';
  if (state.labelling && state.tool !== 'select') { state.tool = 'select'; cancelSketch(); refresh(); } // The name can then be dragged at once.
  else { drawSettings(); drawOverlay(); }
}; });
$('#l-visible').onchange = (e) => setDoc(editLabel(state.empire, { visible: e.target.checked }));
$('#l-auto').onclick = () => setDoc(editLabel(state.empire, { at: null, size: null }));
$('#settings').onsubmit = (e) => { e.preventDefault(); document.activeElement.blur(); };
$('#e-trim').onchange = (e) => setDoc(edit(state.empire, { trim: e.target.checked }));
$('#duplicate').onclick = () => {
  const count = state.doc.count + 1, empires = duplicateEmpire(state.doc.empires, state.empire, count);
  state.empire = `e${count}`; setDoc({ ...state.doc, count, empires });
};
$('#delete').onclick = () => {
  const { empires } = state.doc, all = datesWithLand(state.doc, state.empire) > 1, at = empires.findIndex((e) => e.id === state.empire), { name, id } = empires[at];
  state.empire = (empires[at + 1] ?? empires[at - 1])?.id ?? null;
  setDoc(deleteEmpire(state.doc, id));
  say(`Deleted ${name}${all ? ' from all dates' : ''}. Undo brings it back.`);
};
document.querySelectorAll('[data-tool]').forEach((b) => { if (b !== stage) b.onclick = () => { state.tool = b.dataset.tool; cancelSketch(); refresh(); }; });
document.querySelectorAll('[data-effect]').forEach((b) => { b.onclick = () => { state.effect = b.dataset.effect; drawOptions(); }; });
document.querySelectorAll('[data-mode]').forEach((b) => { b.onclick = () => { state.mode = b.dataset.mode; drawOptions(); library.remember({ mode: state.mode }); }; });
$('#undo').onclick = undo; $('#redo').onclick = redo;
$('#new-empire').onclick = () => {
  const count = state.doc.count + 1, e = newEmpire(count, state.doc.empires);
  state.empire = e.id;
  setDoc({ ...state.doc, count, empires: [...state.doc.empires, e] });
  document.querySelector('#empire-list [aria-current=true]')?.scrollIntoView({ block: 'nearest' });
};
// ---------------------------------------------------------------- the Map panel

let ownThemes = [];
const tab = (name) => {
  for (const t of ['empires', 'map']) { $(`#tab-${t}`).setAttribute('aria-selected', t === name); $(`#tab-${t}`).tabIndex = t === name ? 0 : -1; $(`#panel-${t}`).hidden = t !== name; }
};
for (const t of ['empires', 'map']) {
  $(`#tab-${t}`).onclick = () => tab(t);
  $(`#tab-${t}`).onkeydown = (e) => { if (/^Arrow(Left|Right)$/.test(e.key)) { const other = t === 'map' ? 'empires' : 'map'; tab(other); $(`#tab-${other}`).focus(); } };
}
tab('empires');
$('#panel-map').onsubmit = (e) => e.preventDefault();

/** A theme as a tiny map: its sea, land, coast, border and lettering colours. */
function themeCard(theme, name) {
  const t = resolveTheme(theme);
  return element(`<div class="theme"><button type="button"><svg viewBox="0 0 120 56" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect width="120" height="56" fill="${t.sea}"/>
    <path d="M14 -2C20 12 8 18 22 26S30 44 48 42 62 52 74 58H124V-2Z" fill="${t.land}" stroke="${t.coast}"/><path d="M58 -2C54 14 72 20 66 32S78 48 84 58" fill="none" stroke="${t.borders}" stroke-dasharray="3 2"/>
    <path d="M74 12H110V34C98 42 84 34 78 30Z" fill="#B5523B" fill-opacity="0.8" stroke="${t.edge}"/><path d="M8 47H30" stroke="${t.accent}" stroke-width="3"/><path d="M84 22H102" stroke="${t.text}" stroke-width="2"/></svg><span>${name}</span></button></div>`);
}
function drawThemes() {
  const { page } = state.doc, all = [...Object.entries(THEMES).map(([theme, t]) => ({ theme, colours: {}, name: t.name })), ...ownThemes];
  const list = $('#theme-list'), at = [...list.querySelectorAll('button')].indexOf(document.activeElement);
  list.replaceChildren(...all.map((t) => {
    const card = themeCard(t, ''), pick = card.querySelector('button');
    pick.querySelector('span').textContent = t.name; pick.setAttribute('aria-pressed', isTheme(page, t));
    pick.onclick = () => { if (!isTheme(state.doc.page, t)) setDoc(setPage({ theme: t.theme, colours: { ...t.colours } })); };
    if (ownThemes.includes(t)) {
      const remove = element(`<button type="button" class="icon">${icon('trash')}</button>`);
      remove.title = `Delete ${t.name}`; remove.setAttribute('aria-label', remove.title);
      remove.onclick = () => {
        const before = ownThemes;
        keepThemes(ownThemes.filter((x) => x !== t));
        const back = element('<button type="button">Undo</button>');
        back.onclick = () => { keepThemes(before); $('#theme-status').textContent = ''; };
        $('#theme-status').replaceChildren(`Deleted “${t.name}”. `, back);
      };
      card.append(remove);
    }
    return card;
  }));
  if (at >= 0) list.querySelectorAll('button')[at]?.focus();
  $('#save-theme').hidden = all.some((t) => isTheme(page, t));
}
function keepThemes(themes) { ownThemes = themes; library.remember({ themes }); drawThemes(); }
$('#keep-theme').onclick = () => {
  const name = $('#theme-name').value.trim(), { theme, colours } = state.doc.page;
  if (!name) { $('#theme-status').textContent = 'Type a name for your theme first.'; $('#theme-name').focus(); return; }
  if ([...Object.values(THEMES), ...ownThemes].some((t) => t.name === name)) { $('#theme-status').textContent = `There is already a theme named “${name}”. Choose another name.`; return; }
  $('#theme-name').value = ''; $('#theme-status').textContent = '';
  keepThemes([...ownThemes, { name, theme, colours: { ...colours } }]);
};
/** Saved themes come from a file, so check them like any other file. */
const goodThemes = (list) => (Array.isArray(list) ? list : []).filter((t) => t && typeof t.name === 'string' && Object.hasOwn(THEMES, t.theme) && t.colours && typeof t.colours === 'object'
  && Object.entries(t.colours).every(([k, v]) => Object.hasOwn(COLOURS, k) && /^#[0-9a-f]{6}$/i.test(v)));

$('#theme-colours').replaceChildren(...Object.entries(COLOURS).map(([key, name]) => {
  const row = element(`<label><input type="color" data-colour="${key}"> ${name}</label>`), input = row.querySelector('input');
  const next = () => {
    const colours = { ...state.doc.page.colours, [key]: input.value.toUpperCase() };
    if (colours[key] === THEMES[state.doc.page.theme][key]) delete colours[key];
    return setPage({ colours });
  };
  input.oninput = () => preview(next());
  input.onchange = () => { if (beforePreview || input.value.toUpperCase() !== resolveTheme(state.doc.page)[key]) setDoc(next()); };
  return row;
}));
$('#layers-shown').replaceChildren(...[['borders', 'Modern borders'], ['lakes', 'Lakes'], ['rivers', 'Rivers'], ['graticule', 'Grid lines']].map(([key, name]) => {
  const row = element(`<label class="check"><input type="checkbox" data-show="${key}"> ${name}</label>`);
  row.querySelector('input').onchange = (e) => setDoc(setPage({ show: { ...state.doc.page.show, [key]: e.target.checked } }));
  return row;
}));
for (const key of ['title', 'subtitle', 'credit']) {
  $(`#m-${key}`).onchange = (e) => { const v = e.target.value.trim(); if (v !== state.doc.page[key]) setDoc(setPage({ [key]: v })); warnMissing(v); };
  $(`#m-${key}`).onkeydown = (e) => { if (e.key === 'Enter') e.target.blur(); };
}
$('#m-legend').onchange = (e) => setDoc(setPage({ legend: e.target.checked }));
for (const [id, key, names] of [['#m-script', 'script', SCRIPTS], ['#m-words', 'words', Object.fromEntries(Object.entries(WORDS).map(([k, w]) => [k, w.name]))]]) {
  $(id).replaceChildren(...options(names));
  $(id).onchange = (e) => setDoc(setPage({ [key]: e.target.value }));
}
document.querySelectorAll('[data-place]').forEach((s) => {
  s.replaceChildren(...options(CORNERS));
  s.onchange = () => setDoc(setPage({ places: { ...state.doc.page.places, [s.dataset.place]: s.value } }));
});
function drawMapPanel() {
  const { page } = state.doc, theme = resolveTheme(page);
  drawThemes();
  document.querySelectorAll('[data-colour]').forEach((i) => { const v = theme[i.dataset.colour].toLowerCase(); if (i.value !== v) i.value = v; });
  document.querySelectorAll('[data-show]').forEach((i) => { i.checked = page.show[i.dataset.show]; });
  for (const key of ['title', 'subtitle', 'credit']) if ($(`#m-${key}`).value !== page[key]) $(`#m-${key}`).value = page[key];
  $('#m-legend').checked = page.legend; $('#m-script').value = page.script; $('#m-words').value = page.words; $('#m-words').disabled = !page.legend;
  document.querySelectorAll('[data-place]').forEach((s) => { s.value = page.places[s.dataset.place]; });
  drawCentre();
}
function drawCentre() { $('#centre').value = state.centre[0]; $('#centre-value').textContent = `${Math.round(state.centre[0])}°`; }
$('#crop-shapes').replaceChildren(...Object.entries(CROPS).map(([shape, name]) => {
  const b = element(`<button data-crop="${shape}">${name}</button>`);
  b.onclick = () => chooseCrop(shape);
  return b;
}));
$('#crop-fit').onclick = () => { const { shape, ratio } = state.doc.page.crop; setDoc(setPage({ crop: frameFor(shape, ratio) })); fit(); };

$('#projection').replaceChildren(...Object.entries(PROJECTIONS).map(([id, p]) => new Option(p.name, id)));
$('#projection').onchange = (e) => { state.projection = e.target.value; drawBase(); fit(); library.changed(); };
$('#centre').onchange = (e) => { state.centre = [Number(e.target.value), 0]; drawBase(); fit(); drawMapPanel(); library.changed(); };

// ---------------------------------------------------------------- export

const sizes = (width) => { const f = frame(), long = Math.max(f.width, f.height); return [Math.round((width * f.width) / long), Math.round((width * f.height) / long)]; };
const picture = (width) => svgFile(state.view, { ...state.doc, base, detail, transparent: $('#transparent').checked && !video.active(), date: video.date() }, width);
/** `long` is the long side in pixels. The SVG, the PNG and the preview come from one function. */
async function makeExport(kind, long = Number($('#png-width').value)) {
  if (isSmall(frame())) await loadDetail();
  const file = picture(sizes(long)[0]);
  return kind === 'svg' ? new Blob([file.svg], { type: 'image/svg+xml' }) : pngFile(file);
}
let previewUrl = null;
async function drawPreview() {
  const old = previewUrl, image = $('#preview-image');
  previewUrl = URL.createObjectURL(await makeExport('svg', 1280));
  image.src = previewUrl; $('#preview').classList.toggle('clear', $('#transparent').checked && !video.active());
  await image.decode().catch(() => {});
  if (old) URL.revokeObjectURL(old);
}
function openExport() {
  const now = $('#png-width').value || '4000';
  $('#png-width').replaceChildren(...[2000, 4000, 8000].map((long) => new Option(`${sizes(long).join(' × ')} px`, long)));
  $('#png-width').value = now; video.show();
  $('#export').showModal();
  return drawPreview();
}
$('#transparent').onchange = drawPreview;
const video = startVideo({
  frame, say, changed: drawPreview, read: () => ({ title: state.title, doc: state.doc, view: state.view, base }),
  detail: async () => { if (isSmall(frame())) await loadDetail(); return detail; },
});
/** The file name has the date, so that the pictures of two dates do not replace each other. */
const exportTitle = () => { const { dates, at } = state.doc; return dates.length > 1 ? `${state.title}, ${dateText(dates[at])}` : state.title; };
async function exportAs(kind) {
  $('#export').close();
  const started = performance.now(), { regions } = state.doc.map;
  window.logLine('info', 'export', `Started: ${kind}, ${kind === 'png' ? `${sizes(Number($('#png-width').value)).join(' × ')} px, ` : ''}transparent ${$('#transparent').checked}, ${state.projection}, ${state.doc.empires.length} empires, ${regions.size} regions`);
  say(kind === 'svg' ? 'Exporting the SVG…' : 'Exporting the PNG…', true);
  await new Promise((r) => setTimeout(r, 30)); // Let the message appear first.
  try {
    const url = await new Promise((resolve, reject) => {
      makeExport(kind).then((blob) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; r.readAsDataURL(blob); }, reject);
    });
    window.logLine('info', 'export', `Drawn in ${Math.round(performance.now() - started)} ms, ${Math.round(url.length * 0.00075)} KB`);
    const saved = await window.pywebview.api.save_export(exportTitle(), kind, url.slice(url.indexOf(',') + 1));
    if (saved.error) throw new Error(saved.error);
    say(saved.result ? `Saved ${saved.result}.` : '');
  } catch (error) { window.logLine('error', 'export', `Failed: ${error.stack ?? error}`); say(`The export failed. ${error.message ?? error}`, true); }
}
$('#export-svg').onclick = () => exportAs('svg');
$('#export-png').onclick = () => exportAs('png');

fetch('api/about').then((r) => r.json()).then((a) => { $('#version').textContent = a.version; $('#about-version').textContent = `Version ${a.version.slice(1)}.`; });

// ---------------------------------------------------------------- projects

/** Show a project. Its undo history starts here. */
function showProject({ title, projection, centre, doc }) {
  Object.assign(state, { labelling: false, title, projection, centre, doc, past: [], future: [], empire: doc.empires[0]?.id ?? null, region: null, effect: 'add' });
  state.tool = doc.map.regions.size ? 'select' : 'pen';
  beforePreview = null; action = null; chosen = null; sketch = []; hover = null;
  $('#title').value = title; $('#projection').value = projection; $('#centre').value = centre[0];
  $('#help').hidden = doc.map.regions.size > 0;
  drawBase(); fit(); refresh(); say('');
}
document.querySelectorAll('[data-close]').forEach((b) => { b.onclick = () => b.closest('dialog').close(); });
$('#open-export').onclick = openExport;
const library = startLibrary({
  read: () => ({ title: state.title, projection: state.projection, centre: state.centre, doc: beforePreview ?? state.doc }),
  show: showProject, icon, element, say,
  rename: (title) => { state.title = title; },
  useSettings: (settings) => { if (['take', 'dispute', 'empty'].includes(settings.mode)) { state.mode = settings.mode; drawOptions(); } ownThemes = goodThemes(settings.themes); drawThemes(); },
});
// The cards show a flat map, also for the globe, so that changes on its far side can be seen too.
const smallMaps = new Map();
function pictures() {
  const middle = state.projection === 'globe' ? 0 : state.centre[0];
  if (!smallMaps.has(middle)) { smallMaps.clear(); smallMaps.set(middle, startPictures(makeView(d3, 'equal-earth', [middle, 0]), base)); }
  return smallMaps.get(middle);
}
const dateBar = startDateBar({
  read: () => ({ doc: state.doc, base, pictures }), go: goToDate,
  apply: (doc, message = '') => { chosen = null; state.region = null; setDoc(doc); say(message); },
});
const player = startPlayer({
  stage, go: goToDate, mark: dateBar.mark, say,
  read: () => ({ doc: state.doc, view: state.view, base, x: state.x, y: state.y, k: state.k }),
  names: (doc) => placesOf(scene(doc), frame()), words: (doc) => furniture(scene(doc), frame()),
  // End a zoom, a turn of the globe or a drawing that is not finished.
  ready: () => { stopGlide(); action = null; chosen = null; state.region = null; sketch = []; hover = null; cursor = null; dropPreview(); if (turning) drawBase(); refresh(); settle(); },
});
showProject(blankProject());
window.logLine('info', 'page', `Ready in ${Math.round(performance.now())} ms. Screen ${screen.width} × ${screen.height}, scale ${devicePixelRatio}, language ${navigator.language}. ${navigator.userAgent}`);
new ResizeObserver(() => { player.resized(); settle(); }).observe(stage);

// For the end-to-end check in scripts/check_e2e.py.
window.mamlaka = { library, written: () => writeProject(state), write: writeProject, state, setDoc, goToDate, player, refresh, place, fit, zoom, drawBase, makeExport, exportAs, dragTo, countries, toScreen, newEmpire, base, near: () => near, loadDetail,
  places: () => places, frame, openExport, chooseCrop, setAction: (a) => { action = a; }, planar: await import('./planar.js'), page: await import('./page.js'), dates: await import('./dates.js'), video, film: await import('./film.js') };
