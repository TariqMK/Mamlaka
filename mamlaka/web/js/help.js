// The About screen, the licences, the list of keyboard shortcuts, the update check and the log file.
import { copyText } from './errors.js';

const $ = (s) => document.querySelector(s);
export const isMac = /Mac/.test(navigator.platform);
const COMMAND = isMac ? '⌘' : 'Ctrl', ALT = isMac ? '⌥' : 'Alt', SHIFT = isMac ? '⇧' : 'Shift';

const SHORTCUTS = {
  Tools: [['Select', 'V'], ['Pen', 'P'], ['Freehand', 'F'], ['Country', 'C'], ['Split', 'S'], ['Crop', 'K']],
  Drawing: [['Close the shape', 'Enter'], ['Cancel', 'Esc'], ['Delete the chosen point', 'Delete'], ['Draw without snapping', `${ALT} + click`]],
  'Map without a mouse': [['Move the crosshair', 'Arrow keys'], ['Move it far', `${SHIFT} + arrows`], ['Move it 1 pixel', `${ALT} + arrows`], ['Click, pick up or put down', 'Space'], ['Add a point to a border', 'Enter']],
  View: [['Move the map, or turn the globe', 'Space + drag'], ['Zoom in or out', '+', '-'], ['Show the whole page', '0']],
  Project: [['Projects', COMMAND, 'O'], ['Save now', COMMAND, 'S'], ['Export', COMMAND, 'E'], ['Undo', COMMAND, 'Z'], ['Redo', COMMAND, SHIFT, 'Z'], ['This list', '?']],
  Dates: [['Earlier or later date', 'Left', 'Right'], ['Edit the open date', 'Enter'], ['Stop playing', 'Esc']],
  'Empire list': [['Choose an empire', 'Up', 'Down'], ['Change the order', ALT, 'Up', 'Down']],
};
$('#shortcut-list').replaceChildren(...Object.entries(SHORTCUTS).map(([title, rows]) => {
  const part = document.createElement('section'), h = document.createElement('h3'), list = document.createElement('dl');
  h.textContent = title;
  for (const [name, ...keys] of rows) {
    const row = document.createElement('div'), dt = document.createElement('dt'), dd = document.createElement('dd');
    dt.textContent = name;
    dd.append(...keys.map((k) => { const key = document.createElement('kbd'); key.textContent = k; return key; }));
    row.append(dt, dd); list.append(row);
  }
  part.append(h, list);
  return part;
}));

const only = (id) => { document.querySelectorAll('dialog[open]').forEach((d) => d.close()); $(id).showModal(); };
export const openAbout = () => only('#about'), openShortcuts = () => only('#shortcuts');
window.openHelp = (name) => { if (!$('#failure').open && !$('#folder-problem').open) (name === 'about' ? openAbout : openShortcuts)(); };
$('#open-help').onclick = openAbout;
$('#about-shortcuts').onclick = openShortcuts;
$('#licences').ontoggle = async () => {
  const text = $('#licence-text');
  if (!$('#licences').open || text.dataset.done) return;
  try {
    const answer = await fetch('licences.txt');
    if (!answer.ok) throw new Error();
    text.textContent = await answer.text(); text.dataset.done = 'yes';
  } catch { text.textContent = 'The licences could not be read. They are also in the source code of Mamlaka.'; }
};

// ---------------------------------------------------------------- the log file and the bug form

window.showLogProblem = ({ path, problem }) => {
  $('#log-text').textContent = `The log file could not be shown (${problem}). You can find it here:`;
  $('#log-path').textContent = path;
  only('#log-problem');
};
$('#copy-path').onclick = () => { if ($('#copy-path').textContent !== 'Copied') copyText($('#copy-path'), $('#log-path').textContent, $('#log-path')); };
$('#view-logs').onclick = async () => {
  const { result, error } = await window.pywebview.api.view_logs();
  if (error || result.problem) window.showLogProblem(result ?? { path: $('#about-folder').textContent, problem: error });
};
$('#report-problem').onclick = async () => {
  const { error } = await window.pywebview.api.report_problem();
  $('#about-status').textContent = error ? `The browser could not be opened. ${error}` : '';
};

// ---------------------------------------------------------------- the update check

const version = $('#version');
function showUpdate({ headline, detail, notes, offer }) {
  $('#update-headline').textContent = headline; $('#update-detail').textContent = detail;
  $('#update-notes').hidden = !notes; $('#update-notes').open = false; $('#update-notes pre').textContent = notes;
  $('#open-release').parentElement.hidden = !offer;
  only('#update');
  (offer ? $('#open-release') : $('#update [data-close]')).focus();
}
version.onclick = async () => {
  const shown = version.textContent;
  version.disabled = true; version.textContent = 'checking…';
  let answer;
  try { answer = await window.pywebview.api.check_updates(); } catch (error) { answer = { error: `The check failed: ${error.message ?? error}` }; }
  version.disabled = false; version.textContent = shown;
  const { result, error } = answer;
  if (result?.newer) { version.classList.add('newer'); version.title = `${result.latest} is available. Click for details.`; }
  // A problem that needs an answer stays on top.
  if ($('#failure').open || $('#folder-problem').open) return;
  showUpdate(result ?? { headline: 'The check did not work.', detail: error, notes: '', offer: false });
};
$('#open-release').onclick = async () => {
  const { error } = await window.pywebview.api.open_release_page();
  if (error) $('#update-detail').textContent = `The browser could not be opened. ${error}`; else $('#update').close();
};
