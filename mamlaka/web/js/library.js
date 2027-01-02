// Projects: the title, the project list, autosave, and the last save before the window closes.
import { blankProject, ProjectError, readProject, UNTITLED, writeProject } from './project.js';

const $ = (s) => document.querySelector(s);
const WAIT = 300; // Milliseconds after a change, so that quick changes become one save.
const LARGE = 3e6; // Characters. Checking a larger project can take seconds, so show a message first.

/** Call Python. A problem there arrives here as an Error with a message in words. */
async function call(name, ...values) {
  const answer = await window.pywebview.api[name](...values);
  if (answer.error !== undefined) throw new Error(answer.error);
  return answer.result;
}

export function startLibrary({ read, show, rename, useSettings, icon, element, say }) {
  let file = null, stamp = null, ready = false, trash = 'Trash', settings = {};
  let dirty = false, saving = null, timer = null;

  // ---------------------------------------------------------------- saving

  const showSaved = (text, problem = '') => {
    $('#saved').textContent = text; $('#saved').title = problem; $('#saved').classList.toggle('problem', !!problem);
  };
  function changed() {
    dirty = true;
    clearTimeout(timer); timer = setTimeout(flush, WAIT);
  }
  /** Save until nothing is left to save. Only one save runs at a time. True when all is saved. */
  function flush() {
    clearTimeout(timer);
    saving ??= saveAll().finally(() => { saving = null; });
    return saving;
  }
  async function saveAll() {
    const slow = setTimeout(() => showSaved('Saving…'), 400);
    try {
      while (dirty) {
        if (!ready) return false;
        dirty = false;
        const project = read(), saved = await call('save_project', file, project.title, writeProject(project), stamp);
        if (saved.separate) say('Another window changed this project, so your version is now a separate project.');
        ({ stamp } = saved);
        if (file !== saved.file) { file = saved.file; remember({ last: file }); }
        showSaved('Saved');
      }
      return true;
    } catch (error) {
      dirty = true;
      showSaved('Not saved', error.message);
      say(`The project could not be saved. ${error.message}`, true);
      return false;
    } finally { clearTimeout(slow); }
  }
  window.saveBeforeClose = async () => {
    document.activeElement?.blur(); // Finish a title or name that is still being typed.
    const saved = await flush();
    if (!saved) say('The last changes are not saved. Close the window again to lose them.', true);
    window.pywebview.api.close_now(saved);
  };
  function remember(values) {
    settings = { ...settings, ...values };
    if (ready) call('save_settings', settings).catch(() => {}); // Settings are not worth a warning.
  }

  // ---------------------------------------------------------------- opening

  function use(project, from = null) {
    file = from?.file ?? null; stamp = from?.stamp ?? null; dirty = false; clearTimeout(timer);
    show(project);
    $('#title').value = project.title;
    showSaved(file ? 'Saved' : '');
    if (from) remember({ last: file });
  }
  /** Open a project. A file that cannot be read stays as it is, with a copy beside it. */
  async function openFile(name) {
    const from = await call('read_project', name);
    const large = from.text.length > LARGE;
    if (large) { note('Opening…'); say('Opening…', true); await new Promise((done) => setTimeout(done, 50)); }
    try { use(readProject(from.text), from); } catch (error) {
      if (large) say('');
      if (!(error instanceof ProjectError)) throw error;
      if (!error.damaged) throw error;
      const copy = await call('keep_broken', name);
      throw new Error(`“${name}” cannot be opened. ${error.message} The file was not changed. There is a copy beside it, named “${copy}”.`);
    }
  }
  /** Run one action of the list. The open project is saved first, so nothing can be lost. */
  const act = (work, saveFirst = true) => async () => {
    note('');
    try {
      if (saveFirst && !(await flush())) { note('The open project could not be saved, so nothing was changed.'); return; }
      await work();
    } catch (error) { note(error.message); }
  };

  // ---------------------------------------------------------------- the list

  const dialog = $('#library');
  function note(text, undo) {
    const p = $('#library-status');
    p.textContent = text;
    if (undo) { const b = element('<button>Undo</button>'); b.onclick = undo; p.append(' ', b); }
  }
  async function drawList() {
    const projects = await call('list_projects'), when = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
    const rows = projects.map((p) => {
      const li = element(`<li><button class="pick"><span></span><small></small></button>
        <button class="icon">${icon('copy')}</button><button class="icon">${icon('trash')}</button></li>`);
      const [pick, copy, remove] = li.querySelectorAll('button');
      li.setAttribute('aria-current', p.file === file); li.dataset.file = p.file;
      pick.querySelector('span').textContent = p.title;
      pick.querySelector('small').textContent = when.format(p.modified);
      for (const [b, label] of [[copy, `Duplicate ${p.title}`], [remove, `Move ${p.title} to the ${trash}`]]) { b.title = label; b.setAttribute('aria-label', label); }
      pick.onclick = act(async () => { if (p.file !== file) await openFile(p.file); dialog.close(); });
      copy.onclick = act(async () => { await call('duplicate_project', p.file); await drawList(); });
      remove.onclick = act(async () => {
        await call('trash_project', p.file);
        const wasOpen = p.file === file;
        if (wasOpen) { use(blankProject()); remember({ last: null }); }
        await drawList();
        note(`Moved “${p.title}” to the ${trash}.`, act(async () => {
          const back = await call('undo_trash');
          if (wasOpen && !file) await openFile(back);
          await drawList();
          note(`“${p.title}” is back.`);
        }));
      });
      return li;
    });
    $('#project-list').replaceChildren(...(rows.length ? rows : [element('<li class="empty">Your maps appear here after the first change.</li>')]));
  }
  const open = act(async () => {
    if (!dialog.open) dialog.showModal();
    await drawList();
    dialog.querySelector('[aria-current=true] .pick')?.focus();
  }, false);
  $('#open-library').onclick = async () => { await flush(); open(); };
  $('#new-project').onclick = act(async () => { use(blankProject()); dialog.close(); });
  $('#import-project').onclick = act(async () => {
    const chosen = await call('choose_project');
    if (!chosen) return;
    let project;
    try { project = readProject(chosen.text); } catch (error) {
      throw error instanceof ProjectError ? new Error(`“${chosen.name}” cannot be opened. ${error.message} The file was not changed.`) : error;
    }
    use(project); dirty = true; await flush();
    dialog.close(); say('Imported a copy. The original file will not change.');
  });
  $('#save-copy').onclick = act(async () => {
    const project = read(), saved = await call('save_copy', project.title, writeProject(project));
    if (saved) note(`Saved a copy as “${saved}”.`);
  });

  // ---------------------------------------------------------------- title and start

  $('#title').onchange = () => {
    const title = $('#title').value.trim() || UNTITLED;
    $('#title').value = title; rename(title); changed();
  };
  $('#title').onkeydown = (e) => { if (e.key === 'Enter') $('#title').blur(); };

  async function start() {
    const begin = await call('start');
    ({ trash } = begin);
    $('#about-folder').textContent = begin.folder;
    $('#view-logs').title = `Show the log file in ${begin.files}`;
    if (begin.problem) {
      $('#folder-text').textContent = `Mamlaka keeps your projects in “${begin.folder}”, but it cannot write there (${begin.problem}). Move the app to a folder that you own, or choose another folder for now.`;
      if (!$('#folder-problem').open) $('#folder-problem').showModal();
      return;
    }
    $('#folder-problem').close();
    settings = begin.settings; useSettings(settings);
    ready = true;
    // Work drawn before the folder was ready must be saved, not replaced.
    if (dirty) await flush();
    else if (typeof settings.last === 'string') {
      try { await openFile(settings.last); } catch (error) { say(error.message, true); }
    }
    if (begin.broken_settings) say(`The settings could not be read, so they were reset. The old file is kept as “${begin.broken_settings}”.`, true);
  }
  $('#folder-problem').oncancel = (e) => e.preventDefault();
  $('#choose-folder').onclick = async () => { if (await call('choose_folder')) await start(); };
  const begin = () => start().catch((error) => say(error.message, true));
  if (window.pywebview?.api?.start) begin(); else addEventListener('pywebviewready', begin, { once: true });

  return { changed, flush, open: () => $('#open-library').click(), remember, status: () => ({ file, dirty, ready }) };
}
