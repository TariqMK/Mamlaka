// The steps of scripts/check_e2e.py that run inside the app window.
(() => {
  const m = window.mamlaka, { state, planar: P } = m, stage = document.querySelector('#stage');
  const assert = (ok, message) => { if (!ok) throw new Error(message); };
  const fire = (type, [x, y], more = {}) => {
    const r = stage.getBoundingClientRect();
    const E = type === 'dblclick' ? MouseEvent : PointerEvent;
    stage.dispatchEvent(new E(type, { bubbles: true, clientX: x + r.left, clientY: y + r.top, button: 0, detail: 1, pointerId: 1, ...more }));
  };
  stage.setPointerCapture = () => {}; // Made-up pointers cannot be captured.
  const keyOn = (k, more) => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, ...more }));
  const at = (lon, lat) => m.toScreen([lon * 1e5, lat * 1e5]);
  const frame = () => new Promise((r) => requestAnimationFrame(r));
  const round = (v) => Math.round(v * 10) / 10;

  /** Time between frames while `step` runs once for each frame. */
  async function frames(count, step) {
    const times = [];
    await frame(); let last = await frame();
    const start = last;
    for (let i = 0; i < count && last - start < 3000; i++) { step(i); const now = await frame(); times.push(now - last); last = now; }
    count = times.length;
    times.sort((a, b) => a - b);
    const mean = times.reduce((a, b) => a + b) / count;
    return { fps: round(1000 / mean), middle_ms: round(times[count >> 1]), slowest_5_percent_ms: round(times[Math.floor(count * 0.95)]) };
  }
  const wobble = (lon, lat, w, h, n, seed) => Array.from({ length: n }, (_, i) => {
    const a = (i / n) * 2 * Math.PI, r = 1 + 0.12 * Math.sin(a * 7 + seed) + 0.06 * Math.sin(a * 17 + seed * 3);
    return [lon + w * r * Math.cos(a), lat + h * r * Math.sin(a)];
  });
  /** The window must really show every region, border and empire, or the speed results mean nothing. */
  const shown = () => {
    const { map, empires } = state.doc, count = (s) => document.querySelectorAll(s).length;
    const box = [...document.querySelectorAll('#world [data-region]')].filter((p) => p.getBBox().width > 0).length;
    assert(box === map.regions.size, `The window shows ${box} of ${map.regions.size} regions`);
    assert(count('#world [data-border]') === map.borders.size, 'The window does not show every border');
    assert(count('#empire-list li') === empires.length, 'The list does not show every empire');
  };
  const claims = () => [...state.doc.map.regions.values()];

  window.checks = {
    async draw() {
      keyOn('p');
      for (const p of [[-5, 36], [20, 36], [25, 50], [0, 52]]) fire('pointerdown', at(...p));
      keyOn('Enter');
      assert(claims().length === 1, 'The pen made no region');
      document.querySelector('#new-empire').click();
      keyOn('f');
      const line = wobble(30, 45, 14, 9, 120, 1).map((p) => at(...p));
      fire('pointerdown', line[0]); line.forEach((p) => fire('pointermove', p)); await frame(); fire('pointerup', line[0]);
      assert(claims().length === 2, 'The freehand tool made no region');
      const two = state.doc.map;
      assert([...two.borders.values()].some((b) => b.left && b.right), 'The regions share no border');
      document.querySelector('#new-empire').click();
      keyOn('c'); fire('pointerdown', at(78, 22));
      const withCountry = claims().length;
      assert(withCountry > 2, `The country tool made no region. ${document.querySelector('#status').textContent}`);
      document.querySelector('[data-mode=dispute]').click();
      keyOn('p');
      for (const p of [[28, 40], [75, 15], [75, 35], [38, 50]]) fire('pointerdown', at(...p), { altKey: true });
      fire('dblclick', at(38, 50));
      assert(claims().some((r) => Object.keys(r.claims).length === 2), 'Dispute made no disputed region');
      const beforeSplit = claims().length;
      keyOn('s');
      for (const p of [[10, 30], [12, 58]]) fire('pointerdown', at(...p), { altKey: true });
      document.querySelector('#empire-list .pick').click();
      keyOn('Enter');
      assert(claims().length === beforeSplit + 1, `The split tool did not divide the region. ${document.querySelector('#status').textContent}`);
      const last = JSON.stringify(P.toJSON(state.doc.map));
      for (let i = 0; i < 50; i++) keyOn('z', { metaKey: true });
      assert(claims().length === 0, 'Undo did not return to the empty map');
      for (let i = 0; i < 50; i++) keyOn('z', { metaKey: true, shiftKey: true });
      assert(JSON.stringify(P.toJSON(state.doc.map)) === last, 'Redo did not return to the last map');
      shown();
      return `${claims().length} regions`;
    },

    async drag() {
      // Drag a point on a shared border with the pointer, then check both neighbours.
      const b = [...state.doc.map.borders.values()].filter((x) => x.left && x.right && x.points.length > 4)[0];
      keyOn('v');
      state.region = b.left; m.refresh();
      const index = b.points.length >> 1, from = m.toScreen(b.points[index]), to = [from[0] + 6, from[1] + 2];
      fire('pointerdown', from); fire('pointermove', to); await frame(); await frame(); fire('pointerup', to);
      const after = state.doc.map.borders.get(b.id);
      assert(after !== b && after.points[index].join() !== b.points[index].join(), 'The point did not move');
      assert(P.check(state.doc.map).length === 0, 'The map check failed after a drag');
      return 'moved';
    },

    async empires() {
      const $ = (q) => document.querySelector(q), list = () => state.doc.empires.map((e) => e.name).join();
      const set = (q, value, type = 'change') => { $(q).value = value; $(q).dispatchEvent(new Event(type, { bubbles: true })); };
      const start = state.doc, steps = state.past.length;
      $('#empire-list .pick').click();
      set('#e-name', 'Ottoman Empire'); set('#e-dates', '1299 to 1922');
      assert(state.doc.empires[0].name === 'Ottoman Empire' && $('#empire-list .pick').textContent.trim() === 'Ottoman Empire' && state.doc.empires[0].dates === '1299 to 1922', 'The name or dates did not change');
      for (const v of ['0.6', '0.5', '0.4']) set('#e-opacity', v, 'input');
      set('#e-opacity', '0.4');
      assert(state.past.length === steps + 3, 'A slider move must be one undo step');
      set('#e-pattern', 'dots'); set('#e-border-style', 'dashed'); set('#e-width', '3');
      await frame(); await frame();
      const id = state.doc.empires[0].id;
      assert($(`#patterns #dots-${id}`) && $(`#world #empire-${id}-borders [stroke-width="3"][stroke-dasharray]`), 'The map does not show the new style');
      $('#duplicate').click();
      assert(list().startsWith('Ottoman Empire copy,Ottoman Empire'), 'Duplicate failed');
      assert(!claims().some((r) => state.empire in r.claims), 'A copy must have no land');
      // Reorder with the pointer, then with the keyboard.
      const rows = [...document.querySelectorAll('#empire-list li')], y = (r) => r.getBoundingClientRect().top + 18;
      const go = (type, target, clientY) => target.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, clientX: 1100, clientY }));
      const [a, b] = [y(rows[0]), y(rows[2])];
      go('pointerdown', rows[0].querySelector('.pick'), a); go('pointermove', window, b); go('pointerup', window, b);
      assert(state.doc.empires[2].name === 'Ottoman Empire copy', 'Dragging a row did not reorder the list');
      const copy = $(`[data-id="${state.doc.empires[2].id}"] .pick`);
      copy.focus(); copy.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', altKey: true, bubbles: true }));
      assert(state.doc.empires[1].name === 'Ottoman Empire copy', 'The keyboard did not reorder the list');
      // Locked land is safe from drawing and from dragging.
      const first = state.doc.empires[0].id, land = JSON.stringify(P.toJSON(state.doc.map));
      $(`[data-id="${first}"] [data-part=locked]`).click();
      keyOn('v'); state.region = claims().find((r) => first in r.claims).id; m.refresh();
      const border = [...state.doc.map.borders.values()].find((x) => [x.left, x.right].includes(state.region) && x.points.length);
      const from = m.toScreen(border.points[0]);
      fire('pointerdown', from); fire('pointermove', [from[0] + 20, from[1] + 20]); await frame(); await frame(); fire('pointerup', from);
      assert(JSON.stringify(P.toJSON(state.doc.map)) === land && /locked/.test($('#status').textContent), 'A locked border moved');
      assert($('#delete') && [...document.querySelectorAll('#region-options button')].some((x) => x.disabled), 'Locked claims can be changed');
      $(`[data-id="${first}"] [data-part=locked]`).click();
      // Change the control type of a region, then hide the empire.
      $('#region-options [data-control=vassal]').click();
      assert(state.doc.map.regions.get(state.region).claims[first] === 'vassal' && $(`#patterns #vassal-${first}`), 'The control type did not change');
      $(`[data-id="${first}"] [data-part=visible]`).click();
      assert(!$(`#world #empire-${first}`), 'A hidden empire is still drawn');
      $(`[data-id="${first}"] .pick`).click(); $('#delete').click();
      assert(!claims().some((r) => first in r.claims), 'Delete left land behind');
      while (state.past.length > steps) keyOn('z', { metaKey: true });
      assert(state.doc === start, 'Undo did not return to the start');
      // Leave a good example in the window for the picture.
      for (let i = 0; i < 12; i++) keyOn('z', { metaKey: true, shiftKey: true });
      const r = claims().find((x) => Object.keys(x.claims).length === 1);
      m.fit(); m.zoom(3.2, at(38, 38)); state.region = r.id; m.refresh();
      await new Promise((done) => setTimeout(done, 300));
      return list();
    },

    async dates() {
      const $ = (q) => document.querySelector(q), start = state.doc, steps = state.past.length, wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const land = () => JSON.stringify(P.toJSON(state.doc.map)), years = () => [...document.querySelectorAll('[data-date] strong')].map((b) => b.textContent).join();
      const fill = (year, label = '') => { $('#d-year').value = year; $('#d-label').value = label; $('#date-form').requestSubmit(); };
      assert(!$('#dates-empty').hidden && $('#dates-scroll').hidden, 'A project without dates must only offer to add one');
      $('#add-date').click(); assert(!$('#date-form').hidden && document.activeElement === $('#d-year'), 'The form did not open');
      fill('x'); assert(/Type a year/.test($('#date-problem').textContent), 'A wrong year was accepted');
      fill('1500'); $('#add-date').click(); assert($('#d-year').value === '1550', 'No year was suggested');
      fill('1500'); assert(/already/.test($('#date-problem').textContent), 'The same year was accepted');
      fill('1600', 'Later'); assert(years() === '1500,Later' && state.doc.at === 1, `The dates are ${years()}`);
      const before = land(), e = claims().map((r) => Object.keys(r.claims)[0])[0];
      m.setDoc({ ...state.doc, map: P.addLand(state.doc.map, P.prepareRing([[-70, -10], [-50, -10], [-50, 5], [-70, 5]]), { empire: e }) });
      const after = land(); assert(after !== before && /\+\d+%/.test($('[data-date="1"] .change').textContent), `The card does not show the change: ${$('[data-date="1"]').textContent}`);
      const seen = () => [...document.querySelectorAll('#dates-track canvas')].map((c) => c.toDataURL()); await wait(600); const [one, two] = seen(); assert(one !== two && one.length > 3000, 'The small maps do not show the land');
      // The cards, the keys and the line above the cards all open a date. This is not an undo step.
      const made = state.past.length;
      $('[data-date="0"]').click(); assert(land() === before && $('[data-date="0"]').getAttribute('aria-current') === 'true', 'The other date changed too');
      $('[data-date="0"]').focus(); document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      assert(land() === after && document.activeElement === $('[data-date="1"]'), 'The arrow key did not open the next date');
      const box = $('#dates-line').getBoundingClientRect();
      $('#dates-line').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: box.left + 50, clientY: box.top + 1 })); dispatchEvent(new PointerEvent('pointerup'));
      assert(land() === before && state.past.length === made, 'The line did not open the first date');
      // Undo opens the date that changed. A colour belongs to every date, so undo stays here.
      keyOn('z', { metaKey: true }); assert(state.doc.at === 1 && land() === before, 'Undo did not open the date that changed');
      $('[data-date="0"]').click(); keyOn('z', { metaKey: true, shiftKey: true }); assert(state.doc.at === 1 && land() === after, 'Redo did not open the date that changed');
      m.setDoc({ ...state.doc, empires: state.doc.empires.map((x) => ({ ...x, opacity: 0.5 })) });
      $('[data-date="0"]').click(); keyOn('z', { metaKey: true }); assert(state.doc.at === 0 && land() === before, 'Undo of a colour changed the date');
      const saved = JSON.parse(m.written()); assert(saved.schema_version === 2 && saved.dates.length === 2 && saved.dates[1].regions.length > saved.dates[0].regions.length, 'The dates are not in the file');
      $('[data-date="0"]').click(); assert(!$('#date-form').hidden, 'The open date cannot be edited'); await wait(50);
      $('#date-delete').click(); assert(years() === 'Later' && land() === after, 'The date was not deleted');
      while (state.past.length > steps) keyOn('z', { metaKey: true });
      assert(state.doc === start && $('#dates-scroll').hidden, 'Undo did not return to the start');
      // How long a save takes with many dates.
      let doc = state.doc; const D = m.dates; for (let i = 0; i < 20; i++) doc = D.addDate(doc, { year: 1400 + i * 10 });
      const began = performance.now(), size = m.write({ ...state, doc }).length;
      return { twenty_dates_ms: Math.round(performance.now() - began), twenty_dates_kb: Math.round(size / 1024), regions: claims().length };
    },

    async playback() {
      const $ = (q) => document.querySelector(q), { player, dates: D } = m, before = state.past.length, wait = async (test, name) => {
        for (const end = performance.now() + 10000; performance.now() < end;) { if (test()) return; await new Promise(requestAnimationFrame); }
        throw new Error(`No ${name} after 10 seconds: ${JSON.stringify(player.state()).slice(0, 200)}`);
      };
      assert($('#play').hidden, 'Play must wait for a second date');
      const start = state.doc, e = claims().map((r) => Object.keys(r.claims)[0])[0], more = (doc, ring, who = e) => ({ ...doc, map: P.addLand(doc.map, P.prepareRing(ring), { empire: who }) });
      let doc = D.addDate(D.addDate(start, { year: 1500 }), { year: 1600 });
      doc = D.addDate(D.settleDates(more(doc, [[-70, -20], [-45, -20], [-45, 8], [-70, 8]])), { year: 1700 });
      doc = D.settleDates(more(doc, [[100, 20], [125, 20], [125, 45], [100, 45]]));
      m.setDoc(D.openDate(doc, 0)); m.fit(); await new Promise((r) => setTimeout(r, 300)); // The date bar gets higher, and that changes the size of the map.
      assert(!$('#play').hidden, 'Play is hidden');
      const saved = m.written(), steps = state.past.length, mark = () => parseFloat($('#dates-mark').style.left), at = mark();
      // A selected region makes the bar above the map higher. Play clears it, so the map changes size when play starts.
      const toolBefore = state.tool; state.tool = 'select'; state.region = [...state.doc.map.regions.keys()][0]; m.refresh();
      const bar = $('#options').style; bar.minHeight = '90px'; await new Promise((r) => setTimeout(r, 300)); new MutationObserver((_, o) => { o.disconnect(); bar.minHeight = ''; }).observe($('#status'), { childList: true });
      // Pause in the middle of the first change. The map shows a picture that is not one of the dates.
      $('#play').click(); await wait(() => player.state().t > 0.35, 'change'); $('#play').click();
      const canvas = $('canvas.play'), pixels = () => canvas.toDataURL(), still = pixels(), t = player.state().t;
      assert($('#play').textContent === 'Play' && $('#stage').classList.contains('playing') && mark() > at, 'Pause did not hold the play');
      await new Promise((r) => setTimeout(r, 200)); assert(pixels() === still && player.state().t === t, 'The map moved during the pause');
      assert($('#play-words [data-name]'), 'There are no names'); assert(getComputedStyle($('#words').parentNode).visibility === 'hidden', 'The names of the map are still there');
      const ids = [...document.querySelectorAll('#stage [id]')].map((x) => x.id); assert(new Set(ids).size === ids.length, 'Two things on the map have the same id');
      // Go on to the end. It stops on the last date, and the next play starts at the first.
      $('#play').click(); await wait(() => !player.state().on, 'end');
      assert(state.doc.at === 2 && !$('#stage').classList.contains('playing') && $('#play').textContent === 'Play', 'Play did not stop on the last date');
      const { took } = player.state(), longest = Math.max(...took.frames);
      assert(longest < 250, `The land stood still for ${Math.round(longest)} ms`);
      $('#play').click(); await wait(() => player.state().t > 0.1, 'second play'); assert(state.doc.at === 0, 'Play did not start again at the first date');
      // A press on the map only stops. It must not draw.
      const tool = state.tool; state.tool = 'country'; const r = $('#stage').getBoundingClientRect();
      $('#stage').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }));
      assert(!player.state().on && state.past.length === steps, 'The press on the map did more than stop'); state.tool = tool;
      // So do Esc, a click on a date and every change.
      m.goToDate(0); $('#play').click(); await wait(() => player.state().t > 0.1, 'third play'); keyOn('Escape'); assert(!player.state().on, 'Esc did not stop the play');
      m.goToDate(0); $('#play').click(); await wait(() => player.state().t > 0.1, 'fourth play'); $('[data-date="2"]').click(); assert(!player.state().on && state.doc.at === 2 && $('#date-form').hidden, 'A click on a date did not open it');
      m.goToDate(0); $('#play').click(); await wait(() => player.state().t > 0.1, 'fifth play'); m.setDoc(state.doc); assert(!player.state().on, 'A change did not stop the play');
      keyOn('z', { metaKey: true }); m.goToDate(0);
      assert(m.written() === saved, 'Play changed the project');
      while (state.past.length > before) keyOn('z', { metaKey: true });
      assert(state.doc === start, 'Undo did not return to the start'); state.tool = toolBefore; m.refresh();
      const times = took.frames.toSorted((a, b) => a - b), mean = times.reduce((a, b) => a + b, 0) / times.length;
      return { ready_ms: took.ready, frames_per_second: Math.round(1000 / mean), slowest_ms: Math.round(times.at(-1)) };
    },

    async video() {
      const $ = (q) => document.querySelector(q), D = m.dates, before = state.past.length, start = state.doc, title = state.title, message = () => $('#status').textContent;
      const set = (q, value) => { $(q).value = value; $(q).dispatchEvent(new Event('change')); };
      const wait = async (test, name) => { for (const end = performance.now() + 40000; performance.now() < end;) { if (test()) return; await new Promise((r) => setTimeout(r, 10)); } throw new Error(`No ${name}: ${message()}`); };
      await m.openExport(); assert($('#export-kind').hidden && $('#export-video').hidden && !$('#export-picture').hidden, 'A video needs two dates'); $('#export').close();
      const e = claims().map((r) => Object.keys(r.claims)[0])[0], more = (doc, ring) => ({ ...doc, map: P.addLand(doc.map, P.prepareRing(ring), { empire: e }) }); assert(e, 'This step needs the land of the steps before it');
      let doc = D.addDate(D.addDate(start, { year: 1500 }), { year: 1600 });
      doc = D.addDate(D.settleDates(more(doc, [[-70, -20], [-45, -20], [-45, 8], [-70, 8]])), { year: 1700, label: 'Treaty of Salt' });
      m.setDoc(D.openDate(D.settleDates(more(doc, [[100, 20], [125, 20], [125, 45], [100, 45]])), 0));
      // The first and last frame must be the same picture as a PNG of that date.
      const far = [], docs = [0, 1, 2].map((i) => D.openDate(state.doc, i));
      const film = await m.film.startFilm({ docs, view: state.view, base: m.base, detail: null, short: 1080, date: true });
      for (const i of [0, 2]) {
        film.draw(await film.prepare(i), 0);
        const a = film.pixels(), file = m.page.svgFile(state.view, { ...docs[i], base: m.base, date: D.dateText(docs[i].dates[i]) }, film.width), c = new OffscreenCanvas(film.width, film.height).getContext('2d');
        c.drawImage(await createImageBitmap(await m.page.pngFile(file)), 0, 0, film.width, film.height); const b = c.getImageData(0, 0, film.width, film.height).data;
        let sum = 0; for (let p = 0; p < a.length; p++) sum += Math.abs(a[p] - b[p]);
        far.push(round(sum / a.length * 10) / 10);
      }
      assert(Math.max(...far) < 1, `The frames and the PNG differ by ${far}`);
      const ends = await film.prepare(0), now = await film.prepare(1); film.draw(ends, 1); const arrived = film.pixels(); film.draw(now, 0); const next = film.pixels();
      let jump = 0; for (let p = 0; p < next.length; p++) if (Math.abs(next[p] - arrived[p]) > 24) jump++;
      assert(jump / next.length < 0.001, `The video jumps when it gets to a date: ${jump} values`);
      // The window: choose the video, see the date in the preview, and save.
      state.title = 'Video check'; await m.openExport(); assert(!$('#export-kind').hidden, 'The video cannot be chosen');
      $('[data-export=video]').click(); assert($('#export-picture').hidden && !$('#export-video').hidden, 'The video choices are hidden');
      set('#video-speed', '1'); assert(/3 dates, 5 seconds/.test($('#video-length').textContent), $('#video-length').textContent);
      assert(m.video.date() === '1500', 'The preview does not show the date');
      const cut = () => { const box = $('#preview').getBoundingClientRect(), r = $('#preview-image').getBoundingClientRect(), d = $('#export'); return r.bottom > box.bottom + 1 || r.top < box.top - 1 || d.scrollHeight > d.clientHeight + 1; };
      const shape = state.doc.page.crop; for (const ratio of [9 / 16, 16 / 9]) { m.setDoc({ ...state.doc, page: { ...state.doc.page, crop: { shape: 'custom', at: [20, 30], width: 200 * Math.min(1, ratio), ratio } } }); await m.openExport().catch(() => {}); await frame(); assert(!cut(), `The preview is cut off, shape ${ratio}`); }
      m.setDoc({ ...state.doc, page: { ...state.doc.page, crop: shape } }); m.video.show();
      const steps = state.past.length, saved = m.written(), t = performance.now();
      $('#export-save-video').click(); await wait(() => /^Frame/.test($('#video-count').textContent), 'progress');
      assert($('#video-progress').open && $('#film canvas') && $('#video-bar').max === 141, 'The progress is not shown');
      await wait(() => !$('#video-progress').open, 'end'); await wait(() => message(), 'message');
      assert(message() === 'Saved Video check.mp4.', message()); const ms = Math.round(performance.now() - t);
      // Cancel, with the button and with Esc.
      state.title = 'Cancelled';
      for (const stop of [() => $('#video-cancel').click(), () => $('#video-progress').close()]) {
        $('#status').textContent = ''; $('#export-save-video').click(); await wait(() => $('#video-bar').value > 30 && $('#video-progress').open && /^Frame/.test($('#video-count').textContent), 'progress'); stop();
        await wait(() => /cancelled/.test(message()), 'answer to Cancel');
      }
      await new Promise((r) => setTimeout(r, 300));
      const { error } = await (await fetch('video/old?copies=1', { method: 'POST', body: new Uint8Array(4) })).json(); assert(/stopped/.test(error), 'An old frame was accepted');
      assert(m.written().replace('Cancelled', 'Video check') === saved && state.past.length === steps, 'The video changed the project');
      state.title = title; while (state.past.length > before) keyOn('z', { metaKey: true }); assert(state.doc === start, 'Undo did not return to the start');
      await m.openExport(); assert(!$('#export-picture').hidden, 'With one date, only a picture is possible'); $('#export').close();
      return { size: [film.width, film.height], frames: 141, ms, difference_of_255: far };
    },

    async finished_map() {
      const $ = (q) => document.querySelector(q), wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const set = (q, value, type = 'change') => { $(q).value = value; $(q).dispatchEvent(new Event(type, { bubbles: true })); };
      const colour = (q) => getComputedStyle($(q)).fill, start = state.past.length, land = JSON.stringify(P.toJSON(state.doc.map));
      // Themes: one click changes the sea, the land and the letters. One undo brings them back.
      $('#tab-map').click();
      const dark = colour('#sea path');
      document.querySelectorAll('.theme > button')[1].click(); await frame();
      assert(state.doc.page.theme === 'parchment' && colour('#sea path') === 'rgb(211, 204, 175)' && dark === 'rgb(22, 32, 43)', `The sea is ${colour('#sea path')}, before ${dark}`);
      assert(state.past.length === start + 1, 'A theme must be one undo step');
      set('[data-colour=sea]', '#c9d6d3', 'input'); set('[data-colour=sea]', '#c9d6d3'); await frame(); await frame();
      assert(colour('#sea path') === 'rgb(201, 214, 211)' && !$('#save-theme').hidden, 'The sea colour did not change');
      set('#theme-name', 'My paper'); $('#keep-theme').click();
      assert(document.querySelectorAll('.theme').length === 5 && $('#save-theme').hidden, 'The theme was not saved');
      document.querySelector('.theme .icon').click(); assert(document.querySelectorAll('.theme').length === 4, 'The theme was not deleted');
      $('#theme-status button').click(); assert(document.querySelectorAll('.theme').length === 5, 'Undo did not bring the theme back');
      $('[data-show=rivers]').click(); assert(!$('#world #rivers'), 'The rivers are still shown'); $('[data-show=rivers]').click();
      // Title, subtitle, credit and legend.
      set('#m-title', 'The eastern Mediterranean'); set('#m-subtitle', 'سلطنتِ عثمانیہ, around 1550');
      assert($('#words #map-title') && $('#words #map-legend') && $('#words #map-credit'), 'A part of the page is missing');
      // Labels: drag one on the map, then bend, turn and stretch it, then place it automatically again.
      $('#tab-empires').click(); m.fit(); m.zoom(2.5, at(35, 42)); keyOn('v'); await wait(200);
      const l = { ...m.places().toSorted((a, b) => b.size - a.size)[0] }, on = [l.x * state.k + state.x, l.y * state.k + state.y], to = [on[0] + 40, on[1] + 25];
      const steps = state.past.length, label = () => state.doc.empires.find((e) => e.id === l.id).label;
      fire('pointerdown', on);
      for (const part of [0.3, 0.6, 1]) { fire('pointermove', [on[0] + 40 * part, on[1] + 25 * part]); await frame(); await frame(); }
      fire('pointerup', to);
      const now = m.places().find((x) => x.id === l.id);
      assert(label().at && Math.hypot(now.x - l.x - 40 / state.k, now.y - l.y - 25 / state.k) < 0.01 && state.past.length === steps + 1, 'The name did not follow the pointer');
      assert(!$('#label-fields').hidden && state.empire === l.id, 'A click on a name must open its settings');
      for (const v of ['0.1', '0.3', '0.5']) set('#l-curve', v, 'input');
      set('#l-curve', '0.5'); set('#l-rotate', '-12'); set('#l-size', '30'); set('#l-stretch', '0.2');
      assert(state.past.length === steps + 5 && label().curve === 0.5 && label().rotate === -12 && label().stretch === 0.2, 'The name settings did not change');
      assert(Math.abs(Number($('#l-size').value) - 30) < 1, 'The size does not show the chosen size');
      set('#l-text', 'سلطنتِ عثمانیہ'); assert($(`#label-${l.id} path`).getBBox().width > 0, 'The Urdu name is not drawn');
      set('#l-text', '中'); assert(/do not have 中/.test($('#status').textContent), 'A missing character was not reported');
      while (state.past.length > steps) keyOn('z', { metaKey: true });
      assert(!label().at && JSON.stringify(P.toJSON(state.doc.map)) === land, 'Undo did not restore the name');
      // Crop: choose a shape, move it, change its size.
      keyOn('k'); $('[data-crop="16:9"]').click(); await wait(200);
      const f = m.frame(), corner = [(f.x + f.width) * state.k + state.x, (f.y + f.height) * state.k + state.y], inside = [corner[0] - 60, corner[1] - 60];
      const ratio = (b) => b.width / b.height;
      assert(Math.abs(ratio(f) - 16 / 9) < 1e-6, 'The frame is not 16:9');
      fire('pointerdown', inside); fire('pointermove', [inside[0] - 20, inside[1]]); fire('pointerup', inside);
      assert(Math.abs(m.frame().x - f.x + 20 / state.k) < 0.02, 'The frame did not move');
      const moved = m.frame(), grip = [corner[0] - 20, corner[1]];
      fire('pointerdown', grip); fire('pointermove', [grip[0] + 40, grip[1]]); fire('pointerup', grip);
      const big = m.frame();
      assert(big.width > moved.width && Math.abs(ratio(big) - 16 / 9) < 1e-6 && Math.abs(big.x - moved.x) < 0.02, 'The corner did not change the size');
      $('[data-crop="custom"]').click(); $('[data-crop="1:1"]').click(); assert(ratio(m.frame()) === 1, 'The frame is not square');
      $('[data-crop="16:9"]').click(); $('#crop-fit').click(); m.fit(); await wait(200);
      assert(stage.clientWidth >= m.frame().width * state.k, 'The frame does not fit in the window');
      shown();
      return `${m.places().length} names`;
    },
    async same_picture() {
      // The preview, the PNG and the window must show the same page. Compare them pixel by pixel.
      const f = m.frame(), w = 1280, h = Math.round((1280 * f.height) / f.width), pixels = async (source) => {
        const c = document.createElement('canvas'); c.width = w; c.height = h;
        const x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(source, 0, 0, w, h); return x.getImageData(0, 0, w, h).data;
      };
      document.querySelector('#tab-map').click();
      await m.openExport(); await frame();
      // A new image, because the web view keeps a smaller copy of the one on screen.
      const whole = new Image(); whole.src = document.querySelector('#preview-image').src; await whole.decode();
      const a = await pixels(whole), b = await pixels(await createImageBitmap(await m.makeExport('png', 1280)));
      let sum = 0; for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
      const difference = sum / a.length, ink = new Set(); for (let i = 0; i < a.length; i += 4) ink.add(`${a[i]},${a[i + 1]},${a[i + 2]}`);
      assert(ink.size > 100, 'The preview is empty');
      assert(difference < 1, `The preview and the PNG differ by ${difference}`);
      const svg = await (await m.makeExport('svg')).text();
      assert(!/var\(|<text|NaN/.test(svg), 'The SVG is not complete');
      return { mean_difference_of_255: Math.round(difference * 1000) / 1000 };
    },

    async keyboard() {
      // Draw, select, move and crop with keys only, as a person without a mouse does.
      const $ = (q) => document.querySelector(q), start = state.doc, wait = () => new Promise((r) => setTimeout(r, 60));
      document.querySelector('#export').close(); $('#tab-empires').click();
      const key = (k, more = {}) => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...more }));
      // Places from the middle of the window, so that they are on the map at every window size.
      const at = (x, y) => [stage.clientWidth / 2 + x - 380, stage.clientHeight / 2 + y - 265];
      const go = async (x, y) => { // Large steps first, then single pixels.
        const cross = () => $('#overlay .crosshair').getAttribute('d').match(/^M(-?[\d.]+) (-?[\d.]+)/).slice(1).map(Number).map((v, i) => v + (i ? 0 : 12));
        if (!$('#overlay .crosshair')) key('ArrowRight');
        for (let i = 0; i < 400; i++) {
          const [cx, cy] = cross(), dx = x - cx, dy = y - cy, far = Math.max(Math.abs(dx), Math.abs(dy));
          if (far < 1) break;
          const across = Math.abs(dx) >= Math.abs(dy), size = across ? Math.abs(dx) : Math.abs(dy);
          key(across ? (dx > 0 ? 'ArrowRight' : 'ArrowLeft') : dy > 0 ? 'ArrowDown' : 'ArrowUp', { shiftKey: size >= 50, altKey: size < 10 });
        }
        await wait();
      };
      m.setDoc({ ...state.doc, map: P.emptyMap(), page: { ...state.doc.page, crop: { ...state.doc.page.crop, shape: 'world' } } }); m.fit(); stage.focus();
      assert(document.activeElement === stage, 'The map cannot have the keyboard focus');
      const e = state.doc.empires.find((x) => x.visible && !x.locked); state.empire = e.id;
      // An Urdu keyboard sends other letters for the same keys.
      key('ح', { code: 'KeyP' }); assert(state.tool === 'pen', 'P does not work with an Urdu keyboard');
      for (const p of [[300, 200], [460, 200], [460, 330], [300, 330]]) { await go(...at(...p)); key(' ', { altKey: true }); }
      key('Enter'); await wait();
      assert(claims().length === 1, `The keyboard drew no region. ${$('#status').textContent}`);
      key('v'); await go(...at(380, 300)); key(' '); await wait();
      assert(state.region, 'Space did not select the region');
      const steps = state.past.length, shape = JSON.stringify(P.toJSON(state.doc.map));
      await go(...at(300, 200)); key(' '); await go(...at(270, 180)); key('Escape'); await wait();
      assert(JSON.stringify(P.toJSON(state.doc.map)) === shape && state.past.length === steps, 'Esc did not cancel the move');
      await go(...at(300, 200)); key(' '); await go(...at(270, 180)); key(' '); await wait();
      assert(JSON.stringify(P.toJSON(state.doc.map)) !== shape && state.past.length === steps + 1, `The point did not move. ${$('#status').textContent}`);
      const corners = () => [...state.doc.map.borders.values()].reduce((n, b) => n + b.points.length, 0), had = corners();
      await go(...at(460, 265)); key('Enter'); await wait(); assert(corners() === had + 1, 'Enter did not add a point');
      key('Delete'); await wait(); assert(corners() === had, 'Delete did not remove the point');
      const l = { ...m.places()[0] }; assert(l, 'There is no name');
      const on = [l.x * state.k + state.x, l.y * state.k + state.y];
      await go(...on); key(' '); await go(on[0] + 30, on[1] + 20); key(' '); await wait();
      assert(state.doc.empires.find((x) => x.id === e.id).label.at, 'The name did not move');
      const k0 = state.k; key('+'); await new Promise((r) => setTimeout(r, 500)); assert(Math.abs(state.k / k0 - 1.25) < 1e-6, '+ did not zoom in by one step'); key('-'); key('0'); await frame(); await frame(); assert(Math.abs(state.k - k0) < 1e-9, '0 did not show the page');
      // Space still presses a focused button, and a shortcut list opens with ?.
      $('#tab-map').focus(); assert(key(' '), 'The map took Space away from a button');
      stage.focus(); key('?'); await wait(); assert($('#shortcuts').open, 'The shortcut list did not open');
      $('#shortcuts').close();
      key('ز', { code: 'KeyS', ctrlKey: true }); await wait();
      // Every control can have the focus and has a name.
      const silent = [...document.querySelectorAll('button, input, select, summary')].filter((c) => c.tabIndex >= 0 && !(c.getAttribute('aria-label') || c.textContent.trim() || c.labels?.length || c.title || c.ariaLabelledByElements?.length));
      assert(!silent.length, `No name: ${silent.map((c) => c.id || c.outerHTML.slice(0, 60)).join(', ')}`);
      await go(...at(420, 260)); await wait();
      window.afterKeyboard = () => { while (state.doc !== start && state.past.length) document.querySelector('#undo').click(); };
      return `${$('#status').textContent || 'no message'}`;
    },
    async help_screens() {
      const $ = (q) => document.querySelector(q), wait = (ms) => new Promise((r) => setTimeout(r, ms));
      window.afterKeyboard?.(); m.fit();
      window.openHelp('shortcuts'); assert($('#shortcuts').open, 'No shortcut list');
      window.openHelp('about'); assert(!$('#shortcuts').open && $('#about').open, 'About did not open');
      assert(/^Version \d/.test($('#about-version').textContent) && /data$/.test($('#about-folder').textContent), 'About is not complete');
      $('#licences').open = true; await wait(300);
      const text = $('#licence-text').textContent; assert(/HarfBuzz/.test(text) && /SIL OPEN FONT/i.test(text), 'The licences are missing');
      $('#licences').open = false; await wait(50);
      assert($('#version').title === 'Check for updates' && $('#view-logs').title.startsWith('Show the log file in'), 'The help buttons are not ready');
      window.showLogProblem({ path: '/a/Mamlaka.log', problem: 'a test' }); assert($('#log-problem').open && $('#log-path').textContent === '/a/Mamlaka.log', 'No path to the log file');
      // The real check needs the internet, so check_e2e.py answers in its place.
      $('#version').click(); assert($('#version').disabled && $('#version').textContent === 'checking…', 'The check did not start');
      for (let i = 0; i < 50 && !$('#update').open; i++) await wait(100);
      assert($('#update').open && /is available/.test($('#update-headline').textContent) && $('#update-notes pre').textContent === 'Notes' && $('#version').classList.contains('newer') && /^v\d/.test($('#version').textContent), 'The update was not shown');
      return `${Math.round(text.length / 1024)} KB of licences`;
    },
    async unexpected_error() {
      const $ = (q) => document.querySelector(q), wait = (ms) => new Promise((r) => setTimeout(r, ms));
      document.querySelectorAll('dialog[open]').forEach((d) => d.close()); await m.library.flush();
      const before = m.written();
      // From a script of the page. Qt hides the words of an error that comes from code put in from outside.
      const script = document.createElement('script');
      script.textContent = "setTimeout(() => { throw new Error('A test of the error window'); }); Promise.reject(new Error('A second error'));";
      document.head.append(script); script.remove();
      await wait(100);
      assert($('#failure').open && /is saved/.test($('#failure-text').textContent) && /A test of the error/.test($('#failure-details').textContent) && /A second error/.test($('#failure-details').textContent), 'The error was not explained');
      assert(m.written() === before, 'The error changed the project');
      window.afterPicture = () => $('#failure-continue').click();
      return $('#failure-title').textContent;
    },
    async urdu_map() {
      const $ = (q) => document.querySelector(q), set = (q, v) => { $(q).value = v; $(q).dispatchEvent(new Event('change', { bubbles: true })); };
      window.afterPicture?.(); assert(!$('#failure').open, 'The error window did not close');
      const start = state.past.length;
      $('#tab-map').click(); document.querySelectorAll('.theme > button')[1].click();
      set('#m-title', 'سلطنتیں اور سرحدیں'); set('#m-subtitle', '۱۵۵۰ء کے قریب'); set('#m-words', 'ur');
      for (const p of ['title', 'legend']) { const s = $(`[data-place=${p}]`); s.value = s.value.replace('left', 'right'); s.dispatchEvent(new Event('change')); }
      const names = ['سلطنتِ عثمانیہ', 'سلطنتِ عثمانیہ', 'صفوی سلطنت', 'مغلیہ سلطنت'];
      m.setDoc({ ...state.doc, empires: state.doc.empires.map((e, i) => ({ ...e, name: names[i] ?? e.name, dates: '' })) });
      const nastaliq = $('#map-legend').innerHTML; set('#m-script', 'NotoNaskh'); await frame();
      assert($('#map-legend').innerHTML !== nastaliq, 'The letter style did not change');
      set('#m-script', 'auto'); m.fit(); await new Promise((r) => setTimeout(r, 300));
      assert(!/do not have/.test($('#status').textContent), $('#status').textContent);
      window.afterUrdu = () => { while (state.past.length > start) $('#undo').click(); };
      return `${m.places().length} names`;
    },

    async projects() {
      window.afterUrdu?.();
      document.querySelector('#export').close();
      const $ = (q) => document.querySelector(q), { library } = m, until = async (test, what) => {
        for (let i = 0; i < 200; i++) { if (test()) return; await new Promise((r) => setTimeout(r, 20)); }
        throw new Error(`Waited too long: ${what}. ${$('#library-status').textContent} ${$('#status').textContent}`);
      };
      const title = (text) => { $('#title').value = text; $('#title').dispatchEvent(new Event('change')); };
      const files = () => [...document.querySelectorAll('#project-list li')].map((li) => li.dataset.file);
      const row = (file, n) => document.querySelectorAll(`#project-list [data-file="${file}"] button`)[n];
      title('Two empires: 1550');
      await until(() => $('#saved').textContent === 'Saved' && library.status().file === 'Two empires- 1550.mamlaka', 'the first save');
      const first = m.written();
      $('#open-library').click(); await until(() => files().length === 2, 'the list');
      row('Two empires- 1550.mamlaka', 1).click(); await until(() => files().length === 3, 'the copy');
      $('#new-project').click(); await until(() => !$('#library').open, 'a new project');
      assert(!claims().length && library.status().file === null && !state.past.length, 'The new project is not empty');
      // Two quick changes, then open another project at once: the change must still be saved.
      document.querySelector('#new-empire').click(); title('Second');
      $('#open-library').click(); await until(() => files().includes('Second.mamlaka'), 'the save before the list');
      row('Two empires- 1550.mamlaka', 0).click(); await until(() => !$('#library').open, 'the first project');
      assert(m.written() === first, 'The project changed between save and open');
      // A damaged file stays as it is, and the open project stays open.
      $('#open-library').click(); await until(() => files().length === 4, 'the list again');
      row('Broken.mamlaka', 0).click(); await until(() => /cannot be opened.*copy/.test($('#library-status').textContent), 'the message about the broken file');
      assert(m.written() === first && $('#library').open, 'The broken file replaced the open project');
      // Delete the open project, then undo.
      row('Two empires- 1550.mamlaka', 2).click(); await until(() => /Moved/.test($('#library-status').textContent), 'the delete');
      assert(!files().includes('Two empires- 1550.mamlaka') && !claims().length, 'The deleted project is still open');
      $('#library-status button').click(); await until(() => /is back/.test($('#library-status').textContent), 'the undo');
      assert(m.written() === first, 'Undo did not bring back the same project');
      $('#save-copy').click(); await until(() => /Saved a copy/.test($('#library-status').textContent), 'the copy outside');
      return files().join(', ');
    },
    async import_file() {
      const $ = (q) => document.querySelector(q);
      // The replaced file dialog gives Copy.mamlaka, which does not exist: a clear message, no change.
      $('#import-project').click(); await new Promise((r) => setTimeout(r, 300));
      const message = $('#library-status').textContent;
      assert(/no longer there/.test(message), `Unexpected message: ${message}`);
      $('#library').close();
      return message;
    },

    async failed_save() {
      // A full disk: the change stays in the window, the user is told, and the next save includes it.
      const api = window.pywebview.api, real = api.save_project, saved = document.querySelector('#saved');
      api.save_project = async () => ({ error: 'No space left on device' });
      document.querySelector('#new-empire').click(); const count = state.doc.empires.length;
      assert(!(await m.library.flush()) && saved.textContent === 'Not saved', 'A failed save was not shown');
      assert(/No space left/.test(document.querySelector('#status').textContent), 'The reason was not shown');
      document.querySelector('#open-library').click(); await new Promise((r) => setTimeout(r, 200));
      document.querySelector('#new-project').click(); await new Promise((r) => setTimeout(r, 200));
      assert(state.doc.empires.length === count, 'Unsaved work was replaced by a new project');
      document.querySelector('#library').close();
      api.save_project = real;
      assert(await m.library.flush() && saved.textContent === 'Saved', 'The change was not saved afterwards');
      keyOn('z', { metaKey: true }); await m.library.flush();
      document.querySelector('#tab-empires').click(); return 'told the user, kept the change';
    },

    async projections() {
      const times = {};
      for (const name of ['natural-earth', 'mercator', 'globe', 'equal-earth']) {
        state.projection = name; const t = performance.now(); m.drawBase(); m.fit(); await frame(); times[name] = round(performance.now() - t);
      }
      // Mercator ends at 60 degrees south. A click below the map must add nothing.
      const choose = (v) => { const e = $('#projection'); e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); }, $ = (q) => document.querySelector(q);
      choose('mercator'); await frame();
      const before = state.doc.map, [x, low] = at(20, -60);
      keyOn('c'); fire('pointerdown', [x, low + 5]);
      assert(Math.abs(state.view.projection([20, -60])[1] - state.view.height) < 0.01, 'Mercator does not end at 60 degrees south');
      assert(state.doc.map === before, 'A click below the map added land');
      choose('equal-earth'); keyOn('v'); await frame();
      return { redraw_ms: times };
    },

    /** A drag turns the globe, a drag beside it moves it, and nothing on the far side can be seen or picked. */
    async globe() {
      const $ = (q) => document.querySelector(q), wait = (ms) => new Promise((r) => setTimeout(r, ms)), centre = () => state.centre.join();
      const choose = (v) => { const e = $('#projection'); e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); };
      const old = state.doc, drag = async (from, to, more) => { fire('pointerdown', from, more); for (const part of [0.3, 0.6, 1]) { fire('pointermove', from.map((v, i) => v + (to[i] - v) * part), more); await frame(); await frame(); } if (!more?.quick) await wait(70); fire('pointerup', to, more); }; // A mouse that waits does not spin the globe.
      m.setDoc({ ...old, page: { ...old.page, crop: { ...old.page.crop, shape: 'world' } } });
      choose('globe'); state.centre = [20, 0]; m.drawBase(); m.fit(); keyOn('v'); await wait(300);
      const coast = () => $('#land-shape').getAttribute('d').length, sharp = coast(), from = at(0, -20), to = [from[0] + 60, from[1] + 40], x = state.x;
      await drag(from, to);
      const light = coast(), end = at(0, -20);
      assert(Math.hypot(end[0] - to[0], end[1] - to[1]) < 1, `The land did not follow the mouse: ${end} is not ${to}`);
      assert(state.x === x && light < sharp / 2, 'The globe moved, or the light map was not used');
      assert(Number($('#centre').value) === Math.round(state.centre[0] / 5) * 5, 'The Centre slider did not follow');
      await wait(400); assert(coast() > light * 2, 'The complete map did not come back');
      assert(await m.library.flush() && JSON.parse(m.written()).map.center.join() === centre(), 'The side of the globe was not saved');
      let c = centre(); await drag([5, 5], [45, 5]); assert(centre() === c && Math.abs(state.x - x - 40) < 1, 'A drag beside the globe did not move it'); m.fit();
      // A quick drag spins the globe on for a moment. A press stops it, and so does a mouse that waits before it lets go.
      const middle = [stage.clientWidth / 2, stage.clientHeight / 2], flick = (far) => drag(middle, [middle[0] + far, middle[1]], { quick: true }), lon = () => state.centre[0];
      const spun = async (far) => { state.centre = [20, 0]; m.drawBase(); await flick(far); const now = lon(); await wait(2200); return Math.abs(lon() - now); };
      const soft = await spun(15), hard = await spun(60); assert(soft > 0.5 && hard > 2 * soft && hard < 91, `The spin does not follow the throw: ${soft}, ${hard}`);
      assert(coast() > light * 2, 'The complete map did not come back after the spin');
      state.centre = [20, 0]; m.drawBase(); await flick(60); await wait(60); fire('pointerdown', middle); let still = lon(); assert(still !== 20, 'The globe did not spin'); await wait(150); assert(lon() === still, 'A press did not stop the spin'); fire('pointerup', middle);
      fire('pointerdown', middle); fire('pointermove', [middle[0] + 40, middle[1]]); await frame(); await frame(); still = lon(); await wait(120); fire('pointerup', middle); await wait(100); assert(lon() === still, 'The globe spun after the mouse had stopped');
      state.centre = [20, 0]; m.drawBase(); m.fit();
      // The pen draws with the left button, so Space or the middle button turns the globe.
      keyOn('p'); c = centre(); await drag(at(state.centre[0], 0), [300, 300], { button: 1 }); assert(centre() !== c, 'The middle button did not turn the globe'); keyOn('v');
      state.centre = [-160, -30]; m.drawBase(); await wait(200);
      assert(!at(20, 30).some(Number.isFinite), 'The far side of the globe is on the screen');
      // The crop frame must not go to the far side.
      state.centre = [20, 20]; m.drawBase(); m.setDoc({ ...state.doc, page: { ...state.doc.page, crop: { shape: '1:1', at: [20, 20], width: 300, ratio: 1 } } });
      for (let i = 0; i < 12; i++) await drag([stage.clientWidth / 2 - 100, stage.clientHeight / 2], [stage.clientWidth / 2 + 100, stage.clientHeight / 2]);
      assert(state.view.faces([20, 20]), 'The crop frame went to the far side');
      m.setDoc({ ...state.doc, page: { ...state.doc.page, crop: { ...old.page.crop, shape: 'world' } } });
      const speed = async () => { let p = [stage.clientWidth / 2, stage.clientHeight / 2]; fire('pointerdown', p); const r = await frames(60, (i) => { p = [p[0] + (i % 40 < 20 ? 5 : -5), p[1] + 1]; fire('pointermove', p); }); fire('pointerup', p); await wait(300); return r; };
      state.centre = [40, 20]; m.drawBase(); m.fit(); state.region = null; m.refresh(); const whole = await speed();
      m.zoom(6, [stage.clientWidth / 2, stage.clientHeight / 2]); await wait(300); const close = await speed();
      state.centre = [40, 20]; m.drawBase(); m.fit(); await wait(200); // For the picture.
      this.globeDone = () => { state.centre = [0, 0]; choose('equal-earth'); m.setDoc(old); m.fit(); };
      return { whole, close };
    },
    async globe_end() { this.globeDone(); await frame(); return state.projection; },

    async load() {
      const empires = [];
      for (let i = 1; i <= 20; i++) empires.push(m.newEmpire(i, empires));
      let map = P.emptyMap();
      const times = [];
      for (let row = 0; row < 15; row++) for (let col = 0; col < 20; col++) {
        const t = performance.now(), n = (Math.floor(row / 3) * 4 + Math.floor(col / 5));
        // Neighbours of one empire use different control types, so that they stay separate regions.
        const control = ['core', 'vassal', 'uncertain'][(col + 2 * row) % 3];
        map = P.addLand(map, P.prepareRing(wobble(-12 + col * 8.2, -32 + row * 6.8, 4.9, 4.1, 90, row * 20 + col)), { empire: empires[n].id, mode: 'empty', control });
        times.push(performance.now() - t);
      }
      m.setDoc({ ...state.doc, map, empires, count: 20 }); m.fit();
      state.region = null; m.refresh(); await frame(); shown();
      const last = times.slice(-50).sort((a, b) => a - b), t = performance.now(); P.check(map);
      let points = 0; for (const b of map.borders.values()) points += b.points.length;
      return { empires: 20, regions: map.regions.size, borders: map.borders.size, points, draw_near_the_end_ms: round(last[25]), check_ms: round(performance.now() - t) };
    },

    async add_shape() {
      const out = {};
      for (const [name, size, n] of [['small', 5, 60], ['large', 45, 400]]) {
        const before = state.doc, t = performance.now();
        const map = P.addLand(before.map, P.prepareRing(wobble(50, 20, size, size * 0.7, n, 2)), { empire: 'e1', mode: 'take' });
        const geometry = performance.now() - t;
        m.setDoc({ ...before, map }); await frame(); await frame();
        out[name] = { geometry_ms: round(geometry), until_drawn_ms: round(performance.now() - t) };
        m.setDoc(before); await frame();
      }
      return out;
    },

    async themes_large() {
      const out = {};
      for (const theme of ['parchment', 'atlas', 'print', 'modern-dark']) {
        const t = performance.now(); m.setDoc({ ...state.doc, page: { ...state.doc.page, theme } }); await frame(); await frame(); out[theme] = Math.round(performance.now() - t);
      }
      const e = state.doc.empires[0], t = performance.now();
      m.setDoc({ ...state.doc, empires: state.doc.empires.map((x) => (x === e ? { ...e, label: { ...e.label, curve: 0.3 } } : x)) }); await frame(); await frame();
      assert(m.places().length === 20, 'Not every empire has a name');
      return { ms_until_drawn: out, label_ms: Math.round(performance.now() - t) };
    },
    async autosave() {
      // Frames while a large project saves itself after every change.
      const t = performance.now(), size = m.written().length, write = performance.now() - t, { doc } = state;
      const smooth = await frames(90, (i) => { if (i % 30 === 0) m.library.changed(); });
      assert(await m.library.flush(), 'The large project was not saved');
      const s = performance.now(); m.library.changed(); await m.library.flush();
      m.setDoc(doc);
      return { file_kb: Math.round(size / 1024), prepare_ms: round(write), whole_save_ms: round(performance.now() - s), ...smooth };
    },
    async idle() { return frames(60, () => {}); },
    async detail() {
      // Zoom in and the detailed map appears. Zoom out and it goes. Moving must stay smooth, with 20 empires on the map.
      const { crop } = state.doc.page, wait = (ms) => new Promise((r) => setTimeout(r, ms)), coast = () => document.querySelector('#land-shape').getAttribute('d').length;
      m.setDoc({ ...state.doc, page: { ...state.doc.page, crop: { ...crop, shape: 'world' } } }); m.fit(); await wait(200);
      assert(!m.near(), 'The world must not use the detailed map');
      const whole = JSON.stringify(m.places()), words = async () => (await (await m.makeExport('svg', 4000)).text()).split('id="labels"')[1], written = await words();
      const world = coast(), out = {}, go = async (lon, lat, k) => {
        const [x, y] = at(lon, lat), w = stage.clientWidth / 2, h = stage.clientHeight / 2;
        state.x += w - x; state.y += h - y; m.place(); m.zoom(k / state.k, [w, h]);
        for (let i = 0; i < 50 && !m.near(); i++) await wait(100);
        await wait(250);
      };
      for (const [name, lon, lat, k] of [['region', 25, 39, 12], ['country', 12, 43, 40], ['city', 29, 41, 250]]) {
        m.fit(); await wait(200); await go(lon, lat, k);
        assert(m.near() && coast() !== world, `${name}: the detailed map did not appear`);
        const tall = Math.max(...m.places().map((l) => l.size * state.k));
        assert(tall < 70, `${name}: a name is ${Math.round(tall)} pixels high`);
        out[name] = { coast_kb: Math.round(coast() / 1000), pan: await frames(60, () => { state.x -= 12; state.y -= 3; m.place(); }) };
      }
      m.fit(); await wait(250);
      assert(!m.near() && coast() === world, 'The map of the world did not come back');
      assert(JSON.stringify(m.places()) === whole, 'The names did not get their size back');
      await go(25, 39, 40); assert(await words() === written, 'The zoom changed the names in the export'); m.fit(); await wait(250);
      // A small crop frame exports the detailed map.
      m.setDoc({ ...state.doc, page: { ...state.doc.page, crop: { shape: '16:9', at: [25, 39], width: 40, ratio: 16 / 9 } } });
      let t = performance.now(); const svg = await (await m.makeExport('svg', 4000)).text(); out.svg_ms = Math.round(performance.now() - t);
      t = performance.now(); out.png_kb = Math.round((await m.makeExport('png', 4000)).size / 1000); out.png_ms = Math.round(performance.now() - t);
      assert(svg.match(/id="land-shape" d="([^"]+)"/)[1].length !== world && out.png_kb > 50, 'The export has no detail');
      m.setDoc({ ...state.doc, page: { ...state.doc.page, crop } }); m.fit();
      return out;
    },
    async pan_world() { shown(); m.fit(); await frame(); return frames(90, (i) => { state.x += i % 30 < 15 ? 6 : -6; m.place(); }); },
    /** One notch of a mouse wheel must glide, end at the right zoom, and stop when the map is pressed. */
    async wheel() {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms)); m.fit(); await wait(300);
      const r = stage.getBoundingClientRect(), [x, y] = at(30, 40); // After the map is in its place.
      const turn = (deltaY) => stage.dispatchEvent(new WheelEvent('wheel', { deltaY, clientX: x + r.left, clientY: y + r.top, bubbles: true, cancelable: true }));
      const k0 = state.k, seen = new Set(), before = at(30, 40); turn(-120);
      for (let i = 0; i < 30; i++) { await frame(); seen.add(state.k); }
      await wait(300);
      const end = at(30, 40), still = matchMedia('(prefers-reduced-motion: reduce)').matches;
      assert(Math.abs(state.k / k0 - Math.exp(0.3)) < 1e-6, 'A notch did not zoom by one step');
      assert(Math.hypot(end[0] - before[0], end[1] - before[1]) < 0.5, 'The place under the mouse moved');
      assert(still || seen.size > 5, `A notch moved the map in only ${seen.size} steps`);
      turn(120); await frame(); await frame(); fire('pointerdown', [5, 5]); fire('pointerup', [5, 5]);
      const k = state.k; await wait(200); assert(state.k === k, 'A press did not stop the zoom');
      m.fit(); await wait(300);
      return { steps: seen.size };
    },
    async zoom_in() { m.fit(); await frame(); const c = at(45, 30); return frames(60, () => m.zoom(1.05, c)); },
    async pan_close() {
      m.fit(); const c = at(20, 42); m.zoom(8, c); await frame();
      return frames(90, (i) => { state.x += i % 30 < 15 ? 8 : -8; m.place(); });
    },
    async drag_world() { m.fit(); await frame(); return dragFrames(); },
    async drag_close() { m.fit(); m.zoom(8, at(20, 42)); await frame(); return dragFrames(); },

    async export_files() {
      m.fit(); const out = {};
      for (const [kind, width] of [['svg', 4000], ['png', 4000]]) {
        document.querySelector('#png-width').value = String(width);
        const t = performance.now();
        await m.exportAs(kind);
        out[`${kind}_${width}_ms`] = Math.round(performance.now() - t);
        out[`${kind}_message`] = document.querySelector('#status').textContent;
        assert(out[`${kind}_message`].startsWith('Saved'), out[`${kind}_message`]);
      }
      return out;
    },

    async largest_png() {
      const out = {}, { page: R } = m;
      for (const width of [8000, 12000, 16000, 20000]) {
        const height = Math.round(width / 2), t = performance.now();
        try {
          const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#FF0000"/></svg>`;
          const image = await createImageBitmap(await R.pngFile({ svg, width, height })), c = document.createElement('canvas');
          c.width = c.height = 1;
          const x = c.getContext('2d'); x.drawImage(image, width - 2, height - 2, 1, 1, 0, 0, 1, 1);
          out[width] = { correct: x.getImageData(0, 0, 1, 1).data.join() === '255,0,0,255', ms: Math.round(performance.now() - t) };
        } catch (error) { out[width] = String(error); }
      }
      return out;
    },
  };

  async function dragFrames() {
    const inside = ([x, y]) => x > 50 && y > 50 && x < stage.clientWidth - 50 && y < stage.clientHeight - 50;
    const b = [...state.doc.map.borders.values()].find((x) => x.left && x.right && x.points.length > 8 && inside(m.toScreen(x.points[4])));
    assert(b, 'No border is in the window');
    shown();
    const from = m.toScreen(b.points[4]), before = state.doc.map;
    state.tool = 'select'; state.region = b.left; m.refresh();
    m.setAction({ kind: 'drag', ref: { border: b.id, index: 4 }, from, to: null, before });
    const result = await frames(90, (i) => m.dragTo([from[0] + 3 * Math.sin(i / 5), from[1] + 3 * Math.cos(i / 5)]));
    m.setAction(null); m.refresh();
    return result;
  }
})();
