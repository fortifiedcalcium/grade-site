// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { Dialogs } from "../src/Dialog.jsx";
import { answer } from "./helpers/dialog.js";
import { GradeView } from "../src/screens/StudentPortal.jsx";

const section = { name: "A", scheme: { passEquiv: 3, categories: [{ id: "q", title: "Quizzes", weight: 100, items: [{ k: "q1", label: "Quiz 1", max: 10 }] }] } };
const data = (record) => ({ record: { id: "S1", name: "Ana", sec: "a", s: { q1: 9 }, ...record }, section, meta: {} });

beforeEach(cleanup);

describe("student acknowledgment", () => {
  it("asks first, showing the grade, and acknowledges only on yes", async () => {
    const onAck = vi.fn();
    render(<><GradeView data={data({})} onAcknowledge={onAck} onRefresh={() => {}} onLogout={() => {}} /><Dialogs /></>);
    const press = () => fireEvent.click(screen.getByRole("button", { name: /i acknowledge my grade/i }));
    press();
    expect(await answer("Go back")).toMatch(/final grade is 90.*cannot undo/s);
    expect(onAck).not.toHaveBeenCalled();
    press();
    await answer("Yes, I agree");
    await waitFor(() => expect(onAck).toHaveBeenCalledTimes(1));
  });
  it("replaces the button with a confirmation once acknowledged", () => {
    render(<GradeView data={data({ ack: 1700000000000 })} onAcknowledge={() => {}} onRefresh={() => {}} onLogout={() => {}} />);
    expect(screen.queryByRole("button", { name: /i acknowledge my grade/i })).toBeNull();
    expect(screen.getByRole("status").textContent).toMatch(/you acknowledged your grade/i);
  });
  it("hides the button while the final grade is pending", () => {
    const held = { ...section, scheme: { ...section.scheme, holdFinal: true, finalCategory: "q" } };   // pending only applies to sections that wait for the final exam
    render(<GradeView data={{ ...data({ s: {} }), section: held }} onAcknowledge={() => {}} onRefresh={() => {}} onLogout={() => {}} />);
    expect(screen.queryByRole("button", { name: /i acknowledge my grade/i })).toBeNull();
  });
});
