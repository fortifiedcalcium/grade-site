// @vitest-environment jsdom
import React from "react";
import { readFileSync } from "node:fs";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import App from "../src/App.jsx";

vi.mock("../src/supabase.js", () => ({ isConfigured: false, getDb: () => ({}), getAuth: () => ({}) }));
beforeEach(() => {
  cleanup();
  window.matchMedia = window.matchMedia || ((q) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }));
});

describe("legal pages and footer", () => {
  it("the footer links to the terms, the privacy notice and the data rights, in a new tab from the portal", () => {
    render(<App />);
    const links = within(screen.getByRole("navigation", { name: "Legal" })).getAllByRole("link");
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["/terms", "/privacy", "/privacy#your-rights"]);
    expect(links.every((a) => a.target === "_blank" && /opens in a new tab/.test(a.textContent))).toBe(true);
    expect(screen.getByText(/not an official bulacan state university website/i)).toBeTruthy();
  });
  it("the privacy notice covers what section 16(b) of RA 10173 asks for", () => {
    render(<App page="privacy" />);
    expect(screen.getByRole("heading", { level: 1, name: "Privacy Notice" })).toBeTruthy();
    for (const name of ["Who is responsible", "What is kept", "Why it is kept", "Who can see it", "How it is protected", "How long it is kept", "Your data rights"]) expect(screen.getByRole("heading", { level: 2, name })).toBeTruthy();
    expect(document.getElementById("your-rights")).toBeTruthy();
    expect(screen.getAllByRole("link", { name: /@/ })[0].getAttribute("href")).toMatch(/^mailto:/);
    expect(screen.getByRole("link", { name: /National Privacy Commission/ }).getAttribute("href")).toBe("https://privacy.gov.ph/");
  });
  it("each page has a button to the other one", () => {
    render(<App page="privacy" />);
    expect(screen.getByRole("link", { name: "View the Terms of Use" }).getAttribute("href")).toBe("/terms");
    cleanup();
    render(<App page="terms" />);
    expect(screen.getByRole("link", { name: "View the Privacy Notice" }).getAttribute("href")).toBe("/privacy");
    expect(screen.getByRole("link", { name: "Go to the portal" }).getAttribute("href")).toBe("/");
  });
  it("the terms open, and the site serves both addresses", () => {
    render(<App page="terms" />);
    expect(screen.getByRole("heading", { level: 1, name: "Terms of Use" })).toBeTruthy();
    const { rewrites } = JSON.parse(readFileSync("firebase.json", "utf8")).hosting[0];
    const at = (p) => rewrites.findIndex((r) => r.source === p);
    for (const p of ["/privacy", "/terms"]) { expect(rewrites[at(p)].destination).toBe(p + ".html"); expect(at(p)).toBeLessThan(at("**")); }
  });
});
