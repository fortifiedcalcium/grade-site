// @vitest-environment jsdom
import React, { useState } from "react";
import { readFileSync } from "node:fs";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import App from "../src/App.jsx";
import { Tab, TabPanel, Tabs } from "../src/Tabs.jsx";
import QuizPanel from "../src/screens/QuizPanel.jsx";
import { applyDisplay, getDisplay } from "../src/lib/theme.js";
import { Dialogs } from "../src/Dialog.jsx";

vi.mock("../src/supabase.js", () => ({ isConfigured: false, getDb: () => ({}), getAuth: () => ({}) }));
const device = (...asked) => { window.matchMedia = (q) => ({ matches: asked.some((a) => q.includes(a)), media: q, addEventListener() {}, removeEventListener() {} }); };
beforeEach(() => { cleanup(); localStorage.clear(); device(); applyDisplay(getDisplay()); });
const html = document.documentElement.dataset;

describe("accessibility options", () => {
  it("stay hidden behind one button, and close with Escape", () => {
    render(<App page="terms" />);
    const folder = screen.getByRole("button", { name: "Display settings" });
    expect(document.getElementById("look-buttons").hasAttribute("inert")).toBe(true);   // folded: out of reach for the keyboard too
    fireEvent.click(folder);
    expect(document.getElementById("look-buttons").hasAttribute("inert")).toBe(false);
    const opener = screen.getByRole("button", { name: "Accessibility" });
    expect(screen.queryByRole("button", { name: "Stronger contrast" })).toBeNull();
    fireEvent.click(opener);
    expect(opener.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("button", { name: "Stronger contrast" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Colors" }));   // one box at a time
    expect(screen.queryByRole("button", { name: "Stronger contrast" })).toBeNull();
    fireEvent.click(opener);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("button", { name: "Stronger contrast" })).toBeNull();
    expect(document.activeElement).toBe(opener);
    fireEvent.keyDown(document, { key: "Escape" });   // once more folds the buttons
    expect(folder.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(folder);
  });
  it("change the page, show what is chosen and are remembered", () => {
    render(<App page="terms" />);
    fireEvent.click(screen.getByRole("button", { name: "Display settings" }));
    fireEvent.click(screen.getByRole("button", { name: "Accessibility" }));
    fireEvent.click(screen.getByRole("button", { name: "Largest text" }));
    fireEvent.click(screen.getByRole("button", { name: "Stronger contrast" }));
    fireEvent.click(screen.getByRole("button", { name: "Easy-to-read font" }));
    fireEvent.click(screen.getByRole("button", { name: "Less movement" }));
    expect({ ...html }).toMatchObject({ text: "largest", contrast: "more", font: "plain", motion: "less" });
    expect(screen.getByRole("button", { name: "Largest text" }).getAttribute("aria-pressed")).toBe("true");
    expect(getDisplay()).toEqual({ text: "largest", contrast: "more", font: "plain", motion: "less" });
    fireEvent.click(screen.getByRole("button", { name: "Stronger contrast" }));
    expect(html.contrast).toBe("normal");
  });
  it("start with what the person asked of their device, until they choose here", () => {
    device("prefers-reduced-motion", "prefers-contrast");
    expect(getDisplay()).toMatchObject({ motion: "less", contrast: "more", text: "normal" });
    localStorage.setItem("display-motion", "normal");
    expect(getDisplay().motion).toBe("normal");
  });
  it("every option has its styles", () => {
    const css = readFileSync("src/styles.css", "utf8") + readFileSync("src/themes.css", "utf8");
    for (const s of ['[data-text="large"]', '[data-text="largest"]', '[data-contrast="more"]', '[data-font="plain"]', '[data-motion="less"]']) expect(css).toContain(s);
  });
});

describe("keyboard and screen readers", () => {
  it("the first button skips to the content", () => {
    render(<App page="terms" />);
    const skip = screen.getAllByRole("button")[0];
    expect(skip.textContent).toBe("Skip to content");
    fireEvent.click(skip);
    expect(document.activeElement).toBe(screen.getByRole("main"));
  });
  it("arrow keys move between tabs without opening them", () => {
    function Page() { const [tab, setTab] = useState("a"); return <><Tabs label="Pages">{["a", "b", "c"].map((id) => <Tab key={id} id={id} on={tab === id} onPick={setTab}>{"Tab " + id}</Tab>)}</Tabs><TabPanel id={tab}>{"Page " + tab}</TabPanel></>; }
    render(<Page />);
    const [a, b, c] = screen.getAllByRole("tab");
    a.focus();
    fireEvent.keyDown(a, { key: "ArrowRight" });
    expect(document.activeElement).toBe(b);
    expect(screen.getByRole("tabpanel").textContent).toBe("Page a");   // moving must not close a running quiz
    fireEvent.keyDown(b, { key: "End" });
    expect(document.activeElement).toBe(c);
    fireEvent.click(c);
    expect(screen.getByRole("tabpanel", { name: "Tab c" }).id).toBe(c.getAttribute("aria-controls"));
  });
  it("a quiz names each question's choices, and does not read the ticking clock aloud", async () => {
    const quiz = { id: "q", title: "Quiz", count: 1, total: 1, timeLimit: 10 };
    const quizApi = { list: async () => [quiz], event: async () => 1, save: async () => 1, start: async () => ({ ...quiz, remainingMs: 200000, violations: 0, questions: [{ id: "a", type: "tf", text: "A byte has eight bits.", points: 1 }] }) };
    render(<><QuizPanel quizApi={quizApi} quizKey="k" onSubmitted={() => {}} /><Dialogs /></>);
    fireEvent.click(await screen.findByRole("button", { name: /start quiz/i }));
    fireEvent.click(screen.getAllByRole("button", { name: /start quiz/i, hidden: true }).pop());
    expect(await screen.findByRole("radiogroup", { name: /A byte has eight bits/ })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Less than 5 minutes left.");
    expect(screen.getByRole("status").contains(screen.getByLabelText("Time left"))).toBe(false);
  });
});
