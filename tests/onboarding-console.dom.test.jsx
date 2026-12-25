// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import AdminApp from "../src/screens/admin/AdminApp.jsx";
import InstructorApplication from "../src/screens/teacher/InstructorApplication.jsx";
import { Dialogs } from "../src/Dialog.jsx";

const { rpc, auth } = vi.hoisted(() => {
  const currentSession = { access_token: "initial." + btoa(JSON.stringify({ session_id: "session-1" })) + ".signature", user: { id: "uid" } };
  let subscriber;
  const auth = {
    onAuthStateChange: (callback) => {
      subscriber = callback;
      callback("INITIAL_SESSION", currentSession);
      return { data: { subscription: { unsubscribe() { subscriber = undefined; } } } };
    },
    refreshMfa: () => subscriber?.("MFA_CHALLENGE_VERIFIED", {
      ...currentSession, access_token: currentSession.access_token.replace("initial", "refreshed"),
    }),
    signOut: vi.fn(),
    mfa: { listFactors: vi.fn(), challenge: vi.fn(), verify: vi.fn() },
  };
  return { auth, rpc: vi.fn() };
});
vi.mock("../src/supabase.js", () => ({ getAuth: () => auth, getDb: () => ({ rpc }) }));

const ok = (data) => Promise.resolve({ data, error: null });
const pending = { access: "applicant", status: "pending", email: "teacher@example.com", revision: 1 };
const row = { user_id: "applicant", full_name: "Jane Applicant", email: "teacher@example.com",
  unit: "Computing", status: "pending", submitted_at: "2026-12-25T00:00:00Z", revision: 1 };

beforeEach(() => {
  rpc.mockReset();
  auth.mfa.challenge.mockReset();
  auth.mfa.verify.mockReset();
  auth.mfa.listFactors.mockResolvedValue({ data: { totp: [] }, error: null });
  window.history.replaceState({}, "", "/admin");
});
afterEach(cleanup);

describe("admin workspace", () => {
  it("confirms the verified recipient and finishes the same grant after MFA refreshes the session", async () => {
    let gateChecks = 0;
    let finishGate;
    rpc.mockImplementation((name) => {
      if (name === "onboarding_admin_gate") {
        if (++gateChecks === 1) return ok("ready");
        return new Promise((resolve) => { finishGate = () => resolve({ data: "ready", error: null }); });
      }
      if (name === "onboarding_list_applications") return ok({ pending: 0, items: [] });
      if (name === "onboarding_prepare_admin_grant") return ok({ status: "ready", request_id: "request", email: "new-admin@example.com" });
      if (name === "onboarding_bind_admin_grant") return ok({ status: "bound" });
      if (name === "onboarding_complete_admin_grant") return ok({ status: "granted" });
      return ok(null);
    });
    auth.mfa.listFactors.mockResolvedValue({ data: { totp: [{ id: "factor" }] }, error: null });
    auth.mfa.challenge.mockResolvedValue({ data: { id: "challenge" }, error: null });
    auth.mfa.verify.mockResolvedValueOnce({ error: new Error("Invalid code") }).mockImplementationOnce(async () => {
      auth.refreshMfa();
      return { data: {}, error: null };
    });

    render(<AdminApp />);
    fireEvent.click(await screen.findByRole("tab", { name: "Manage admins" }));
    fireEvent.change(screen.getByLabelText("Verified account email"), { target: { value: "new-admin@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Find account" }));
    expect(await screen.findByText("new-admin@example.com")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Reason for granting access"), { target: { value: "Add an onboarding reviewer" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm recipient" }));
    const code = await screen.findByLabelText("Authenticator code");
    fireEvent.change(code, { target: { value: "111111" } });
    fireEvent.click(screen.getByRole("button", { name: "Verify and grant access" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/check the code/i);
    expect(code.value).toBe("");
    fireEvent.change(code, { target: { value: "222222" } });
    fireEvent.click(screen.getByRole("button", { name: "Verify and grant access" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("onboarding_complete_admin_grant", { p_request: "request", p_reason: "Add an onboarding reviewer" }));
    expect(screen.queryByRole("tab", { name: "Manage admins" })).toBeNull();
    await act(async () => finishGate());
    expect(await screen.findByText(/admin access granted/i)).toBeTruthy();
    expect(rpc).toHaveBeenCalledWith("onboarding_bind_admin_grant", { p_request: "request", p_challenge: "challenge", p_reason: "Add an onboarding reviewer" });
    expect(auth.mfa.verify).toHaveBeenLastCalledWith({ factorId: "factor", challengeId: "challenge", code: "222222" });
  });

  it("explains when a grant lookup has no account or an unconfirmed email", async () => {
    rpc.mockImplementation((name, args) => {
      if (name === "onboarding_admin_gate") return ok("ready");
      if (name === "onboarding_list_applications") return ok({ pending: 0, items: [] });
      if (name === "onboarding_prepare_admin_grant") {
        return ok({ status: args.p_email === "missing@example.com" ? "not_found" : "email_unverified" });
      }
      return ok(null);
    });

    render(<AdminApp />);
    fireEvent.click(await screen.findByRole("tab", { name: "Manage admins" }));
    const email = screen.getByLabelText("Verified account email");
    fireEvent.change(email, { target: { value: "missing@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Find account" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/must register at \/teacher first/i);

    fireEvent.change(email, { target: { value: "unconfirmed@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Find account" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/email is not confirmed in Supabase Auth/i);
  });

  it("explains when the admin lookup RPC is unavailable in the Supabase API schema", async () => {
    rpc.mockImplementation((name) => {
      if (name === "onboarding_admin_gate") return ok("ready");
      if (name === "onboarding_list_applications") return ok({ pending: 0, items: [] });
      if (name === "onboarding_prepare_admin_grant") {
        return Promise.resolve({ data: null, error: Object.assign(new Error("function not found"), { code: "PGRST202" }) });
      }
      return ok(null);
    });

    render(<AdminApp />);
    fireEvent.click(await screen.findByRole("tab", { name: "Manage admins" }));
    fireEvent.change(screen.getByLabelText("Verified account email"), { target: { value: "aedgardominic@gmail.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Find account" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/lookup function is missing.*apply the latest/i);
  });

  it("does not request console data for a password-only session", async () => {
    rpc.mockImplementation((name) => ok(name === "onboarding_admin_gate" ? "mfa" : null));
    render(<AdminApp />);
    expect(await screen.findByRole("heading", { name: "Verify your authenticator" })).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Set up authenticator" })).toBeTruthy();
    expect(rpc.mock.calls.map(([name]) => name)).toEqual(["onboarding_admin_gate"]);
  });

  it("asks for a fresh sign-in when the current session predates an admin grant", async () => {
    rpc.mockImplementation((name) => ok(name === "onboarding_admin_gate" ? "reauthenticate" : null));
    render(<AdminApp />);
    expect(await screen.findByRole("heading", { name: "Sign in again" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(auth.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(rpc.mock.calls.map(([name]) => name)).toEqual(["onboarding_admin_gate"]);
  });

  it("returns an application with a changed verified address and clears data on access loss", async () => {
    let gate = "ready";
    let status = "pending";
    rpc.mockImplementation((name, args) => {
      if (name === "onboarding_admin_gate") return ok(gate);
      if (name === "onboarding_list_applications") return ok({ pending: 1, items: [row] });
      if (name === "onboarding_application_detail") return ok({ ...row, status, email_changed: true, history: [] });
      if (name === "onboarding_decide_application" && args.p_action === "return") {
        status = "returned";
        return ok({ changed: true, status });
      }
      return ok(null);
    });
    render(<AdminApp />);
    fireEvent.click(await screen.findByRole("button", { name: "Jane Applicant" }));
    expect(await screen.findByText(/no longer matches/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Approve application" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Return for edits" }));
    expect(await screen.findByText("Returned for edits")).toBeTruthy();
    gate = "denied";
    await act(async () => window.dispatchEvent(new Event("focus")));
    expect(await screen.findByText("Admin access required")).toBeTruthy();
    expect(screen.queryByText("Jane Applicant")).toBeNull();
  });

  it("confirms suspension of an instructor who owns sections", async () => {
    let suspended = false;
    rpc.mockImplementation((name) => {
      if (name === "onboarding_admin_gate") return ok("ready");
      if (name === "onboarding_list_applications") return ok({ pending: 0, items: [] });
      if (name === "onboarding_list_instructors") return ok({ items: [{ ...row, sections: 2, suspended, privileged: false }] });
      if (name === "onboarding_instructor_access") {
        suspended = true;
        return ok({ changed: true });
      }
      return ok(null);
    });
    render(<><AdminApp /><Dialogs /></>);
    fireEvent.click(await screen.findByRole("tab", { name: "Instructor directory" }));
    fireEvent.click(await screen.findByRole("button", { name: "Suspend access" }));
    expect(screen.getByText(/owns 2 sections/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Internal reason"), { target: { value: "Coverage confirmed" } });
    fireEvent.click(screen.getByRole("button", { name: "Review suspend action" }));
    expect(await screen.findByRole("alertdialog")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Suspend", exact: true }));
    expect(await screen.findByRole("button", { name: "Restore access" })).toBeTruthy();
  });
});

describe("applicant workflow", () => {
  it("shows the verified email read-only and submits the applicant’s fields", async () => {
    rpc.mockImplementation((name) => ok(name === "onboarding_application_status"
      ? { ...pending, status: null, revision: null } : pending));
    render(<InstructorApplication onRefresh={vi.fn()} />);
    const email = await screen.findByLabelText("Verified email");
    expect(email.readOnly).toBe(true);
    expect(email.value).toBe("teacher@example.com");
    fireEvent.change(screen.getByLabelText("Full name"), { target: { value: "Jane Applicant" } });
    fireEvent.change(screen.getByLabelText("Department or unit"), { target: { value: "Computing" } });
    fireEvent.click(screen.getByRole("button", { name: "Submit application" }));
    await screen.findByRole("heading", { name: "Pending review" });
    expect(rpc).toHaveBeenCalledWith("onboarding_submit_application", { p_name: "Jane Applicant", p_unit: "Computing", p_revision: null });
  });

  it("offers support and sign-out after a suspension refresh", async () => {
    let value = pending;
    rpc.mockImplementation(() => ok(value));
    const onRefresh = vi.fn();
    render(<InstructorApplication onRefresh={onRefresh} />);
    await screen.findByRole("heading", { name: "Pending review" });
    value = { ...pending, access: "suspended" };
    fireEvent.click(screen.getByRole("button", { name: "Refresh status" }));
    await waitFor(() => expect(screen.getByRole("heading", { name: "Access suspended" })).toBeTruthy());
    expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy();
    expect(onRefresh).toHaveBeenCalled();
  });
});
