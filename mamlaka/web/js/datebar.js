// The date bar below the map: a chart of the land of each empire, a button for each date, and the form for one date.
// It only shows the project and asks for changes. dates.js makes the changes.
import { addDate, dateText, deleteDate, editDate, landSizes, yearProblem, yearsBetween, yearText } from './dates.js';

const $ = (s) => document.querySelector(s);
const HEIGHT = 48, EDGE = 48, CLOSEST = 92, GAP_TEXT = 150; // Pixels.
const text = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** A smooth line through one height for each date. Backwards, it closes the shape of a band. */
const curve = (xs, ys, first) => xs.map((x, i) => {
  if (!i) return `${first}${x},${ys[0]}`;
  const middle = (xs[i - 1] + x) / 2;
  return `C${middle},${ys[i - 1]} ${middle},${ys[i]} ${x},${ys[i]}`;
}).join('');

/** One band for each visible empire. The highest stack fills the chart. */
export function bands(dates, empires, base, xs) {
  const shown = empires.filter((e) => e.visible), sizes = dates.map((d) => landSizes(d.map, base));
  const sizeOf = (i, e) => sizes[i][e.id]?.[e.trim ? 'land' : 'all'] ?? 0;
  const most = Math.max(...dates.map((_, i) => shown.reduce((sum, e) => sum + sizeOf(i, e), 0)));
  if (!most) return [];
  let low = dates.map(() => HEIGHT);
  return shown.toReversed().map((e) => {
    const high = low.map((y, i) => Math.round((y - (sizeOf(i, e) / most) * (HEIGHT - 4)) * 100) / 100);
    const d = `${curve(xs, high, 'M')}${curve(xs.toReversed(), low.toReversed(), 'L')}Z`, flat = high.every((y, i) => y === low[i]);
    low = high;
    return flat ? null : { id: e.id, name: e.name, fill: e.fill, d };
  }).filter(Boolean);
}

/** `read` gives the doc and the base map. `go` opens a date. `apply` makes one undo step and can show a message. */
export function startDateBar({ read, go, apply }) {
  const bar = $('#dates'), scroll = $('#dates-scroll'), track = $('#dates-track'), form = $('#date-form');
  let step = 0, editing = null, back = null, opened = null, last = null; // `editing` is a date, or null for a new one.
  const xOf = (i) => EDGE + i * step;

  function draw() {
    const { doc, base } = read(), { dates, at, empires } = doc, none = !dates.length;
    if (!form.hidden && opened !== doc) closeForm(); // Undo, or another project.
    $('#dates-empty').hidden = !none; scroll.hidden = none; $('#play').hidden = dates.length < 2;
    $('#add-date').title = none ? '' : `Copy the land of ${dateText(dates[at])} to a new date`;
    if (none) { last = null; track.replaceChildren(); return; }
    const room = scroll.clientWidth, names = empires.map((e) => [e.id, e.name, e.fill, e.visible, e.trim]);
    const now = JSON.stringify([room, at, names, dates.map((d) => [d.year, d.label])]);
    if (last && last.now === now && last.maps.length === dates.length && dates.every((d, i) => d.map === last.maps[i])) return;
    const moved = last?.at !== at || last?.maps.length !== dates.length;
    last = { now, at, maps: dates.map((d) => d.map) };
    step = dates.length > 1 ? Math.max(CLOSEST, (room - 2 * EDGE) / (dates.length - 1)) : 0;
    const xs = dates.map((_, i) => xOf(i)), width = Math.max(room, xs.at(-1) + EDGE), focus = track.contains(document.activeElement);
    track.style.width = `${width}px`;
    track.innerHTML = `<svg id="dates-chart" aria-hidden="true"><line class="base" x1="${xs[0]}" x2="${xs.at(-1)}" y1="${HEIGHT - 0.5}" y2="${HEIGHT - 0.5}"/>${
      bands(dates, empires, base, xs).map((b) => `<path data-empire="${b.id}" d="${b.d}" fill="${text(b.fill)}" fill-opacity="0.85"><title>${text(b.name)}</title></path>`).join('')}${
      xs.map((x) => `<line class="tick" x1="${x}" x2="${x}" y1="0" y2="${HEIGHT}"/>`).join('')}</svg>${
      dates.map((d, i) => `<button type="button" data-date="${i}" aria-current="${i === at}" style="left:${xs[i]}px;max-width:${Math.max(84, step - 8)}px" title="${text(d.label ? `${d.label}, ${yearText(d.year)}` : yearText(d.year))}${i === at ? '. Select to edit' : ''}">${text(dateText(d))}</button>`).join('')}${
      step >= GAP_TEXT ? dates.slice(1).map((d, i) => { const n = yearsBetween(dates[i].year, d.year); return `<span class="gap" style="left:${xOf(i + 0.5)}px">${n} ${n === 1 ? 'year' : 'years'}</span>`; }).join('') : ''}<div id="dates-mark" style="left:${xs[at]}px"></div>`;
    if (focus) track.querySelector('[aria-current=true]').focus({ preventScroll: true });
    if (moved && (xs[at] < scroll.scrollLeft + EDGE || xs[at] > scroll.scrollLeft + room - EDGE)) scroll.scrollLeft = xs[at] - room / 2;
  }

  /** Move the marker. During play it is between two dates. */
  function mark(position) {
    const line = $('#dates-mark'), x = xOf(position), room = scroll.clientWidth;
    if (!line) return;
    line.style.left = `${x}px`;
    if (x < scroll.scrollLeft + EDGE || x > scroll.scrollLeft + room - EDGE) scroll.scrollLeft = x - room / 2;
  }

  // ---------------------------------------------------------------- moving between dates

  track.addEventListener('click', (e) => {
    const i = e.target.closest('[data-date]')?.dataset.date;
    if (i === undefined) return;
    if (Number(i) !== read().doc.at) go(Number(i)); else if (form.hidden || editing !== Number(i)) openForm(Number(i)); else closeForm();
  });
  // Press or drag anywhere on the chart to open the nearest date.
  track.addEventListener('pointerdown', (down) => {
    if (down.button !== 0 || down.target.closest('[data-date]')) return;
    down.preventDefault();
    const nearest = (e) => {
      const count = read().doc.dates.length, i = step ? Math.round((e.clientX - track.getBoundingClientRect().left - EDGE) / step) : 0;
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
