import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/* The Chromium that draws the pictures: the program named in CHROME, or the one Playwright installed. */
export function browser() {
  if (process.env.CHROME) return process.env.CHROME;
  const base = [path.join(os.homedir(), "Library/Caches/ms-playwright"), path.join(os.homedir(), ".cache/ms-playwright")].find((d) => fs.existsSync(d));
  for (const f of base ? fs.readdirSync(base, { recursive: true }) : []) if (/(^|\/)(chrome-)?headless[-_]shell$/.test(f) && fs.statSync(path.join(base, f)).isFile()) return path.join(base, f);
  throw new Error("No browser found. Set CHROME to the path of Chrome or Chromium.");
}
