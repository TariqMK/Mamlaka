// Plays the dates of a project: the land spreads from each date to the next one, and the names move with it.
// During play, pictures cover the empires and the names in the window. The project never changes.
import { resolveTheme } from './themes.js';
import { drawLabels, labelTransform } from './labels.js';
import { openDate } from './dates.js';
import { ease, startChange, TIMES, turnOver } from './change.js';

const $ = (s) => document.querySelector(s);
const STEP = TIMES.change * 1000, REST = TIMES.rest * 1000;
const MOST = 5e6; // Pixels in one picture. A larger window gets a softer picture, so that play stays smooth.
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
const calm = matchMedia('(prefers-reduced-motion: reduce)');
/** Two sets of names and legends are on the page during play, so their ids must differ. */
const renamed = (html, mark) => html.replace(/(\bid="|url\(#)/g, `$1${mark}-`);

/**
 * `read` gives { doc, view, base, x, y, k }. `names` and `words` give the names and the title, legend and credit of a doc.
 * `ready` ends any movement of the map. `go` opens a date. `mark` moves the marker of the date bar, also between dates.
 */
export function startPlayer({ stage, read, names, words, ready, go, mark, say }) {
  const button = $('#play'), canvases = ['middle', 'whole'].map((id) => {
    const c = document.createElement('canvas');
    c.className = 'play'; $(`#${id}`).parentNode.after(c);
    return c;
  });
  $('#words').parentNode.insertAdjacentHTML('afterend', '<svg id="play-words" class="play"><g></g></svg>');
  for (const id of ['middle', 'whole', 'words']) $(`#${id}`).parentNode.classList.add('covered');
  const wordsNow = $('#play-words > g');
  let on = false, held = false, turn = 0, moving = false, room = null, from = 0, t = 0, took = { ready: [], frames: [] };

  // ---------------------------------------------------------------- one change, from a date to the next

  async function prepare() {
    const now = read(), { view, base, x, y, k } = now, docs = [openDate(now.doc, from), openDate(now.doc, from + 1)], began = performance.now();
    const w = stage.clientWidth, h = stage.clientHeight, dots = Math.min(devicePixelRatio, Math.sqrt(MOST / (w * h)));
    room = [w, h];
    const size = { w, h, width: Math.round(w * dots), height: Math.round(h * dots) };
    const area = { x: -x / k, y: -y / k, width: size.width, height: size.height, scale: (size.width / w) * k };
    // People who ask the system for less movement get a fade.
    const change = await startChange({ docs, view, base, names: docs.map(names), area, k, fade: calm.matches });
    const texts = docs.map(words);
    took.ready.push(Math.round(performance.now() - began));
    return { ...change, size, texts, x, y, k };
  }
  /** Put the first picture of a change in the window. It looks the same as the map below it. */
  function mount({ size, fronts, moves, texts, x, y, k }, theme) {
    fronts.forEach((front, i) => {
      const c = canvases[i];
      c.width = front ? size.width : 0; c.height = front ? size.height : 0;
      Object.assign(c.style, { width: `${size.w}px`, height: `${size.h}px` });
      if (front) { front.context = c.getContext('2d', { willReadFrequently: true }); front.context.putImageData(front.image, 0, 0); }
    });
    wordsNow.setAttribute('transform', `translate(${x} ${y}) scale(${k})`);
    const same = texts[0] === texts[1];
    wordsNow.innerHTML = moves.at(0).map(({ key, place }) => `<g data-name="${key}">${renamed(drawLabels([place], theme), `play-${key}`)}</g>`).join('')
      + texts.slice(0, same ? 1 : 2).map((html, i) => `<g data-words="${i}">${renamed(html, `play-${i}`)}</g>`).join('');
    const groups = new Map([...wordsNow.querySelectorAll('[data-name]')].map((g) => [g.dataset.name, g])), pages = same ? [] : [...wordsNow.querySelectorAll('[data-words]')];
    return (time) => {
      for (const front of fronts) if (front) for (const area of front.advance(time)) front.context.putImageData(front.image, 0, 0, ...area);
      for (const { key, place, opacity } of moves.at(time)) {
        const g = groups.get(key);
        g.setAttribute('opacity', opacity.toFixed(3)); g.firstChild.setAttribute('transform', labelTransform(place));
      }
      pages.forEach((g, i) => g.setAttribute('opacity', turnOver(time, i === 1).toFixed(3)));
    };
  }

  // ---------------------------------------------------------------- play

  /** Call `draw` for each frame, with a part from 0 to 1. Waits during a pause. Gives false when play has stopped. */
  const frames = (length, mine, draw) => new Promise((done, failed) => {
    let gone = 0, last = null;
    requestAnimationFrame(function step(now) {
      try {
        if (mine !== turn) { done(false); return; }
        if (last !== null && !held) { gone += Math.min(100, now - last); if (draw) took.frames.push(now - last); } // A slow frame must not skip the change.
        last = now;
        const p = Math.min(1, gone / length);
        if (!held) draw?.(p);
        if (p < 1) requestAnimationFrame(step); else done(true);
      } catch (error) { failed(error); }
    });
  });
  const open = (at) => { moving = true; try { go(at); } finally { moving = false; } };
  const show = () => { button.textContent = on && !held ? 'Pause' : 'Play'; };
  async function play() {
    const mine = ++turn, last = read().doc.dates.length - 1;
    took = { ready: [], frames: [] };
    ready();
    if (read().doc.at >= last) open(0);
    on = true; held = false; t = 0; room = null; from = read().doc.at; show(); say('Getting ready to play…', true);
    await pause(20); // Show the message first.
    try {
      while (mine === turn) {
        const change = await prepare();
        if (mine !== turn) return;
        const draw = mount(change, resolveTheme(read().doc.page));
        stage.classList.add('playing'); say('');
        if (!await frames(REST, mine)) return;
        if (!await frames(STEP, mine, (p) => { t = ease(p); draw(t); mark(from + t); })) return;
        open(from + 1); t = 0;
        if (from + 1 === last) { leave(); return; }
        from++;
      }
    } catch (error) { if (mine === turn) { leave(); say(''); } throw error; }
  }
  /** Stop, and show the map again. `near` opens the nearest date, when the land was between two dates. */
  function leave(near = false) {
    if (!on) return;
    on = held = false; turn++; stage.classList.remove('playing');
    if ($('#status').textContent === 'Getting ready to play…') say('');
    for (const c of canvases) c.width = c.height = 0; // Gives the memory back.
    wordsNow.replaceChildren();
    if (near && t >= 0.5) open(from + 1);
    t = 0; mark(read().doc.at); show();
  }
  button.onclick = () => { if (!on) play(); else { held = !held; show(); } };

  // Anything else that the user does stops the play first. So nobody edits a map that is between two dates.
  addEventListener('pointerdown', (e) => {
    if (!on) return;
    if (stage.contains(e.target)) { leave(true); e.stopPropagation(); } // This press only stops. It must not draw.
    else if (e.target.closest('#dates-track') && !e.target.closest('[data-date]')) leave();
    else if (e.target.closest('input, select')) leave(true);
  }, true);
  addEventListener('click', (e) => {
    if (!on || button.contains(e.target)) return;
    const date = e.target.closest?.('[data-date]');
    leave(!date);
    if (date) { e.stopPropagation(); go(Number(date.dataset.date)); } // Opens the date, and not its form.
  }, true);
  stage.addEventListener('wheel', () => leave(true), { capture: true, passive: true });
  addEventListener('keydown', (e) => {
    if (!on || ['Shift', 'Control', 'Alt', 'Meta', 'Tab'].includes(e.key) || (e.target === button && [' ', 'Enter'].includes(e.key))) return;
    leave(true);
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); }
  }, true);
  /** The pictures fit one size of the window. The start of play can change the height of the map, and that must not stop it. */
  const resized = () => { if (room && (room[0] !== stage.clientWidth || room[1] !== stage.clientHeight)) leave(true); };
  return { leave, resized, changed: () => { if (!moving) leave(); }, state: () => ({ on, held, from, t, took }) };
}
