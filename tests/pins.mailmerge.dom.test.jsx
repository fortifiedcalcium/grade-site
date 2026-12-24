// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import PinsTab from "../src/screens/teacher/PinsTab.jsx";
import { Dialogs } from "../src/Dialog.jsx";
import { answer } from "./helpers/dialog.js";

const sections = { a: { name: "BSIT 3-A" }, b: { name: "BSIT 3-B" } };
const roster = {
  S1: { name: "AQUINO, ANA", sec: "a", pin: "AAA111", key: "k1" },
  S2: { name: "REYES, BEN", sec: "b", pin: "BBB222", key: "k2" },
};

beforeEach(() => {
  cleanup();
  window.matchMedia = window.matchMedia || ((q) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }));
});

describe("Students & PINs: mail merge file", () => {
  it("downloads every student from every section with PINs and the site link", async () => {
    let blob;
    URL.createObjectURL = vi.fn((b) => { blob = b; return "blob:x"; });
    URL.revokeObjectURL = vi.fn();
    HTMLAnchorElement.prototype.click = vi.fn();
    render(<PinsTab db={{ rpc: vi.fn() }} meta={{ salt: "x" }} sections={sections} roster={roster} />);
    fireEvent.click(screen.getByRole("button", { name: "PIN files" }));
    fireEvent.click(screen.getByRole("button", { name: /mail merge file/i }));
    expect(URL.createObjectURL).toHaveBeenCalled();
    const text = await new Promise((resolve) => { const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.readAsText(blob); });
    const lines = text.replace(/^\ufeff/, "").split("\r\n");
    expect(lines[0]).toBe("Email,Student no.,Name,First name,Section,PIN,Link,Status");
    expect(lines).toHaveLength(3);
    expect(lines[1]).toBe(',S1,"AQUINO, ANA",Ana,BSIT 3-A,AAA111,' + window.location.origin + ",");
    expect(lines[2]).toContain("BSIT 3-B,BBB222");   // the other section is included too
    expect(screen.getByText(/pin-mail-merge\.csv with 2 students from all sections/)).toBeTruthy();
  });
});

describe("Students & PINs: email PINs from the app", () => {
  it("sends only students who have an email and passes the instructor's session to the function", async () => {
    const invoke = vi.fn(async (name, { body }) => ({ data: { results: body.messages.map((m) => ({ id: m.id, ok: true })) }, error: null }));
    const rpc = vi.fn();
    const r = { ...roster, S1: { ...roster.S1, email: "ana@x.edu" } };
    render(<><PinsTab db={{ rpc, functions: { invoke } }} user={{ email: "teacher@x.edu" }} meta={{ salt: "x" }} sections={sections} roster={r} /><Dialogs /></>);
    fireEvent.click(screen.getByRole("button", { name: /^email pins$/i }));
    expect(screen.getByText(/ready to send/).textContent).toContain("1");
    fireEvent.click(screen.getByRole("button", { name: /send pins \(1\)/i }));
    const asked = await answer("Send PINs");
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
    expect(invoke.mock.calls[0][0]).toBe("send-pins");
    const body = invoke.mock.calls[0][1].body;
    expect(body.messages).toHaveLength(1);
    expect(body.messages[0]).toMatchObject({ id: "S1", to: "ana@x.edu" });
    expect(body.messages[0].text).toContain("AAA111");
    expect(body.test).toBe(false);
    await waitFor(() => expect(screen.getByText(/Sent 1 email/)).toBeTruthy());
    expect(asked).toContain("AQUINO, ANA <ana@x.edu>");     // the confirmation lists who is about to be emailed
    expect(asked).toContain("section BSIT 3-A");
  });

  it("can mark students as already emailed without sending anything", async () => {
    const invoke = vi.fn();
    const rpc = vi.fn(async () => ({ data: null, error: null }));
    const r = { ...roster, S1: { ...roster.S1, email: "ana@x.edu" } };
    render(<><PinsTab db={{ rpc, functions: { invoke } }} user={{ email: "t@x.edu" }} meta={{ salt: "x" }} sections={sections} roster={r} /><Dialogs /></>);
    fireEvent.click(screen.getByRole("button", { name: /^email pins$/i }));
    fireEvent.click(screen.getByRole("button", { name: /mark as already emailed/i }));
    await answer("Mark as emailed");
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("mark_emailed", { p_ids: ["S1"] }));
    expect(invoke).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByText(/No email was sent/)).toBeTruthy());
  });
});

describe("Students & PINs: import emails", () => {
  it("has the import button under PIN files, next to Email PINs, and marks 'Sent' rows as already emailed", async () => {
    const rpc = vi.fn(async () => ({ data: null, error: null }));
    render(<PinsTab db={{ rpc }} user={{ email: "t@x.edu" }} meta={{ salt: "x" }} sections={sections} roster={roster} />);
    const emailBtn = screen.getByRole("button", { name: /^email pins$/i });
    fireEvent.click(screen.getByRole("button", { name: "PIN files" }));
    const importBtn = screen.getByRole("button", { name: /import emails/i });
    expect(emailBtn.nextElementSibling.contains(importBtn)).toBe(true);
    const csv = "Email,Student no.,Status\nana@x.edu,S1,sent\nben@x.edu,S2,\n";
    const file = Object.assign(new File([csv], "e.csv", { type: "text/csv" }), { text: async () => csv });   // jsdom's File has no text()
    fireEvent.change(screen.getByLabelText("Email CSV file"), { target: { files: [file] } });
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("mark_emailed", { p_ids: ["S1"] }));
    expect(rpc).toHaveBeenCalledWith("set_student_emails", { p_rows: [{ id: "S1", email: "ana@x.edu" }, { id: "S2", email: "ben@x.edu" }] });
    await waitFor(() => expect(screen.getByText(/Saved 2 emails; 1 marked as already emailed/)).toBeTruthy());
  });
});

describe("Subject filter", () => {
  const subjSections = {
    a: { name: "3A", subject: { code: "IT301", desc: "Web Systems" } },
    b: { name: "3B", subject: { code: "IT301", desc: "Web Systems" } },
    c: { name: "2A", subject: { code: "IT201", desc: "Data Structures" } },
    d: { name: "1A", subject: { code: "", desc: "" } },
  };
  const names = () => [...screen.getByLabelText(/^.*Section$/).querySelectorAll("option")].map((o) => o.textContent);

  it("narrows the section list to the chosen subject and remembers it", () => {
    window.sessionStorage.clear();
    render(<PinsTab db={{ rpc: vi.fn() }} meta={{ salt: "x" }} sections={subjSections} roster={{}} />);
    expect(names()).toEqual(["3A", "3B", "2A", "1A"]);
    fireEvent.change(screen.getByLabelText(/Subject/), { target: { value: "IT301" } });
    expect(names()).toEqual(["3A", "3B"]);
    fireEvent.change(screen.getByLabelText(/Subject/), { target: { value: "IT201" } });
    expect(names()).toEqual(["2A"]);
    fireEvent.change(screen.getByLabelText(/Subject/), { target: { value: "__none" } });
    expect(names()).toEqual(["1A"]);
    cleanup();
    // a new screen (for example the other tab) starts on the same subject
    render(<PinsTab db={{ rpc: vi.fn() }} meta={{ salt: "x" }} sections={subjSections} roster={{}} />);
    expect(names()).toEqual(["1A"]);
    window.sessionStorage.clear();
  });
  it("hides the subject menu when no section has a subject code", () => {
    window.sessionStorage.clear();
    render(<PinsTab db={{ rpc: vi.fn() }} meta={{ salt: "x" }} sections={sections} roster={roster} />);
    expect(screen.queryByLabelText(/Subject/)).toBeNull();
  });
});

describe("Students & PINs: students who still have two PINs", () => {
  it("shows them and gives them one PIN only after the instructor agrees", async () => {
    let pins = [{ no: "S1", pin: "AAA111", mixed: true, ids: ["S1", "S1@z"] }, { no: "S2", pin: "BBB222", mixed: false, ids: ["S2"] }];
    const rpc = vi.fn(async (name) => ({ data: name === "student_pins" ? pins : null, error: null }));
    render(<><PinsTab db={{ rpc }} meta={{ salt: "x" }} sections={sections} roster={roster} /><Dialogs /></>);
    const button = await screen.findByRole("button", { name: /use one pin/i });
    expect(button.closest(".banner").textContent).toMatch(/1 student has a different PIN in another class/);
    expect(rpc.mock.calls.some((c) => c[0] === "set_student_pins")).toBe(false);
    fireEvent.click(button);
    await answer("Use one PIN");
    await waitFor(() => expect(rpc.mock.calls.some((c) => c[0] === "set_student_pins")).toBe(true));
    const [row] = rpc.mock.calls.find((c) => c[0] === "set_student_pins")[1].p_rows;
    expect(row).toMatchObject({ no: "S1", pin: "AAA111" });
    expect(row.rows.map((r) => r.id)).toEqual(["S1", "S1@z"]);
    await waitFor(() => expect(screen.queryByRole("button", { name: /use one pin/i })).toBeNull());
  });
  it("groups them by subject and section, in the instructor's own classes", async () => {
    const secs = { a: { name: "3-A", subject: { code: "IT 303" } }, b: { name: "3-B", subject: { code: "IT 301" } }, c: { name: "3-A", subject: { code: "IT 301" } } };
    const r = { S1: { name: "ANA", sec: "a", pin: "1" }, "S1@b": { name: "ANA", sec: "b", pin: "1" }, S2: { name: "BEN", sec: "c", pin: "2" }, S3: { name: "CARL", sec: "a", pin: "3" } };
    const pins = [{ no: "S1", pin: "1", mixed: true, ids: ["S1", "S1@b", "S1@z"] }, { no: "S2", pin: "2", mixed: true, ids: ["S2", "S2@z"] }];
    render(<PinsTab db={{ rpc: async (n) => ({ data: n === "student_pins" ? pins : null, error: null }) }} meta={{ salt: "x" }} sections={secs} roster={r} />);
    const box = await screen.findByRole("region", { name: /more than one pin/i });
    expect([...box.querySelectorAll(".shared-groups > div")].map((d) => d.textContent)).toEqual(["IT 301 · 3-A (1)BEN (S2)", "IT 301 · 3-B (1)ANA (S1)", "IT 303 · 3-A (1)ANA (S1)"]);
  });
});
