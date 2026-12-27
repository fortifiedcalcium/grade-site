import { describe, it, expect } from "vitest";
import fs from "node:fs";
import * as XLSX from "xlsx";
import { computeGrade, lookupEquivalent, DEFAULT_SCALE } from "../src/lib/grading.js";
import { parseScoreInput } from "../src/lib/util.js";
import { recordKey, safeId, makePin } from "../src/lib/keys.js";
import { sheetsFromWorkbook, parseClassRecord } from "../src/lib/importer.js";
import { mergeSection } from "../src/lib/db.js";

const scheme = {
  finalCategory: "final", holdFinal: true, passEquiv: 3, scale: DEFAULT_SCALE,
  categories: [
    { id: "act", title: "Activities", weight: 60, items: [{ k: "a1", max: 10 }, { k: "a2", max: 10 }] },
    { id: "final", title: "Final", weight: 40, items: [{ k: "f1", max: 50 }] },
  ],
};

describe("grading", () => {
  it("computes weighted points and equivalent", () => {
    const g = computeGrade(scheme, { a1: 10, a2: 5, f1: 40 });
    expect(g.total).toBe(77);
    expect(g.equiv).toBe(2.75);
    expect(g.remarks).toBe("Passed");
  });
  it("holds when final missing; blanks count as 0; text counts as 0", () => {
    const g = computeGrade(scheme, { a1: 10, a2: "INC" });
    expect(g.pending).toBe(true);
    expect(g.total).toBe(30);
    expect(g.remarks).toBe("Failed");
  });
  it("a final exam marked INC or DRP has no final grade, also when the grade is not held for a blank one", () => {
    for (const [text, status] of [["INC", "INC"], [" drp ", "DRP"], ["see me after class", "Pending"], ["-", "Pending"]]) {
      expect(computeGrade(scheme, { a1: 10, a2: 10, f1: text })).toMatchObject({ pending: true, status });
      expect(computeGrade({ ...scheme, holdFinal: false }, { a1: 10, a2: 10, f1: text }).pending).toBe(true);
    }
    expect(computeGrade(scheme, { a1: 10, a2: "INC", f1: 50 })).toMatchObject({ pending: false, mark: null });   // only the final exam holds it
    expect(computeGrade(scheme, { a1: 10, a2: 10, f1: 0 })).toMatchObject({ pending: false, status: "Failed" });
  });
  it("scale boundaries", () => {
    expect(lookupEquivalent(DEFAULT_SCALE, 74.99)).toBe(5);
    expect(lookupEquivalent(DEFAULT_SCALE, 75)).toBe(3);
    expect(lookupEquivalent(DEFAULT_SCALE, 96.5)).toBe(1);
  });
});

describe("helpers", () => {
  it("parses score input", () => {
    expect(parseScoreInput("")).toBe(null);
    expect(parseScoreInput(" 12.5 ")).toBe(12.5);
    expect(parseScoreInput("INC")).toBe("INC");
  });
  it("keys are stable and depend on PIN", async () => {
    const a = await recordKey("salt", "2026-00001", "abc123");
    expect(a).toBe(await recordKey("salt", " 2026-00001 ", "ABC123"));
    expect(a).not.toBe(await recordKey("salt", "2026-00001", "ABC124"));
    expect(a).toHaveLength(32);
    expect(safeId("a.b/c")).toBe("A-B-C");
    expect(makePin()).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
  });
  it("mergeSection keeps teacher edits", () => {
    const inc = { name: "X", headings: [], subject: { code: "", desc: "" }, instructor: "", roomTime: "", scheme: { ...scheme, categories: scheme.categories } };
    const ex = { ...inc, instructor: "Mr. E", scheme: { ...scheme, passEquiv: 2.5, categories: [{ ...scheme.categories[0], weight: 55 }, scheme.categories[1]] } };
    const m = mergeSection(ex, inc);
    expect(m.instructor).toBe("Mr. E");
    expect(m.scheme.passEquiv).toBe(2.5);
    expect(m.scheme.categories[0].weight).toBe(55);
  });
});

const REAL = process.env.CLASS_RECORD;
describe.skipIf(!REAL || !fs.existsSync(REAL || ""))("real workbook", () => {
  it("matches the file's final grades except known formula bug", () => {
    const res = parseClassRecord(sheetsFromWorkbook(XLSX, fs.readFileSync(REAL), "buffer"));
    expect(res.errors).toEqual([]);
    expect(res.students.length).toBe(144);
    expect(res.sections.length).toBe(6);
    expect(res.mismatches.length).toBeLessThanOrEqual(2);
  });
});

describe("sections and items", () => {
  it("a new section's weights add up to 100 and it computes a grade", async () => {
    const { blankScheme } = await import("../src/lib/db.js");
    const sc = blankScheme();
    expect(sc.categories.reduce((a, c) => a + c.weight, 0)).toBe(100);
    const all = {};
    sc.categories.forEach((c) => c.items.forEach((i) => { all[i.k] = i.max; }));
    expect(computeGrade(sc, all).total).toBe(100);
  });
  it("a new section has the columns of the class record template", async () => {
    const { blankScheme } = await import("../src/lib/db.js");
    const sc = blankScheme();
    expect(sc.categories.map((c) => [c.title, c.items.length, c.weight])).toEqual([
      ["Activities", 6, 20], ["Quizzes", 4, 20], ["Project", 1, 20], ["Attendance", 1, 10], ["Midterm Exam", 1, 15], ["Final Exam", 1, 15],
    ]);
    expect(sc.categories.every((c) => c.items.every((i) => i.max === 100))).toBe(true);
    expect(new Set(sc.categories.flatMap((c) => c.items.map((i) => i.k))).size).toBe(14);
    // everything blank except the final: pending until the final exam is recorded, then it is graded
    expect(computeGrade(sc, { midterm1: 100 }).pending).toBe(true);
    const g = computeGrade(sc, { final1: 100 });
    expect(g.pending).toBe(false);
    expect(g.total).toBe(15);
  });
  it("item keys are unique, even when made in the same millisecond", async () => {
    const { newItemKey } = await import("../src/lib/db.js");
    const keys = new Set(Array.from({ length: 500 }, () => newItemKey("quizzes")));
    expect(keys.size).toBe(500);
    keys.forEach((k) => expect(k).toMatch(/^[A-Za-z0-9_]+$/));
  });
});

describe("incomplete grade equivalent table", () => {
  // what the 2A sheet of the class record contained: the rows from 81.50 up were blank
  const truncated = [
    { min: 0, eq: 5, range: "Below 75.00" },
    { min: 75, eq: 3, range: "75.00-75.49" },
    { min: 75.5, eq: 2.75, range: "75.50-78.49" },
    { min: 78.5, eq: 2.5, range: "78.50-81.49" },
  ];
  it("is detected, and the full standard table is used so high scores are graded correctly", async () => {
    const { isCompleteScale, lookupEquivalent, usableScale } = await import("../src/lib/grading.js");
    expect(isCompleteScale(truncated)).toBe(false);
    expect(isCompleteScale(DEFAULT_SCALE)).toBe(true);
    expect(isCompleteScale(null)).toBe(false);
    expect(usableScale(truncated)).toBe(DEFAULT_SCALE);
    expect(lookupEquivalent(truncated, 92)).toBe(1.5);
    expect(lookupEquivalent(truncated, 97)).toBe(1);
    expect(lookupEquivalent(truncated, 82)).toBe(2.25);
    expect(lookupEquivalent(truncated, 76)).toBe(2.75);
  });
  it("keeps a custom table that does reach the top", async () => {
    const { usableScale } = await import("../src/lib/grading.js");
    const custom = [{ min: 0, eq: 5, range: "Below 60" }, { min: 60, eq: 3, range: "60-100" }];
    expect(usableScale(custom)).toBe(custom);
  });
});

describe("class record column order", () => {
  it("shows Activities first and the exams last, whatever order the section was saved in", async () => {
    const { orderedCategories, inRecordOrder } = await import("../src/lib/grading.js");
    const cat = (id, title) => ({ id, title, weight: 10, items: [{ k: id + "1", label: title, max: 100 }] });
    // the order the app used before the class record template: exams, attendance, activities, project, quizzes
    const old = { categories: [cat("exams", "Term Examinations"), cat("attendance", "Attendance / Participation"), cat("activities", "Activities"), cat("project", "Project"), cat("quizzes", "Quizzes")] };
    expect(orderedCategories(old).map((c) => c.id)).toEqual(["activities", "quizzes", "project", "attendance", "exams"]);
    // an imported sheet: Midterm and Final as separate categories, plus one the app does not know
    const imp = { categories: [cat("final", "Final Exam"), cat("lab", "Laboratory"), cat("midterm", "Midterm Exam"), cat("quizzes", "Quizzes"), cat("activities", "Activities")] };
    expect(orderedCategories(imp).map((c) => c.id)).toEqual(["activities", "quizzes", "lab", "midterm", "final"]);
    // grades do not change, only the order
    const sec = { scheme: { ...old, scale: [], passEquiv: 3 } };
    expect(computeGrade(inRecordOrder(sec).scheme, { activities1: 100 }).total).toBe(computeGrade(sec.scheme, { activities1: 100 }).total);
    expect(old.categories[0].id).toBe("exams");   // the saved scheme is not modified
  });
});
