// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, act } from "@testing-library/react";
import QuizPanel from "../src/screens/QuizPanel.jsx";
import { Dialogs } from "../src/Dialog.jsx";
import { answer } from "./helpers/dialog.js";

const LIST = [{ id: "qz", title: "Quiz 1", count: 1, total: 1, timeLimit: null, lockdown: true, maxViolations: 2, started: null, submitted: null }];
const SESSION = { id: "qz", title: "Quiz 1", remainingMs: null, violations: 0, lockdown: true, maxViolations: 2, shuffle: false,
  questions: [{ id: "a1", type: "mc", text: "2+2?", points: 1, choices: ["3", "4"] }] };

beforeEach(() => { cleanup(); });

const setup = (over = {}) => {
  const quizApi = { list: vi.fn(async () => LIST), start: vi.fn(async () => SESSION), submit: vi.fn(async () => ({ points: 1, total: 1, late: false })), event: vi.fn(async () => 1), ...over };
  render(<><QuizPanel quizApi={quizApi} quizKey="k1" onSubmitted={() => {}} /><Dialogs /></>);
  return quizApi;
};
/* The page attaches its anti-cheat listeners in an effect, which runs a moment AFTER the question appears. On a busy machine a
   test that acts the instant the question is visible can get in first, so wait until the listeners are there. A right-click is
   used to check: the page blocks it but never counts it as a warning. */
const listening = () => waitFor(() => {
  const probe = new Event("contextmenu", { cancelable: true, bubbles: true });
  document.dispatchEvent(probe);
  expect(probe.defaultPrevented).toBe(true);
});
const begin = async () => {
  fireEvent.click(await screen.findByRole("button", { name: /start quiz/i }));
  expect(await answer("Start quiz")).toMatch(/you can submit only once/i);
  await screen.findByText("2+2?");
  await listening();
};

describe("Siklab, the mascot", () => {
  const mascot = () => { const el = document.querySelector(".siklab"); return el && el.dataset.pose; };
  it.each([[4, "cheer"], [3, "cheer"], [2, "thumbs"], [0, "thumbs"]])("stays away during the quiz; a score of %i / 4 gets: %s", async (points, pose) => {
    setup({ submit: vi.fn(async () => ({ points, total: 4, late: false })) });
    await begin();
    expect(mascot()).toBeNull();
    fireEvent.click(screen.getByLabelText("4"));
    fireEvent.click(screen.getByRole("button", { name: /submit quiz/i }));
    await screen.findByText(/you scored/i, { selector: ".dialog p" });
    expect(mascot()).toBe(pose);
  });
  it("does not appear when the submit was late", async () => {
    setup({ submit: vi.fn(async () => ({ points: 4, total: 4, late: true, graded: 1 })) });
    await begin();
    fireEvent.click(screen.getByLabelText("4"));
    fireEvent.click(screen.getByRole("button", { name: /submit quiz/i }));
    await screen.findByText(/after the time limit/i, { selector: ".dialog p" });
    expect(mascot()).toBeNull();
  });
});

describe("one leave is one warning", () => {
  const wait = (ms) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
  const screenIs = (v) => { vi.spyOn(document, "visibilityState", "get").mockReturnValue(v); fireEvent(document, new Event("visibilitychange")); };
  const phone = () => { window.matchMedia = (q) => ({ matches: /coarse/.test(q), addEventListener() {}, removeEventListener() {} }); };
  const blur = () => fireEvent(window, new Event("blur"));
  const focus = () => fireEvent(window, new Event("focus"));
  const start = async () => { const api = setup({ start: vi.fn(async () => ({ ...SESSION, maxViolations: 9 })) }); await begin(); return api; };
  afterEach(() => { vi.restoreAllMocks(); delete window.matchMedia; });
  it("the app switcher first, another app a while later", async () => {
    phone();
    const api = await start();
    blur();
    await wait(1700);
    screenIs("hidden");
    expect(api.event).toHaveBeenCalledTimes(1);
    screenIs("visible");
    expect(api.event).toHaveBeenCalledTimes(1);
  });
  it("a stray blur while a phone brings the page back", async () => {
    phone();
    const api = await start();
    vi.spyOn(document, "hasFocus").mockReturnValue(false);
    screenIs("hidden");
    await wait(1700);
    screenIs("visible");
    blur();
    await wait(1700);
    fireEvent.pointerDown(document.body);
    expect(api.event).toHaveBeenCalledTimes(1);
  });
  it("but leaving again after coming back is a second one", async () => {
    phone();
    const api = await start();
    screenIs("hidden");
    await wait(1700);
    screenIs("visible");
    await wait(1700);
    screenIs("hidden");
    expect(api.event).toHaveBeenCalledTimes(2);
  });
  it("and on a computer, a quick look at the quiz does not hide the next leave", async () => {
    const api = await start();
    const has = vi.spyOn(document, "hasFocus").mockReturnValue(false);
    blur();
    await wait(1700);
    has.mockReturnValue(true);
    focus();
    has.mockReturnValue(false);
    blur();
    await waitFor(() => expect(api.event).toHaveBeenCalledTimes(2), { timeout: 3000 });
    await wait(1700);
    expect(api.event).toHaveBeenCalledTimes(2);
  }, 10000);
});

describe("at the warning limit the quiz is over", () => {
  const offline = () => Object.assign(new Error("x"), { code: "timeout" });
  const reachLimit = async () => {
    fireEvent(window, new Event("blur"));
    await answer("Continue quiz");
    await act(async () => { await new Promise((r) => setTimeout(r, 1600)); });
    fireEvent(window, new Event("blur"));
  };
  it("nothing can be answered any more, and it keeps submitting until it gets through", async () => {
    const api = setup({ submit: vi.fn().mockRejectedValueOnce(offline()).mockRejectedValueOnce(offline()).mockResolvedValue({ points: 0, total: 1, late: false }) });
    await begin();
    await reachLimit();
    await waitFor(() => expect(api.submit).toHaveBeenCalledTimes(1));
    await act(async () => {});
    expect(screen.getByLabelText("4").disabled).toBe(true);
    fireEvent.click(screen.getByLabelText("4"));
    expect(screen.getByLabelText("4").checked).toBe(false);
    expect(screen.getByRole("button", { name: /submit/i }).disabled).toBe(true);
    await waitFor(() => expect(api.submit).toHaveBeenCalledTimes(3), { timeout: 6000 });
    expect(api.submit).toHaveBeenLastCalledWith("qz", {});
    expect(await answer("OK")).toMatch(/limit of 2 warnings/i);
    expect(screen.queryByText("2+2?")).toBeNull();
  }, 15000);
  it("a submit that the phone froze is sent again as soon as the student is back", async () => {
    const api = setup({ submit: vi.fn().mockImplementationOnce(() => new Promise(() => {})).mockResolvedValue({ points: 0, total: 1, late: false }) });
    await begin();
    await reachLimit();
    await waitFor(() => expect(api.submit).toHaveBeenCalledTimes(1));
    await act(async () => { await new Promise((r) => setTimeout(r, 1200)); });
    fireEvent(document, new Event("visibilitychange"));
    await waitFor(() => expect(api.submit).toHaveBeenCalledTimes(2));
    await answer("OK");
    expect(screen.queryByText("2+2?")).toBeNull();
  }, 15000);
  it("closes when the first submit did arrive and only its answer was lost", async () => {
    const api = setup({ submit: vi.fn().mockRejectedValueOnce(offline()).mockRejectedValue(Object.assign(new Error("already submitted"), { code: "P0001" })) });
    await begin();
    await reachLimit();
    await waitFor(() => expect(api.submit).toHaveBeenCalledTimes(2), { timeout: 6000 });
    expect(await answer("OK")).toMatch(/limit of 2 warnings/i);
    expect(screen.queryByText("2+2?")).toBeNull();
  }, 15000);
  it("reloading the page does not open it again", async () => {
    const api = setup({ start: vi.fn(async () => ({ ...SESSION, violations: 2 })), submit: vi.fn(() => new Promise(() => {})) });
    fireEvent.click(await screen.findByRole("button", { name: /start quiz/i }));
    await answer("Start quiz");
    await waitFor(() => expect(api.submit).toHaveBeenCalled());
    expect(screen.getByLabelText("4").disabled).toBe(true);
  });
});

describe("student quiz anti-cheat", () => {
  it("lists what counts as cheating before the quiz starts, with the quiz's own warning limit", async () => {
    setup();
    await screen.findByRole("button", { name: /start quiz/i });
    const rules = document.querySelector("details.quiz-rules");
    expect(rules.open).toBe(true);
    expect(rules.textContent).toMatch(/what counts as cheating/i);
    expect(rules.textContent).toMatch(/switching to another browser tab/i);
    expect(rules.textContent).toMatch(/locking your phone/i);
    expect(rules.textContent).toMatch(/blocked, but not counted/i);
    expect(rules.textContent).toMatch(/after 2 warnings/i);
    await begin();
    expect(document.querySelector("details.quiz-rules").open).toBe(false);   // still there during the quiz, folded away
  });
  it("lets the floating panel be hidden and brought back, keeping the essentials on the small button", async () => {
    setup({ start: vi.fn(async () => ({ ...SESSION, remainingMs: 600000, maxViolations: 3 })) });
    await begin();
    const run = () => document.querySelector(".quiz-run");
    fireEvent.click(screen.getByRole("button", { name: /^\s*hide/i }));
    expect(run().classList.contains("bar-closed")).toBe(true);
    const pill = document.querySelector(".quiz-pill");
    expect(pill.textContent).toMatch(/Time left (10:00|9:59)/);
    expect(pill.textContent).toMatch(/Warnings 0\/3/);
    expect(pill.textContent).toMatch(/Answered 0\/1/);
    fireEvent.click(screen.getByLabelText("4"));   // answering works with the panel hidden, and the count follows
    expect(document.querySelector(".quiz-pill").textContent).toMatch(/Answered 1\/1/);
    fireEvent.click(document.querySelector(".quiz-pill"));
    expect(run().classList.contains("bar-closed")).toBe(false);
    expect(document.querySelector(".quiz-pill")).toBeNull();
  });
  it("reopens a hidden panel when there is a new warning, so it is not missed", async () => {
    const api = setup({ start: vi.fn(async () => ({ ...SESSION, maxViolations: 3 })) });
    await begin();
    fireEvent.click(screen.getByRole("button", { name: /^\s*hide/i }));
    act(() => { window.dispatchEvent(new Event("blur")); });
    expect(api.event).toHaveBeenCalledWith("qz", "left-page");
    expect(document.querySelector(".quiz-run").classList.contains("bar-closed")).toBe(false);
    expect(screen.getByRole("alert").textContent).toMatch(/you left the quiz page/i);
    expect(await answer("Continue quiz")).toMatch(/Warning 1 of 3.*2 more warnings/s);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(api.event).toHaveBeenCalledTimes(1);   // the box itself is not "leaving the page"
  });
  it("shows no rules for a quiz with lockdown off, since nothing is recorded", async () => {
    setup({ list: vi.fn(async () => [{ ...LIST[0], lockdown: false }]) });
    await screen.findByRole("button", { name: /start quiz/i });
    expect(document.querySelector("details.quiz-rules")).toBeNull();
  });
  it("submits the ORIGINAL choice index and shows the result", async () => {
    const api = setup();
    await begin();
    fireEvent.click(screen.getByLabelText("4"));
    fireEvent.click(screen.getByRole("button", { name: /submit quiz/i }));
    await waitFor(() => expect(api.submit).toHaveBeenCalledWith("qz", { a1: 1 }));
    expect(await answer("OK")).toMatch(/Quiz submitted.*you scored 1 \/ 1/i);
    expect(screen.getByRole("status").textContent).toMatch(/you scored 1 \/ 1/i);   // still on the page after closing the box
  });
  it("logs leaving the page, blocks paste, and auto-submits at the warning limit", async () => {
    const api = setup();
    await begin();
    const paste = new Event("paste", { cancelable: true, bubbles: true });
    act(() => { document.dispatchEvent(paste); });
    expect(paste.defaultPrevented).toBe(true);
    expect(api.event).toHaveBeenCalledWith("qz", "paste");
    expect(api.submit).not.toHaveBeenCalled();
    await new Promise((r) => setTimeout(r, 1600));   // events within 1.5 s count once
    act(() => { window.dispatchEvent(new Event("blur")); });
    expect(api.event).toHaveBeenCalledWith("qz", "left-page");
    await waitFor(() => expect(api.submit).toHaveBeenCalledTimes(1));   // 2 warnings = the limit
    await screen.findByText(/submitted automatically$/i);
    expect(screen.getAllByRole("alertdialog")).toHaveLength(1);   // the first warning is gone
    expect(await answer("OK")).toMatch(/limit of 2 warnings/i);
  });
  it("asks before submitting with unanswered questions, and going back submits nothing", async () => {
    const api = setup();
    await begin();
    fireEvent.click(screen.getByRole("button", { name: /submit quiz/i }));
    expect(await answer("Go back")).toMatch(/1 question is unanswered/i);
    expect(api.submit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /submit quiz/i }));
    await answer("Submit anyway");
    await waitFor(() => expect(api.submit).toHaveBeenCalledTimes(1));
  });
  it("submits when time runs out even while a question box is open, and says why", async () => {
    const api = setup({ start: vi.fn(async () => ({ ...SESSION, remainingMs: 900 })) });
    await begin();
    fireEvent.click(screen.getByRole("button", { name: /submit quiz/i }));   // opens "1 question is unanswered"
    await waitFor(() => expect(api.submit).toHaveBeenCalledTimes(1), { timeout: 3000 });
    await screen.findByText("Time is up");
    expect(screen.getAllByRole("alertdialog")).toHaveLength(1);
  });
});
