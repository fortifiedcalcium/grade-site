// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen, fireEvent, cleanup } from "@testing-library/react";

const api = { login: vi.fn(), restore: vi.fn(), refresh: vi.fn(), photo: async () => null, quizzes: async () => [] };
vi.mock("../src/supabase.js", () => ({ isConfigured: true, getDb: () => ({}), getAuth: () => ({}) }));
vi.mock("../src/lib/db.js", async (real) => ({ ...(await real()), createStudentApi: () => api }));
import StudentPortal from "../src/screens/StudentPortal.jsx";
import { createStudentApi as mocked } from "../src/lib/db.js";
import { IDLE_MS, holdForQuiz, readSession } from "../src/lib/studentSession.js";

const entry = (key, name) => ({ key, record: { id: "S1", name: "Ana", sec: key, s: {} }, section: { name, scheme: { categories: [], scale: [], passEquiv: 3 } } });
const A = entry("KEY-A", "A"), B = entry("KEY-B", "B");
const data = { ...A, meta: {}, others: [A, B] };
const flush = () => act(async () => { await vi.advanceTimersByTimeAsync(0); });
const signIn = async () => {
  render(<StudentPortal />);
  fireEvent.change(screen.getByLabelText(/student number/i, { selector: "input:not([type=checkbox])" }), { target: { value: "S1" } });
  fireEvent.change(screen.getByLabelText(/^\s*PIN/), { target: { value: "PIN777" } });
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
  await flush();
};
const refresh = async () => { cleanup(); render(<StudentPortal />); await flush(); };   // a new page; the tab's storage stays
const onSignIn = () => !!screen.queryByRole("button", { name: "Sign in" });
const wait = (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

beforeEach(() => {
  vi.useFakeTimers();
  cleanup(); localStorage.clear(); sessionStorage.clear(); localStorage.setItem("get-started-seen", "1");
  api.login.mockReset().mockResolvedValue(data);
  api.restore.mockReset().mockResolvedValue(data);
  api.refresh.mockReset().mockResolvedValue({ ...B, meta: {} });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("staying signed in through a refresh", () => {
  it("opens the same class again without the PIN, which is never kept", async () => {
    await signIn();
    fireEvent.change(screen.getByLabelText("Section"), { target: { value: "KEY-B" } });
    await flush();
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain("PIN777");
    expect(JSON.stringify({ ...localStorage })).not.toContain("KEY-");
    await refresh();
    expect(api.restore).toHaveBeenCalledWith(["KEY-A", "KEY-B"], "KEY-B");
    expect(onSignIn()).toBe(false);
    expect(screen.getByRole("button", { name: /sign out/i })).toBeTruthy();
  });
  it("Sign out really signs out", async () => {
    await signIn();
    fireEvent.click(screen.getByRole("button", { name: /sign out/i }));
    expect(JSON.stringify({ ...sessionStorage })).not.toContain("KEY-");
    await refresh();
    expect(onSignIn()).toBe(true);
    expect(api.restore).not.toHaveBeenCalled();
  });
  it("asks for the PIN when it no longer opens anything", async () => {
    await signIn();
    api.restore.mockRejectedValue(Object.assign(new Error("x"), { code: "nomatch" }));
    await refresh();
    expect(onSignIn()).toBe(true);
    expect(screen.getByRole("alert").textContent).toMatch(/sign in again/i);
    expect(readSession()).toBeNull();
  });
  it("without a connection it offers to try again instead of asking for the PIN", async () => {
    await signIn();
    api.restore.mockRejectedValueOnce(new Error("offline"));
    await refresh();
    expect(onSignIn()).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    await flush();
    expect(screen.getByRole("button", { name: /sign out/i })).toBeTruthy();
    expect(screen.queryByText("No connection")).toBeNull();
  });
});

describe("signing out by itself", () => {
  it("happens after 30 minutes without activity, not before, and activity starts the time again", async () => {
    await signIn();
    await wait(IDLE_MS - 60000);
    fireEvent.pointerDown(document.body);
    await wait(IDLE_MS - 60000);
    expect(onSignIn()).toBe(false);
    await wait(120000);
    expect(onSignIn()).toBe(true);
    expect(screen.getByRole("alert").textContent).toMatch(/30 minutes without activity/);
    expect(readSession()).toBeNull();
  });
  it("covers a tab that was closed and brought back later", async () => {
    await signIn();
    cleanup();
    vi.setSystemTime(Date.now() + IDLE_MS + 1000);
    await refresh();
    expect(onSignIn()).toBe(true);
    expect(api.restore).not.toHaveBeenCalled();
  });
  it("never happens while a quiz is open, and a refresh then returns to the quizzes", async () => {
    await signIn();
    const end = holdForQuiz();
    await wait(IDLE_MS * 2);
    expect(onSignIn()).toBe(false);
    expect(readSession()).toMatchObject({ quiz: true });
    await refresh();
    expect(screen.getByRole("tab", { name: /quizzes/i }).getAttribute("aria-selected")).toBe("true");
    end();
    expect(readSession()).toMatchObject({ quiz: false });
    fireEvent.click(screen.getByRole("button", { name: /sign out/i }));
    fireEvent.change(screen.getByLabelText(/student number/i, { selector: "input:not([type=checkbox])" }), { target: { value: "S2" } });
    fireEvent.change(screen.getByLabelText(/^\s*PIN/), { target: { value: "PIN888" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await flush();
    expect(screen.getByRole("tab", { name: /summary/i }).getAttribute("aria-selected")).toBe("true");   // the next student starts as usual
  });
});

describe("opening records from the kept keys", () => {
  it("returns the class that was open, with the others", async () => {
    vi.useRealTimers();
    expect(mocked()).toBe(api);
    const { createStudentApi } = await vi.importActual("../src/lib/db.js");
    const rows = { meta: { id: 1, title: "T", salt: "s" }, sections: [{ id: "a", name: "A" }, { id: "b", name: "B" }] };
    const db = { from: (t) => ({ select: () => (t === "meta" ? { eq: () => ({ maybeSingle: async () => ({ data: rows.meta, error: null }) }) } : Promise.resolve({ data: rows.sections, error: null })) }),
      rpc: async (_n, { p_keys }) => ({ data: [{ key: "ka", sec: "a", name: "Ana" }, { key: "kb", sec: "b", name: "Ana" }].filter((r) => p_keys.includes(r.key)), error: null }) };
    const got = await createStudentApi(db).restore(["ka", "kb"], "kb");
    expect([got.key, got.section.name, got.others.length]).toEqual(["kb", "B", 2]);
    await expect(createStudentApi(db).restore(["old"], "old")).rejects.toMatchObject({ code: "nomatch" });
  });
});
