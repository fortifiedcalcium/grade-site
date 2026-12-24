// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, fireEvent, cleanup, within } from "@testing-library/react";

const data = { key: "k", record: { id: "S1", name: "Ana", sec: "a", s: {} }, section: { name: "BSIT 2-A", scheme: { categories: [], scale: [], passEquiv: 3 } }, meta: { title: "T" }, others: [] };
vi.mock("../src/supabase.js", () => ({ isConfigured: true, getDb: () => ({}), getAuth: () => ({}) }));
vi.mock("../src/lib/db.js", async (real) => ({ ...(await real()), createStudentApi: () => ({ login: async () => data, photo: async () => null, quizzes: async () => [] }) }));

let StudentPortal;
beforeEach(async () => { sessionStorage.clear();   // each test is a new tab
  cleanup();
  localStorage.clear();
  vi.resetModules();
  ({ default: StudentPortal } = await import("../src/screens/StudentPortal.jsx"));
});
const press = (name) => fireEvent.click(screen.getByRole("button", { name }));
const signIn = async () => {
  fireEvent.change(screen.getByLabelText(/student number/i), { target: { value: "S1" } });
  fireEvent.change(screen.getByLabelText(/^\s*PIN/), { target: { value: "ABC123" } });
  press("Sign in");
  await screen.findByRole("button", { name: /sign out/i });
  await act(async () => { await new Promise((r) => setTimeout(r, 20)); });   // the tour opens just after the page is drawn
};

describe("the tour for new students", () => {
  it("opens after the first sign-in, goes forward and back, and does not come back by itself", async () => {
    render(<StudentPortal />);
    expect(screen.queryByRole("dialog")).toBeNull();
    await signIn();
    const tour = await screen.findByRole("dialog", { name: "Welcome to your portal" });
    const next = within(tour).getByRole("button", { name: /next/i });
    expect(document.activeElement).toBe(next);
    fireEvent.click(next);
    expect(screen.getByRole("dialog", { name: "See your grade" })).toBeTruthy();
    press(/previous/i);
    expect(screen.getByRole("dialog", { name: "Welcome to your portal" })).toBeTruthy();
    for (let i = 0; i < 4; i++) press(/^\s*next/i);
    expect(screen.getByRole("dialog", { name: "Make it yours" })).toBeTruthy();
    press("Get started");
    expect(screen.queryByRole("dialog")).toBeNull();
    press(/sign out/i);
    await signIn();
    expect(screen.queryByRole("dialog")).toBeNull();
    press(/take the tour/i);
    expect(screen.getByRole("dialog", { name: "Welcome to your portal" })).toBeTruthy();
  });
  it("can be skipped or closed with Escape, which counts as seen", async () => {
    render(<StudentPortal />);
    press(/take the tour/i);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(localStorage.getItem("get-started-seen")).toBe("1");
    await signIn();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("names only tabs and buttons that exist", async () => {
    render(<StudentPortal />);
    await signIn();
    press("Skip");
    for (const tab of ["Summary", "Scores", "Grade scale", "Quizzes"]) expect(screen.getByRole("tab", { name: new RegExp(tab) })).toBeTruthy();
  });
});
