// Explains failures in words. This file loads first and uses nothing else, so it works when the rest fails.
const $ = (s) => document.querySelector(s);
let details = '';

/** Write a line in the log file. Never put words there that the user typed. Lines wait until Python is ready. */
const waiting = [];
function sendLines() {
  const log = window.pywebview?.api?.log;
  while (log && waiting.length) log(...waiting.shift())?.catch?.(() => {});
}
window.logLine = (level, area, text) => { if (waiting.length < 200) waiting.push([level, area, String(text)]); sendLines(); };
addEventListener('pywebviewready', sendLines);
export async function copyText(button, text, element) {
  const label = button.textContent;
  try { await navigator.clipboard.writeText(text); } catch {
    getSelection().selectAllChildren(element);
    document.execCommand('copy');
  }
  button.textContent = 'Copied';
  setTimeout(() => { button.textContent = label; }, 2000);
}

function report(error, where = '') {
  const message = String(error?.message ?? error ?? 'Unknown error');
  if (/^ResizeObserver loop/.test(message)) return; // Harmless. The browser only waits one frame.
  const started = !!window.mamlaka, dialog = $('#failure');
  const entry = [message, where, error?.stack].filter(Boolean).join('\n');
  window.logLine('error', 'page', entry);
  if (dialog.open) { if (!details.includes(message)) $('#failure-details').textContent = details += `\n\n${entry}`; return; }
  details = `Mamlaka ${$('#version').textContent}\n${navigator.userAgent}\n\n${entry}`;
  const unsaved = started && window.mamlaka.library.status().dirty;
  $('#failure-title').textContent = started ? 'Something went wrong' : 'Mamlaka could not start';
  $('#failure-text').textContent = !started ? `${message} Try again. If this stays, download Mamlaka again. Your projects are not affected.`
    : `The last action did not finish. ${unsaved ? 'Your last change is not saved yet.' : 'Your project is saved.'} You can continue. If something looks wrong, reload Mamlaka.`;
  $('#failure-continue').hidden = !started;
  $('#failure-details').textContent = details;
  dialog.showModal();
  $(started ? '#failure-continue' : '#failure-reload').focus();
}

addEventListener('error', (e) => {
  const file = e.target !== window && (e.target.src || e.target.href);
  if (!file) report(e.error ?? e.message, e.filename && `${e.filename}:${e.lineno}`);
  else if (e.target.matches('script, link')) report(new Error(`A part of Mamlaka is missing: ${new URL(file).pathname}.`));
}, true);
addEventListener('unhandledrejection', (e) => report(e.reason));

$('#failure-continue').onclick = () => $('#failure').close();
$('#failure').oncancel = (e) => { if (!window.mamlaka) e.preventDefault(); };
$('#failure-reload').onclick = async () => {
  try { await window.mamlaka?.library.flush(); } catch { /* The reload is the way out. */ }
  location.reload();
};
$('#failure-copy').onclick = () => { if ($('#failure-copy').textContent !== 'Copied') copyText($('#failure-copy'), details, $('#failure-details')); };
