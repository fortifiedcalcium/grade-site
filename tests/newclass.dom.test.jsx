// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";

const api = { login: vi.fn(), restore: vi.fn(), refresh: vi.fn(), confirmClass: vi.fn(), photo: async () => null, quizzes: vi.fn(async () => []), startQuiz: vi.fn(), submitQuiz: vi.fn(), quizEvent: vi.fn(async () => 1) };
vi.mock("../src/supabase.js", () => ({ isConfigured: true, getDb: () => ({}), getAuth: () => ({}) }));
vi.mock("../src/lib/db.js", async (real) => ({ ...(await real()), createStudentApi: () => api }));
import StudentPortal from "../src/screens/StudentPortal.jsx";
import PinsTab from "../src/screens/teacher/PinsTab.jsx";
import { Dialogs } from "../src/Dialog.jsx";
import { answer } from "./helpers/dialog.js";

const scheme = { categories: [{ id: "final", title: "Final Exam", weight: 100, items: [{ k: "f", label: "Final", max: 100 }] }], scale: [], passEquiv: 3, finalCategory: "final", holdFinal: true };
const entry = (key, sec, s = {}) => ({ key, record: { id: "S1", name: "Ana", sec, s }, section: { name: sec, scheme } });
const A = entry("KEY-A", "A"), B = entry("KEY-B", "B");
const waiting = [{ id: "S1@B", key: "KEY-B", section: { name: "BSIT 3-B", subject: { code: "IT 303" }, instructor: "Prof. Cruz" } }];

beforeEach(() => {
  cleanup(); localStorage.clear(); sessionStorage.clear(); localStorage.setItem("get-started-seen", "1");
  window.matchMedia = window.matchMedia || ((q) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }));
  api.login.mockReset().mockResolvedValue({ ...A, meta: {}, others: [A], waiting });
  api.restore.mockReset().mockResolvedValue({ ...A, meta: {}, others: [A, B] });
  api.confirmClass.mockReset().mockResolvedValue(undefined);
});
const signIn = () => {
  render(<><StudentPortal /><Dialogs /></>);
  fireEvent.change(screen.getByLabelText(/student number/i, { selector: "input:not([type=checkbox])" }), { target: { value: "S1" } });
  fireEvent.change(screen.getByLabelText(/^\s*PIN/), { target: { value: "PIN777" } });
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
};

describe("a class from another instructor", () => {
  it("is asked about at sign-in, and opens after a yes", async () => {
    signIn();
    expect(await answer("Yes, it is mine")).toMatch(/Is IT 303 · BSIT 3-B your class\?.*Prof\. Cruz added you.*see and reset your PIN/s);
    expect(await screen.findByLabelText("Section")).toBeTruthy();
    expect(api.confirmClass).toHaveBeenCalledWith(expect.arrayContaining(["KEY-A"]), waiting[0]);
    expect(api.restore).toHaveBeenCalledWith(["KEY-A", "KEY-B"], "KEY-A");
  });
  it("stays closed after Not now, and the student gets in all the same", async () => {
    signIn();
    await answer("Not now");
    expect(await screen.findByRole("button", { name: /refresh/i })).toBeTruthy();
    expect(api.confirmClass).not.toHaveBeenCalled();
    expect(screen.queryByLabelText("Section")).toBeNull();
  });
  it("a failure is told and does not stop the sign-in", async () => {
    api.confirmClass.mockRejectedValue(new Error("down"));
    signIn();
    await answer("Yes, it is mine");
    expect(await screen.findByText(/asked again the next time/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: /refresh/i })).toBeTruthy();
  });
  it("is marked in the instructor's list, and its email cannot be changed", async () => {
    const roster = { "S1@b": { name: "ANA", sec: "b", pin: "1", key: "k", email: "", waiting: true }, S2: { name: "BEN", sec: "b", pin: "2", key: "k2", email: "" } };
    render(<PinsTab db={{ rpc: async () => ({ data: null, error: null }) }} meta={{ salt: "x" }} sections={{ b: { name: "B" } }} roster={roster} />);
    expect(screen.getByText(/1 student here already has a PIN from another instructor/)).toBeTruthy();
    expect(screen.getByText("Waiting for the student").closest("tr").textContent).toMatch(/ANA/);
    expect(screen.getByLabelText("Email of ANA").disabled).toBe(true);
    expect(screen.getByLabelText("Email of BEN").disabled).toBe(false);
  });
});

describe("while a quiz is being answered", () => {
  it("nothing on the page can close it, until it is submitted", async () => {
    api.login.mockResolvedValue({ ...A, meta: {}, others: [A, B], waiting: [] });
    api.refresh.mockResolvedValue({ ...A, meta: {} });
    api.quizzes.mockResolvedValue([{ id: "q", title: "Quiz 1", count: 1, total: 1, lockdown: false, maxViolations: 3 }]);
    api.startQuiz.mockResolvedValue({ id: "q", title: "Quiz 1", remainingMs: null, violations: 0, lockdown: false, maxViolations: 3, questions: [{ id: "a", type: "tf", text: "Sky is blue?", points: 1 }] });
    api.submitQuiz.mockResolvedValue({ points: 1, total: 1, late: false });
    signIn();
    fireEvent.click(await screen.findByRole("tab", { name: /quizzes/i }));
    fireEvent.click(await screen.findByRole("button", { name: /start quiz/i }));
    await answer("Start quiz");
    await screen.findByText("Sky is blue?");
    const shut = () => [screen.getByRole("tab", { name: /summary/i }), screen.getByRole("tab", { name: /scores/i }), screen.getByRole("button", { name: /refresh/i }), screen.getByRole("button", { name: /sign out/i }), screen.getByLabelText("Section")].map((x) => x.disabled);
    await waitFor(() => expect(shut()).toEqual([true, true, true, true, true]));
    expect(screen.getByText(/opens again after you submit/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: /summary/i }));
    expect(screen.getByText("Sky is blue?")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("True"));
    fireEvent.click(screen.getByRole("button", { name: /submit quiz/i }));
    await waitFor(() => expect(shut()).toEqual([false, false, false, false, false]));
  });
});

describe("a final exam marked INC", () => {
  it("shows INC, not a grade, and nothing to acknowledge or share", async () => {
    const I = entry("KEY-A", "A", { f: "INC" });
    api.login.mockResolvedValue({ ...I, meta: {}, others: [I], waiting: [] });
    signIn();
    const badge = await screen.findByRole("region", { name: "Final grade" });
    expect(badge.textContent).toMatch(/INC.*marked INC, so there is no final grade/);
    expect(screen.queryByRole("button", { name: /acknowledge|share/i })).toBeNull();
  });
});
