/* The picture a student can share of their own final grade: 1080 x 1920, the size of an Instagram story. It is drawn on the student's own
   device, in the colors of their theme. Nothing is sent or stored. The student number, PIN and email are never given to it.
   Instagram covers the top 250 and the bottom 260 or so with its own buttons, so only decoration goes there. */
import { path } from "../Shape.jsx";
import siklab from "../siklab/story.webp";
import { STORY } from "../siklab/poses.js";
import { firstName } from "./mailmerge.js";
import { termOf } from "./terms.js";
import { fmt2, fmtNum } from "./util.js";

export const LOOKS = [["badge", "Badge"], ["finish", "Finish line"], ["card", "Class card"]];
const W = 1080, H = 1920;

const fullName = (name) => { const at = name.indexOf(","); return at < 0 ? name.trim() : (firstName(name) + " " + firstName(name.slice(0, at))).trim(); };
const callName = (name) => firstName(name).replace(/(\s+\p{L}\.?)+$/u, "");   // "REYES, ANA M." is Ana

/* Everything written on the picture, and nothing else. grade: from computeGrade. */
export function storyWords({ record, section, grade, look, showName }) {
  const name = showName ? String(record.name || "").trim() : "";
  const subject = (section.subject && section.subject.code) || "";
  const term = termOf(section).replace(/^(\d{4}\s*-\s*\d{4})\s+(.+)$/, "$2, $1");
  const total = fmt2(grade.total), equiv = grade.equiv.toFixed(2);
  if (look === "finish") return { big: equiv, top: (name ? callName(name) : "I") + " finished " + (subject || "the semester") + " with", under: total + " final grade, " + grade.remarks.toLowerCase(), term: term.replace("Semester", "Sem") };
  const who = { name: name && fullName(name), subject, term, total, equiv };
  if (look === "card") return { ...who, title: ["Worth", "every point."], remarks: grade.remarks, rows: grade.cats.map((c) => ({ title: c.title, part: Math.max(0, Math.min(1, c.pts / c.weight || 0)), points: fmtNum(Number(fmt2(c.pts))), of: fmtNum(c.weight) })) };
  return { ...who, title: ["My final", "grade is in."] };
}

const loadImage = (src) => new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = () => reject(new Error("A part of the picture did not load. Check your internet and try again.")); i.src = src; });
const DISPLAY = '"Unbounded Variable", sans-serif', TEXT = '"Onest Variable", sans-serif';
let mascot = null;

/* Draws on the canvas. photo: the student's picture as a data: address, or null. */
export async function drawStory(canvas, look, words, photo) {
  if (!mascot) mascot = loadImage(typeof siklab === "string" ? siklab : siklab.src).catch((e) => { mascot = null; throw e; });
  const [sprite, face] = await Promise.all([mascot, photo ? loadImage(photo) : null, ...[["800", DISPLAY], ["600", TEXT]].map(([w, f]) => document.fonts.load(w + " 40px " + f, "Añ1"))]);
  canvas.width = W; canvas.height = H;
  const g = canvas.getContext("2d");
  const css = getComputedStyle(document.documentElement), c = (n) => css.getPropertyValue("--" + n).trim();
  const fill = (color, x, y, w, h) => { g.fillStyle = color; g.fillRect(x, y, w, h); };
  const shape = (waves, x, y, s, color, turn = 0, alpha = 1) => {
    g.save(); g.globalAlpha = alpha; g.translate(x + s / 2, y + s / 2); g.rotate((turn * Math.PI) / 180); g.scale(s / 100, s / 100); g.translate(-50, -50);
    g.fillStyle = color; g.fill(new Path2D(waves === "clover" ? path(4, 9) : path(12, 3))); g.restore();
  };
  // shrinks the text until it fits in max; returns its width
  const text = (s, x, y, { size, font = TEXT, weight = 600, color, max = W - 160, align = "left", tight = 0 }) => {
    g.textAlign = align; g.fillStyle = color; g.textBaseline = "alphabetic";
    for (let px = size; ; px -= 2) {
      g.font = weight + " " + px + "px " + font;
      if ("letterSpacing" in g) g.letterSpacing = (tight * px).toFixed(1) + "px";
      const wide = g.measureText(s).width;
      if (wide <= max || px <= 22) { g.fillText(s, x, y, max); return Math.min(wide, max); }
    }
  };
  const mark = (pose, x, y, s) => { const side = sprite.height; g.drawImage(sprite, STORY.indexOf(pose) * side, 0, side, side, x, y, s, s); };
  const circle = (x, y, s) => { g.save(); g.beginPath(); g.arc(x + s / 2, y + s / 2, s / 2, 0, 7); g.clip(); g.drawImage(face, x, y, s, s); g.restore(); };
  const portrait = (x, y, s, ring) => { shape("badge", x, y, s, ring, 9); circle(x + s * .11, y + s * .11, s * .78); shape("clover", x + s * .74, y - s * .02, s * .3, c("cta"), 20); };
  const box = (x, y, w, h, r, color) => { g.fillStyle = color; g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.fill(); };
  const title = (size, color, max) => words.title.forEach((t, i) => text(t, 80, 342 + i * size * 1.1, { size, font: DISPLAY, weight: 800, color, max, tight: -.03 }));
  const portal = (x, y, color, align) => text("ALAB Student Portal", x, y, { size: 30, font: DISPLAY, weight: 700, color, align });

  if (look === "finish") {
    fill(c("primary"), 0, 0, W, 965); fill(c("t1"), 0, 965, W, H - 965);
    g.save(); g.beginPath(); g.rect(0, 0, W, 965); g.clip(); shape("badge", 330, -330, 1040, "#000", 0, .13); g.restore();
    shape("clover", 640, 1560, 620, c("primary"), 12, .1);
    text(words.top, 76, 338, { size: 58, color: c("t1"), max: 928 });
    text(words.big, 58, 756, { size: 402, font: DISPLAY, weight: 900, color: c("on-primary"), max: 960, tight: -.075 });
    text(words.under, 76, 880, { size: 58, color: c("t4"), max: 928 });
    mark("run", face ? 40 : 220, 965, 640);
    if (face) portrait(610, 1090, 420, c("primary")); else shape("clover", 830, 1060, 130, c("cta"), 20);
    for (let x = -30; x < W; x += 130) fill(c("primary"), x, 1555, 78, 14);
    portal(76, 1650, c("ink"));
    text(words.term, W - 76, 1650, { size: 34, weight: 500, color: c("ink"), align: "right", max: 420 });
  } else if (look === "card") {
    fill(c("cta"), 0, 0, W, H);
    shape("badge", -300, 1180, 900, "#fff", 0, .16); shape("clover", 700, -60, 560, "#fff", 15, .28);
    title(78, c("on-cta"), 540);
    mark("thumbs", 620, 178, 420);
    const n = words.rows.length, row = Math.min(94, 565 / n), high = 220 + n * row + 200;
    box(64, 560, 952, high, 64, c("surface"));
    if (face) { g.fillStyle = c("t1"); g.beginPath(); g.arc(199, 675, 75, 0, 7); g.fill(); circle(132, 608, 134); }
    const left = face ? 304 : 124, sub = [words.name && words.subject, words.term].filter(Boolean).join(", ");
    text(words.name || words.subject || "My points", left, 668, { size: 44, font: DISPLAY, weight: 700, color: c("ink"), max: 956 - left, tight: -.03 });
    text(sub, left, 722, { size: 34, weight: 500, color: c("muted"), max: 956 - left });
    words.rows.forEach((r, i) => {
      const y = 780 + i * row, size = Math.min(37, row * .42), bar = Math.min(16, row * .18);
      const of = text(" / " + r.of, 956, y + size, { size, weight: 500, color: c("muted"), align: "right" });
      const pts = text(r.points, 956 - of, y + size, { size, color: c("ink"), align: "right" });
      text(r.title, 124, y + size, { size, color: c("ink"), max: 800 - of - pts });
      box(124, y + size * 1.4, 832, bar, bar / 2, c("t1"));
      if (r.part > 0) box(124, y + size * 1.4, Math.max(bar, 832 * r.part), bar, bar / 2, c("primary"));
    });
    const end = 560 + high - 66;
    text(words.total, 118, end, { size: 112, font: DISPLAY, weight: 800, color: c("primary"), max: 480, tight: -.05 });
    text("Equivalent " + words.equiv, 956, end - 54, { size: 40, color: c("ink"), align: "right", max: 330 });
    text(words.remarks, 956, end, { size: 40, weight: 700, color: c("ink"), align: "right", max: 330 });
    portal(W / 2, 560 + high + 74, c("on-cta"), "center");
  } else {
    fill(c("t1"), 0, 0, W, H);
    shape("clover", -190, -150, 620, c("t4"), 20); shape("clover", 760, 1500, 620, c("t2"), 10);
    title(84, c("ink"), face ? 570 : 900);
    shape("badge", 70, 500, 900, c("primary"), 7);
    text(words.total, 520, 990, { size: 190, font: DISPLAY, weight: 800, color: c("on-primary"), align: "center", max: 720, tight: -.05 });
    text("equivalent " + words.equiv, 520, 1090, { size: 56, color: c("t1"), align: "center" });
    if (face) portrait(664, 214, 380, c("surface")); else shape("clover", 800, 470, 190, c("cta"), 20);
    mark("cheer", 570, 1080, 540);
    // a long name goes on two lines, split at the space nearest its middle
    const long = words.name.length > 18, at = long ? [...words.name.matchAll(/ /g)].map((m) => m.index).sort((a, b) => Math.abs(a - words.name.length / 2) - Math.abs(b - words.name.length / 2))[0] : undefined;
    const name = at === undefined ? [words.name].filter(Boolean) : [words.name.slice(0, at), words.name.slice(at + 1)];
    let y = name.length === 2 ? 1440 : 1466;
    name.forEach((l) => { text(l, 80, y, { size: name.length === 2 ? 44 : 50, font: DISPLAY, weight: 700, color: c("ink"), max: 510, tight: -.03 }); y += 54; });
    y += name.length ? 12 : 14;
    [words.subject, words.term].filter(Boolean).forEach((l) => { text(l, 80, y, { size: 38, weight: 500, color: c("ink"), max: 510 }); y += 52; });
    portal(80, 1680, c("ink"));
  }
}

export const toPicture = (canvas) => new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(new File([b], "my-final-grade.png", { type: "image/png" })) : reject(new Error("The picture could not be made on this device."))), "image/png"));
