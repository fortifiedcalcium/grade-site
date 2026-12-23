// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

vi.mock("../src/supabase.js", () => ({
  isConfigured: true,
  getDb: () => ({}),
  getAuth: () => ({
    onAuthStateChange: (cb) => { cb("INITIAL_SESSION", null); return { data: { subscription: { unsubscribe() {} } } }; },
    signInWithPassword: vi.fn(),
    signUp: vi.fn(),
    signOut: vi.fn(),
  }),
}));

beforeEach(() => {
  cleanup();
  window.matchMedia = window.matchMedia || ((q) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }));
});

describe("instructor sign-in screen", () => {
  it("shows the sign-in form and the theme toggle", async () => {
    const App = (await import("../src/App.jsx")).default;
    render(<App page="teacher" />);
    expect(await screen.findByRole("heading", { name: /instructor sign in/i }, { timeout: 5000 })).toBeTruthy();
    expect(screen.getByRole("button", { name: /dark theme/i })).toBeTruthy();
  });
  it("has a centered title, and buttons to register and to go to the student view", async () => {
    const App = (await import("../src/App.jsx")).default;
    render(<App page="teacher" />);
    const title = await screen.findByRole("heading", { name: /instructor sign in/i }, { timeout: 5000 });
    expect(title.parentElement.className).toContain("login");   // styled by .login > h1 { text-align: center }
    const student = screen.getByRole("link", { name: /student view/i });
    expect(student.className).toContain("btn");
    expect(student.getAttribute("href")).toBe("/");
    fireEvent.click(screen.getByRole("button", { name: /register/i }));
    expect(screen.getByRole("heading", { name: /create instructor account/i })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /sign in/i }));
    expect(screen.getByRole("heading", { name: /instructor sign in/i })).toBeTruthy();
  });
});
