/* Next.js writes small inline scripts into the exported pages, and the site's Content-Security-Policy (firebase.json) allows no inline
   scripts. This runs after `next build` and moves each one to its own file, in the same place in the page, so the policy stays strict. */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const OUT = "out", DIR = "_next/static/inline";
fs.mkdirSync(path.join(OUT, DIR), { recursive: true });

let moved = 0;
for (const file of fs.readdirSync(OUT, { recursive: true }).filter((f) => f.endsWith(".html"))) {
  const page = path.join(OUT, file);
  const html = fs.readFileSync(page, "utf8").replace(/<script(?![^>]*\ssrc=)([^>]*)>([\s\S]*?)<\/script>/g, (all, attrs, code) => {
    if (/type="application\/(ld\+)?json"/.test(attrs) || !code.trim()) return all;
    const name = crypto.createHash("sha256").update(code).digest("hex").slice(0, 16) + ".js";
    fs.writeFileSync(path.join(OUT, DIR, name), code);
    moved++;
    return `<script${attrs} src="/${DIR}/${name}"></script>`;
  });
  if (/<script(?![^>]*\ssrc=)[^>]*>\s*[^\s<]/.test(html.replace(/<script[^>]*json"[^>]*>[\s\S]*?<\/script>/g, ""))) throw new Error("Inline script left in " + file);
  fs.writeFileSync(page, html);
}
console.log(`Moved ${moved} inline scripts to /${DIR}/`);
