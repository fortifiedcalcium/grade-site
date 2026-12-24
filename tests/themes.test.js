import fs from "node:fs";
import { describe, it, expect } from "vitest";
import { PALETTES } from "../src/lib/theme.js";

const css = fs.readFileSync("src/themes.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const vars = (selector) => {
  const all = {};
  for (const [, sel, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!sel.split(",").some((s) => s.trim() === selector)) continue;
    for (const [, k, v] of body.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/g)) all[k] = v;
  }
  return all;
};
const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

// [text, what it sits on, least contrast]
const PAIRS = [
  ...["bg", "surface", "t1", "t2", "t3", "t4"].map((b) => ["ink", b, 4.5]),
  ["muted", "bg", 4.5], ["muted", "surface", 4.5], ["primary", "surface", 4.5], ["primary", "bg", 4.5],
  ["on-primary", "primary", 4.5], ["on-cta", "cta", 4.5], ["field", "surface", 3], ...["t1", "t2", "t3", "t4"].map((b) => ["primary", b, 4.5]),   // titles, labels and buttons (--title)
  ["on-danger", "danger", 4.5], ["bad-ink", "bad-soft", 4.5], ["ok-ink", "ok-soft", 4.5],
  ["on-perf", "pass", 4.5], ["on-perf", "borderline", 4.5], ["on-perf", "fail", 4.5],
];
const veil = Number(fs.readFileSync("src/styles.css", "utf8").match(/--veil:\s*([\d.]+)/)[1]);
const mix = (top, under) => "#" + [1, 3, 5].map((i) => Math.round(parseInt(top.slice(i, i + 2), 16) * veil + parseInt(under.slice(i, i + 2), 16) * (1 - veil)).toString(16).padStart(2, "0")).join("");
const icons = fs.readFileSync("src/icons3d/icons3d.css", "utf8");
const names = Object.keys(vars(':root[data-palette="berry"]'));

describe.each(PALETTES.map((p) => p.id))("%s theme", (id) => {
  const light = vars(`:root[data-palette="${id}"]`);
  const dark = vars(`:root[data-theme="dark"][data-palette="${id}"]`);
  it("defines every colour, light and dark", () => {
    expect(names.length).toBeGreaterThan(10);
    expect(Object.keys(light).sort()).toEqual([...names].sort());
    expect(Object.keys(dark).sort()).toEqual([...names].sort());
  });
  it("has its 3D icons, light and dark", () => {
    for (const mode of ["light", "dark"]) {
      expect(fs.existsSync(`src/icons3d/${id}-${mode}.webp`), id + "-" + mode).toBe(true);
      expect(icons).toContain(`url("./${id}-${mode}.webp")`);
    }
  });
  it("shows its own colours in the picker", () => {
    expect(PALETTES.find((p) => p.id === id).swatch).toEqual([light.primary, light.t1, light.cta]);
  });
  it.each([["light", { ...vars(":root"), ...light }], ["dark", { ...vars(":root"), ...vars(':root[data-theme="dark"]'), ...dark }]])("is readable in %s", (_, c) => {
    const low = PAIRS.filter(([a, b, min]) => contrast(c[a], c[b]) < min).map(([a, b]) => `${a} on ${b}: ${contrast(c[a], c[b]).toFixed(2)}`);
    for (const t of ["t1", "t2", "t3", "t4"]) {   // the faint background shapes, which quieter text and links can sit on
      const shape = mix(c[t], c.bg);
      for (const text of ["ink", "muted", "primary"]) if (contrast(c[text], shape) < 4.5) low.push(`${text} on a ${t} background shape: ${contrast(c[text], shape).toFixed(2)}`);
    }
    expect(low).toEqual([]);
  });
});

it("the title colour never overrides a part that has its own, such as white text on the dark Final columns", () => {
  const styles = fs.readFileSync("src/styles.css", "utf8");
  expect(styles).toMatch(/^:where\(h1, h2, h3, label, thead th,[^{]*\{ color: var\(--title\); \}/m);   // :where has no weight; :is would take the weight of its strongest part
  expect(styles).toMatch(/\.sheet thead th\.final-col \{ background: var\(--primary\); color: var\(--on-primary\); \}/);
});
