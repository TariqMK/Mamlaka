// The video in the export window: its choices, and saving it with a count and Cancel.
import { dateText, openDate } from './dates.js';
import { pace, TIMES } from './change.js';
import { filmPlan, filmSize, startFilm } from './film.js';

const $ = (s) => document.querySelector(s);
const SIZES = { 1080: '1080p', 2160: '4K' }, SPEEDS = [1, 2, 3, 5, 8];
const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.round(seconds) % 60).padStart(2, '0')}`;
const count = (n) => n.toLocaleString('en');
// On Windows, every request of the page also goes through the program that holds the window, and a whole frame is slow
// there. A map packs to a small part of its size, so this makes a video about four times as fast.
const PACK = /Win/.test(navigator.platform) && 'CompressionStream' in window;
const packed = (data) => new Response(new Blob([data]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
async function sendFrame(key, data, copies) {
  const body = PACK ? await packed(data) : data;
  return (await fetch(`video/${key}?copies=${copies}${PACK ? '&packed' : ''}`, { method: 'POST', body })).json();
}
async function ask(answer) {
  const { error, result } = await answer;
  if (error) throw new Error(error);
  return result;
}

/** `read` gives { title, doc, view, base }. `detail` loads the detailed map if the frame needs it. `changed` draws the preview again. */
export function startVideo({ read, frame, detail, changed, say }) {
  let chosen = false, job = null;
  const dates = () => read().doc.dates.length, active = () => chosen && dates() > 1;
  const plan = () => filmPlan(dates(), Number($('#video-speed').value));
  $('#video-speed').replaceChildren(...SPEEDS.map((s) => new Option(`${s} ${s === 1 ? 'second' : 'seconds'} for each change`, s, s === TIMES.change, s === TIMES.change)));
  function show() {
    $('#export-kind').hidden = dates() < 2;
    document.querySelectorAll('[data-export]').forEach((b) => b.setAttribute('aria-pressed', (b.dataset.export === 'video') === active()));
    $('#export-picture').hidden = active(); $('#export-video').hidden = !active();
    if (!active()) return;
    const now = $('#video-size').value || '1080';
    $('#video-size').replaceChildren(...Object.entries(SIZES).map(([short, name]) => new Option(`${name} (${filmSize(frame(), Number(short)).join(' × ')} px)`, short)));
    $('#video-size').value = now;
    const length = Math.round(plan().seconds);
    $('#video-length').textContent = `MP4, ${dates()} dates, ${length < 60 ? `${length} seconds` : `${clock(length)} minutes`}, no sound.`;
  }
  document.querySelectorAll('[data-export]').forEach((b) => { b.onclick = () => { chosen = b.dataset.export === 'video'; show(); changed(); }; });
  $('#video-speed').onchange = show; $('#video-date').onchange = changed;

  async function save() {
    const { title, doc, view, base } = read(), steps = plan(), short = Number($('#video-size').value), date = $('#video-date').checked;
    const [width, height] = filmSize(frame(), short), mine = { stopped: false }, api = window.pywebview.api, began = performance.now();
    let key = null, film = null;
    job?.stop();
    try {
      $('#export').close();
      const place = await ask(api.start_video(title, width, height, steps.fps));
      if (!place) return;
      key = place;
      window.logLine('info', 'export', `Started: video, ${width} × ${height} px, ${steps.frames} frames, ${doc.dates.length} dates, date shown ${date}`);
      mine.stop = () => { mine.stopped = true; }; job = mine;
      $('#video-bar').max = steps.frames; $('#video-bar').value = 0; $('#video-count').textContent = 'Getting ready…'; $('#film').replaceChildren();
      $('#video-progress').showModal();
      film = await startFilm({ docs: doc.dates.map((_, i) => openDate(doc, i)), view, base, detail: await detail(), short, date });
      $('#film').replaceChildren(film.canvas);
      if (await draw(film, steps, mine, (data, copies) => sendFrame(key, data, copies))) {
        $('#video-count').textContent = 'Finishing the file…';
        const name = await ask(api.finish_video(key));
        key = null;
        window.logLine('info', 'export', `Video made in ${((performance.now() - began) / 1000).toFixed(1)} s`);
        say(`Saved ${name}.`);
      } else { window.logLine('info', 'export', 'Video cancelled'); say('Video cancelled. Nothing was saved.'); }
    } catch (error) { window.logLine('error', 'export', `Video failed: ${error.stack ?? error}`); say(`The video was not saved. ${error.message ?? error}`, true); }
    finally {
      if (job === mine) { job = null; $('#video-progress').close(); $('#film').replaceChildren(); }
      if (film) film.canvas.width = film.canvas.height = 0; // Gives the memory back.
      if (key) await api.cancel_video(key); // Removes the unfinished file.
    }
  }
  /** Draw and send every frame. Gives false when the user cancels. */
  async function draw(film, { change, start, end, frames }, mine, send) {
    let sent = Promise.resolve({}), done = 0;
    const last = (frames - start - end) / change;
    // One frame can wait while the next is drawn. So both sides work at the same time, and memory stays small.
    const add = async (copies) => {
      const data = film.pixels();
      await ask(sent);
      sent = send(data, copies); sent.catch(() => {});
      done += copies; $('#video-bar').value = done; $('#video-count').textContent = `Frame ${count(done)} of ${count(frames)}`;
    };
    for (let i = 0; i <= last; i++) {
      const step = await film.prepare(i);
      if (mine.stopped) return false;
      if (i === 0 || i === last) { film.draw(step, 0); await add(i ? end : start); }
      for (let n = 1; i < last && n <= change; n++) {
        if (mine.stopped) return false;
        film.draw(step, pace(n / change, i === 0, i === last - 1)); await add(1);
      }
    }
    await ask(sent);
    return !mine.stopped;
  }
  $('#export-save-video').onclick = save;
  $('#video-cancel').onclick = () => $('#video-progress').close();
  $('#video-progress').addEventListener('close', () => job?.stop()); // Also with Esc.
  return { show, active, save, date: () => { const { doc } = read(); return active() && $('#video-date').checked ? dateText(doc.dates[doc.at]) : ''; } };
}
