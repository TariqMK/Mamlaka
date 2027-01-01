// The empire list: default styles, colours, copies and order. The first empire is the top one.

import { AUTO_LABEL } from './labels.js';
import { AUTO_EDGE } from './themes.js';

export const PATTERNS = { solid: 'Solid', lines: 'Lines', dots: 'Dots', grid: 'Grid' };
export const BORDER_STYLES = { solid: 'Solid', dashed: 'Dashed', dotted: 'Dotted' };
export const CONTROLS = { core: 'Core', vassal: 'Vassal', uncertain: 'Uncertain' };

const COLOURS = ['#B5523B', '#3F7CAC', '#6B9A4A', '#C79A3A', '#8A5A9E', '#3E9A8F', '#C66E93', '#7A7F3A',
  '#5461B8', '#A8763E', '#9C3F5A', '#4F8F6B', '#8FA3C4', '#D08A5B', '#6E5A86', '#A7AD52'];

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
/** How different two colours look. Weighted, because the eye is most sensitive to green. */
export function difference(a, b) {
  const p = rgb(a), q = rgb(b), red = (p[0] + q[0]) / 2, d = p.map((v, i) => v - q[i]);
  return Math.sqrt((2 + red / 256) * d[0] ** 2 + 4 * d[1] ** 2 + (2 + (255 - red) / 256) * d[2] ** 2);
}

/** The colour that is least like the others. When every colour is used, add a pattern as well. */
function nextStyle(empires) {
  const round = Math.floor(empires.length / COLOURS.length), patterns = Object.keys(PATTERNS);
  const pattern = patterns[round % patterns.length], rivals = empires.filter((e) => e.pattern === pattern);
  const room = (c) => Math.min(Infinity, ...rivals.map((e) => difference(c, e.fill)));
  const fill = COLOURS.reduce((best, c) => (room(c) > room(best) ? c : best));
  return { fill, pattern };
}

export const newEmpire = (number, empires = []) => ({
  id: `e${number}`, name: `Empire ${number}`, dates: '', ...nextStyle(empires), opacity: 0.8,
  border: { color: AUTO_EDGE, width: 1.5, style: 'solid' }, trim: true, visible: true, locked: false, label: AUTO_LABEL,
});

/** A copy has the same style and no land. Shared land would make every region disputed. */
export function duplicateEmpire(empires, id, number) {
  const at = empires.findIndex((e) => e.id === id), from = empires[at];
  const copy = { ...from, border: { ...from.border }, id: `e${number}`, name: `${from.name} copy`, visible: true, locked: false, label: AUTO_LABEL };
  return empires.toSpliced(at, 0, copy);
}

export function moveEmpire(empires, id, to) {
  const from = empires.findIndex((e) => e.id === id), target = Math.max(0, Math.min(empires.length - 1, to));
  return from === target ? empires : empires.toSpliced(from, 1).toSpliced(target, 0, empires[from]);
}
