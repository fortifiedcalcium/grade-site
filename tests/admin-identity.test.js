import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const admin = "11111111-1111-1111-1111-111111111111";
const other = "22222222-2222-2222-2222-222222222222";
const secondApplicant = "44444444-4444-4444-4444-444444444444";
const session = "33333333-3333-3333-3333-333333333333";
const otherSession = "55555555-5555-5555-5555-555555555555";
const freshSession = "66666666-6666-6666-6666-666666666666";
const factor = "77777777-7777-7777-7777-777777777777";
const challenge = "88888888-8888-8888-8888-888888888888";
const otherFactor = "99999999-9999-9999-9999-999999999999";
const otherChallenge = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const schema = readFileSync(new URL("../supabase/schema.sql", import.meta.url), "utf8");
let pg;

async function as(role, id = null, claims = {}) {
  await pg.exec("reset role");
  await pg.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: id, ...claims })]);
  await pg.exec("set role " + role);
}

async function rpc(sql, params = []) {
  return (await pg.query("select " + sql + " as result", params)).rows[0].result;
}

beforeEach(async () => {
  pg = new PGlite();
  await pg.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz);
    create table auth.sessions (id uuid primary key, user_id uuid references auth.users, aal text default 'aal2', not_after timestamptz,
      created_at timestamptz not null default clock_timestamp(), factor_id uuid);
    create table auth.mfa_factors (id uuid primary key, user_id uuid references auth.users, factor_type text, status text);
    create table auth.mfa_challenges (id uuid primary key, factor_id uuid references auth.mfa_factors(id),
      created_at timestamptz not null default clock_timestamp(), verified_at timestamptz);
    create function auth.jwt() returns jsonb language sql stable
      as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
    create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
    grant usage on schema auth to anon, authenticated;
    insert into auth.users values ('${admin}', 'admin@example.com', now()), ('${other}', 'other@example.com', now()), ('${secondApplicant}', 'second@example.com', null);
  `);
  await pg.exec(schema);
});

async function linkAdmin() {
  await as("service_role");
  await rpc("public.onboarding_seed_link($1, $2)", ["admin@example.com", admin]);
  await startSession(admin, session);
  await as("service_role");
}

async function startSession(user, id) {
  await pg.exec("reset role");
  await pg.query("select pg_sleep(0.002)");
  await pg.query("insert into auth.sessions (id, user_id) values ($1, $2)", [id, user]);
}

afterEach(() => pg.close());

const high = { aal: "aal2", session_id: session, amr: [{ method: "password" }, { method: "totp" }] };

const grantReason = "Add a reviewer for incoming applications";
const prepareGrant = (email) => rpc("public.onboarding_prepare_admin_grant($1)", [email]);
const bindGrant = (requestId, proof = challenge) => rpc("public.onboarding_bind_admin_grant($1, $2, $3)", [requestId, proof, grantReason]);
const completeGrant = (requestId, reason = grantReason) => rpc("public.onboarding_complete_admin_grant($1, $2)", [requestId, reason]);

async function createGrantChallenge(actor = admin, factorId = factor, challengeId = challenge, claims = high) {
  await pg.exec("reset role");
  await pg.query("insert into auth.mfa_factors values ($1, $2, 'totp', 'verified') on conflict do nothing", [factorId, actor]);
  await pg.query("insert into auth.mfa_challenges (id, factor_id) values ($1, $2)", [challengeId, factorId]);
  await as("authenticated", actor, claims);
}

async function verifyGrantChallenge(actor = admin, factorId = factor, challengeId = challenge, startingClaims = high) {
  await pg.exec("reset role");
  const { rows: [{ timestamp }] } = await pg.query(`update auth.mfa_challenges set verified_at = clock_timestamp()
    where id = $1 returning floor(extract(epoch from verified_at))::int as timestamp`, [challengeId]);
  await pg.query("update auth.sessions set factor_id = $1 where id = $2", [factorId, startingClaims.session_id]);
  const claims = { ...startingClaims, amr: [{ method: "totp", timestamp }, { method: "password" }] };
  await as("authenticated", actor, claims);
  return claims;
}

describe("admin grants from the console", () => {
  it("restricts exact email lookup and limits failed attempts across an admin's sessions", async () => {
    await linkAdmin();
    await as("anon");
    await expect(prepareGrant("other@example.com")).rejects.toThrow(/permission denied/);
    await startSession(other, otherSession);
    await as("authenticated", other, { ...high, session_id: otherSession });
    await expect(prepareGrant("other@example.com")).rejects.toThrow(/Admin access required/);
    await as("authenticated", admin, { ...high, aal: "aal1" });
    await expect(prepareGrant("other@example.com")).rejects.toThrow(/Admin access required/);
    await as("authenticated", admin, high);
    expect(await prepareGrant("admin@example.com")).toEqual({ status: "ineligible" });
    expect(await prepareGrant("second@example.com")).toEqual({ status: "email_unverified" });
    expect(await prepareGrant("other@")).toEqual({ status: "ineligible" });
    expect(await prepareGrant("missing@example.com")).toEqual({ status: "not_found" });
    const eligible = await prepareGrant(" OTHER@example.com ");
    expect(eligible).toEqual({ status: "ready", email: "other@example.com", request_id: expect.any(String) });
    await expect(pg.query("select * from onboarding.admin_grant_requests")).rejects.toThrow(/permission denied/);
    for (let i = 0; i < 5; i++) expect(await prepareGrant("missing@example.com")).toEqual({ status: "not_found" });
    await startSession(admin, freshSession);
    await as("authenticated", admin, { ...high, session_id: freshSession });
    expect(await prepareGrant("other@example.com")).toEqual({ status: "rate_limited" });
  });

  it("binds a fresh challenge to one grant and records the authenticated admin once", async () => {
    await linkAdmin();
    await as("authenticated", admin, high);
    const { request_id: request } = await prepareGrant("other@example.com");
    await createGrantChallenge();
    expect(await bindGrant(request, freshSession)).toEqual({ status: "challenge_invalid" });
    expect(await bindGrant(request)).toEqual({ status: "bound" });
    expect(await completeGrant(request)).toEqual({ status: "mfa_required" });
    const claims = await verifyGrantChallenge();
    await startSession(admin, freshSession);
    await as("authenticated", admin, { ...claims, session_id: freshSession });
    expect(await completeGrant(request)).toEqual({ status: "request_expired" });
    await as("authenticated", admin, high);
    expect(await completeGrant(request)).toEqual({ status: "mfa_required" });
    await as("authenticated", admin, claims);
    expect(await completeGrant(request, "Changed reason")).toEqual({ status: "request_expired" });
    expect(await completeGrant(request)).toEqual({ status: "granted" });
    expect(await completeGrant(request)).toEqual({ status: "already_admin" });
    const activity = await rpc("public.onboarding_list_activity(0)");
    expect(activity.items).toHaveLength(2);
    expect(activity.items[0]).toMatchObject({ action: "admin_granted", actor: "admin@example.com", target: "other@example.com", reason: grantReason });
    await startSession(other, otherSession);
    await as("authenticated", other, { ...high, session_id: otherSession });
    expect(await rpc("public.onboarding_admin_gate()")).toBe("ready");
    expect(await rpc("public.is_admin()")).toBe(false);
    expect(await rpc("public.is_manager()")).toBe(false);
  });

  it("rejects a changed recipient and an actor whose access was revoked while the request was open", async () => {
    await linkAdmin();
    await as("authenticated", admin, high);
    const { request_id: request } = await prepareGrant("other@example.com");
    await createGrantChallenge();
    await bindGrant(request);
    const claims = await verifyGrantChallenge();
    await pg.exec("reset role");
    await pg.query("update auth.users set email = 'new@example.com' where id = $1", [other]);
    await as("authenticated", admin, claims);
    expect(await completeGrant(request)).toEqual({ status: "ineligible" });
    expect(await completeGrant(request)).toEqual({ status: "request_expired" });
    const second = await prepareGrant("new@example.com");
    expect(await bindGrant(second.request_id)).toEqual({ status: "challenge_invalid" });
    await as("service_role");
    await rpc("public.onboarding_update_admin_membership($1, 'revoke', 1, 'Operator review')", [admin]);
    await as("authenticated", admin, claims);
    await expect(completeGrant(second.request_id)).rejects.toThrow(/Admin access required/);
    await as("service_role");
    expect(await rpc("public.onboarding_admin_membership_status($1)", [other])).toMatchObject({ status: "missing" });
  });

  it("rejects an expired grant even if Supabase recorded successful MFA", async () => {
    await linkAdmin();
    await as("authenticated", admin, high);
    const { request_id: request } = await prepareGrant("other@example.com");
    await createGrantChallenge();
    await bindGrant(request);
    const claims = await verifyGrantChallenge();
    await pg.exec("reset role");
    await pg.query("update onboarding.admin_grant_requests set requested_at = now() - interval '5 minutes' where request_id = $1", [request]);
    await as("authenticated", admin, claims);
    expect(await completeGrant(request)).toEqual({ status: "request_expired" });
    await as("service_role");
    expect(await rpc("public.onboarding_admin_membership_status($1)", [other])).toMatchObject({ status: "missing" });
  });

  it("records only one grant when two admins prepare access for the same account", async () => {
    await linkAdmin();
    await rpc("public.onboarding_seed_link($1, $2)", ["other@example.com", other]);
    await startSession(other, otherSession);
    await pg.query("update auth.users set email_confirmed_at = now() where id = $1", [secondApplicant]);

    await as("authenticated", admin, high);
    const first = await prepareGrant("second@example.com");
    await createGrantChallenge();
    await bindGrant(first.request_id);
    const firstClaims = await verifyGrantChallenge();

    const otherClaims = { ...high, session_id: otherSession };
    await as("authenticated", other, otherClaims);
    const second = await prepareGrant("second@example.com");
    await createGrantChallenge(other, otherFactor, otherChallenge, otherClaims);
    await bindGrant(second.request_id, otherChallenge);
    expect(await prepareGrant("second@example.com")).toMatchObject({ status: "ready" });
    expect(await completeGrant(second.request_id)).toEqual({ status: "request_expired" });
    const third = await prepareGrant("second@example.com");
    // A challenge created for the previous request cannot be attached to the replacement.
    await pg.exec("reset role");
    await pg.query("update auth.mfa_challenges set created_at = now() - interval '1 minute' where id = $1", [otherChallenge]);
    await as("authenticated", other, otherClaims);
    expect(await bindGrant(third.request_id, otherChallenge)).toEqual({ status: "challenge_invalid" });
    const replacementChallenge = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
    await createGrantChallenge(other, otherFactor, replacementChallenge, otherClaims);
    await bindGrant(third.request_id, replacementChallenge);
    const secondClaims = await verifyGrantChallenge(other, otherFactor, replacementChallenge, otherClaims);

    await as("authenticated", admin, firstClaims);
    expect(await completeGrant(first.request_id)).toEqual({ status: "granted" });
    await as("authenticated", other, secondClaims);
    expect(await completeGrant(third.request_id)).toEqual({ status: "already_admin" });
    const { items } = await rpc("public.onboarding_list_activity(0)");
    expect(items.filter((item) => item.target === "second@example.com")).toMatchObject([
      { action: "admin_granted", actor: "admin@example.com" },
    ]);
  });
});

describe("admin portal identity", () => {
  it("migrates the existing admin and activity without losing an eligible session or duplicating records", async () => {
    await pg.exec(`
      drop table onboarding.admin_identity;
      create table onboarding.admin_identity (singleton boolean primary key default true check (singleton),
        user_id uuid not null references auth.users(id));
      create function public.onboarding_replace_admin(uuid, uuid, text) returns uuid language sql as $$ select $2 $$;
      insert into onboarding.admin_identity (user_id) values ('${admin}');
      insert into onboarding.activity (target_id, action) values ('${admin}', 'admin_replaced');
    `);
    await startSession(admin, session);
    await pg.exec(schema);
    await pg.exec(schema);
    expect(await rpc("to_regprocedure('public.onboarding_replace_admin(uuid,uuid,text)')")).toBeNull();
    await as("authenticated", admin, high);
    expect(await rpc("public.onboarding_admin_gate()")).toBe("ready");
    expect((await rpc("public.onboarding_list_activity(0)")).items.map(({ action }) => action)).toEqual(["admin_replaced"]);
    await as("service_role");
    expect(await rpc("public.onboarding_seed_link($1, $2)", ["other@example.com", other])).toBe(other);
  });

  it("links independent accounts once, verifies their addresses, and protects the mapping", async () => {
    await as("service_role");
    expect(await rpc("public.onboarding_seed_link($1, $2)", ["admin@example.com", admin])).toBe(admin);
    expect(await rpc("public.onboarding_seed_link($1, $2)", ["ADMIN@example.com", admin])).toBe(admin);
    await expect(rpc("public.onboarding_seed_link($1, $2)", ["admin@example.com", other])).rejects.toThrow(/does not match/);
    expect(await rpc("public.onboarding_seed_link($1, $2)", ["other@example.com", other])).toBe(other);
    expect(await rpc("public.onboarding_seed_status($1)", ["other@example.com"])).toMatchObject({ linked: other, candidate: other });
    await startSession(other, otherSession);
    await as("authenticated", other, { ...high, session_id: otherSession });
    expect(await rpc("public.onboarding_admin_gate()")).toBe("ready");
    const history = await rpc("public.onboarding_list_activity(0)");
    expect(history.items.map(({ action, target }) => [action, target])).toEqual([
      ["admin_granted", "other@example.com"], ["admin_granted", "admin@example.com"],
    ]);
    await expect(rpc("public.onboarding_seed_status('admin@example.com')")).rejects.toThrow(/permission denied/);
    await as("authenticated", other);
    await expect(pg.query("select * from onboarding.admin_identity")).rejects.toThrow(/permission denied/);
    expect(await rpc("public.onboarding_admin_gate()")).toBe("denied");
  });

  it("requires the current admin, live session, password and second factor for data access", async () => {
    await linkAdmin();
    await as("authenticated", admin, { ...high, aal: "aal1" });
    expect(await rpc("public.onboarding_admin_gate()")).toBe("mfa");
    await as("authenticated", admin, { ...high, amr: [{ method: "otp" }] });
    expect(await rpc("public.onboarding_admin_gate()")).toBe("password");
    await as("authenticated", admin, high);
    expect(await rpc("public.onboarding_admin_gate()")).toBe("ready");
    expect(await rpc("public.is_admin()")).toBe(false);
    await pg.exec("reset role");
    await pg.exec("update auth.sessions set aal = 'aal1'");
    await as("authenticated", admin, high);
    expect(await rpc("public.onboarding_admin_gate()")).toBe("mfa");
    await pg.exec("reset role");
    await pg.exec("update auth.sessions set not_after = now() - interval '1 minute'");
    await as("authenticated", admin, high);
    expect(await rpc("public.onboarding_admin_gate()")).toBe("denied");
    await as("service_role");
    expect(await rpc("public.onboarding_replace_admin($1, $2, 1, 0, $3)", [admin, other, "Verified operator handoff"])).toBe(other);
    await as("authenticated", admin, high);
    expect(await rpc("public.onboarding_admin_gate()")).toBe("denied");
    await pg.exec("reset role");
    expect((await pg.query("select * from auth.sessions where user_id = $1", [admin])).rows).toHaveLength(0);
  });

  it("revokes only the targeted admin and rejects old sessions after explicit regrant", async () => {
    await linkAdmin();
    await rpc("public.onboarding_seed_link($1, $2)", ["other@example.com", other]);
    await startSession(other, otherSession);
    await pg.query("insert into public.admins (user_id, manager) values ($1, true)", [admin]);
    await as("service_role");
    const update = (action, revision, email = null) => rpc("public.onboarding_update_admin_membership($1, $2, $3, $4, $5)", [admin, action, revision, "Operator review", email]);
    expect(await update("revoke", 1)).toMatchObject({ changed: true, status: "revoked", revision: 2 });
    expect(await update("revoke", 1)).toMatchObject({ changed: false, status: "revoked", revision: 2 });
    await expect(rpc("public.onboarding_seed_link($1, $2)", ["admin@example.com", admin])).rejects.toThrow(/revoked/);
    await pg.exec("reset role");
    await pg.exec(schema);
    expect((await pg.query("select id from auth.sessions where user_id = $1", [admin])).rows).toEqual([{ id: session }]);
    await as("authenticated", admin, high);
    expect(await rpc("public.onboarding_admin_gate()")).toBe("denied");
    expect(await rpc("public.is_manager()")).toBe(true);
    await expect(rpc("public.onboarding_list_activity(0)")).rejects.toThrow(/Admin access required/);
    await expect(rpc("public.onboarding_decide_application($1, 'approve', 1)", [secondApplicant])).rejects.toThrow(/Admin access required/);
    await as("authenticated", other, { ...high, session_id: otherSession });
    expect(await rpc("public.onboarding_admin_gate()")).toBe("ready");
    await expect(update("regrant", 2, "admin@example.com")).rejects.toThrow(/permission denied/);
    await as("service_role");
    await expect(update("regrant", 2, "other@example.com")).rejects.toThrow(/does not match/);
    expect(await update("regrant", 2, "admin@example.com")).toMatchObject({ changed: true, status: "active", revision: 3 });
    expect(await update("revoke", 1)).toMatchObject({ changed: false, status: "active", revision: 3 });
    await as("authenticated", admin, high);
    expect(await rpc("public.onboarding_admin_gate()")).toBe("reauthenticate");
    await startSession(admin, freshSession);
    await as("authenticated", admin, { ...high, session_id: freshSession, aal: "aal1" });
    expect(await rpc("public.onboarding_admin_gate()")).toBe("mfa");
    await as("authenticated", admin, { ...high, session_id: freshSession });
    expect(await rpc("public.onboarding_admin_gate()")).toBe("ready");
    expect((await rpc("public.onboarding_list_activity(0)")).items.map(({ action }) => action)).toEqual([
      "admin_regranted", "admin_revoked", "admin_granted", "admin_granted",
    ]);
  });
});

describe("applications and access management", () => {
  it("attributes review decisions to the right admin when both review the same application", async () => {
    await linkAdmin();
    await rpc("public.onboarding_seed_link($1, $2)", ["other@example.com", other]);
    await startSession(other, otherSession);
    await pg.query("update auth.users set email_confirmed_at = now() where id = $1", [secondApplicant]);
    await as("authenticated", secondApplicant);
    await rpc("public.onboarding_submit_application('Instructor Two', 'Computing')");
    await as("authenticated", admin, high);
    expect(await rpc("public.onboarding_application_detail($1)", [secondApplicant])).toMatchObject({ revision: 1 });
    await as("authenticated", other, { ...high, session_id: otherSession });
    expect(await rpc("public.onboarding_decide_application($1, 'decline', 1, 'Verify appointment')", [secondApplicant])).toMatchObject({ changed: true });
    await as("authenticated", admin, high);
    expect(await rpc("public.onboarding_decide_application($1, 'approve', 1)", [secondApplicant])).toMatchObject({ changed: false, status: "declined" });
    expect(await rpc("public.onboarding_decide_application($1, 'reopen', 2)", [secondApplicant])).toMatchObject({ changed: true });
    expect((await rpc("public.onboarding_application_detail($1)", [secondApplicant])).history).toMatchObject([
      { action: "reopened", actor: "admin@example.com" },
      { action: "declined", actor: "other@example.com" },
      { action: "submitted", actor: "second@example.com" },
    ]);
  });

  it("isolates applicant data, rejects stale email, and approves one ordinary membership", async () => {
    await linkAdmin();
    await as("authenticated", secondApplicant);
    await expect(rpc("public.onboarding_submit_application('Name', 'Unit')")).rejects.toThrow(/unavailable/);
    await as("authenticated", other);
    expect(await rpc("public.onboarding_submit_application('Instructor One', 'Computing')")).toMatchObject({
      status: "pending", email: "other@example.com", revision: 1,
    });
    expect(await rpc("public.onboarding_submit_application('Retried', 'Unit')")).toMatchObject({ full_name: "Instructor One", revision: 1 });
    await expect(rpc("public.onboarding_list_applications('pending', '', 0)")).rejects.toThrow(/Admin access required/);
    await as("authenticated", secondApplicant);
    expect(await rpc("public.onboarding_application_status()")).toMatchObject({ status: null, full_name: null });

    await pg.exec("reset role");
    await pg.query("update auth.users set email = $1 where id = $2", ["verified-new@example.com", other]);
    await as("authenticated", admin, high);
    expect(await rpc("public.onboarding_list_applications('pending', 'Computing', 0)")).toEqual({ pending: 1, items: [] });
    expect(await rpc("public.onboarding_list_applications('pending', 'INSTRUCTOR ONE', 0)")).toMatchObject({
      pending: 1, items: [{ full_name: "Instructor One", email: "other@example.com" }],
    });
    expect(await rpc("public.onboarding_application_detail($1)", [other])).toMatchObject({ email_changed: true });
    expect(await rpc("public.onboarding_decide_application($1, 'approve', 1)", [other])).toMatchObject({ changed: false, email_changed: true });
    expect(await rpc("public.onboarding_decide_application($1, 'return', 1)", [other])).toMatchObject({ changed: true, status: "returned" });
    await as("authenticated", other);
    expect(await rpc("public.onboarding_submit_application('Instructor One', 'New unit', 2)")).toMatchObject({
      email: "verified-new@example.com", status: "pending", revision: 3,
    });
    await as("authenticated", admin, high);
    expect(await rpc("public.onboarding_decide_application($1, 'approve', 3)", [other])).toMatchObject({ changed: true });
    expect(await rpc("public.onboarding_decide_application($1, 'approve', 3)", [other])).toMatchObject({ changed: false });
    const history = await rpc("public.onboarding_list_activity(0)");
    expect(history.items.map((item) => item.action)).toEqual(["approved", "resubmitted", "returned", "submitted", "admin_granted"]);
    await pg.exec("reset role");
    expect((await pg.query("select user_id, manager, is_super from public.admins")).rows).toEqual([{ user_id: other, manager: false, is_super: false }]);
    await pg.exec(schema);
    expect((await pg.query("select manager, is_super from public.admins")).rows).toEqual([{ manager: false, is_super: false }]);
  });

  it("suspends ordinary access without removing student records and keeps internal reasons private", async () => {
    await linkAdmin();
    await pg.exec("reset role");
    await pg.query("insert into public.admins (user_id) values ($1)", [other]);
    await pg.query("insert into public.admins (user_id, manager) values ($1, true)", [secondApplicant]);
    await pg.query("insert into public.sections (id, name, owner) values ('test', 'Test', $1)", [other]);
    await pg.exec("insert into public.students (student_no, name) values ('S1', 'Student'); insert into public.enrollments (login_id, student_no, sec, pin, key) values ('S1','S1','test','012345','student-key')");
    await as("authenticated", admin, high);
    expect((await rpc("public.onboarding_list_instructors(0)")).items).toEqual(expect.arrayContaining([
      expect.objectContaining({ user_id: other, sections: 1, privileged: false }),
    ]));
    expect((await pg.query("select * from public.enrollments")).rows).toHaveLength(0);
    await expect(rpc("public.onboarding_instructor_access($1, 'suspend', 0, 'Internal')", [secondApplicant])).rejects.toThrow(/Privileged/);
    expect(await rpc("public.onboarding_instructor_access($1, 'suspend', 0, 'Internal')", [other])).toEqual({ changed: true });
    await pg.exec("reset role");
    await pg.exec(schema);
    await as("authenticated", other);
    expect(await rpc("public.is_admin()")).toBe(false);
    await expect(rpc("public.student_conflict('S1', 'student-key')")).rejects.toThrow(/permission denied/);
    await expect(rpc("public.set_score('student-key', 'q1', '5'::jsonb)")).rejects.toThrow(/not allowed/);
    expect((await pg.query("select * from public.enrollments")).rows).toHaveLength(0);
    expect(await rpc("public.onboarding_application_status()")).toMatchObject({ access: "suspended", reason: null });
    await expect(rpc("public.onboarding_submit_application('Name', 'Unit')")).rejects.toThrow(/unavailable/);
    await as("anon");
    expect(await rpc("public.get_record('student-key')")).toMatchObject({ sec: "test" });

    await as("authenticated", admin, high);
    expect(await rpc("public.onboarding_instructor_access($1, 'restore', 0, 'Stale')", [other])).toEqual({ changed: false });
    expect(await rpc("public.onboarding_instructor_access($1, 'restore', 1, 'Internal')", [other])).toEqual({ changed: true });
    await as("authenticated", other);
    expect(await rpc("public.is_admin()")).toBe(true);
    expect((await pg.query("select sec from public.enrollments")).rows).toEqual([{ sec: "test" }]);
  });

  it("requires a decline reason and lets a reopened applicant edit without gaining teaching access", async () => {
    await linkAdmin();
    await as("authenticated", other);
    await rpc("public.onboarding_submit_application('Instructor One', 'Computing')");
    await as("authenticated", admin, high);
    await expect(rpc("public.onboarding_decide_application($1, 'decline', 1, '  ')", [other])).rejects.toThrow(/Invalid decision/);
    expect(await rpc("public.onboarding_decide_application($1, 'decline', 1, 'Confirm your appointment')", [other])).toMatchObject({ status: "declined" });
    await as("authenticated", other);
    expect(await rpc("public.onboarding_application_status()")).toMatchObject({ status: "declined", reason: "Confirm your appointment" });
    expect(await rpc("public.is_admin()")).toBe(false);
    await as("authenticated", admin, high);
    expect(await rpc("public.onboarding_decide_application($1, 'reopen', 2)", [other])).toMatchObject({ status: "returned" });
    await as("authenticated", other);
    expect(await rpc("public.onboarding_submit_application('Instructor One', 'Engineering', 3)")).toMatchObject({
      status: "pending", revision: 4, unit: "Engineering", reason: null,
    });
    expect(await rpc("public.is_admin()")).toBe(false);
  });

  it("expires onboarding details and activity while preserving current access", async () => {
    await linkAdmin();
    await as("authenticated", other);
    await rpc("public.onboarding_submit_application('Expired applicant', 'Unit')");
    await as("authenticated", admin, high);
    await rpc("public.onboarding_decide_application($1, 'approve', 1)", [other]);
    await rpc("public.onboarding_instructor_access($1, 'suspend', 0, 'Private reason')", [other]);
    await expect(rpc("public.onboarding_expire()")).rejects.toThrow(/permission denied/);
    await pg.exec("reset role");
    await pg.exec("update onboarding.applications set updated_at = now() - interval '31 days'; update onboarding.activity set occurred_at = now() - interval '61 days'");
    await rpc("public.onboarding_configure_retention(30, 60)");
    expect(await rpc("public.onboarding_expire()")).toMatchObject({ applications: 1, activity: 4 });
    await as("authenticated", other);
    expect(await rpc("public.onboarding_application_status()")).toMatchObject({ access: "suspended", status: "approved", full_name: null });
  });
});
