/* Draws the 3D icons (npm run icons3d): one picture per theme, light and dark, coloured from src/themes.css, plus the CSS that picks it.
   Needed only after adding a theme, changing its colours or changing an icon; the results are kept in src/icons3d.
   Uses a Chromium browser without a window: the one Playwright installed, or the program named in CHROME. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { PALETTES } from "../../src/lib/theme.js";
import { ORDER, CELLS, COLUMNS } from "../../src/icons3d/order.js";

const SIZE = 144;   // twice the largest size on screen
const OUT = "src/icons3d";

function browser() {
  if (process.env.CHROME) return process.env.CHROME;
  const base = [path.join(os.homedir(), "Library/Caches/ms-playwright"), path.join(os.homedir(), ".cache/ms-playwright")].find((d) => fs.existsSync(d));
  for (const f of base ? fs.readdirSync(base, { recursive: true }) : []) if (/(^|\/)(chrome-)?headless[-_]shell$/.test(f) && fs.statSync(path.join(base, f)).isFile()) return path.join(base, f);
  throw new Error("No browser found. Set CHROME to the path of Chrome or Chromium.");
}

const css = fs.readFileSync("src/themes.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const vars = (selector) => {
  for (const [, sel, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g))
    if (sel.split(",").some((s) => s.trim() === selector)) return Object.fromEntries([...body.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/g)].map((m) => [m[1], m[2]]));
  throw new Error("Not in themes.css: " + selector);
};
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const mix = (a, b, t) => a.map((x, i) => x * (1 - t) + b[i] * t);
/* The same hue at another lightness: the soft theme tints are too pale to model something with. */
const tone = (hex, l) => {
  const [r, g, b] = rgb(hex), hi = Math.max(r, g, b), lo = Math.min(r, g, b), d = hi - lo, L = (hi + lo) / 2;
  const h = !d ? 0 : hi === r ? ((g - b) / d + 6) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4;
  const s = !d ? 0 : Math.min(1, Math.max(0.35, d / (1 - Math.abs(2 * L - 1)))), want = l === undefined ? L + 0.07 : l, a = s * Math.min(want, 1 - want);
  return [0, 8, 4].map((n) => { const k = (n + h * 2) % 12; return want - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); });
};
const RED = rgb("#d5303f"), GREEN = rgb("#2f9e62"), WHITE = [1, 1, 1];

const jobs = PALETTES.flatMap(({ id }) => ["light", "dark"].map((mode) => {
  const light = vars(`:root[data-palette="${id}"]`), now = mode === "light" ? light : vars(`:root[data-theme="dark"][data-palette="${id}"]`);
  const main = mode === "light" ? tone(light.primary) : rgb(now.primary);
  const colours = [main, rgb(now.cta), tone(light.t1, 0.82), mix(WHITE, rgb(light.t1), 0.15), tone(light.t2, 0.8)];
  const chosen = [mode === "light" ? rgb(light.t1) : tone(light.primary), ...colours.slice(1)];   // on the chosen tab, which has the main colour itself
  const cells = CELLS.map(([name, on]) => ({ icon: ORDER.indexOf(name), c: (name === "alert" || name === "trash" ? [RED, ...colours.slice(1)] : name === "done" ? [GREEN, ...colours.slice(1)] : on ? chosen : colours).flat() }));
  return { file: `${id}-${mode}.webp`, cells };
}));

const page = `<!doctype html><pre id="out"></pre><script>
const S=${SIZE},N=${COLUMNS},FS=${JSON.stringify(fs.readFileSync("scripts/icons3d/clay.frag", "utf8"))},jobs=${JSON.stringify(jobs)};
const cv=document.createElement("canvas");cv.width=cv.height=S*2;const g=cv.getContext("webgl2",{preserveDrawingBuffer:true}),P=g.createProgram();
for(const [t,s] of [[g.VERTEX_SHADER,"#version 300 es\\nvoid main(){gl_Position=vec4(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.,0,1);}"],[g.FRAGMENT_SHADER,FS]]){const x=g.createShader(t);g.shaderSource(x,s);g.compileShader(x);if(!g.getShaderParameter(x,g.COMPILE_STATUS))out.textContent="FAILED "+g.getShaderInfoLog(x);g.attachShader(P,x);}
g.linkProgram(P);g.useProgram(P);g.viewport(0,0,S*2,S*2);const U=n=>g.getUniformLocation(P,n);g.uniform2f(U("R"),S*2,S*2);
const sheet=document.createElement("canvas");sheet.width=S*N;sheet.height=S*Math.ceil(jobs[0].cells.length/N);const x=sheet.getContext("2d");x.imageSmoothingQuality="high";
if(!out.textContent)out.textContent=jobs.map(j=>{x.clearRect(0,0,sheet.width,sheet.height);j.cells.forEach((c,i)=>{g.uniform1i(U("I"),c.icon);g.uniform3fv(U("C"),c.c);g.clearColor(0,0,0,0);g.clear(g.COLOR_BUFFER_BIT);g.drawArrays(g.TRIANGLES,0,3);x.drawImage(cv,(i%N)*S,Math.floor(i/N)*S,S,S);});return j.file+" "+sheet.toDataURL("image/webp",.88);}).join("\\n");
</script>`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "icons3d-"));
try {
  fs.writeFileSync(path.join(tmp, "page.html"), page);
  const dom = execFileSync(browser(), ["--headless", "--enable-gpu", ...(process.platform === "darwin" ? ["--use-angle=metal"] : []), "--user-data-dir=" + path.join(tmp, "profile"), "--dump-dom", "file://" + path.join(tmp, "page.html")], { maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "ignore"] }).toString();
  const made = [...dom.matchAll(/([a-z]+-(?:light|dark)\.webp) data:image\/webp;base64,([A-Za-z0-9+/=]+)/g)];
  if (made.length !== jobs.length) throw new Error("Could not draw the icons: " + (dom.match(/FAILED[^<]*/) || ["only " + made.length + " of " + jobs.length])[0]);
  for (const [, file, data] of made) fs.writeFileSync(path.join(OUT, file), Buffer.from(data, "base64"));
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }

const rule = (id, mode) => `${id === PALETTES[0].id ? (mode === "dark" ? ':root[data-theme="dark"] .icon3d, ' : ".icon3d, ") : ""}:root${mode === "dark" ? '[data-theme="dark"]' : ""}[data-palette="${id}"] .icon3d { background-image: url("./${id}-${mode}.webp"); }`;
fs.writeFileSync(path.join(OUT, "icons3d.css"), "/* Made by scripts/icons3d/render.mjs: do not edit. The browser only downloads the picture of the theme in use. */\n" + ["light", "dark"].flatMap((m) => PALETTES.map((p) => rule(p.id, m))).join("\n") + "\n");
console.log("Drew " + jobs.length + " pictures of " + CELLS.length + " icons.");
