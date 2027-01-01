// Themes: map colours, line weight and lettering. A project stores a theme and its changed colours.

export const COLOURS = { sea: 'Sea', land: 'Land', lakes: 'Lakes', rivers: 'Rivers', borders: 'Modern borders', coast: 'Coastline', graticule: 'Grid lines', background: 'Background', text: 'Lettering' };

/** `accent` is for the title. `edge` is the border of empires whose border colour was not changed. */
export const THEMES = {
  'modern-dark': {
    name: 'Modern dark', sea: '#16202B', land: '#34383B', lakes: '#16202B', rivers: '#2F4254', borders: '#5A6064', coast: '#737A7F',
    graticule: '#22303D', background: '#161616', text: '#F0E6D2', accent: '#D9BC84', edge: '#F0E6D2', font: 'Marcellus', caps: true, spacing: 0.1, lines: 1,
  },
  parchment: {
    name: 'Parchment', sea: '#D3CCAF', land: '#F1E6CC', lakes: '#D3CCAF', rivers: '#A99C7B', borders: '#B89D74', coast: '#7A5A38',
    graticule: '#BFB48F', background: '#E9DCBD', text: '#3A2614', accent: '#6E3219', edge: '#4F3119', font: 'EBGaramond', caps: true, spacing: 0.12, lines: 1,
  },
  atlas: {
    name: 'School atlas', sea: '#CBE4F1', land: '#F7F2E1', lakes: '#CBE4F1', rivers: '#7FB4D3', borders: '#B3A88F', coast: '#5A8FAE',
    graticule: '#AFD0E2', background: '#FFFFFF', text: '#1E2B35', accent: '#1A567B', edge: '#39424A', font: 'AlegreyaSans', caps: false, spacing: 0.03, lines: 1,
  },
  print: {
    name: 'Plain print', sea: '#FFFFFF', land: '#F3F3F1', lakes: '#FFFFFF', rivers: '#C4C4C4', borders: '#B4B4B4', coast: '#5C5C5C',
    graticule: '#E0E0E0', background: '#FFFFFF', text: '#111111', accent: '#111111', edge: '#222222', font: 'EBGaramond', caps: false, spacing: 0.02, lines: 0.6,
  },
};
export const FIRST_THEME = 'modern-dark';

/** The border colour of a new empire. It follows the theme until the user picks a colour. */
export const AUTO_EDGE = '#F0E6D2';
export const edgeColour = (empire, theme) => (empire.border.color.toUpperCase() === AUTO_EDGE ? theme.edge : empire.border.color);

export function resolveTheme({ theme, colours, script = 'auto', words }) {
  const full = { ...THEMES[theme], ...colours };
  // Some Urdu words have no letter that is only Urdu. An Urdu legend shows that the map is in Urdu.
  const style = script === 'auto' && words === 'ur' ? 'NotoNastaliq' : script;
  if (style !== 'auto') full.font += `/${style}`;
  // The title follows a changed lettering colour, so that it stays readable.
  return colours.text ? { ...full, accent: colours.text } : full;
}

const SET = [...Object.keys(COLOURS), 'accent', 'edge'];
/** The same theme with CSS variables. A colour change in the window then draws nothing again. */
export const liveTheme = (theme) => ({ ...theme, ...Object.fromEntries(SET.map((c) => [c, `var(--map-${c})`])) });
export const setVariables = (style, theme) => { for (const c of SET) style.setProperty(`--map-${c}`, theme[c]); };

const same = (a, b) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());
export const isTheme = (page, { theme, colours }) => page.theme === theme && same(page.colours, colours);
