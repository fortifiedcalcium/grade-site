// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import App from "../src/App.jsx";
import { getPalette } from "../src/lib/theme.js";

beforeEach(() => {
  cleanup();
  localStorage.clear();
  delete document.documentElement.dataset.theme;
  delete document.documentElement.dataset.palette;
  window.matchMedia = window.matchMedia || ((q) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }));
});

describe("theme toggle", () => {
  it("is on the page and switches the theme and remembers it", () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Display settings" }));
    const btn = screen.getByRole("button", { name: /dark theme/i });
    fireEvent.click(btn);
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(localStorage.getItem("theme")).toBe("dark");
    expect(btn.getAttribute("aria-label")).toBe("Light theme");   // says what the button shows
    fireEvent.click(btn);
    expect(document.documentElement.dataset.theme).toBe("light");
  });
  it("offers color themes, applies the chosen one and remembers it", () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Display settings" }));
    const opener = screen.getByRole("button", { name: /colors/i });
    expect(screen.queryByRole("group", { name: /color theme/i })).toBeNull();
    fireEvent.click(opener);
    fireEvent.click(screen.getByRole("button", { name: "Ocean" }));
    expect(document.documentElement.dataset.palette).toBe("ocean");
    expect(localStorage.getItem("palette")).toBe("ocean");
    expect(getPalette()).toBe("ocean");
    expect(screen.getByRole("button", { name: "Ocean" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("group", { name: /color theme/i })).toBeNull();
  });
  it("falls back to the first theme when the saved one no longer exists", () => {
    localStorage.setItem("palette", "gone");
    expect(getPalette()).toBe("berry");
  });
});
