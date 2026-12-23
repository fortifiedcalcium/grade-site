// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, fireEvent, cleanup, act } from "@testing-library/react";
import { Dialogs, ask, dismissDialogs, tell } from "../src/Dialog.jsx";
import Footer from "../src/Footer.jsx";
import { answer } from "./helpers/dialog.js";

beforeEach(cleanup);
const start = (fn) => { let p; act(() => { p = fn(); }); return p; };

describe("message box", () => {
  it("answers yes or no by the button pressed, then closes", async () => {
    render(<Dialogs />);
    let p = start(() => ask({ title: "Delete Ana?", confirm: "Delete", tone: "danger" }));
    await answer("Delete");
    expect(await p).toBe(true);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    p = start(() => ask({ title: "Delete Ana?", confirm: "Delete", tone: "danger" }));
    await answer("Cancel");
    expect(await p).toBe(false);
  });
  it("Escape means no, and Enter cannot delete by accident", async () => {
    render(<Dialogs />);
    const p = start(() => ask({ title: "Delete Ana?", confirm: "Delete", tone: "danger" }));
    expect(document.activeElement.textContent).toBe("Cancel");
    fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "Escape" });
    expect(await p).toBe(false);
  });
  it("gives the keyboard back to where it was", async () => {
    render(<><button>Before</button><Dialogs /></>);
    screen.getByText("Before").focus();
    start(() => tell({ title: "Note" }));
    expect(document.activeElement.textContent).toBe("OK");
    await answer("OK");
    expect(document.activeElement.textContent).toBe("Before");
  });
  it("replaces a message in the same slot, and closes everything when told to", async () => {
    render(<Dialogs />);
    start(() => tell({ title: "Warning 1", slot: "quiz" }));
    start(() => tell({ title: "Warning 2", slot: "quiz" }));
    expect(screen.getAllByRole("alertdialog")).toHaveLength(1);
    expect(screen.getByText("Warning 2")).toBeTruthy();
    const p = start(() => ask({ title: "Sure?" }));
    act(() => dismissDialogs());
    expect(await p).toBe(false);
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
  it("answers no when it cannot be shown", async () => { expect(await ask({ title: "Delete?" })).toBe(false); });
  it("is used everywhere instead of the browser's own pop-ups", () => {
    const files = fs.readdirSync("src", { recursive: true }).filter((f) => /\.jsx?$/.test(f));
    const bad = files.filter((f) => /window\.(confirm|alert|prompt)\(|(^|[^\w.])(confirm|alert|prompt)\((?!\))/m.test(fs.readFileSync(path.join("src", f), "utf8")));
    expect(bad).toEqual([]);
  });
});

describe("footer", () => {
  it("shows the Anthracite wordmark in the theme's colour", () => {
    render(<Footer />);
    expect(screen.getByRole("img", { name: "Anthracite" }).querySelector("path").getAttribute("fill")).toBe("currentColor");
  });
});
