// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, fireEvent, cleanup } from "@testing-library/react";
import Retention, { RetentionWarning } from "../src/screens/teacher/Retention.jsx";
import { Dialogs } from "../src/Dialog.jsx";

const day = (n) => { const d = new Date(Date.now() + n * 86400000); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
const sections = { a: { name: "BSIT 1-A", term: "2020-2021 1st Semester" }, b: { name: "BSIT 1-B", term: "2026-2027 1st Semester" }, c: { name: "Special", term: "Trial" } };
const status = (over) => ({ on: true, sections: { a: day(10), b: day(300), c: null }, log: [], ...over });
const dbWith = (data, error = null) => ({ rpc: vi.fn(async () => ({ data, error })) });
const mount = async (ui) => { await act(async () => { render(<>{ui}<Dialogs /></>); }); };
beforeEach(cleanup);

describe("automatic deletion on the instructor's screens", () => {
  it("lists the dates, soonest first, and what is never deleted", async () => {
    await mount(<Retention db={dbWith(status())} sections={sections} />);
    expect(screen.getAllByRole("row").slice(1).map((r) => r.cells[0].textContent)).toEqual(["BSIT 1-A", "BSIT 1-B"]);
    expect(screen.getByText(/never deleted automatically/i).textContent).toContain("Special");
    expect(screen.getAllByRole("button", { name: /90 more days/ })).toHaveLength(1);   // only near the date
  });
  it("keeps a section longer only after asking", async () => {
    const db = dbWith(status());
    await mount(<Retention db={db} sections={sections} />);
    fireEvent.click(screen.getByRole("button", { name: "Keep BSIT 1-A 90 more days" }));
    expect(db.rpc).not.toHaveBeenCalledWith("keep_section_longer", expect.anything());
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Keep 90 days" })); });
    expect(db.rpc).toHaveBeenCalledWith("keep_section_longer", { p_id: "a" });
  });
  it("says so when it is not turned on, instead of pretending", async () => {
    for (const db of [dbWith(null, new Error("no such function")), dbWith(status({ on: false }))]) {
      await mount(<Retention db={db} sections={sections} />);
      expect(screen.getByRole("status").textContent).toMatch(/not on yet/);
      cleanup();
      await mount(<RetentionWarning db={db} sections={sections} />);
      expect(screen.queryByRole("status")).toBeNull();
      cleanup();
    }
  });
  it("warns 30 days ahead, and not before", async () => {
    await mount(<RetentionWarning db={dbWith(status())} sections={sections} />);
    expect(screen.getByRole("status").textContent).toMatch(/BSIT 1-A.*deleted automatically in 1[01] days/);
    cleanup();
    await mount(<RetentionWarning db={dbWith(status({ sections: { a: day(40), b: null, c: null } }))} sections={sections} />);
    expect(screen.queryByRole("status")).toBeNull();
  });
});
