// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";

const login = vi.fn();
const signInWithPassword = vi.fn();
const auth = { onAuthStateChange: (cb) => { cb("INITIAL_SESSION", null); return { data: { subscription: { unsubscribe() {} } } }; }, signInWithPassword, signUp: vi.fn(), signOut: vi.fn() };
vi.mock("../src/supabase.js", () => ({ isConfigured: true, getDb: () => ({}), getAuth: () => auth }));
vi.mock("../src/lib/db.js", async (real) => ({ ...(await real()), createStudentApi: () => ({ login, photo: async () => null, quizzes: async () => [] }) }));
import StudentPortal from "../src/screens/StudentPortal.jsx";
import TeacherApp from "../src/screens/teacher/TeacherApp.jsx";

const data = { key: "SECRETKEY", record: { id: "S1", name: "Ana", sec: "a", s: {} }, section: { name: "A", scheme: { categories: [], scale: [], passEquiv: 3 } }, meta: {}, others: [] };
beforeEach(() => { cleanup(); localStorage.clear(); sessionStorage.clear(); localStorage.setItem("get-started-seen", "1"); login.mockReset().mockResolvedValue(data); signInWithPassword.mockReset().mockResolvedValue({ data: {}, error: null }); });

const number = () => screen.getByLabelText(/student number/i, { selector: "input:not([type=checkbox])" });
const tick = () => screen.getByRole("checkbox", { name: "Remember me" });
const fill = (id) => { if (id) fireEvent.change(number(), { target: { value: id } }); fireEvent.change(screen.getByLabelText(/^\s*PIN/), { target: { value: "PIN777" } }); };
const send = () => act(async () => { fireEvent.click(screen.getByRole("button", { name: "Sign in" })); });

describe("remember me", () => {
  it("is off at first, and then nothing about the student is kept", async () => {
    render(<StudentPortal />);
    expect(tick().checked).toBe(false);
    fill("S1");
    await send();
    expect(localStorage.getItem("remember-student")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /sign out/i }));
    expect(number().value).toBe("");
  });
  it("keeps the student number, never the PIN or the record's key, and forgets when unticked", async () => {
    render(<StudentPortal />);
    fill(" S1 ");
    fireEvent.click(tick());
    await send();
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toMatch(/PIN777/);
    expect(JSON.stringify({ ...localStorage })).not.toMatch(/SECRETKEY/);   // only this tab has the key, see studentsession.dom.test.jsx
    cleanup();
    sessionStorage.clear();   // the tab was closed
    render(<StudentPortal />);
    expect(number().value).toBe("S1");
    expect(tick().checked).toBe(true);
    expect(screen.getByLabelText(/^\s*PIN/).value).toBe("");
    fireEvent.click(tick());
    fill();
    await send();
    expect(localStorage.getItem("remember-student")).toBeNull();
  });
  it("explains what is saved when the box is ticked, and only then", () => {
    const note = () => screen.queryByText(/not your PIN/);
    render(<StudentPortal />);
    expect(note()).toBeNull();
    fireEvent.click(tick());
    expect(note()).toBeTruthy();
    fireEvent.click(tick());
    expect(note()).toBeNull();
    cleanup();
    localStorage.setItem("remember-student", "S1");
    render(<StudentPortal />);
    expect(tick().checked).toBe(true);
    expect(note()).toBeNull();
  });
  it("does not keep a student number that did not sign in", async () => {
    login.mockRejectedValue(Object.assign(new Error("x"), { code: "nomatch" }));
    render(<StudentPortal />);
    fill("WRONG");
    fireEvent.click(tick());
    await send();
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(localStorage.getItem("remember-student")).toBeNull();
  });
  it("keeps the instructor's email, never the password", async () => {
    render(<TeacherApp />);
    fireEvent.change(screen.getByLabelText(/email/i, { selector: "input[type=email]" }), { target: { value: "me@x.edu" } });
    fireEvent.change(screen.getByLabelText(/password/i, { selector: "input[type=password]" }), { target: { value: "hunter2x" } });
    fireEvent.click(tick());
    await send();
    await waitFor(() => expect(localStorage.getItem("remember-instructor")).toBe("me@x.edu"));
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain("hunter2x");
    cleanup();
    render(<TeacherApp />);
    expect(screen.getByLabelText(/email/i, { selector: "input[type=email]" }).value).toBe("me@x.edu");
  });
});
