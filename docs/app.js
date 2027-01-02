// Makes the previews on the product page move, and points the download buttons at the latest release.
const $ = (q, from = document) => from.querySelector(q), $$ = (q, from = document) => [...from.querySelectorAll(q)];
const still = matchMedia('(prefers-reduced-motion: reduce)');

// ---------------------------------------------------------------- the pen in the app window

const sketch = $$('#sketch > *'), points = sketch.filter((e) => e.tagName === 'circle'), lines = sketch.filter((e) => e.tagName === 'path');
const preview = $('#preview'), pointer = $('#pointer'), LAST = points.length - 1;
const CLOSED = LAST + 1, UNDO = CLOSED + 9, END = UNDO + 3;
let step = 3; // The first picture already has a shape that is half drawn.

function draw() {
  const closed = step >= CLOSED && step < UNDO, drawn = step >= UNDO ? -1 : step;
  points.forEach((p, i) => p.classList.toggle('on', i <= drawn));
  lines.forEach((l, i) => l.classList.toggle('on', i < drawn));
  preview.classList.toggle('done', closed);
  $('#undo').classList.toggle('hit', step === UNDO);
  const at = points[step >= CLOSED ? 0 : step];
  pointer.style.transform = `translate(${at.getAttribute('cx')}px, ${at.getAttribute('cy')}px)`;
}
draw();

// ---------------------------------------------------------------- one border, two empires

const map = $('#border-map'), line = map.dataset.line.split(' ').map((p) => p.split(',').map(Number)), home = line.map((p) => [...p]);
const WIDTH = 900, HEIGHT = 640, REACH = 150;
const handles = line.slice(1, -1).map((_, n) => {
  const i = n + 1, g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  g.innerHTML = '<circle class="reach" r="28"/><circle class="dot" r="8"/>';
  for (const [k, v] of Object.entries({ class: 'handle', tabindex: 0, role: 'button', 'aria-label': `Border point ${i}. Use the arrow keys to move it.` })) g.setAttribute(k, v);
  $('#handles').append(g);
  return g;
});
function drawBorder() {
  const d = line.map((p) => p.map((v) => v.toFixed(1)).join(' ')).join('L');
  $('#shared').setAttribute('d', `M${d}`);
  $('#west').setAttribute('d', `M0 0L${d}L0 ${HEIGHT}Z`);
  $('#east').setAttribute('d', `M${WIDTH} 0L${d}L${WIDTH} ${HEIGHT}Z`);
  handles.forEach((g, n) => g.setAttribute('transform', `translate(${line[n + 1].join(' ')})`));
}
/** Each point keeps its own band of the map, so the border can never cross itself. */
function movePoint(i, x, y) {
  const top = (home[i - 1][1] + home[i][1]) / 2 + 6, bottom = (home[i][1] + home[i + 1][1]) / 2 - 6;
  line[i] = [Math.max(home[i][0] - REACH, Math.min(home[i][0] + REACH, x)), Math.max(top, Math.min(bottom, y))];
  drawBorder();
}
let touched = false, slide = null;
handles.forEach((g, n) => {
  const i = n + 1, take = () => { touched = true; cancelAnimationFrame(slide); };
  g.addEventListener('pointerdown', (e) => { take(); g.setPointerCapture(e.pointerId); e.preventDefault(); g.focus({ preventScroll: true }); });
  g.addEventListener('pointermove', (e) => {
    if (!g.hasPointerCapture(e.pointerId)) return;
    const at = new DOMPoint(e.clientX, e.clientY).matrixTransform(map.getScreenCTM().inverse());
    movePoint(i, at.x, at.y);
  });
  g.addEventListener('keydown', (e) => {
    const by = { ArrowLeft: [-12, 0], ArrowRight: [12, 0], ArrowUp: [0, -12], ArrowDown: [0, 12] }[e.key];
    if (!by) return;
    e.preventDefault(); take(); movePoint(i, line[i][0] + by[0], line[i][1] + by[1]);
  });
});
drawBorder();

/** Until a visitor takes over, one point at a time moves and comes back. */
const MOVES = [[3, 95], [3, 0], [2, -85], [2, 0], [4, -90], [4, 0]];
function slideBorder(turn) {
  const [i, by] = MOVES[turn % MOVES.length], from = line[i][0], to = home[i][0] + by, begun = performance.now();
  const frame = (now) => {
    const t = Math.min(1, Math.max(0, (now - begun) / 1100)), eased = t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;
    movePoint(i, from + (to - from) * eased, line[i][1]);
    if (t < 1 && !touched) slide = requestAnimationFrame(frame);
  };
  slide = requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- kinds of land, and themes

const KINDS = {
  core: 'The empire’s own land. Drawn in a solid colour.',
  vassal: 'Ruled through someone else. Drawn in stripes.',
  uncertain: 'Nobody is sure. Lighter, with a dashed border.',
  disputed: 'Two empires claim it. Striped in both colours.',
};
let chosen = false;
function pick(panel, key, value) {
  panel.dataset[key] = value;
  $$('[data-pick]', panel).forEach((b) => b.setAttribute('aria-pressed', b.dataset.pick === value));
}
const showKind = (kind) => { pick($('#kinds'), 'kind', kind); $('#kind-text').textContent = KINDS[kind]; };
$$('#kinds [data-pick]').forEach((b) => { b.onclick = () => { chosen = true; showKind(b.dataset.pick); }; });
$$('#themes [data-pick]').forEach((b) => { b.onclick = () => pick($('#themes'), 'theme', b.dataset.pick); });

// ---------------------------------------------------------------- the video of all dates

const film = $('#play video'), playButton = $('#play-button');
let paused = still.matches; // Nothing moves by itself when the visitor asked for less motion.
const startFilm = () => film.play().catch(() => {}); // A browser can refuse. The button still works.
film.onplay = film.onpause = () => { playButton.textContent = film.paused ? 'Play' : 'Pause'; };
playButton.onclick = () => { paused = !film.paused; if (paused) film.pause(); else startFilm(); };
new IntersectionObserver(([{ isIntersecting }]) => { if (!isIntersecting) film.pause(); else if (!paused) startFilm(); }, { threshold: 0.4 }).observe(film);

let seconds = 0;
setInterval(() => {
  if (document.hidden || still.matches) return;
  seconds++;
  step = (step + 1) % END; draw();
  if (!touched && seconds % 3 === 0) slideBorder(seconds / 3 - 1);
  if (!chosen && seconds % 4 === 0) { const all = Object.keys(KINDS); showKind(all[(all.indexOf($('#kinds').dataset.kind) + 1) % all.length]); }
}, 1000);

// ---------------------------------------------------------------- downloads

const REPO = 'TariqMK/Mamlaka';
const ASSET = { windows: /windows-x64\.exe$/i, macos: /macos-arm64\.zip$/i, linux: /linux-x64\.tar\.gz$/i };
const OS_NAME = { windows: 'Windows', macos: 'macOS', linux: 'Linux' };

function detectOS() {
  const platform = (navigator.userAgentData?.platform || navigator.platform || '').toLowerCase(), ua = navigator.userAgent.toLowerCase();
  // Phones and tablets get no direct download. An iPad says that it is a Mac, but it has a touch screen.
  if (/android|iphone|ipad|ipod/.test(ua) || (platform.includes('mac') && navigator.maxTouchPoints > 1)) return null;
  return platform.includes('win') ? 'windows' : platform.includes('mac') ? 'macos' : platform.includes('linux') ? 'linux' : null;
}

async function wireDownloads() {
  const os = detectOS(), hero = $('#hero-download');
  if (os) {
    hero.textContent = `Download for ${OS_NAME[os]}`;
    $(`.platform[data-os="${os}"]`).classList.add('detected');
  }
  if (os === 'macos') $('[data-command]').textContent = '⌘';
  try {
    const answer = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' } });
    if (answer.status === 404) $('#dl-version').textContent = 'The first version is not out yet';
    if (!answer.ok) return;
    const release = await answer.json();
    for (const [key, pattern] of Object.entries(ASSET)) {
      const asset = release.assets?.find((a) => pattern.test(a.name));
      if (!asset) continue;
      const card = $(`.platform[data-os="${key}"]`);
      $('.button', card).href = asset.browser_download_url;
      $('.size', card).textContent = `· ${(asset.size / 1048576).toFixed(0)} MB`;
      if (key === os) hero.href = asset.browser_download_url;
    }
    const date = new Date(release.published_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    $('#dl-version').textContent = `${release.tag_name} · released ${date}`;
    $('#hero-meta').textContent = `${release.tag_name} · Free · Offline · No tracking`;
  } catch {
    // Offline, or GitHub is busy. The buttons still open the Releases page.
  }
}
wireDownloads();
