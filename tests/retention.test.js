import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { LEGACY_TERM } from "../src/lib/terms.js";

/* Automatic deletion, one year after the semester. It cannot be undone, so what it must NOT delete is tested as carefully as what it must. */
const ME = "11111111-1111-1111-1111-111111111111", OTHER = "22222222-2222-2222-2222-222222222222", NOBODY = "33333333-3333-3333-3333-333333333333";
const SCHEMA = fs.readFileSync(new URL("../supabase/schema.sql", import.meta.url), "utf8");
const PART = SCHEMA.slice(SCHEMA.indexOf("-- BEGIN RETENTION"), SCHEMA.indexOf("-- END RETENTION"));
let pg;
const as = async (role, uid) => {
  await pg.exec("reset role");
  await pg.query("select set_config('request.jwt.claim.sub', $1, false)", [uid || ""]);
  if (role) await pg.exec("set role " + role);
};
const one = async (sql, args) => Object.values((await pg.query(sql, args)).rows[0])[0];
const ids = async (sql) => (await pg.query(sql)).rows.map((r) => Object.values(r)[0]);
const purge = async () => { await as(); return one("select public.delete_expired_sections()"); };

/* the semester that ended about `years` ago, whatever today is */
const endedYearsAgo = (years) => { const y = new Date().getFullYear() - years; return y - 1 + "-" + y + " 1st Semester"; };   // ends January 31 of year y
const OLD = endedYearsAgo(3), RECENT = endedYearsAgo(0), FUTURE = endedYearsAgo(-1);

const addSection = async (id, term, owner = ME, age = "200 days") => {
  await pg.query("insert into public.sections (id, name, term, owner, updated) values ($1, upper($1), $2, $3, now() - $4::interval)", [id, term, owner, age]);
};
const enroll = async (no, sec, age = "200 days") => {
  await pg.query("insert into public.students (student_no, name, email) values ($1, $1, $1 || '@x.co') on conflict do nothing", [no]);
  await pg.query("insert into public.enrollments (login_id, student_no, sec, pin, key, scores, updated) values ($1, $2, $3, 'PIN', $4, '{\"a\": 1}', now() - $5::interval)", [no + "@" + sec, no, sec, "key-" + no + "-" + sec, age]);
};

beforeEach(async () => {
  pg = new PGlite();
  await pg.exec(`
    create role anon nologin; create role authenticated nologin;
    create schema auth; create table auth.users (id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema public, auth to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant execute on functions to public;
    insert into auth.users values ('${ME}', 'me@x.co'), ('${OTHER}', 'other@x.co'), ('${NOBODY}', 'no@x.co');`);
  await pg.exec(SCHEMA);
  await pg.exec(`insert into public.admins (user_id) values ('${ME}'), ('${OTHER}')`);
});

describe("when a semester ends", () => {
  it("reads the end from the name, and only from names it knows", async () => {
    const end = async (t) => one("select public.semester_end($1)::text", [t]);
    expect(await end("2026-2027 1st Semester")).toBe("2027-01-31");
    expect(await end("2026-2027 2nd Semester")).toBe("2027-07-31");
    expect(await end("2026-2027 Summer")).toBe("2027-08-31");
    expect(await end("")).toBe(await end(LEGACY_TERM));
    for (const t of ["Test", "2026", "2026-2029 1st Semester", "2026-2027", "2026-2027 3rd Semester", "old 2020-2021 1st Semester"]) expect(await end(t)).toBeNull();
  });
});

describe("the nightly deletion", () => {
  it("deletes an old section with everything in it, and keeps the rest", async () => {
    await addSection("old", OLD); await addSection("new", RECENT); await addSection("next", FUTURE); await addSection("odd", "Special class");
    await enroll("GONE", "old"); await enroll("STAYS", "old"); await enroll("STAYS", "new"); await enroll("ODD", "odd");
    await pg.exec(`
      insert into public.quizzes (id, sec, title) values ('qo', 'old', 'Q'), ('qn', 'new', 'Q');
      insert into public.quiz_attempts (quiz_id, key) values ('qo', 'key-GONE-old'), ('qn', 'key-STAYS-new');
      insert into public.quiz_drafts (quiz_id, key, answers, rev) values ('qo', 'key-GONE-old', '{}', 1);
      insert into public.student_photos (student_no, photo) values ('GONE', 'data:image/webp;base64,AAAA'), ('STAYS', 'data:image/webp;base64,AAAA');`);
    expect(await purge()).toBe(1);
    expect(await ids("select id from public.sections order by 1")).toEqual(["new", "next", "odd"]);
    expect(await ids("select student_no from public.students order by 1")).toEqual(["ODD", "STAYS"]);
    expect(await ids("select key from public.enrollments order by 1")).toEqual(["key-ODD-odd", "key-STAYS-new"]);
    expect(await ids("select id from public.quizzes")).toEqual(["qn"]);
    expect(await ids("select quiz_id from public.quiz_attempts")).toEqual(["qn"]);
    expect(await ids("select quiz_id from public.quiz_drafts")).toEqual([]);
    expect(await ids("select student_no from public.student_photos")).toEqual(["STAYS"]);
    const log = (await pg.query("select section, term, students from public.retention_log")).rows;
    expect(log).toEqual([{ section: "OLD", term: OLD, students: 2 }]);
    expect(await purge()).toBe(0);
  });
  it("happens on the day, not a day earlier", async () => {
    await addSection("s", OLD);
    await pg.exec("update public.sections set keep_until = current_date + 1");
    expect(await purge()).toBe(0);
    await pg.exec("update public.sections set keep_until = current_date");
    expect(await purge()).toBe(1);
  });
  it("waits while a section is still being used: an import filed under a wrong, old semester is not lost that night", async () => {
    await addSection("just-imported", OLD, ME, "0 days");
    await addSection("scores-changed", OLD); await enroll("S", "scores-changed", "5 days");
    expect(await purge()).toBe(0);
    await pg.exec("update public.enrollments set updated = now() - interval '31 days'");
    expect(await purge()).toBe(1);
    expect(await ids("select id from public.sections")).toEqual(["just-imported"]);
  });
  it("also clears the copies kept by the old migration", async () => {
    await addSection("old", OLD); await addSection("new", RECENT);
    await pg.exec(`create table public.roster_old (student_id text, sec text, key text, pin text); create table public.records_old (key text, s jsonb);
      insert into public.roster_old values ('A', 'old', 'k1', 'P'), ('B', 'new', 'k2', 'P'); insert into public.records_old values ('k1', '{}'), ('k2', '{}');`);
    expect(await purge()).toBe(1);
    expect(await ids("select key from public.roster_old")).toEqual(["k2"]);
    expect(await ids("select key from public.records_old")).toEqual(["k2"]);
  });
});

describe("instructors", () => {
  it("see the dates of their own sections, and can keep only those 90 days longer", async () => {
    await addSection("mine", OLD); await addSection("theirs", OLD, OTHER); await addSection("odd", "Special class");
    await as("authenticated", ME);
    const st = await one("select public.retention_status()");
    expect(Object.keys(st.sections).sort()).toEqual(["mine", "odd"]);
    expect(st.sections.odd).toBeNull();
    expect(st.on).toBe(false);   // no pg_cron in this test database: it must say so
    expect(await one("select public.keep_section_longer('mine') = current_date + 90")).toBe(true);
    await expect(pg.query("select public.keep_section_longer('theirs')")).rejects.toThrow(/not allowed/);
    expect(await purge()).toBe(1);
    expect(await ids("select id from public.sections order by 1")).toEqual(["mine", "odd"]);
    await as("authenticated", ME);
    expect((await one("select public.retention_status()")).log).toEqual([]);   // another instructor's section is not listed
    await as("authenticated", OTHER);
    expect((await one("select public.retention_status()")).log).toMatchObject([{ section: "THEIRS", students: 0 }]);
  });
  it("cannot start the deletion, and nobody else can use any of it", async () => {
    await as("authenticated", ME);
    await expect(pg.query("select public.delete_expired_sections()")).rejects.toThrow(/permission denied/);
    await expect(pg.query("select * from public.retention_log")).rejects.toThrow(/permission denied/);
    await as("authenticated", NOBODY);
    await expect(pg.query("select public.retention_status()")).rejects.toThrow(/not allowed/);
    await as("anon");
    for (const f of ["delete_expired_sections()", "retention_status()", "keep_section_longer('x')"]) await expect(pg.query("select public." + f)).rejects.toThrow(/permission denied/);
  });
});

describe("setting it up", () => {
  it("runs on its own, again and again, and turns the nightly job on where pg_cron exists", async () => {
    await as();
    await pg.exec(PART);
    await pg.exec(`create schema cron; create table cron.job (jobname text unique, schedule text, command text, active boolean default true);
      create function cron.schedule(a text, b text, c text) returns int language sql as $$ insert into cron.job values (a, b, c) on conflict (jobname) do update set schedule = b, command = c; select 1 $$;`);
    const withCron = PART.replace("create extension if not exists pg_cron;", "");
    await pg.exec(withCron); await pg.exec(withCron);
    expect((await pg.query("select jobname, command from cron.job")).rows).toEqual([{ jobname: "delete-expired-sections", command: "select public.delete_expired_sections()" }]);
    await as("authenticated", ME);
    expect((await one("select public.retention_status()")).on).toBe(true);
  });
});
