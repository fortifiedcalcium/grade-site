import { describe, it, expect, beforeAll } from "vitest";
import fs from "node:fs";
import { PGlite } from "@electric-sql/pglite";

/* The LIVE STATUS part of supabase/schema.sql, run the way an existing database gets it: on its own, after everything else. */
const ADMIN = "11111111-1111-1111-1111-111111111111", OTHER = "33333333-3333-3333-3333-333333333333";
const sql = fs.readFileSync(new URL("../supabase/schema.sql", import.meta.url), "utf8");
const [before, rest] = sql.split("-- BEGIN LIVE STATUS");
const [part, after] = rest.split("-- END LIVE STATUS");
let pg;
const as = async (role, uid) => { await pg.exec("reset role"); await pg.query("select set_config('request.jwt.claim.sub', $1, false)", [uid || ""]); if (role) await pg.exec("set role " + role); };
const status = async (key, answered, away) => { await as("anon"); return (await pg.query("select public.quiz_status($1, 'q', $2, $3) as r", [key, answered, away])).rows[0].r; };
const rows = async (uid = ADMIN) => { await as("authenticated", uid); return (await pg.query("select key, answered, seen, away_since from public.quiz_presence order by key")).rows; };

beforeAll(async () => {
  pg = new PGlite();
  await pg.exec(`create role anon nologin; create role authenticated nologin; create schema auth;
    create table auth.users (id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema public, auth to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    create publication supabase_realtime;
    insert into auth.users values ('${ADMIN}', 'a@example.com'), ('${OTHER}', 'b@example.com');`);
  await pg.exec(before + after);
  await pg.exec("--" + part);
  await pg.exec("alter publication supabase_realtime add table public.quiz_presence");
  await pg.exec("--" + part);   // removes the old publication on upgrade
  await pg.exec(`insert into public.admins (user_id) values ('${ADMIN}'), ('${OTHER}');
    insert into public.sections (id, name, owner) values ('s', 'S', '${ADMIN}');
    insert into public.students (student_no, name) values ('1', 'Ana'), ('2', 'Ben');
    insert into public.enrollments (login_id, student_no, sec, pin, key) values ('1', '1', 's', 'p', 'k1'), ('2', '2', 's', 'p', 'k2');
    insert into public.quizzes (id, sec, title, questions, published) values ('q', 's', 'Quiz', '[{"id":"a","type":"tf","text":"?","answer":true,"points":1}]', true);`);
  await as("anon");
  await pg.query("select public.start_quiz('k1', 'q')");
});

describe("live quiz status in the database", () => {
  it("keeps the check-ins of an open attempt only, and changes nothing else about it", async () => {
    expect(await status("k1", 1, false)).toBe(true);
    expect(await status("k2", 1, false)).toBe(false);      // never started
    expect(await status("wrong", 1, false)).toBe(false);
    expect(await rows()).toMatchObject([{ key: "k1", answered: 1, away_since: null }]);
    expect((await pg.query("select violations, submitted, answers from public.quiz_attempts")).rows).toEqual([{ violations: 0, submitted: null, answers: null }]);
  });
  it("remembers when the student left until they are back", async () => {
    await status("k1", 1, true);
    const left = (await rows())[0].away_since;
    expect(left).toBeTruthy();
    await status("k1", 1, true);
    expect((await rows())[0].away_since).toEqual(left);
    await status("k1", 1, false);
    await pg.exec("reset role"); await pg.query("select pg_sleep(0.05)");
    await status("k1", 1, true);
    expect((await rows())[0].away_since.getTime()).toBeGreaterThan(left.getTime());   // leaving again counts from the second time
    await status("k1", 999999, false);
    expect((await rows())[0]).toMatchObject({ away_since: null, answered: 1000 });
  });
  it("is seen only by the instructor of the section, and written by nobody directly", async () => {
    expect(await rows(OTHER)).toEqual([]);
    await expect(pg.query("update public.quiz_presence set answered = 0")).rejects.toThrow(/permission denied/);
    await as("anon");
    await expect(pg.query("select * from public.quiz_presence")).rejects.toThrow(/permission denied/);
    await expect(pg.query("select public.server_time()")).rejects.toThrow(/permission denied/);
    await as("authenticated", ADMIN);
    expect(Math.abs(Number((await pg.query("select public.server_time() as t")).rows[0].t) - Date.now())).toBeLessThan(60000);
  });
  it("stays out of the live updates: a deleted row would send the student's secret key to every listener", async () => {
    await as(null);
    await pg.exec("alter publication supabase_realtime set table public.quiz_presence, public.quiz_attempts, public.students, public.enrollments, public.quizzes");   // as an older database has it
    const live = sql.split("-- BEGIN LIVE UPDATES")[1].split("-- END LIVE UPDATES")[0];
    await pg.exec("--" + live);
    await pg.exec("--" + live);
    const tables = (await pg.query("select tablename as t from pg_publication_tables where pubname = 'supabase_realtime' order by 1")).rows.map((r) => r.t);
    expect(tables).toEqual(["meta", "sections", "subjects"]);
    const keys = (await pg.query(`select a.attname as c from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey)
      where i.indisprimary and i.indrelid in (select (schemaname || '.' || tablename)::regclass from pg_publication_tables where pubname = 'supabase_realtime')`)).rows.map((r) => r.c);
    expect(keys).not.toContain("key");   // nor may any other table that is live have the key in its primary key
  });
  it("is gone once the quiz is submitted, and a late check-in does not bring it back", async () => {
    await as("anon");
    expect((await pg.query(`select public.submit_quiz('k1', 'q', '{"a":true}'::jsonb) as r`)).rows[0].r).toMatchObject({ points: 1, total: 1 });
    expect(await rows()).toEqual([]);
    expect(await status("k1", 1, false)).toBe(false);
    expect(await rows()).toEqual([]);
  });
});
