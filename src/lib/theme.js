const KEY = "theme";
const PALETTE_KEY = "palette";

/* Colour themes: the id matches data-palette in src/themes.css; the swatch shows the theme's main, header and action colours. */
export const PALETTES = [
  { id: "berry", name: "Berry", swatch: ["#8c1240", "#ffd0dc", "#ff8a4c"] },
  { id: "ocean", name: "Ocean", swatch: ["#0b5a76", "#bfe6f2", "#ffc94d"] },
  { id: "forest", name: "Forest", swatch: ["#2c5f2d", "#cfe8bf", "#ffb454"] },
  { id: "grape", name: "Grape", swatch: ["#5527a8", "#dfd2ff", "#c5f04a"] },
  { id: "sunset", name: "Sunset", swatch: ["#a8330f", "#ffd2bd", "#ffc04d"] },
  { id: "honey", name: "Honey", swatch: ["#7a5200", "#ffe08a", "#5a3fc0"] },
  { id: "mint", name: "Mint", swatch: ["#00664f", "#b5efd9", "#ff9d8a"] },
  { id: "cobalt", name: "Cobalt", swatch: ["#1f3fc4", "#cbd8ff", "#ffd23f"] },
  { id: "candy", name: "Candy", swatch: ["#b0127f", "#ffc9ec", "#54dccb"] },
  { id: "slate", name: "Slate", swatch: ["#333d4d", "#d9dee7", "#ff8f5a"] },
];

const read = (key) => { try { return localStorage.getItem(key); } catch { return null; /* storage blocked */ } };
const write = (key, value) => { try { localStorage.setItem(key, value); } catch { /* storage blocked */ } };

/* Accessibility options (src/DisplayOptions.jsx), written on <html> as data-text, data-contrast, data-font and data-motion. The first value is the usual one. */
export const DISPLAY = { text: ["normal", "large", "largest"], contrast: ["normal", "more"], font: ["normal", "plain"], motion: ["normal", "less"] };
const asks = (query) => !!window.matchMedia && window.matchMedia(query).matches;
/* Until the person chooses here, contrast and movement follow what they asked of their device. */
export function getDisplay() {
  const device = { contrast: asks("(prefers-contrast: more)") ? "more" : "normal", motion: asks("(prefers-reduced-motion: reduce)") ? "less" : "normal" };
  return Object.fromEntries(Object.entries(DISPLAY).map(([key, values]) => { const saved = read("display-" + key); return [key, values.includes(saved) ? saved : device[key] || values[0]]; }));
}
export function applyDisplay(display) { for (const key of Object.keys(DISPLAY)) document.documentElement.dataset[key] = display[key]; }
export function saveDisplay(key, value) { write("display-" + key, value); document.documentElement.dataset[key] = value; }

/* light or dark */
export function getTheme() {
  const saved = read(KEY);
  if (saved === "light" || saved === "dark") return saved;
  return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}
export function applyTheme(theme) { document.documentElement.dataset.theme = theme; }
export function saveTheme(theme) { write(KEY, theme); }

export function getPalette() {
  const saved = read(PALETTE_KEY);
  return PALETTES.some((p) => p.id === saved) ? saved : PALETTES[0].id;
}
export function applyPalette(id) { document.documentElement.dataset.palette = id; }
export function savePalette(id) { write(PALETTE_KEY, id); }
