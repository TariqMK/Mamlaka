// Turns text into shapes with HarfBuzz, so no font is needed on another computer and the window,
// the SVG and the PNG always match. Urdu and Arabic keep joined letters and right-to-left order.
import * as hb from '../vendor/harfbuzz/index.mjs';
import makeBidi from '../vendor/bidi.min.mjs';

export const FONTS = { Marcellus: 'Marcellus', EBGaramond: 'EB Garamond', AlegreyaSans: 'Alegreya Sans' };
const FILES = [...Object.keys(FONTS), 'NotoNaskh', 'NotoNastaliq'];
const EM = 1000; // Shapes use 1000 units for the text size, with y up until they are written.
const PIECE = 120; // Longest piece before text is bent, so that joined letters bend as one.

const bidi = makeBidi(), fonts = new Map();

/** `read` gives the bytes of a font file. Call this once before any other function. */
export async function loadFonts(read) {
  await Promise.all(FILES.map(async (name) => {
    const face = new hb.Face(new hb.Blob(await read(`${name}.ttf`)));
    fonts.set(name, { font: new hb.Font(face), scale: EM / face.upem, glyphs: new Map() });
  }));
}

const ARABIC = /\p{Script=Arabic}/u, MARK = /[\p{M}\u200c\u200d]/u;
// These letters are used in Urdu and Persian, not in Arabic.
const URDU = /[\u0679\u067E\u0686\u0688\u0691\u0698\u06A9\u06AF\u06BA\u06BE\u06C1-\u06C3\u06CC\u06D2\u06D3]/;
const has = (name, char) => !!fonts.get(name).font.glyph(char.codePointAt(0));

/** A font name can carry the style for Arabic letters, for example "Marcellus/NotoNaskh". */
export const SCRIPTS = { auto: 'Automatic', NotoNastaliq: 'Nastaliq', NotoNaskh: 'Naskh' };

/** The font for each character: the chosen one, or the first other font that has the letter. */
function fontFor(text, char, style, before) {
  const [chosen, script] = style.split('/');
  if (MARK.test(char) && before) return before;
  const arabic = (script ? script === 'NotoNastaliq' : URDU.test(text)) ? ['NotoNastaliq', 'NotoNaskh'] : ['NotoNaskh', 'NotoNastaliq'];
  const order = ARABIC.test(char) ? arabic : [chosen, 'EBGaramond', 'AlegreyaSans', ...arabic];
  return order.find((name) => has(name, char));
}

/** Characters that no font has. They would be missing on the map, so the user must be told. */
export const missing = (text) => [...new Set(text)].filter((c) => !/[\s\p{C}]/u.test(c) && !MARK.test(c) && !fontFor(text, c, 'EBGaramond'));

/** Pieces of text with one font and one direction, in the order they appear from left to right. */
function runs(text, chosen) {
  const { levels } = bidi.getEmbeddingLevels(text, 'auto'), found = [];
  let index = 0, before = null;
  for (const char of text) {
    const level = levels[index], space = /\s/.test(char);
    const name = (space && before) || (fontFor(text, char, chosen, before) ?? chosen.split('/')[0]), last = found.at(-1);
    if (last && last.level === level && last.name === name) last.text += char;
    else found.push({ name, level, text: char });
    before = name; index += char.length;
  }
  const top = Math.max(0, ...found.map((r) => r.level));
  for (let level = top; level > 0; level--) {
    for (let i = 0; i < found.length; i++) {
      let j = i;
      while (j < found.length && found[j].level >= level) j++;
      if (j > i) found.splice(i, j - i, ...found.slice(i, j).reverse());
      i = j;
    }
  }
  return found;
}

function outline(name, id) {
  const f = fonts.get(name);
  if (!f.glyphs.has(id)) f.glyphs.set(id, f.font.glyphToJson(id).map(({ type, values }) => [type, values.map((v) => v * f.scale)]));
  return f.glyphs.get(id);
}

const kept = new Map();
/**
 * Lay out one line. `spacing` is extra space between letters, as a part of the text size.
 * Joined letters cannot move apart, so there the letters themselves become wider.
 */
function line(text, font, spacing) {
  const key = `${font}|${spacing}|${text}`;
  if (kept.has(key)) return kept.get(key);
  const commands = [];
  let pen = 0, gap = 0;
  for (const run of runs(text, font)) {
    const f = fonts.get(run.name), buffer = new hb.Buffer(), joined = ARABIC.test(run.text);
    buffer.addText(run.text); buffer.guessSegmentProperties();
    buffer.setDirection(run.level % 2 ? hb.Direction.RTL : hb.Direction.LTR);
    if (run.name === 'NotoNastaliq') buffer.setLanguage('ur');
    // Spaced letters must not be ligatures such as "fi".
    hb.shape(f.font, buffer, !joined && spacing ? [new hb.Feature('liga', 0), new hb.Feature('clig', 0)] : []);
    const infos = buffer.getGlyphInfos(), wide = joined ? 1 + spacing * 0.8 : 1;
    buffer.getGlyphPositions().forEach((p, i) => {
      const x = pen + (p.xOffset ?? 0) * f.scale * wide, y = (p.yOffset ?? 0) * f.scale;
      for (const [type, v] of outline(run.name, infos[i].codepoint)) commands.push([type, v.map((c, n) => (n % 2 ? c + y : c * wide + x))]);
      pen += p.xAdvance * f.scale * wide;
      gap = !joined && p.xAdvance ? spacing * EM : 0;
      pen += gap;
    });
  }
  let left = Infinity, right = -Infinity, bottom = Infinity, top = -Infinity;
  for (const [, v] of commands) for (let i = 0; i < v.length; i += 2) {
    left = Math.min(left, v[i]); right = Math.max(right, v[i]); bottom = Math.min(bottom, v[i + 1]); top = Math.max(top, v[i + 1]);
  }
  const result = commands.length ? { commands, left, right, bottom, top, advance: pen - gap } : { commands, left: 0, right: 0, bottom: 0, top: 0, advance: pen - gap };
  if (kept.size > 400) kept.clear();
  kept.set(key, result);
  return result;
}

/** The size of a line for a text size of 1. */
export function measure(text, font, spacing = 0) {
  const l = line(text, font, spacing);
  return { width: (l.right - l.left) / EM, top: l.top / EM, bottom: l.bottom / EM, height: (l.top - l.bottom) / EM };
}

const middle = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
/** The part of a curve from t to u. Works for lines and for both types of curve. */
function part(points, t, u) {
  const n = points.length - 1;
  return Array.from({ length: n }, (_, k) => {
    let row = points;
    for (let step = 0; step < n; step++) row = row.slice(1).map((p, i) => middle(row[i], p, step < n - 1 - k ? t : u));
    return row[0];
  });
}

/** How far the text turns from end to end, in radians. Limited, so that letters never cross. */
function turn(l, curve) {
  const width = l.right - l.left, limit = width / (1.5 * Math.max(1, l.top - l.bottom));
  return Math.sign(curve) * Math.min(Math.abs(curve) * 2.6, limit);
}

/**
 * One line as an SVG path for a text size of 1000. `align` is where x = 0 is: left, middle or right.
 * y = 0 is the baseline, or the middle of the letters when `align` is middle.
 */
export function textPath(text, font, { spacing = 0, curve = 0, align = 'left' } = {}) {
  const l = line(text, font, spacing), centre = (l.left + l.right) / 2, half = align === 'middle' ? (l.top + l.bottom) / 2 : 0;
  const dx = { left: -l.left, middle: -centre, right: -l.right }[align], angle = turn(l, curve);
  const r = angle ? (l.right - l.left) / angle : 0;
  const place = ([x, y]) => {
    if (!angle) return `${(x + dx).toFixed(1)} ${(half - y).toFixed(1)}`;
    const a = (x - centre) / r, out = r + y - half;
    return `${(out * Math.sin(a)).toFixed(1)} ${(r - out * Math.cos(a)).toFixed(1)}`;
  };
  let d = '', start = null, at = null;
  const draw = (type, points) => {
    const all = [at, ...points], xs = all.map((p) => p[0]), pieces = angle ? Math.ceil((Math.max(...xs) - Math.min(...xs)) / PIECE) || 1 : 1;
    for (let i = 0; i < pieces; i++) d += type + (pieces > 1 ? part(all, i / pieces, (i + 1) / pieces) : points).map(place).join(' ');
    at = points.at(-1);
  };
  for (const [type, v] of l.commands) {
    const points = [];
    for (let i = 0; i < v.length; i += 2) points.push([v[i], v[i + 1]]);
    if (type === 'M') { start = at = points[0]; d += `M${place(at)}`; }
    else if (type === 'Z') { if (angle && (at[0] !== start[0] || at[1] !== start[1])) draw('L', [start]); d += 'Z'; }
    else draw(type, points);
  }
  return d;
}

/** Break text into lines no wider than `width`, which is in text sizes. */
export function wrap(text, font, width) {
  const lines = [''];
  for (const word of text.trim().split(/\s+/)) {
    const longer = lines.at(-1) ? `${lines.at(-1)} ${word}` : word;
    if (!lines.at(-1) || measure(longer, font).width <= width) lines[lines.length - 1] = longer; else lines.push(word);
  }
  return lines;
}
