// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, act } from "@testing-library/react";
import { buildDashboard } from "../src/lib/quizDashboard.js";
import { clockOffset } from "../src/lib/db.js";
import QuizDashboard from "../src/screens/teacher/QuizDashboard.jsx";
import QuizPanel from "../src/screens/QuizPanel.jsx";
import { Dialogs } from "../src/Dialog.jsx";
import { answer } from "./helpers/dialog.js";

const NOW = Date.now();
const questions = [{ id: "a", type: "tf", text: "One", points: 1, answer: true }, { id: "b", type: "tf", text: "Two", points: 1, answer: true }];
const quizzes = [["q", { title: "Quiz One", questions, published: true, timeLimit: 10, lockdown: true, maxViolations: 3 }]];
const students = [["k1", { name: "Ana" }], ["k2", { name: "Ben" }], ["k3", { name: "Cy" }], ["k4", { name: "Dee" }]];
const attempts = Object.fromEntries(["k1", "k2", "k3", "k4"].map((key) => ["q|" + key, { quizId: "q", key, started: NOW - 60000, submitted: null, violations: key === "k2" ? 1 : 0, events: key === "k2" ? [{ t: NOW - 45000, type: "left-page" }] : [] }]));
const presence = { "q|k1": { seen: NOW - 5000, answered: 2, awaySince: null }, "q|k2": { seen: NOW - 40000, answered: 1, awaySince: NOW - 45000 }, "q|k3": { seen: NOW - 90000, answered: 0, awaySince: null } };

beforeEach(() => { cleanup(); window.localStorage.clear(); });
afterEach(() => { vi.restoreAllMocks(); });

describe("live proctoring for the instructor", () => {
  it("tells on the page, off the page and no signal apart, those to look at first", () => {
    const { live } = buildDashboard({ quizzes, attempts, students, presence, now: NOW });
    expect(live.map((a) => [a.name, a.status, a.answered])).toEqual([["Ben", "away", 1], ["Cy", "silent", 0], ["Ana", "here", 2], ["Dee", "unknown", null]]);
    expect(live[0]).toMatchObject({ forMs: 45000, last: { what: "left the page" } });
  });
  it("shows a change the moment the database sends it", async () => {
    let change;
    const rows = Object.entries(presence).map(([k, p]) => ({ quiz_id: "q", key: k.slice(2), seen: new Date(p.seen).toISOString(), answered: p.answered, away_since: p.awaySince && new Date(p.awaySince).toISOString() }));
    const query = { select: () => query, order: () => query, range: async () => ({ data: rows, error: null }) };
    const channel = { on: (_e, _f, cb) => { change = cb; return channel; }, subscribe: () => channel };
    const db = { from: () => query, channel: () => channel, removeChannel: vi.fn(), rpc: async () => ({ data: Date.now(), error: null }) };
    const { unmount } = render(<QuizDashboard db={db} quizzes={quizzes} attempts={attempts} students={students} onOpenQuiz={() => {}} />);
    const text = () => screen.getByRole("region", { name: "Live proctoring" }).textContent;
    await waitFor(() => expect(text()).toMatch(/1 off the page/));
    expect(text()).toMatch(/left the page/);
    act(() => change({ eventType: "UPDATE", new: { ...rows[0], away_since: new Date().toISOString() } }));
    expect(text()).toMatch(/2 off the page/);
    unmount();
    expect(db.removeChannel).toHaveBeenCalled();
  });
  it("still lists who is taking a quiz when the database does not have the live part yet", async () => {
    const query = { select: () => query, order: () => query, range: async () => ({ data: null, error: new Error("no table") }) };
    const channel = { on: () => channel, subscribe: () => channel };
    const db = { from: () => query, channel: () => channel, removeChannel() {}, rpc: async () => ({ data: null, error: new Error("no function") }) };
    render(<QuizDashboard db={db} quizzes={quizzes} attempts={attempts} students={students} onOpenQuiz={() => {}} />);
    await act(async () => {});
    expect(screen.getByRole("region", { name: "Live proctoring" }).textContent).toMatch(/Ana/);
    expect(await clockOffset(db)).toBe(0);
  });
  it("corrects a wrong clock on the instructor's computer", async () => {
    const off = await clockOffset({ rpc: async () => ({ data: Date.now() + 300000, error: null }) });
    expect(Math.abs(off - 300000)).toBeLessThan(1000);
  });
});

describe("the student's quiz page checks in", () => {
  const open = async (over) => {
    const list = [{ id: "q", title: "Quiz One", count: 2, total: 2, lockdown: true, maxViolations: 3, started: null, submitted: null, ...over }];
    const api = { list: async () => list, start: async () => ({ ...list[0], remainingMs: null, violations: 0, shuffle: false, started: 1, draft: null, draftRev: 0, questions }), save: async (_i, _a, r) => r, submit: async () => ({ points: 2, total: 2, late: false }), event: vi.fn(), status: vi.fn(async () => true) };
    render(<><QuizPanel quizApi={api} quizKey="k" onSubmitted={() => {}} /><Dialogs /></>);
    fireEvent.click(await screen.findByRole("button", { name: /start quiz/i }));
    await answer("Start quiz");
    await screen.findByText("One");
    await waitFor(() => expect(api.status).toHaveBeenCalledWith("q", 0, false));
    return api;
  };
  it("at the start, after an answer, on leaving and on coming back", async () => {
    const api = await open();
    fireEvent.click(screen.getAllByLabelText("True")[0]);
    await waitFor(() => expect(api.status).toHaveBeenLastCalledWith("q", 1, false), { timeout: 3000 });
    vi.spyOn(document, "hasFocus").mockReturnValue(false);
    fireEvent(window, new Event("blur"));
    await waitFor(() => expect(api.status).toHaveBeenLastCalledWith("q", 1, true));
    fireEvent(window, new Event("focus"));
    await waitFor(() => expect(api.status).toHaveBeenLastCalledWith("q", 1, false));
  });
  it("never says a student left when the quiz does not watch for it", async () => {
    const api = await open({ lockdown: false });
    fireEvent(window, new Event("blur"));
    await waitFor(() => expect(api.status.mock.calls.length).toBeGreaterThan(1));
    expect(api.status.mock.calls.every((c) => c[2] === false)).toBe(true);
  });
  it("goes on normally when checking in fails, and says in the rules what is shared", async () => {
    const api = await open();
    api.status.mockRejectedValue(new Error("offline"));
    fireEvent(window, new Event("focus"));
    fireEvent.click(screen.getAllByLabelText("True")[0]);
    expect(document.querySelector(".quiz-rules").textContent).toMatch(/see live whether you are connected/);
    expect(screen.getAllByLabelText("True")[0].checked).toBe(true);
  });
});
