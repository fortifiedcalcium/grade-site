// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { GradeView } from "../src/screens/StudentPortal.jsx";
import { LOOKS, drawStory, storyWords } from "../src/lib/storycard.js";
import { computeGrade } from "../src/lib/grading.js";

vi.mock("../src/lib/storycard.js", async (real) => ({ ...(await real()), drawStory: vi.fn(async (page, look) => { page.dataset.look = look; }), toPicture: vi.fn(async (page) => Object.assign(new File(["x"], "my-final-grade.png", { type: "image/png" }), { look: page.dataset.look })) }));
const PIC = "data:image/jpeg;base64,OLD=";
const section = { name: "BSIT 3A", term: "2026-2027 1st Semester", subject: { code: "IT 308" }, scheme: { passEquiv: 3, categories: [{ id: "q", title: "Quizzes", weight: 100, items: [{ k: "q1", label: "Quiz 1", max: 10 }] }] } };
const record = (q1) => ({ id: "2024100934", name: "Reyes, Ana M.", sec: "a", s: { q1 } });
const mount = (q1 = 9, over = {}) => render(<GradeView data={{ record: record(q1), section, meta: {} }} onRefresh={() => {}} onLogout={() => {}} photo={PIC} {...over} />);
const openIt = () => fireEvent.click(screen.getByRole("button", { name: "Share my grade" }));
const ALL = LOOKS.map(([k]) => k).sort();
const last3 = () => drawStory.mock.calls.slice(-3);
const drawn = (test) => waitFor(() => { expect(last3().map((c) => c[1]).sort()).toEqual(ALL); expect(last3().every(test)).toBe(true); });

beforeEach(() => { cleanup(); drawStory.mockClear(); HTMLCanvasElement.prototype.getContext = () => null; });
afterEach(() => { delete navigator.canShare; delete navigator.share; delete window.matchMedia; });

describe("what is written on the picture", () => {
  const words = (look, showName) => JSON.stringify(storyWords({ record: record(9), section, grade: computeGrade(section.scheme, { q1: 9 }), look, showName }));
  it.each(LOOKS.map(([k]) => k))("%s: has the grade, never the student number, and the name only when wanted", (look) => {
    for (const on of [true, false]) {
      expect(words(look, on)).toContain("90.00");
      expect(words(look, on)).toContain("IT 308");
      expect(words(look, on)).not.toMatch(/2024100934|BSIT 3A/);
      expect(/Ana|Reyes/.test(words(look, on))).toBe(on);
    }
  });
  it("turns the class list's way of writing names around", () => {
    const of = (look) => storyWords({ record: { name: "DELA CRUZ, JUAN A." }, section, grade: computeGrade(section.scheme, { q1: 9 }), look, showName: true });
    expect(of("badge").name).toBe("Juan A. Dela Cruz");
    expect(of("finish").top).toBe("Juan finished IT 308 with");
  });
  it("shows the points per category only on the class card", () => {
    expect(words("card", true)).toContain("Quizzes");
    expect(words("badge", true) + words("finish", true)).not.toContain("Quizzes");
  });
});

describe("Share my grade", () => {
  it("is offered only for a passing final grade", () => {
    mount(1);
    expect(screen.queryByRole("button", { name: "Share my grade" })).toBeNull();
    cleanup();
    const held = { ...section, scheme: { ...section.scheme, holdFinal: true, finalCategory: "q" } };
    render(<GradeView data={{ record: { ...record(9), s: {} }, section: held, meta: {} }} onRefresh={() => {}} onLogout={() => {}} />);
    expect(screen.queryByRole("button", { name: "Share my grade" })).toBeNull();
  });
  it("is in the same block as the acknowledge button, below it (two blocks would cover each other on wide screens)", () => {
    mount(9, { onAcknowledge: () => {} });
    expect(document.querySelectorAll(".ack")).toHaveLength(1);
    expect([...document.querySelectorAll(".ack button")].map((b) => b.textContent.trim())).toEqual(["I acknowledge my grade", "Share my grade"]);
  });
  it("draws nothing until asked, then lets the student pick the design, and their picture only when they tick it", async () => {
    mount();
    expect(drawStory).not.toHaveBeenCalled();
    openIt();
    await drawn((c) => c[3] === null);
    expect(screen.queryByText(/including your points in every category/)).toBeNull();
    fireEvent.click(screen.getByLabelText("Class card"));
    expect(screen.getByLabelText("Class card").checked).toBe(true);
    expect(screen.getByText(/including your points in every category/)).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Show my picture"));
    await drawn((c) => c[3] === PIC);
    fireEvent.click(screen.getByLabelText("Show my name"));
    await drawn((c) => !JSON.stringify(c[2]).includes("Ana"));
  });
  it("does not mention a picture to a student without one, and offers only saving where sharing is not possible", async () => {
    mount(9, { photo: null });
    openIt();
    expect(screen.queryByLabelText("Show my picture")).toBeNull();
    await waitFor(() => expect(screen.getByRole("button", { name: "Save picture" }).disabled).toBe(false));
    expect(screen.queryByRole("button", { name: "Share" })).toBeNull();
  });
  it("on a phone, names Instagram and says what to choose; after saving, offers to open it", async () => {
    window.matchMedia = () => ({ matches: true });
    navigator.canShare = () => true;
    URL.createObjectURL = () => "blob:x"; URL.revokeObjectURL = () => {};
    const press = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});   // jsdom cannot download
    mount();
    openIt();
    expect(await screen.findByRole("button", { name: "Instagram story" })).toBeTruthy();
    expect(screen.getByText(/choose Instagram, then Story/)).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Open Instagram" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save picture" }));
    expect(press).toHaveBeenCalledTimes(1);
    press.mockRestore();
    expect(screen.getByRole("link", { name: "Open Instagram" }).href).toBe("https://www.instagram.com/");
    expect(screen.getByText(/start a new story/)).toBeTruthy();
  });
  it("shares only on a press; closing the phone's menu is not an error, a failure points to saving", async () => {
    navigator.canShare = () => true;
    navigator.share = vi.fn(async () => { throw Object.assign(new Error("closed"), { name: "AbortError" }); });
    mount();
    openIt();
    fireEvent.click(screen.getByLabelText("Finish line"));   // tapping a design chooses it
    const button = await screen.findByRole("button", { name: "Share" });
    expect(navigator.share).not.toHaveBeenCalled();
    fireEvent.click(button);
    await waitFor(() => expect(navigator.share).toHaveBeenCalledTimes(1));
    expect(navigator.share.mock.calls[0][0].files[0].name).toBe("my-final-grade.png");
    expect(navigator.share.mock.calls[0][0].files[0].look).toBe("finish");
    expect(navigator.share.mock.calls[0][0].title).toBe("");
    expect(screen.queryByText(/did not work/)).toBeNull();
    navigator.share = vi.fn(async () => { throw new Error("no"); });
    fireEvent.click(button);
    expect(await screen.findByText(/Sharing did not work here/)).toBeTruthy();
  });
});
