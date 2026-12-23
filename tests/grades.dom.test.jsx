// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import GradesTab from "../src/screens/teacher/GradesTab.jsx";
import { Dialogs } from "../src/Dialog.jsx";
import { answer } from "./helpers/dialog.js";

const sections = {
  a: { name: "Section A", scheme: { passEquiv: 3, categories: [{ id: "q", title: "Quizzes", weight: 100, items: [{ k: "q1", label: "Quiz 1", max: 10 }] }] } },
};
const roster = {
  S1: { name: "Ana", sec: "a", pin: "111111", key: "k1" },
  S2: { name: "Ben", sec: "a", pin: "222222", key: "k2" },
  S3: { name: "Cy", sec: "a", pin: "333333", key: "k3" },
};
const records = { k1: { s: { q1: 5 }, ack: 1700000000000 }, k2: { s: { q1: 6 } }, k3: { s: {} } };

let calls;
const db = { rpc: (name, args) => { calls.push([name, args]); return Promise.resolve({ data: null, error: null }); } };
const mount = () => render(<><GradesTab db={db} meta={{ salt: "x" }} sections={sections} roster={roster} records={records} goImport={() => {}} /><Dialogs /></>);

beforeEach(() => {
  cleanup();
  calls = [];
});

describe("grades tab selection", () => {
  it("deletes only the ticked students", async () => {
    mount();
    expect(screen.queryByRole("button", { name: /delete selected/i })).toBeNull();
    fireEvent.click(screen.getByLabelText("Select Ana"));
    fireEvent.click(screen.getByLabelText("Select Cy"));
    fireEvent.click(screen.getByRole("button", { name: /delete selected \(2\)/i }));
    expect(await answer("Delete")).toMatch(/2 selected students/);
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0][0]).toBe("delete_students");
    expect(calls[0][1].p_rows).toEqual([{ id: "S1", key: "k1" }, { id: "S3", key: "k3" }]);
  });
  it("select all picks every visible student, and cancelling the confirm deletes nothing", async () => {
    mount();
    fireEvent.click(screen.getByLabelText("Select all students"));
    fireEvent.click(screen.getByRole("button", { name: /delete selected \(3\)/i }));
    await answer("Cancel");
    await new Promise((r) => setTimeout(r, 20));
    expect(calls).toHaveLength(0);
  });
  it("search narrows what select all and delete can touch", async () => {
    mount();
    fireEvent.change(screen.getByPlaceholderText(/search/i), { target: { value: "ben" } });
    fireEvent.click(screen.getByLabelText("Select all students"));
    fireEvent.click(screen.getByRole("button", { name: /delete selected \(1\)/i }));
    await answer("Delete");
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0][1].p_rows).toEqual([{ id: "S2", key: "k2" }]);
  });
});

describe("clear all scores", () => {
  it("blanks the section's scores after confirming", async () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: /clear all scores/i }));
    expect(await answer("Clear scores")).toMatch(/Clear ALL scores in "Section A".*3 students/);
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[0][0]).toBe("clear_quiz_attempts");
    expect(calls[1][0]).toBe("upsert_students");
    expect(calls[1][1].p_rows).toHaveLength(3);
    expect(calls[1][1].p_rows.every((r) => JSON.stringify(r.s) === "{}")).toBe(true);
  });
});

describe("posting column", () => {
  it("is empty for a fresh start and shows Ready for posting only for students who acknowledged", () => {
    mount();   // only k1 has acknowledged
    expect(screen.getAllByText(/ready for posting/i).filter((e) => e.tagName === "SPAN")).toHaveLength(1);
  });
});
