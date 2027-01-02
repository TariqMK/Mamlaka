// The strip of dates below the map: a card for each date with a small map and what changed, and the form for one date.
// It only shows the project and asks for changes. dates.js makes the changes.
import { addDate, dateText, deleteDate, editDate, landChanges, yearProblem, yearsBetween, yearText } from './dates.js';
import { resolveTheme } from './themes.js';

const $ = (s) => document.querySelector(s);
const CARD = 160, GAP = 8, PICTURE = [144, 81]; // Pixels. style.css has the same sizes.
const ROWS = 2; // Changes on a card. The tooltip has all of them.
const text = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** `read` gives the doc, the base map and, as a function, the small maps of pictures.js. `go` opens a date. `apply` makes one undo step and can show a message. */
export function startDateBar({ read, go, apply }) {
  const bar = $('#dates'), scroll = $('#dates-scroll'), track = $('#dates-track'), form = $('#date-form');
  let editing = null, back = null, opened = null; // `editing` is a date, or null for a new one.
  let last = null, canvases = [], waiting = 0; // What the strip shows now.
  const xOf = (i) => i * (CARD + GAP) + CARD / 2;

  /** What is on a card below its picture (a label needs the whole line), and the whole list of changes for its tooltip. */
  function words({ dates, empires }, i, base) {
    const d = dates[i], past = dates[i - 1], years = past && yearsBetween(past.year, d.year);
    const changes = past ? landChanges(past.map, d.map, empires, base) : [];
    const plain = !past ? 'First date' : past.map === d.map ? 'No change' : 'Small changes';
    const rows = changes.slice(0, ROWS).map((c) => `<span class="change"><i style="background:${text(c.fill)}"></i><span dir="auto">${text(c.name)}</span><b>${c.text}</b></span>`).join('');
    return {
      html: `<span class="when"><strong dir="auto">${text(dateText(d))}</strong>${past && !d.label ? `<span>+${years} ${years === 1 ? 'year' : 'years'}</span>` : ''}</span>${rows || `<span class="change">${plain}</span>`}`,
      title: [d.label ? `${d.label}, ${yearText(d.year)}` : yearText(d.year), ...(changes.length ? changes.map((c) => `${c.name}: ${c.text}`) : [plain])].join('\n'),
    };
  }
  function draw() {
    const { doc, base } = read(), { dates, at, empires } = doc, none = !dates.length;
    if (!form.hidden && opened !== doc) closeForm(); // Undo, or another project.
    $('#dates-empty').hidden = !none; scroll.hidden = none; $('#play').hidden = dates.length < 2;
    $('#add-date').title = none ? '' : `Copy the land of ${dateText(dates[at])} to a new date`;
    if (none) { last = null; canvases = []; clearTimeout(waiting); track.replaceChildren(); return; }
    const names = empires.map((e) => [e.id, e.name, e.fill, e.visible, e.trim]), now = JSON.stringify([at, names, dates.map((d) => [d.year, d.label])]);
    if (!last || last.now !== now || last.maps.length !== dates.length || dates.some((d, i) => d.map !== last.maps[i])) {
      const moved = last?.at !== at || last?.maps.length !== dates.length, focus = track.contains(document.activeElement);
      last = { now, at, maps: dates.map((d) => d.map) };
      canvases = dates.map((_, i) => canvases[i] ?? Object.assign(document.createElement('canvas'), { width: PICTURE[0] * 2, height: PICTURE[1] * 2 }));
      track.style.width = `${xOf(dates.length - 1) + CARD / 2}px`;
      track.innerHTML = `<div id="dates-line" style="left:${xOf(0)}px;right:${CARD / 2}px"></div>${dates.map((_, i) => {
        const { html, title } = words(doc, i, base);
        return `<button type="button" data-date="${i}" aria-current="${i === at}" title="${text(title)}${i === at ? '\nSelect to edit the date' : ''}">${html}</button>`;
      }).join('')}<div id="dates-mark" style="left:${xOf(at)}px"></div>`;
      track.querySelectorAll('[data-date]').forEach((b, i) => b.prepend(canvases[i]));
      if (focus) track.querySelector('[aria-current=true]').focus({ preventScroll: true });
      if (moved) reveal(at);
    }
    paint();
  }
  /** Scroll so that the whole card of a date is in view. */
  function reveal(at) {
    const room = scroll.clientWidth, x = xOf(at);
    if (x - CARD / 2 < scroll.scrollLeft || x + CARD / 2 > scroll.scrollLeft + room) scroll.scrollLeft = x - room / 2;
  }
  /** Draw the small maps. New land takes a moment to work out, so that waits until the map in the window is drawn. */
  function paint() {
    clearTimeout(waiting);
    const { doc, pictures } = read(), maps = doc.dates.map((d) => d.map), next = maps.find((map) => !pictures().ready(map));
    if (next) { waiting = setTimeout(() => { pictures().prepare(next); paint(); }, 30); return; }
    canvases.forEach((c, i) => pictures().draw(c, maps[i], maps, { empires: doc.empires, theme: resolveTheme(doc.page) }));
  }

  /** Move the marker. During play it is between two dates. */
  function mark(position) {
    const line = $('#dates-mark'), near = Math.round(position);
    if (!line) return;
    line.style.left = `${xOf(position)}px`;
    for (const b of track.querySelectorAll('[data-date]')) if ((b.getAttribute('aria-current') === 'true') !== (Number(b.dataset.date) === near)) b.setAttribute('aria-current', Number(b.dataset.date) === near);
    reveal(near);
  }

  // ---------------------------------------------------------------- moving between dates

  track.addEventListener('click', (e) => {
    const i = e.target.closest('[data-date]')?.dataset.date;
    if (i === undefined) return;
    if (Number(i) !== read().doc.at) go(Number(i)); else if (form.hidden || editing !== Number(i)) openForm(Number(i)); else closeForm();
  });
  // Press or drag on the line above the cards to open the nearest date.
  track.addEventListener('pointerdown', (down) => {
    if (down.button !== 0 || down.target.closest('[data-date]')) return;
    down.preventDefault();
    const nearest = (e) => {
      const count = read().doc.dates.length, i = Math.round((e.clientX - track.getBoundingClientRect().left - CARD / 2) / (CARD + GAP));
      go(Math.max(0, Math.min(count - 1, i)));
    };
    const stop = () => { removeEventListener('pointermove', nearest); removeEventListener('pointerup', stop); removeEventListener('pointercancel', stop); };
    addEventListener('pointermove', nearest); addEventListener('pointerup', stop); addEventListener('pointercancel', stop);
    nearest(down);
  });
  track.addEventListener('keydown', (e) => {
    const turn = { ArrowLeft: -1, ArrowRight: 1 }[e.key], { at, dates } = read().doc;
    if (!turn) return;
    e.preventDefault();
    if (dates[at + turn]) { go(at + turn); track.querySelector('[aria-current=true]').focus(); }
  });

  // ---------------------------------------------------------------- the form

  const era = () => Number(form.querySelector('[data-era][aria-pressed=true]').dataset.era);
  const setEra = (sign) => form.querySelectorAll('[data-era]').forEach((b) => b.setAttribute('aria-pressed', Number(b.dataset.era) === sign));
  form.querySelectorAll('[data-era]').forEach((b) => { b.onclick = () => setEra(Number(b.dataset.era)); });
  /** A year between this date and the next one, or fifty years after the last one. */
  function suggestion({ dates, at }) {
    const a = dates[at].year, b = dates[at + 1]?.year, year = b === undefined ? a + 50 : Math.floor((a + b) / 2);
    return b !== undefined && b - a < 2 ? null : year || 1;
  }
  function openForm(date) {
    const { doc } = read(), first = !doc.dates.length, adding = date === null, here = doc.dates[date];
    const year = adding ? (first ? null : suggestion(doc)) : here.year;
    editing = date; opened = doc; back = document.activeElement;
    $('#date-form-title').textContent = adding ? 'Add date' : 'Edit date';
    $('#date-about').textContent = !adding ? '' : first ? 'Which year does this map show? After that, you can add more dates.' : `Starts as a copy of the land in ${dateText(doc.dates[doc.at])}.`;
    $('#d-year').value = year === null ? '' : Math.abs(year); setEra(year < 0 ? -1 : 1);
    $('#d-label').value = here?.label ?? ''; $('#date-problem').textContent = '';
    $('#date-cancel').hidden = !adding; $('#date-delete').hidden = adding; $('#date-done').textContent = adding ? 'Add date' : 'Done';
    $('#date-delete').textContent = doc.dates.length === 1 ? 'Remove date' : 'Delete date';
    $('#date-delete').title = doc.dates.length === 1 ? 'The land stays on the map' : 'Delete this date and its land';
    form.hidden = false;
    const middle = adding ? bar.clientWidth : scroll.offsetLeft + xOf(date) - scroll.scrollLeft;
    form.style.left = `${Math.max(12, Math.min(bar.clientWidth - form.offsetWidth - 12, middle - form.offsetWidth / 2))}px`;
    $('#d-year').focus(); $('#d-year').select();
  }
  function closeForm() {
    if (form.hidden) return;
    const inside = form.contains(document.activeElement);
    form.hidden = true; opened = null;
    if (inside) (back?.isConnected ? back : track.querySelector('[aria-current=true]') ?? $('#add-date')).focus();
  }
  $('#add-date').onclick = () => { if (!form.hidden && editing === null) closeForm(); else openForm(null); };
  $('#date-cancel').onclick = closeForm;
  $('#date-delete').onclick = () => {
    const { doc } = read(), name = dateText(doc.dates[editing]), only = doc.dates.length === 1, next = deleteDate(doc, editing);
    closeForm();
    apply(next, `${only ? `Removed ${name}. The land is still here.` : `Deleted ${name}.`} Undo brings it back.`);
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    const { doc } = read(), typed = $('#d-year').value.trim(), year = /^\d{1,5}$/.test(typed) ? Number(typed) * era() : NaN, label = $('#d-label').value.trim();
    const problem = yearProblem(doc, year, editing ?? -1), here = doc.dates[editing], at = editing;
    $('#date-problem').textContent = problem;
    if (problem) { $('#d-year').focus(); return; }
    closeForm();
    if (at === null) apply(addDate(doc, { year, label })); else if (here.year !== year || here.label !== label) apply(editDate(doc, at, { year, label }));
  };
  // Esc closes only the form. Without this, the app would also cancel a drawing.
  form.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeForm(); } });
  addEventListener('pointerdown', (e) => { if (!form.hidden && !form.contains(e.target) && !e.target.closest('#dates button')) closeForm(); }, true);
  new ResizeObserver(draw).observe(bar);
  return { draw, mark };
}
