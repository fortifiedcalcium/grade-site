// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, act } from "@testing-library/react";
import { buildDashboard } from "../src/lib/quizDashboard.js";
import { clockOffset, createStudentApi } from "../src/lib/db.js";
import QuizDashboard from "../src/screens/teacher/QuizDashboard.jsx";
import { patientFetch } from "../src/supabase.js";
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
  it("notices within 15 seconds that a page went quiet, whatever the phone managed to say, but not after one slow check-in", () => {
    const at = (ago) => buildDashboard({ quizzes, attempts: { "q|k1": attempts["q|k1"] }, students, presence: { "q|k1": { seen: NOW - ago, answered: 1, awaySince: null } }, now: NOW }).live[0].status;
    expect([at(5000), at(11000), at(16000)]).toEqual(["here", "here", "silent"]);
  });
  it("shows a phone that stopped the page before it could say anything as away, with the time since it was last heard", async () => {
    // as seen on a real phone: one old warning, then a last check-in "on the page", then nothing
    const t = Date.now(), row = { quiz_id: "q", key: "k1", seen: new Date(t - 119000).toISOString(), answered: 1, away_since: null };
    const query = { select: () => query, order: () => query, range: async () => ({ data: [row], error: null }) };
    const channel = { on: () => channel, subscribe: () => channel };
    const db = { from: () => query, channel: () => channel, removeChannel() {}, rpc: async () => ({ data: Date.now(), error: null }) };
    const at = { "q|k1": { ...attempts["q|k1"], violations: 1, events: [{ t: t - 143000, type: "left-page" }] } };
    render(<QuizDashboard db={db} quizzes={quizzes} attempts={at} students={students} onOpenQuiz={() => {}} />);
    await waitFor(() => expect(document.querySelector(".tag.warn")).toBeTruthy());
    expect(document.querySelector(".tag.warn").textContent).toMatch(/Away or offline (1:59|2:00)/);
  });
  it("a warning that arrives only after the student is back does not show them as off the page", () => {
    const at = { "q|k1": { ...attempts["q|k1"], violations: 1, events: [{ t: NOW - 100, type: "left-page" }] } };
    const { live } = buildDashboard({ quizzes, attempts: at, students, presence: { "q|k1": { seen: NOW - 500, answered: 1, awaySince: null } }, now: NOW });
    expect(live[0]).toMatchObject({ status: "here", last: { what: "left the page" } });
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
  it("a slow read that began before a live update does not bring the old status back", async () => {
    vi.useFakeTimers();
    try {
      let change, slow = null;
      const row = (away) => ({ quiz_id: "q", key: "k1", seen: new Date().toISOString(), answered: 1, away_since: away ? new Date().toISOString() : null });
      const query = { select: () => query, order: () => query, range: () => { const data = [row(false)]; return slow ? new Promise((r) => { slow = () => r({ data, error: null }); }) : Promise.resolve({ data, error: null }); } };
      const channel = { on: (_e, _f, cb) => { change = cb; return channel; }, subscribe: () => channel };
      const db = { from: () => query, channel: () => channel, removeChannel() {}, rpc: async () => ({ data: Date.now(), error: null }) };
      render(<QuizDashboard db={db} quizzes={quizzes} attempts={{ "q|k1": attempts["q|k1"] }} students={students} onOpenQuiz={() => {}} />);
      const text = () => screen.getByRole("region", { name: "Live proctoring" }).textContent;
      const pass = (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
      await pass(100);
      slow = () => {};
      await pass(1600);                                                   // a backup read is on its way, with "on the quiz" in it
      act(() => change({ eventType: "UPDATE", new: row(true) }));
      expect(text()).toMatch(/1 off the page/);
      slow();
      await pass(100);
      expect(text()).toMatch(/1 off the page/);
    } finally { vi.useRealTimers(); }
  });
  it("follows every leave and return within seconds even when no live update ever arrives", async () => {
    vi.useFakeTimers();
    try {
      const row = { quiz_id: "q", key: "k1", seen: new Date().toISOString(), answered: 1, away_since: null };
      const query = { select: () => query, order: () => query, range: async () => ({ data: [{ ...row, seen: new Date().toISOString() }], error: null }) };
      const channel = { on: () => channel, subscribe: () => channel };   // silent
      const db = { from: () => query, channel: () => channel, removeChannel() {}, rpc: async () => ({ data: Date.now(), error: null }) };
      render(<QuizDashboard db={db} quizzes={quizzes} attempts={{ "q|k1": attempts["q|k1"] }} students={students} onOpenQuiz={() => {}} />);
      const text = () => screen.getByRole("region", { name: "Live proctoring" }).textContent;
      const pass = (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
      await pass(100);
      for (let n = 0; n < 3; n++) {
        row.away_since = new Date().toISOString();
        await pass(1700);
        expect(text()).toMatch(/1 off the page/);
        row.away_since = null;
        await pass(1700);
        expect(text()).toMatch(/1 on the quiz/);
      }
    } finally { vi.useRealTimers(); }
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
  const screenIs = (v) => { vi.spyOn(document, "visibilityState", "get").mockReturnValue(v); fireEvent(document, new Event("visibilitychange")); };
  const phone = () => { window.matchMedia = (q) => ({ matches: /coarse/.test(q), addEventListener() {}, removeEventListener() {} }); };
  afterEach(() => { delete window.matchMedia; });
  it("a phone that comes back is on the quiz again, even when the browser never says it has the focus", async () => {
    phone();
    const api = await open();
    vi.spyOn(document, "hasFocus").mockReturnValue(false);
    screenIs("hidden");
    await waitFor(() => expect(api.status).toHaveBeenLastCalledWith("q", 0, true));
    screenIs("visible");
    await waitFor(() => expect(api.status).toHaveBeenLastCalledWith("q", 0, false));
  });
  it("every leave and every return is told, not only the first, with the warnings on the screen", async () => {
    phone();
    const api = await open({ maxViolations: 9 });
    vi.spyOn(document, "hasFocus").mockReturnValue(false);
    await act(async () => { await new Promise((r) => setTimeout(r, 1200)); });
    api.status.mockClear();
    for (let n = 1; n <= 3; n++) {
      screenIs("hidden");
      await waitFor(() => expect(api.status).toHaveBeenLastCalledWith("q", 0, true));
      screenIs("visible");
      await waitFor(() => expect(api.status).toHaveBeenLastCalledWith("q", 0, false));
      await screen.findByText("Warning " + n + " of 9");
      await answer("Continue quiz");
      await act(async () => { await new Promise((r) => setTimeout(r, 1600)); });   // warnings closer together than 1.5 seconds count once
    }
    const told = api.status.mock.calls.map((c) => c[2]);
    expect(told.filter((v, i) => v !== told[i - 1])).toEqual([true, false, true, false, true, false]);
  }, 15000);
  it("a leave that a frozen phone delivers late, after the return, is put right within seconds", async () => {
    phone();
    const api = await open();
    await act(async () => { await new Promise((r) => setTimeout(r, 1200)); });
    let server, release;
    api.status.mockImplementation(async (_q, _n, away) => { server = away; return true; });
    api.status.mockImplementationOnce((_q, _n, away) => new Promise((done) => { release = () => { server = away; done(true); }; }));
    screenIs("hidden");
    await act(async () => { await new Promise((r) => setTimeout(r, 1100)); });
    screenIs("visible");
    await waitFor(() => expect(server).toBe(false));
    release();                       // the old "away" gets through only now
    expect(server).toBe(true);
    await waitFor(() => expect(server).toBe(false), { timeout: 4000 });
  }, 15000);
  it("leaving is handed to the browser at once, before the phone can pause the page, even behind a stuck check-in", async () => {
    phone();
    const api = await open();
    api.leaving = vi.fn(() => true);
    await act(async () => { await new Promise((r) => setTimeout(r, 1200)); });
    api.status.mockImplementationOnce(() => new Promise(() => {}));
    fireEvent(window, new Event("online"));           // a check-in that never finishes
    api.status.mockClear();
    screenIs("hidden");
    expect(api.leaving).toHaveBeenCalledWith("q", 0);   // no waiting at all
    expect(api.status).not.toHaveBeenCalled();          // so nothing old is left to arrive after the return
    screenIs("visible");
    await waitFor(() => expect(api.status).toHaveBeenLastCalledWith("q", 0, false));
  });
  it("leaving goes out at once as one small message, but a warning always takes the ordinary, checked way", async () => {
    const sendNow = vi.fn(() => true), rpc = vi.fn(async () => ({ data: 1, error: null }));
    const api = createStudentApi({ sendNow, rpc });
    expect(api.quizLeaving("KEY", "q", 3)).toBe(true);
    expect(sendNow).toHaveBeenCalledWith("quiz_status", { p_key: "KEY", p_quiz: "q", p_answered: 3, p_away: true });
    expect(await api.quizEvent("KEY", "q", "left-page")).toBe(1);
    expect(rpc).toHaveBeenCalledWith("log_quiz_event", { p_key: "KEY", p_quiz: "q", p_type: "left-page" });
    expect(sendNow).toHaveBeenCalledTimes(1);
    expect(createStudentApi({ rpc }).quizLeaving("KEY", "q", 3)).toBe(false);
  });
  it("believes the leaving itself, even when the browser still claims the focus at that moment", async () => {
    const api = await open();
    api.leaving = vi.fn(() => true);
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    fireEvent(window, new Event("blur"));
    expect(api.leaving).toHaveBeenCalledWith("q", 0);
  });
  it("keeps checking in every few seconds while the quiz is on the screen", async () => {
    const api = await open();
    await act(async () => { await new Promise((r) => setTimeout(r, 1300)); });
    api.status.mockClear();
    await act(async () => { await new Promise((r) => setTimeout(r, 10500)); });
    expect(api.status.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(api.status.mock.calls.length).toBeLessThanOrEqual(3);
  }, 20000);
  it("goes on telling the status when the limit is reached and the automatic submit is stuck", async () => {
    phone();
    const api = await open({ maxViolations: 1 });
    api.submit = vi.fn(() => new Promise(() => {}));
    await act(async () => { await new Promise((r) => setTimeout(r, 1200)); });
    screenIs("hidden");                                  // the last warning: the quiz submits itself, and the phone freezes that
    await waitFor(() => expect(api.submit).toHaveBeenCalled());
    screenIs("visible");
    await waitFor(() => expect(api.status).toHaveBeenLastCalledWith("q", 0, false), { timeout: 2500 });
    screenIs("hidden");
    await waitFor(() => expect(api.status).toHaveBeenLastCalledWith("q", 0, true), { timeout: 2500 });
  }, 10000);
  it("whoever touches the quiz is on it", async () => {
    const api = await open();
    vi.spyOn(document, "hasFocus").mockReturnValue(false);
    fireEvent(window, new Event("blur"));
    await waitFor(() => expect(api.status).toHaveBeenLastCalledWith("q", 0, true));
    fireEvent.pointerDown(document.body);
    await waitFor(() => expect(api.status).toHaveBeenLastCalledWith("q", 0, false));
  });
  it("a check-in the phone froze halfway does not hold up the next one", async () => {
    const api = await open();
    await act(async () => { await new Promise((r) => setTimeout(r, 1200)); });
    api.status.mockImplementationOnce(() => new Promise(() => {}));   // never answers
    fireEvent(window, new Event("blur"));
    fireEvent(window, new Event("focus"));
    await waitFor(() => expect(api.status).toHaveBeenLastCalledWith("q", 0, false), { timeout: 1300 });
  }, 10000);
  it("never says a student left when the quiz does not watch for it", async () => {
    const api = await open({ lockdown: false });
    fireEvent(window, new Event("blur"));
    await waitFor(() => expect(api.status.mock.calls.length).toBeGreaterThan(1));
    expect(api.status.mock.calls.every((c) => c[2] === false)).toBe(true);
  });
  it("reports about leaving are finished by the browser after the page is hidden; nothing else changes", async () => {
    const real = globalThis.fetch;
    globalThis.fetch = vi.fn(async () => null);
    try {
      for (const f of ["quiz_status", "log_quiz_event", "submit_quiz"]) await patientFetch("https://x.test/rest/v1/rpc/" + f, { method: "POST" });
      expect(globalThis.fetch.mock.calls.map((c) => c[1].keepalive)).toEqual([true, true, undefined]);
    } finally { globalThis.fetch = real; }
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
