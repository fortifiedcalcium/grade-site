// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { Dialogs } from "../src/Dialog.jsx";
import ProfilePicture from "../src/screens/ProfilePicture.jsx";
import PinsTab from "../src/screens/teacher/PinsTab.jsx";
import { centerSquare, encodePhoto, isPhoto, PHOTO_MAX_CHARS } from "../src/lib/photo.js";
import { createStudentApi } from "../src/lib/db.js";
import { answer } from "./helpers/dialog.js";

vi.mock("../src/lib/photo.js", async (real) => ({ ...(await real()), shrinkPhoto: vi.fn(async (f) => { if (f.name === "bad.txt") throw new Error("Use a JPG or PNG."); return "data:image/jpeg;base64,NEW="; }) }));
const PIC = "data:image/jpeg;base64,OLD=";
beforeEach(cleanup);
const pick = (name = "me.jpg") => fireEvent.change(screen.getByLabelText("Profile picture file"), { target: { files: [new File(["x"], name)] } });

describe("student's profile picture", () => {
  it("shows the logo until there is a picture, then the picture", () => {
    const { container, rerender } = render(<ProfilePicture photo={null} onChange={() => {}} />);
    expect(container.querySelector(".logo")).toBeTruthy();
    rerender(<ProfilePicture photo={PIC} onChange={() => {}} />);
    expect(container.querySelector(".logo")).toBeNull();
    expect(container.querySelector("img.seal-photo").getAttribute("src")).toBe(PIC);
  });
  it("is just the logo, with no button, when the database has no pictures", () => {
    render(<ProfilePicture photo={undefined} onChange={() => {}} />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByRole("img", { name: "Bulacan State University" })).toBeTruthy();
  });
  it("saves only after the student has seen it and agreed", async () => {
    const onChange = vi.fn(async () => {});
    render(<><ProfilePicture photo={null} onChange={onChange} /><Dialogs /></>);
    pick();
    expect(await answer("Cancel")).toMatch(/only you and your instructors/i);
    expect(onChange).not.toHaveBeenCalled();
    pick();
    await answer("Save picture");
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("data:image/jpeg;base64,NEW="));
  });
  it("removes it only on Remove, not when the box is closed", async () => {
    const onChange = vi.fn(async () => {});
    render(<><ProfilePicture photo={PIC} onChange={onChange} /><Dialogs /></>);
    fireEvent.click(screen.getByRole("button", { name: /change your profile picture/i }));
    await answer("Close");
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /change your profile picture/i }));
    await answer("Remove");
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(null));
  });
  it("says so when a file is not a picture or the save fails", async () => {
    render(<><ProfilePicture photo={null} onChange={async () => { throw new Error("offline"); }} /><Dialogs /></>);
    pick("bad.txt");
    expect(await answer("OK")).toMatch(/not used.*JPG or PNG/i);
    pick();
    await answer("Save picture");
    await screen.findByText("Picture not saved");
  });
  it("never opens the file picker during a quiz, which would count as leaving it", async () => {
    render(<><div className="quiz-run" /><ProfilePicture photo={null} onChange={() => {}} /><Dialogs /></>);
    const open = vi.spyOn(screen.getByLabelText("Profile picture file"), "click");
    fireEvent.click(screen.getByRole("button", { name: /add your profile picture/i }));
    expect(await answer("OK")).toMatch(/finish your quiz first/i);
    expect(open).not.toHaveBeenCalled();
  });
});

describe("picture data", () => {
  it("crops to the middle and accepts only small WebP or JPEG data", () => {
    expect(centerSquare(400, 300)).toEqual({ x: 50, y: 0, side: 300 });
    expect(centerSquare(300, 500)).toEqual({ x: 0, y: 100, side: 300 });
    expect(isPhoto(PIC)).toBe(true);
    expect(isPhoto("https://x.test/a.jpg")).toBe(false);
    expect(isPhoto("data:image/jpeg;base64," + "A".repeat(PHOTO_MAX_CHARS))).toBe(false);
  });
  it("makes WebP, falls back to JPEG on Safari, and lowers the quality when it is too big", () => {
    const data = (type, n = 8) => "data:" + type + ";base64," + "A".repeat(n);
    expect(encodePhoto((type) => data(type))).toMatch(/^data:image\/webp/);
    expect(encodePhoto((type) => data(type === "image/webp" ? "image/png" : type))).toMatch(/^data:image\/jpeg/);
    const used = [];
    encodePhoto((type, q) => { used.push(q); return data(type, q > 0.7 ? PHOTO_MAX_CHARS : 8); });
    expect(used).toEqual([0.82, 0.65]);
    expect(() => encodePhoto((type) => data(type, PHOTO_MAX_CHARS))).toThrow(/small enough/);
  });
  it("keeps the site working on a database without the picture functions", async () => {
    const api = createStudentApi({ rpc: async () => ({ data: null, error: { code: "PGRST202", message: "not found" } }) });
    expect(await api.photo("k")).toBeUndefined();
    const ok = createStudentApi({ rpc: async () => ({ data: null, error: null }) });
    expect(await ok.photo("k")).toBeNull();
  });
});

describe("instructor", () => {
  it("sees the picture beside the name and can remove it", async () => {
    const rpc = vi.fn(async (name) => ({ data: name === "get_section_photos" ? { S1: PIC } : null, error: null }));
    render(<><PinsTab db={{ rpc }} meta={{ salt: "x" }} sections={{ a: { name: "A" } }} roster={{ S1: { name: "Ana", sec: "a", pin: "1", key: "k1" }, S2: { name: "Ben", sec: "a", pin: "2", key: "k2" } }} /><Dialogs /></>);
    fireEvent.click(await screen.findByRole("button", { name: "Picture of Ana" }));
    expect(screen.queryByRole("button", { name: "Picture of Ben" })).toBeNull();
    await answer("Remove picture");
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("remove_student_photo", { p_no: "S1" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Picture of Ana" })).toBeNull());
  });
});
