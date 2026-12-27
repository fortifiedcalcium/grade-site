import { describe, it, expect, beforeAll } from "vitest";
import fs from "node:fs";
import { PGlite } from "@electric-sql/pglite";

/* Runs supabase/schema.sql in an in-process Postgres with Supabase's roles and auth.uid() stubbed,
   then checks who can read and write what. */

const ADMIN = "11111111-1111-1111-1111-111111111111";
const OTHER = "22222222-2222-2222-2222-222222222222";
const TEACHER2 = "33333333-3333-3333-3333-333333333333";   // another instructor, owns section "c"
const SUPER = "44444444-4444-4444-4444-444444444444";      // sees everything
let pg;

const as = async (role, uid) => {
  await pg.exec("reset role");
  await pg.query("select set_config('request.jwt.claim.sub', $1, false)", [uid || ""]);
  if (role) await pg.exec("set role " + role);
};
const rejects = async (promise, re) => {
  let err;
  try { await promise; } catch (e) { err = e; }
  expect(err, "expected the statement to be rejected").toBeTruthy();
  if (re) expect(String(err.message)).toMatch(re);
};

beforeAll(async () => {
  pg = new PGlite();
  await pg.exec(`
    create role anon nologin; create role authenticated nologin;
    create schema auth;
    create table auth.users (id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable
      as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema public, auth to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant execute on functions to public;
    insert into auth.users values ('${ADMIN}', 'teacher@example.com'), ('${OTHER}', 'someone@example.com'),
      ('${TEACHER2}', 'teacher2@example.com'), ('${SUPER}', 'super@example.com');
  `);
  await pg.exec(fs.readFileSync(new URL("../supabase/schema.sql", import.meta.url), "utf8"));
  await pg.exec(`insert into public.admins (user_id) values ('${ADMIN}'), ('${TEACHER2}')`);
  await pg.exec(`insert into public.admins (user_id, is_super) values ('${SUPER}', true)`);
  await pg.exec(`
    insert into public.meta (id, title, salt) values (1, 'Grades', 'salt');
    insert into public.subjects values ('IT 101', 'Intro to IT');
    insert into public.sections (id, name, subject_code, owner) values ('a', 'A', 'IT 101', '${ADMIN}'), ('c', 'C', null, '${TEACHER2}');
    insert into public.students (student_no, name) values ('S1', 'Ana'), ('S2', 'Ben'), ('T1', 'Tess');
    insert into public.enrollments (login_id, student_no, sec, pin, key, scores) values
      ('S1', 'S1', 'a', '111111', 'key1', '{"q1": 9}'), ('S2', 'S2', 'a', '222222', 'key2', '{}'), ('T1', 'T1', 'c', '666666', 'keyt1', '{"q1": 4}');
  `);
});

describe("students (not signed in)", () => {
  it("can read the public tables", async () => {
    await as("anon");
    expect((await pg.query("select title from public.meta")).rows).toEqual([{ title: "Grades" }]);
    expect((await pg.query("select id from public.sections order by id")).rows).toEqual([{ id: "a" }, { id: "c" }]);   // sections stay public so students can see their grading scheme
  });
  it("cannot read or list students, enrollments or admins", async () => {
    await as("anon");
    await rejects(pg.query("select * from public.students"), /permission denied/);
    await rejects(pg.query("select * from public.enrollments"), /permission denied/);
    await rejects(pg.query("select * from public.admins"), /permission denied/);
  });
  it("get_record returns one record for the right key and nothing for a wrong one", async () => {
    await as("anon");
    const ok = (await pg.query("select public.get_record('key1') as r")).rows[0].r;
    expect(ok).toMatchObject({ id: "S1", name: "Ana", sec: "a", s: { q1: 9 } });
    expect(typeof ok.updated).toBe("number");
    expect((await pg.query("select public.get_record('nope') as r")).rows[0].r).toBeNull();
    expect(ok).not.toHaveProperty("pin");
  });
  it("can acknowledge their own grade once, and a wrong key does nothing", async () => {
    await as("anon");
    expect((await pg.query("select public.get_record('key2') as r")).rows[0].r.ack).toBeNull();
    const first = (await pg.query("select public.acknowledge_grade('key2') as t")).rows[0].t;
    expect(Number(first)).toBeGreaterThan(0);
    expect((await pg.query("select public.get_record('key2') as r")).rows[0].r.ack).toBe(first);
    expect((await pg.query("select public.acknowledge_grade('key2') as t")).rows[0].t).toBe(first); // keeps the first time
    expect((await pg.query("select public.acknowledge_grade('nope') as t")).rows[0].t).toBeNull();
  });
  it("loses the acknowledgment when an instructor changes a score or re-imports different scores", async () => {
    await as("anon");
    await pg.query("select public.acknowledge_grade('key1')");
    await as("authenticated", ADMIN);
    await pg.query("select public.upsert_students('[{\"id\":\"S1\",\"name\":\"Ana\",\"sec\":\"a\",\"pin\":\"111111\",\"key\":\"key1\",\"s\":{\"q1\":9}}]'::jsonb)");
    expect((await pg.query("select acknowledged from public.enrollments where key = 'key1'")).rows[0].acknowledged).not.toBeNull(); // same scores: kept
    await pg.query("select public.set_score('key1', 'q1', '10')");
    expect((await pg.query("select acknowledged from public.enrollments where key = 'key1'")).rows[0].acknowledged).toBeNull();
    await pg.query("select public.set_score('key1', 'q1', '9')"); // put it back for the tests below
  });
  it("get_records returns only the records whose keys match and cannot list the rest", async () => {
    await as("anon");
    const rows = (await pg.query("select public.get_records(array['key1','nope','key2']) as r")).rows[0].r;
    expect(rows.map((r) => r.id)).toEqual(["S1", "S2"]);
    expect((await pg.query("select public.get_records(array['nope']) as r")).rows[0].r).toEqual([]);
    expect((await pg.query("select public.get_records(array[]::text[]) as r")).rows[0].r).toEqual([]);
  });
  it("cannot write anything", async () => {
    await as("anon");
    await rejects(pg.query("update public.meta set title = 'x'"), /permission denied/);
    await rejects(pg.query("select public.set_score('key1', 'q1', '10')"), /permission denied/);
    await rejects(pg.query("select public.delete_section('a')"), /permission denied/);
  });
});

describe("a signed-in user who is not an instructor", () => {
  it("sees no private rows and cannot write", async () => {
    await as("authenticated", OTHER);
    expect((await pg.query("select * from public.students")).rows).toHaveLength(0);
    expect((await pg.query("select * from public.enrollments")).rows).toHaveLength(0);
    expect((await pg.query("select * from public.admins")).rows).toHaveLength(0);
    await rejects(pg.query("insert into public.meta (id, title) values (2, 'x')"));
    await rejects(pg.query("select public.set_score('key1', 'q1', '10')"), /not allowed/);
    await rejects(pg.query(`select public.set_student_emails('[{"id":"S1","email":"a@b.co"}]')`), /not allowed/);
    await rejects(pg.query(`select public.mark_emailed('["S1"]')`), /not allowed/);
    await rejects(pg.query("select public.upsert_students('[{\"id\":\"S9\",\"name\":\"Z\",\"sec\":\"a\",\"pin\":\"1\",\"key\":\"k9\"}]')"), /not allowed/);
  });
  it("cannot make themselves an instructor", async () => {
    await as("authenticated", OTHER);
    await rejects(pg.query(`insert into public.admins values ('${OTHER}')`), /permission denied/);
  });
});

describe("instructor", () => {
  it("can read their own admin row and the private tables", async () => {
    await as("authenticated", ADMIN);
    expect((await pg.query("select user_id from public.admins")).rows).toEqual([{ user_id: ADMIN }]);
    expect((await pg.query("select * from public.enrollments")).rows).toHaveLength(2);
    expect((await pg.query("select * from public.students order by 1")).rows.map((r) => r.name)).toEqual(["Ana", "Ben"]);
  });
  it("sets, replaces and clears a single score without touching the others", async () => {
    await as("authenticated", ADMIN);
    await pg.query("select public.set_score('key1', 'q2', '7.5')");
    await pg.query("select public.set_score('key1', 'q3', '\"INC\"')");
    let s = (await pg.query("select scores as s from public.enrollments where key = 'key1'")).rows[0].s;
    expect(s).toEqual({ q1: 9, q2: 7.5, q3: "INC" });
    await pg.query("select public.set_score('key1', 'q3', null)");
    await pg.query("select public.set_score('key1', 'q2', 'null'::jsonb)");
    s = (await pg.query("select scores as s from public.enrollments where key = 'key1'")).rows[0].s;
    expect(s).toEqual({ q1: 9 });
  });
  it("rejects scores that are neither numbers nor short text", async () => {
    await as("authenticated", ADMIN);
    await rejects(pg.query("select public.set_score('key1', 'q9', 'true')"), /valid_scores|check/);
    await rejects(pg.query("select public.set_score('key1', 'q9', '\"123456789012345678901\"')"), /valid_scores|check/);
  });
  it("adds a student, resets the PIN keeping scores, and deletes the student", async () => {
    await as("authenticated", ADMIN);
    await pg.query(`select public.upsert_students('[{"id":"S3","name":"Cy","sec":"a","pin":"333333","key":"key3"}]')`);
    expect((await pg.query("select scores as s from public.enrollments where key = 'key3'")).rows[0].s).toEqual({});
    await pg.query("select public.set_score('key3', 'q1', '5')");
    await pg.query("select public.reset_pin('S3', 'key3', 'key3b', '444444')");
    expect((await pg.query("select pin, key from public.enrollments where login_id = 'S3'")).rows[0]).toEqual({ pin: "444444", key: "key3b" });
    expect((await pg.query("select scores as s from public.enrollments where key = 'key3b'")).rows[0].s).toEqual({ q1: 5 });
    expect((await pg.query("select 1 from public.enrollments where key = 'key3'")).rows).toHaveLength(0);
    await pg.query(`select public.delete_students('[{"id":"S3","key":"key3b"}]')`);
    expect((await pg.query("select 1 from public.enrollments where login_id = 'S3'")).rows).toHaveLength(0);
    expect((await pg.query("select 1 from public.enrollments where key = 'key3b'")).rows).toHaveLength(0);
  });
  it("saves and clears student emails; changing one (or a PIN reset) makes the student 'not emailed' again", async () => {
    await as("authenticated", ADMIN);
    await pg.query(`select public.set_student_emails('[{"id":"S1","email":" ana@x.edu "}]')`);
    await pg.query(`select public.mark_emailed('["S1"]')`);
    let row = (await pg.query("select st.email, e.emailed from public.enrollments e join public.students st using (student_no) where e.login_id = 'S1'")).rows[0];
    expect(row.email).toBe("ana@x.edu");
    expect(row.emailed).toBeTruthy();
    await pg.query(`select public.set_student_emails('[{"id":"S1","email":"ANA@x.edu"}]')`);   // same address: still emailed
    expect((await pg.query("select emailed from public.enrollments where login_id = 'S1'")).rows[0].emailed).toBeTruthy();
    await pg.query(`select public.set_student_emails('[{"id":"S1","email":"new@x.edu"}]')`);
    expect((await pg.query("select emailed from public.enrollments where login_id = 'S1'")).rows[0].emailed).toBeNull();
    await rejects(pg.query(`select public.set_student_emails('[{"id":"S1","email":"not an email"}]')`), /check/);
    await pg.query(`select public.set_student_emails('[{"id":"S1","email":""}]')`);
    expect((await pg.query("select st.email from public.enrollments e join public.students st using (student_no) where e.login_id = 'S1'")).rows[0].email).toBeNull();
  });
  it("re-importing replaces a student's scores", async () => {
    await as("authenticated", ADMIN);
    await pg.query(`select public.upsert_students('[{"id":"S2","name":"Ben","sec":"a","pin":"222222","key":"key2","s":{"q1":3}}]')`);
    expect((await pg.query("select scores as s from public.enrollments where key = 'key2'")).rows[0].s).toEqual({ q1: 3 });
  });
  it("an import keeps the score of a blank cell while the section still has that item, and the acknowledgment when nothing changed", async () => {
    await as("authenticated", ADMIN);
    const scheme = JSON.stringify({ categories: [{ id: "quizzes", items: [{ k: "q1" }, { k: "quiz" }] }] });
    await pg.exec("reset role");
    await pg.query("update public.sections set scheme = $1::jsonb where id = 'a'", [scheme]);
    await pg.query(`update public.enrollments set scores = '{"q1":3,"quiz":18,"gone":5}', acknowledged = null where key = 'key2'`);
    await as("authenticated", ADMIN);
    const row = async (s) => {
      await pg.query("select public.upsert_students($1::jsonb)", [JSON.stringify([{ id: "S2", name: "Ben", sec: "a", pin: "222222", key: "key2", s, keep: true }])]);
      return (await pg.query("select scores as s, acknowledged is not null as ack from public.enrollments where key = 'key2'")).rows[0];
    };
    expect((await row({ q1: 7 })).s).toEqual({ q1: 7, quiz: 18 });
    await pg.query("select public.acknowledge_grade('key2')");
    expect(await row({})).toEqual({ s: { q1: 7, quiz: 18 }, ack: true });
    expect(await row({ quiz: 20 })).toEqual({ s: { q1: 7, quiz: 20 }, ack: false });
    await pg.query(`select public.upsert_students('[{"id":"S2","name":"Ben","sec":"a","pin":"222222","key":"key2","s":{"q1":3}}]')`);   // "Clear all scores" still can
    expect((await pg.query("select scores as s from public.enrollments where key = 'key2'")).rows[0].s).toEqual({ q1: 3 });
    await pg.exec("reset role");
    await pg.query("update public.sections set scheme = '{}' where id = 'a'");
  });
  it("updates one meta field without wiping the others", async () => {
    await as("authenticated", ADMIN);
    await pg.query("insert into public.meta (id, term) values (1, 'T1') on conflict (id) do update set term = excluded.term");
    expect((await pg.query("select title, term, salt from public.meta")).rows[0]).toEqual({ title: "Grades", term: "T1", salt: "salt" });
  });
  it("deleting a section removes its students and their scores and reports the count", async () => {
    await as("authenticated", ADMIN);
    await pg.query(`select public.save_sections('[{"id":"b","name":"B"}]')`);
    await pg.query(`select public.upsert_students('[{"id":"B1","name":"Di","sec":"b","pin":"555555","key":"keyb1"}]')`);
    const n = (await pg.query("select public.delete_section('b') as n")).rows[0].n;
    expect(n).toBe(1);
    expect((await pg.query("select 1 from public.sections where id = 'b'")).rows).toHaveLength(0);
    expect((await pg.query("select 1 from public.enrollments where sec = 'b'")).rows).toHaveLength(0);
    expect((await pg.query("select 1 from public.enrollments where sec = 'a'")).rows.length).toBeGreaterThan(0);
  });
});

describe("each instructor only sees and changes their own sections", () => {
  it("lists only the instructor's own students and scores", async () => {
    await as("authenticated", ADMIN);
    expect((await pg.query("select login_id from public.enrollments order by 1")).rows.map((r) => r.login_id)).toEqual(["S1", "S2"]);
    expect((await pg.query("select key from public.enrollments order by 1")).rows.map((r) => r.key)).toEqual(["key1", "key2"]);
    await as("authenticated", TEACHER2);
    expect((await pg.query("select login_id from public.enrollments")).rows.map((r) => r.login_id)).toEqual(["T1"]);
  });
  it("a super instructor sees everyone", async () => {
    await as("authenticated", SUPER);
    expect((await pg.query("select * from public.enrollments")).rows.length).toBeGreaterThanOrEqual(3);
  });
  it("new sections belong to whoever creates them", async () => {
    await as("authenticated", TEACHER2);
    await pg.query(`select public.save_sections('[{"id":"c2","name":"C2"}]')`);
    expect((await pg.query("select owner from public.sections where id = 'c2'")).rows[0].owner).toBe(TEACHER2);
    await rejects(pg.query(`insert into public.sections (id, name, owner) values ('c3', 'C3', '${ADMIN}')`), /permission denied/);   // sections change only through save_sections
  });
  it("cannot edit, take over or delete another instructor's section", async () => {
    await as("authenticated", TEACHER2);
    await rejects(pg.query(`update public.sections set name = 'hacked' where id = 'a'`), /permission denied/);
    await rejects(pg.query(`select public.save_sections('[{"id":"a","name":"mine"}]')`), /not allowed/);
    await as("authenticated", ADMIN);
    expect((await pg.query("select name from public.sections where id = 'a'")).rows[0].name).toBe("A");
    await as("authenticated", TEACHER2);
    await rejects(pg.query("select public.delete_section('a')"), /not allowed/);
  });
  it("cannot change scores, PINs, emails or students of another instructor's section", async () => {
    await as("authenticated", TEACHER2);
    await pg.query("select public.set_score('key1', 'q1', '1')");
    await rejects(pg.query("select public.reset_pin('S1', 'key1', 'keyx', '999999')"), /not allowed/);
    await rejects(pg.query(`select public.delete_students('[{"id":"S1","key":"key1"}]')`), /not allowed/);
    await rejects(pg.query(`select public.upsert_students('[{"id":"X1","name":"X","sec":"a","pin":"1","key":"kx"}]')`), /not allowed/);
    await rejects(pg.query(`select public.upsert_students('[{"id":"S1","name":"Mine now","sec":"c","pin":"1","key":"keyz"}]')`), /already used by another instructor/);
    await pg.query(`select public.set_student_emails('[{"id":"S1","email":"x@y.co"}]')`);
    await pg.query(`select public.mark_emailed('["S1"]')`);
    await as("authenticated", ADMIN);
    expect((await pg.query("select scores as s from public.enrollments where key = 'key1'")).rows[0].s).toEqual({ q1: 9 });
    const r = (await pg.query("select st.name, e.pin, st.email, e.emailed from public.enrollments e join public.students st using (student_no) where e.login_id = 'S1'")).rows[0];
    expect(r).toMatchObject({ name: "Ana", pin: "111111", email: null, emailed: null });
  });
  it("students can still look up their record whoever owns the section", async () => {
    await as("anon");
    expect((await pg.query("select public.get_record('keyt1') as r")).rows[0].r).toMatchObject({ id: "T1", s: { q1: 4 } });
  });
});

describe("quizzes and anti-cheat", () => {
  const QS = JSON.stringify([
    { id: "a1", type: "mc", text: "2+2?", choices: ["3", "4", "5"], answer: 1, points: 2 },
    { id: "a2", type: "tf", text: "Sky is green", answer: false, points: 1 },
  ]);
  beforeAll(async () => {
    await as("authenticated", ADMIN);
    await pg.query(`insert into public.quizzes (id, sec, title, item_key, item_max, questions, published, time_limit)
      values ('qz', 'a', 'Quiz 1', 'qz_item', 30, $1::jsonb, true, 10), ('draft', 'a', 'Hidden', null, null, $1::jsonb, false, null)`, [QS]);
  });
  it("hides the answers: the list has no questions and start_quiz strips `answer`", async () => {
    await as("anon");
    const list = (await pg.query("select public.get_quizzes('key1') as r")).rows[0].r;
    expect(list.map((q) => q.id)).toEqual(["qz"]);            // drafts are not shown
    expect(list[0]).not.toHaveProperty("questions");
    expect(Number(list[0].total)).toBe(3);
    const run = (await pg.query("select public.start_quiz('key1', 'qz') as r")).rows[0].r;
    expect(run.questions).toHaveLength(2);
    expect(JSON.stringify(run)).not.toContain('"answer"');
    expect(run.remainingMs).toBeGreaterThan(590000);
    await rejects(pg.query("select public.start_quiz('key1', 'draft')"), /not available/);
    await rejects(pg.query("select public.start_quiz('wrong', 'qz')"), /not available/);
    await rejects(pg.query("select * from public.quizzes"), /permission denied/);
    await rejects(pg.query("select * from public.quiz_attempts"), /permission denied/);
  });
  it("logs violations only for an open attempt", async () => {
    await as("anon");
    expect((await pg.query("select public.log_quiz_event('key1', 'qz', 'left-page') as n")).rows[0].n).toBe(1);
    expect((await pg.query("select public.log_quiz_event('key1', 'qz', 'paste') as n")).rows[0].n).toBe(2);
    expect((await pg.query("select public.log_quiz_event('key2', 'qz', 'paste') as n")).rows[0].n).toBeNull();   // key2 never started
    expect((await pg.query("select public.start_quiz('key1', 'qz') as r")).rows[0].r.violations).toBe(2);        // resuming keeps the count and the clock
  });
  it("scores on the server and writes the scaled score into the grade item", async () => {
    await as("anon");
    const r = (await pg.query(`select public.submit_quiz('key1', 'qz', '{"a1":1,"a2":true}'::jsonb) as r`)).rows[0].r;
    expect(r).toMatchObject({ points: 2, total: 3, late: false });
    expect(Number(r.score)).toBe(20);                       // 2 of 3 points on a 30-point item
    await as("authenticated", ADMIN);
    expect(Number((await pg.query("select scores ->> 'qz_item' as v from public.enrollments where key = 'key1'")).rows[0].v)).toBe(20);
    await as("anon");
    await rejects(pg.query(`select public.submit_quiz('key1', 'qz', '{}'::jsonb)`), /already submitted/);
    await rejects(pg.query("select public.start_quiz('key1', 'qz')"), /already submitted/);
    await rejects(pg.query(`select public.submit_quiz('key2', 'qz', '{}'::jsonb)`), /not started/);
  });
  it("scores 0 and flags it late when the time limit has passed", async () => {
    await as("anon");
    await pg.query("select public.start_quiz('key2', 'qz')");
    await pg.exec("reset role");
    await pg.query("update public.quiz_attempts set started = now() - interval '11 minutes' where key = 'key2'");
    await as("anon");
    const r = (await pg.query(`select public.submit_quiz('key2', 'qz', '{"a1":1,"a2":false}'::jsonb) as r`)).rows[0].r;
    expect(r).toMatchObject({ points: 0, total: 3, late: true });
  });
  it("lets only the owning instructor see attempts and allow a retake", async () => {
    await as("authenticated", TEACHER2);
    expect((await pg.query("select * from public.quiz_attempts")).rows).toHaveLength(0);
    expect((await pg.query("select * from public.quizzes")).rows).toHaveLength(0);
    await rejects(pg.query("select public.reset_quiz_attempt('qz', 'key1')"), /not allowed/);
    await as("authenticated", ADMIN);
    const seen = (await pg.query("select key, violations, late from public.quiz_attempts order by key")).rows;
    expect(seen).toEqual([{ key: "key1", violations: 2, late: false }, { key: "key2", violations: 0, late: true }]);
    await pg.query("select public.reset_quiz_attempt('qz', 'key1')");
    expect((await pg.query("select scores ? 'qz_item' as has from public.enrollments where key = 'key1'")).rows[0].has).toBe(false);
    await as("anon");
    expect((await pg.query("select public.start_quiz('key1', 'qz') as r")).rows[0].r.violations).toBe(0);         // a fresh attempt
  });
  it("does not let a student of another section open the quiz", async () => {
    await as("anon");
    await rejects(pg.query("select public.start_quiz('keyt1', 'qz')"), /not available/);
  });
});

describe("quiz answer review", () => {
  it("shows right and wrong only when the instructor allows it, only to the student who took it, and never for a late attempt", async () => {
    await as("anon");
    // key1 has a fresh, unsubmitted attempt from the retake test; the quiz does not show answers yet
    const sub = (await pg.query(`select public.submit_quiz('key1', 'qz', '{"a1":0,"a2":false}'::jsonb) as r`)).rows[0].r;
    expect(sub.review).toBeNull();
    expect((await pg.query("select public.quiz_review('key1', 'qz') as r")).rows[0].r).toBeNull();
    expect((await pg.query("select public.get_quizzes('key1') as r")).rows[0].r[0].showAnswers).toBe(false);

    await as("authenticated", ADMIN);
    await pg.query("update public.quizzes set show_answers = true where id = 'qz'");
    await as("anon");
    const rev = (await pg.query("select public.quiz_review('key1', 'qz') as r")).rows[0].r;
    expect(rev.map((x) => [x.id, x.right, x.yours, x.answer])).toEqual([["a1", false, 0, 1], ["a2", true, false, false]]);
    expect((await pg.query("select public.get_quizzes('key1') as r")).rows[0].r[0].showAnswers).toBe(true);
    expect((await pg.query("select public.quiz_review('key2', 'qz') as r")).rows[0].r).toBeNull();     // key2's attempt was late
    expect((await pg.query("select public.quiz_review('keyt1', 'qz') as r")).rows[0].r).toBeNull();    // never took it
    expect((await pg.query("select public.quiz_review('wrong', 'qz') as r")).rows[0].r).toBeNull();

    // a student who submits after it is on gets the review straight away
    await as("authenticated", ADMIN);
    await pg.query("select public.reset_quiz_attempt('qz', 'key1')");
    await as("anon");
    await pg.query("select public.start_quiz('key1', 'qz')");
    const now = (await pg.query(`select public.submit_quiz('key1', 'qz', '{"a1":1,"a2":true}'::jsonb) as r`)).rows[0].r;
    expect(now.review.map((x) => x.right)).toEqual([true, false]);
  });
});

describe("normalized tables: each fact is stored once", () => {
  const one = async (sql) => (await pg.query(sql)).rows[0];
  it("a student in two sections is one student with two enrollments, and one name", async () => {
    await as("authenticated", ADMIN);
    await pg.query(`select public.save_sections('[{"id":"a2","name":"A2","term":"2026-2027 2nd Semester"}]')`);
    await pg.query(`select public.upsert_students('[{"id":"S1@a2","name":"Ana","sec":"a2","pin":"111111","key":"key1b"}]')`);   // S1 again, in a second section
    expect((await one("select count(*)::int as n from public.students where student_no = 'S1'")).n).toBe(1);
    expect((await one("select count(*)::int as n from public.enrollments where student_no = 'S1'")).n).toBe(2);
    await as("anon");
    const both = (await one("select public.get_records(array['key1','key1b']) as r")).r;
    expect(both.map((r) => [r.id, r.name, r.sec])).toEqual([["S1", "Ana", "a"], ["S1@a2", "Ana", "a2"]]);
    // renaming the student once renames her in every section
    await as("authenticated", ADMIN);
    await pg.query(`select public.upsert_students('[{"id":"S1@a2","name":"Ana Reyes","sec":"a2","pin":"111111","key":"key1b"}]')`);
    await as("anon");
    expect((await one("select public.get_record('key1') as r")).r.name).toBe("Ana Reyes");
    await as("authenticated", ADMIN);
    await pg.query(`select public.upsert_students('[{"id":"S1@a2","name":"Ana","sec":"a2","pin":"111111","key":"key1b"}]')`);   // put it back
  });
  it("the email belongs to the student, so every section shows it", async () => {
    await as("authenticated", ADMIN);
    await pg.query(`select public.set_student_emails('[{"id":"S1@a2","email":"ana@school.edu"}]')`);
    const rows = (await pg.query("select e.login_id, st.email from public.enrollments e join public.students st using (student_no) where e.student_no = 'S1' order by 1")).rows;
    expect(rows).toEqual([{ login_id: "S1", email: "ana@school.edu" }, { login_id: "S1@a2", email: "ana@school.edu" }]);
    await pg.query(`select public.set_student_emails('[{"id":"S1","email":""}]')`);
  });
  it("removing the last enrollment removes the student; removing one of two keeps her", async () => {
    await as("authenticated", ADMIN);
    await pg.query(`select public.delete_students('[{"id":"S1@a2","key":"key1b"}]')`);
    expect((await one("select count(*)::int as n from public.students where student_no = 'S1'")).n).toBe(1);
    await pg.query(`select public.upsert_students('[{"id":"Z9","name":"Zed","sec":"a2","pin":"999999","key":"keyz9"}]')`);
    expect((await one("select count(*)::int as n from public.students where student_no = 'Z9'")).n).toBe(1);
    await pg.query(`select public.delete_students('[{"id":"Z9","key":"keyz9"}]')`);
    expect((await one("select count(*)::int as n from public.students where student_no = 'Z9'")).n).toBe(0);
  });
  it("a subject is stored once, shared by its sections, and goes away with its last section", async () => {
    await as("authenticated", ADMIN);
    await pg.query(`select public.save_sections('[
      {"id":"s1","name":"3A","subject":{"code":"IT 305","desc":"Web Dev"}},
      {"id":"s2","name":"3B","subject":{"code":"IT 305","desc":"Web Development"}}]')`);
    expect((await pg.query("select code, description from public.subjects where code = 'IT 305'")).rows).toEqual([{ code: "IT 305", description: "Web Development" }]);
    expect((await one("select count(*)::int as n from public.sections where subject_code = 'IT 305'")).n).toBe(2);
    await pg.query(`select public.save_sections('[{"id":"s2","name":"3B","subject":{"code":"IT 305","desc":""}}]')`);   // a blank description does not wipe the shared one
    expect((await one("select description from public.subjects where code = 'IT 305'")).description).toBe("Web Development");
    await pg.query(`select public.save_sections('[{"id":"s1","name":"3A","subject":{"code":"IT 306","desc":"Other"}}]')`);   // moving s1 to another subject
    expect((await one("select subject_code from public.sections where id = 's1'")).subject_code).toBe("IT 306");
    await pg.query("select public.delete_section('s2')");
    expect((await pg.query("select 1 from public.subjects where code = 'IT 305'")).rows).toHaveLength(0);   // nothing uses it any more
    await pg.query("select public.delete_section('s1')");
    await pg.query("select public.delete_section('a2')");
  });
  it("students are only visible to the instructor of their section; subjects are public", async () => {
    await as("authenticated", TEACHER2);
    expect((await pg.query("select student_no from public.students")).rows.map((r) => r.student_no)).toEqual(["T1"]);
    await as("anon");
    expect((await pg.query("select code from public.subjects order by 1")).rows.map((r) => r.code)).toContain("IT 101");
    await rejects(pg.query("select * from public.students"), /permission denied/);
  });
  it("one enrollment per student per section, and quiz attempts follow a PIN reset", async () => {
    await as("authenticated", ADMIN);
    await rejects(pg.query(`select public.upsert_students('[{"id":"S1@dup","name":"Ana","sec":"a","pin":"1","key":"keydup"}]')`), /unique|duplicate/);
    await pg.query(`select public.save_sections('[{"id":"qs","name":"QS"}]')`);
    await pg.query(`insert into public.quizzes (id, sec, title, questions, published) values ('qq', 'qs', 'Q', '[{"id":"x","type":"tf","text":"t","answer":true,"points":1}]', true)`);
    await pg.query(`select public.upsert_students('[{"id":"Q1","name":"Quin","sec":"qs","pin":"123456","key":"keyq1"}]')`);
    await as("anon");
    await pg.query("select public.start_quiz('keyq1', 'qq')");
    await as("authenticated", ADMIN);
    await pg.query("select public.reset_pin('Q1', 'keyq1', 'keyq1b', '654321')");
    expect((await pg.query("select key from public.quiz_attempts where quiz_id = 'qq'")).rows).toEqual([{ key: "keyq1b" }]);   // the attempt moved with the new key
    await pg.query("select public.delete_section('qs')");
    expect((await pg.query("select 1 from public.quiz_attempts where quiz_id = 'qq'")).rows).toHaveLength(0);   // and goes with the section
  });
});

describe("an instructor adds another instructor's student", () => {
  const r = async (sql, params) => (await pg.query(sql, params)).rows[0].r;
  const KEY = "0123456789abcdef0123456789abcdef";
  const add = async () => { await as("authenticated", TEACHER2); await pg.query(`select public.upsert_students('[{"id":"S1@c","name":"X","sec":"c","pin":"777777","key":"kc"}]')`); };
  const rows = async () => { await pg.exec("reset role"); return (await pg.query("select login_id, pin, key, confirmed from public.enrollments where student_no = 'S1' order by 1")).rows; };
  const confirm = (keys, id = "S1@c", key = KEY) => r("select public.confirm_class($1::text[], $2, $3) as r", [keys, id, key]);
  it("gets no PIN and changes nothing outside the own class", async () => {
    await add();
    const before = (await rows())[0];
    expect((await rows())[1]).toEqual({ login_id: "S1@c", pin: "777777", key: "kc", confirmed: false });
    await as("authenticated", TEACHER2);
    expect(await r(`select public.student_pins('["S1"]') as r`)).toEqual([{ no: "S1", pin: null, mixed: false, ids: null }]);
    await rejects(pg.query(`select public.set_student_pins('[{"no":"S1","pin":"HACKED","rows":[{"id":"S1","key":"h1"},{"id":"S1@c","key":"h2"}]}]')`), /not allowed/);
    await rejects(pg.query("select public.remove_student_photo('S1')"), /not allowed/);
    await pg.query(`select public.set_student_emails('[{"id":"S1@c","email":"evil@example.com"}]')`);
    await add();                                        // adding again does not confirm it either
    await pg.query("select public.reset_pin('S1@c', 'kc', 'kc3', '888888')");   // the PIN of the own class is theirs to change
    await pg.exec("reset role");
    expect((await pg.query("select email from public.students where student_no = 'S1'")).rows[0].email).not.toBe("evil@example.com");
    expect((await rows())[0]).toEqual(before);
    // the key of the own class leads nowhere else
    await as("anon");
    expect(await r("select public.new_classes(array['kc3']) as r")).toEqual([]);
    expect(await confirm(["kc3"])).toBe(false);
    expect((await r("select public.get_records(array['kc3']) as r")).map((x) => x.sec)).toEqual(["c"]);
  });
  it("the first instructor is not disturbed: their PIN reset still covers their own classes", async () => {
    await as("authenticated", ADMIN);
    expect(await r(`select public.student_pins('["S1"]') as r`)).toEqual([{ no: "S1", pin: "111111", mixed: false, ids: ["S1"] }]);
    await pg.query(`select public.set_student_pins('[{"no":"S1","pin":"111111","rows":[{"id":"S1","key":"key1"}]}]')`);
  });
  it("the student sees it at sign-in and says yes: one PIN for both, and both instructors see it", async () => {
    await as("anon");
    expect(await r("select public.new_classes(array['key1']) as r")).toEqual([{ id: "S1@c", sec: "c" }]);
    expect(await confirm(["key2"])).toBe(false);         // another student
    expect(await confirm(["key1"], "S1@c", "short")).toBe(false);
    expect(await confirm(["key1"], "T1")).toBe(false);   // not a class of this student
    expect(await confirm(["key1"])).toBe(true);
    expect(await confirm(["key1"])).toBe(false);         // done already
    expect(await r("select public.new_classes(array['key1']) as r")).toEqual([]);
    expect(await rows()).toEqual([{ login_id: "S1", pin: "111111", key: "key1", confirmed: true }, { login_id: "S1@c", pin: "111111", key: KEY, confirmed: true }]);
    await as("authenticated", TEACHER2);
    expect(await r(`select public.student_pins('["S1"]') as r`)).toEqual([{ no: "S1", pin: "111111", mixed: false, ids: ["S1", "S1@c"] }]);
    await pg.query(`select public.delete_students('[{"id":"S1@c","key":"${KEY}"}]')`);
  });
  it("when the first instructor deletes the student, the one who still has them is their instructor", async () => {
    await as("authenticated", ADMIN);
    await pg.query(`select public.upsert_students('[{"id":"G1","name":"Gia","sec":"a","pin":"1","key":"kg1"}]')`);
    await as("authenticated", TEACHER2);
    await pg.query(`select public.upsert_students('[{"id":"G1@c","name":"Gia","sec":"c","pin":"2","key":"kg2"}]')`);
    await as("authenticated", ADMIN);
    await pg.query(`select public.delete_students('[{"id":"G1","key":"kg1"}]')`);
    await as("authenticated", TEACHER2);
    expect(await r(`select public.student_pins('["G1"]') as r`)).toEqual([{ no: "G1", pin: "2", mixed: false, ids: ["G1@c"] }]);
    await pg.query(`select public.delete_students('[{"id":"G1@c","key":"kg2"}]')`);
  });
  it("an instructor's own second class needs no question", async () => {
    await as("authenticated", ADMIN);
    await pg.query(`select public.save_sections('[{"id":"own2","name":"Own 2"}]')`);
    await pg.query(`select public.upsert_students('[{"id":"S1@own2","name":"Ana","sec":"own2","pin":"111111","key":"ko2"}]')`);
    expect((await rows()).every((x) => x.confirmed)).toBe(true);
    await as("authenticated", ADMIN);
    await pg.query("select public.delete_section('own2')");
  });
  it("tells only the instructor of a quiz that one of its attempts changed", async () => {
    await as("authenticated", OTHER);
    expect(await r("select public.quiz_pulse() as r")).toEqual({});
    await as("anon");
    await rejects(pg.query("select public.quiz_pulse()"), /permission denied/);
  });
});

describe("two instructors teaching the same student", () => {
  it("shares the student, but not the enrollments: each instructor sees only their own PIN, scores and sections", async () => {
    await as("authenticated", TEACHER2);
    expect(JSON.parse(JSON.stringify((await pg.query(`select public.taken_login_ids('["S1","T1","NEW1"]') as r`)).rows[0].r))).toEqual(["S1"]);   // S1 is ADMIN's; T1 is TEACHER2's own
    await rejects(pg.query(`select public.upsert_students('[{"id":"S1","name":"Ana","sec":"c","pin":"7","key":"keyshare0"}]')`), /already used by another instructor/);
    await pg.query(`select public.upsert_students('[{"id":"S1@c","name":"Someone Else","sec":"c","pin":"777777","key":"keyshare"}]')`);   // the second instructor's row id for the same student
    expect((await pg.query("select student_no, name from public.students order by 1")).rows).toEqual([{ student_no: "S1", name: "Ana" }, { student_no: "T1", name: "Tess" }]);   // one S1, and the name is not overwritten
    expect((await pg.query("select login_id, pin from public.enrollments order by 1")).rows).toEqual([{ login_id: "S1@c", pin: "777777" }, { login_id: "T1", pin: "666666" }]);
    await as("authenticated", ADMIN);
    expect((await pg.query("select login_id from public.enrollments where student_no = 'S1' order by 1")).rows.map((r) => r.login_id)).toEqual(["S1"]);   // the first instructor does not see the other's enrollment
    await as("anon");
    expect((await pg.query("select public.get_records(array['key1','keyshare']) as r")).rows[0].r.map((r) => [r.id, r.sec])).toEqual([["S1", "a"], ["S1@c", "c"]]);
    await as("authenticated", TEACHER2);
    await pg.query(`select public.delete_students('[{"id":"S1@c","key":"keyshare"}]')`);
    await as("authenticated", ADMIN);
    expect((await pg.query("select student_no from public.students where student_no = 'S1'")).rows).toHaveLength(1);   // S1 stays: still in the first instructor's section
  });
  it("one PIN: either instructor sees it and resets it for every class at once, keeping scores and quiz attempts", async () => {
    const pins = async (list) => (await pg.query("select public.student_pins($1::jsonb) as r", [JSON.stringify(list)])).rows[0].r;
    const set = (no, pin, rows) => pg.query("select public.set_student_pins($1::jsonb)", [JSON.stringify([{ no, pin, rows }])]);
    await as("authenticated", TEACHER2);
    expect(await pins(["S1", "NEW1"])).toEqual([{ no: "S1", pin: null, mixed: false, ids: null }]);   // S1 has a PIN; not which
    await rejects(set("S1", "999999", [{ id: "S1", key: "stolen" }]), /not allowed/);   // not their student yet
    await pg.query(`select public.upsert_students('[{"id":"S1@c","name":"Ana","sec":"c","pin":"777777","key":"kc"}]')`);
    await pg.exec("reset role");
    await pg.exec("update public.enrollments set confirmed = true where login_id = 'S1@c'");   // the student said yes (or was added before that was asked)
    await as("authenticated", TEACHER2);
    expect(await pins(["S1"])).toEqual([{ no: "S1", pin: "111111", mixed: true, ids: ["S1", "S1@c"] }]);   // two PINs from before: the first class's one is kept
    await pg.exec("reset role");
    await pg.exec(`insert into public.quizzes (id, sec, title, questions) values ('shq', 'a', 'Q', '[]'); insert into public.quiz_attempts (quiz_id, key) values ('shq', 'key1');
      update public.enrollments set emailed = now() where student_no = 'S1'`);
    const before = (await pg.query("select scores from public.enrollments where login_id = 'S1'")).rows[0].scores;
    await as("authenticated", TEACHER2);
    await rejects(set("S1", "555555", [{ id: "S1@c", key: "only-mine" }]), /just changed/);   // leaving a class out changes nothing
    await rejects(set("S1", "", [{ id: "S1", key: "a1" }, { id: "S1@c", key: "a2" }]), /missing/);
    await set("S1", "111111", [{ id: "S1", key: "key1" }, { id: "S1@c", key: "kc2" }]);
    await pg.exec("reset role");
    const all = async () => (await pg.query("select login_id, pin, key, emailed is not null as emailed from public.enrollments where student_no = 'S1' order by 1")).rows;
    expect(await all()).toEqual([{ login_id: "S1", pin: "111111", key: "key1", emailed: true }, { login_id: "S1@c", pin: "111111", key: "kc2", emailed: false }]);
    await as("authenticated", TEACHER2);
    await set("S1", "888888", [{ id: "S1", key: "n1" }, { id: "S1@c", key: "n2" }]);
    await pg.exec("reset role");
    expect((await all()).map((r) => [r.pin, r.key, r.emailed])).toEqual([["888888", "n1", false], ["888888", "n2", false]]);
    expect((await pg.query("select key from public.quiz_attempts where quiz_id = 'shq'")).rows).toEqual([{ key: "n1" }]);
    expect((await pg.query("select scores from public.enrollments where login_id = 'S1'")).rows[0].scores).toEqual(before);
    for (const who of [OTHER, null]) {
      await as(who ? "authenticated" : "anon", who || undefined);
      await rejects(pins(["S1"]), /not allowed|permission denied/);
      await rejects(set("S1", "1", []), /not allowed|permission denied/);
    }
    await as("authenticated", TEACHER2);
    expect((await pg.query("select login_id from public.enrollments where student_no = 'S1'")).rows).toEqual([{ login_id: "S1@c" }]);   // still only their own class
    await pg.exec("reset role");
    await pg.exec("delete from public.quizzes where id = 'shq'; delete from public.enrollments where login_id = 'S1@c'; update public.enrollments set pin = '111111', key = 'key1' where login_id = 'S1'");
  });
  it("nobody is a super instructor unless made one by hand: running the schema does not promote anyone", async () => {
    await pg.exec("reset role");
    expect((await pg.query("select count(*)::int as n from public.admins where is_super")).rows[0].n).toBe(1);   // only the one these tests created
  });
});

describe("the settings every instructor shares", () => {
  const meta = async () => (await pg.query("select title, term, note, salt from public.meta")).rows[0];
  const managers = async () => { await pg.exec("reset role"); return (await pg.query("select user_id from public.admins where manager")).rows.map((r) => r.user_id); };
  it("the first instructor manages the portal, and later ones (even a super one) do not", async () => {
    expect(await managers()).toEqual([ADMIN]);
  });
  it("only the manager can change them; the others still read them", async () => {
    await as("authenticated", ADMIN);
    const before = await meta();
    await pg.query("update public.meta set note = 'from the manager'");
    for (const who of [TEACHER2, SUPER]) {
      await as("authenticated", who);
      await pg.query("update public.meta set title = 'x', note = 'x'");   // touches no row
      await rejects(pg.query("insert into public.meta (id, title) values (1, 'x') on conflict (id) do update set title = excluded.title"), /row-level security/);
      await rejects(pg.query("delete from public.meta"), /permission denied/);
      expect(await meta()).toEqual({ ...before, note: "from the manager" });
    }
  });
  it("nobody can change the salt from the app: every student's sign-in depends on it", async () => {
    await as("authenticated", ADMIN);
    await rejects(pg.query("update public.meta set salt = 'other'"), /salt/);
    await rejects(pg.query("update public.meta set salt = null"), /salt/);
    await rejects(pg.query("delete from public.meta"), /permission denied/);
    await pg.query("insert into public.meta (id, salt, note) values (1, 'salt', 'again') on conflict (id) do update set salt = excluded.salt, note = excluded.note");   // an import sends the same one
    expect(await meta()).toMatchObject({ salt: "salt", note: "again" });
  });
  it("instructors cannot make themselves the manager, and running the SQL again changes nothing", async () => {
    await as("authenticated", TEACHER2);
    await rejects(pg.query("update public.admins set manager = true"), /permission denied/);
    await pg.exec("reset role");
    const sql = fs.readFileSync(new URL("../supabase/schema.sql", import.meta.url), "utf8");
    await pg.exec(sql.slice(sql.indexOf("-- BEGIN PORTAL MANAGER"), sql.indexOf("-- END PORTAL MANAGER")));
    expect(await managers()).toEqual([ADMIN]);
  });
  it("in a portal that already has instructors, the one with the most sections becomes the manager", async () => {
    await pg.exec("reset role");
    await pg.exec(`begin; update public.admins set manager = false;
      insert into public.sections (id, name, owner) select 'many' || n, 'Many', '${TEACHER2}' from generate_series(1, 30) n`);
    try {
      const sql = fs.readFileSync(new URL("../supabase/schema.sql", import.meta.url), "utf8");
      await pg.exec(sql.slice(sql.indexOf("-- BEGIN PORTAL MANAGER"), sql.indexOf("-- END PORTAL MANAGER")));
      expect(await managers()).toEqual([TEACHER2]);
    } finally { await pg.exec("rollback"); }
  });
});

describe("quiz autosave in the database", () => {
  const save = async (key, answers, rev) => { const v = (await pg.query("select public.save_quiz_answers($1, 'qa', $2::jsonb, $3) as r", [key, JSON.stringify(answers), rev])).rows[0].r; return v == null ? null : Number(v); };
  const start = async () => (await pg.query("select public.start_quiz('keyas', 'qa') as r")).rows[0].r;
  beforeAll(async () => {
    await as("authenticated", ADMIN);
    await pg.query(`select public.save_sections('[{"id":"auto","name":"Auto"}]')`);
    await pg.query(`select public.upsert_students('[{"id":"AS1","name":"Ash","sec":"auto","pin":"111111","key":"keyas"}]')`);
    await pg.query(`insert into public.quizzes (id, sec, title, questions, published, time_limit) values ('qa', 'auto', 'Auto', '[{"id":"x","type":"tf","text":"t","answer":true,"points":1}]', true, 10)`);
  });
  it("saves only into an open attempt, and gives the answers back on resume", async () => {
    await as("anon");
    expect(await save("keyas", { x: true }, 1)).toBeNull();            // not started
    const first = await start();
    expect(first.draft).toBeNull();
    expect(Number(first.draftRev)).toBe(0);
    expect(Number(first.started)).toBeGreaterThan(0);
    expect(await save("keyas", { x: false }, 2)).toBe(2);
    const again = await start();
    expect(again.draft).toEqual({ x: false });
    expect(Number(again.draftRev)).toBe(2);
    expect(again.started).toBe(first.started);
    expect(JSON.stringify(again)).not.toContain('"answer"');
  });
  it("ignores a late, older save", async () => {
    await as("anon");
    expect(await save("keyas", { x: true }, 5)).toBe(5);
    expect(await save("keyas", { x: false }, 4)).toBe(5);              // reports the newer revision it kept
    expect((await start()).draft).toEqual({ x: true });
  });
  it("refuses a wrong key, anything that is not an object, and huge data; the table itself is closed", async () => {
    await as("anon");
    expect(await save("nope", { x: true }, 9)).toBeNull();
    expect(await save("keyas", [1, 2], 9)).toBeNull();
    await rejects(pg.query("select public.save_quiz_answers('keyas', 'qa', $1::jsonb, 9)", [JSON.stringify({ x: "a".repeat(30000) })]), /check/);
    await rejects(pg.query("select * from public.quiz_drafts"), /permission denied/);
    await as("authenticated", ADMIN);
    await rejects(pg.query("select * from public.quiz_drafts"), /permission denied/);
    expect((await pg.query("select answers, submitted from public.quiz_attempts where quiz_id = 'qa'")).rows).toEqual([{ answers: null, submitted: null }]);   // saving is not submitting
  });
  it("follows a PIN reset, and closes after the time limit and after submitting", async () => {
    await as("authenticated", ADMIN);
    await pg.query("select public.reset_pin('AS1', 'keyas', 'keyas2', '222222')");
    await as("anon");
    expect((await pg.query("select public.start_quiz('keyas2', 'qa') as r")).rows[0].r.draft).toEqual({ x: true });
    await pg.exec("reset role");
    await pg.query("update public.quiz_attempts set started = now() - interval '11 minutes' where quiz_id = 'qa'");
    await as("anon");
    expect(await save("keyas2", { x: false }, 20)).toBeNull();         // time is up
    await pg.query(`select public.submit_quiz('keyas2', 'qa', '{"x":true}'::jsonb)`);
    expect(await save("keyas2", { x: false }, 21)).toBeNull();         // submitted
    await pg.exec("reset role");
    expect((await pg.query("select 1 from public.quiz_drafts where quiz_id = 'qa'")).rows).toHaveLength(0);
  });
  it("a retake starts with nothing saved", async () => {
    await as("authenticated", ADMIN);
    await pg.query("select public.reset_quiz_attempt('qa', 'keyas2')");
    await as("anon");
    await pg.query("select public.start_quiz('keyas2', 'qa')");
    expect(await save("keyas2", { x: false }, 1)).toBe(1);
    await as("authenticated", ADMIN);
    await pg.query("select public.reset_quiz_attempt('qa', 'keyas2')");   // removing an open attempt removes its draft
    await as("anon");
    expect((await pg.query("select public.start_quiz('keyas2', 'qa') as r")).rows[0].r.draft).toBeNull();
    await as("authenticated", ADMIN);
    await pg.query("select public.delete_section('auto')");
  });
});

describe("the warning limit on the server", () => {
  const r = async (sql, params) => (await pg.query(sql, params)).rows[0].r;
  const warn = async (key, n) => { await as("anon"); for (let i = 0; i < n; i++) await pg.query("select public.log_quiz_event($1, 'qw', 'left-page')", [key]); };
  const save = async (key, answers, rev) => { await as("anon"); return r("select public.save_quiz_answers($1, 'qw', $2::jsonb, $3) as r", [key, JSON.stringify(answers), rev]); };
  const submit = async (key, answers) => { await as("anon"); return r("select public.submit_quiz($1, 'qw', $2::jsonb) as r", [key, JSON.stringify(answers)]); };
  const pass = async (key, s) => {   // the clock moves on
    await pg.exec("reset role");
    await pg.query(`update public.quiz_attempts set started = started - make_interval(secs => $2), events = (select coalesce(jsonb_agg(e || jsonb_build_object('t', (e ->> 't')::bigint - $2 * 1000)), '[]') from jsonb_array_elements(events) e) where key = $1`, [key, s]);
  };
  beforeAll(async () => {
    await as("authenticated", ADMIN);
    await pg.query(`select public.save_sections('[{"id":"warn","name":"Warn"}]')`);
    await pg.query(`select public.upsert_students('[{"id":"W1","name":"One","sec":"warn","pin":"1","key":"kw1"},{"id":"W2","name":"Two","sec":"warn","pin":"2","key":"kw2"},{"id":"W3","name":"Three","sec":"warn","pin":"3","key":"kw3"}]')`);
    await pg.query(`insert into public.quizzes (id, sec, title, questions, published, lockdown, max_violations) values ('qw', 'warn', 'W', '[{"id":"a","type":"tf","text":"a","answer":true},{"id":"b","type":"tf","text":"b","answer":true}]', true, true, 3)`);
    await as("anon");
    for (const k of ["kw1", "kw2", "kw3"]) await pg.query("select public.start_quiz($1, 'qw')", [k]);
  });
  it("takes the page's own submit at the limit in full", async () => {
    await warn("kw1", 3);
    expect(await submit("kw1", { a: true, b: true })).toMatchObject({ points: 2, over: false, late: false, graded: null });
  });
  it("counts only what was saved before, once 30 seconds have passed; more warnings do not reopen it", async () => {
    await save("kw2", { a: true }, 1);
    await warn("kw2", 3);
    await pass("kw2", 31);
    await warn("kw2", 3);
    expect(await save("kw2", { a: true, b: true }, 2)).toBeNull();
    expect(await submit("kw2", { a: true, b: true })).toMatchObject({ points: 1, over: true, late: false, graded: 1 });
  });
  it("changes nothing below the limit, or when the quiz does not count warnings", async () => {
    await warn("kw3", 2);
    await pass("kw3", 600);
    expect(Number(await save("kw3", { a: true }, 1))).toBe(1);
    await warn("kw3", 4);
    await pass("kw3", 600);
    await pg.exec("reset role");
    await pg.query("update public.quizzes set lockdown = false where id = 'qw'");
    expect(await submit("kw3", { a: true, b: true })).toMatchObject({ points: 2, over: false });
    await as("authenticated", ADMIN);
    expect(Object.keys(await r("select public.quiz_pulse() as r"))).toContain("qw");
    await pg.query("select public.delete_section('warn')");
  });
});

describe("a late submit is graded on the answers saved in time", () => {
  const QS = JSON.stringify([
    { id: "a", type: "tf", text: "a", answer: true, points: 2 },
    { id: "b", type: "tf", text: "b", answer: true, points: 1 },
    { id: "c", type: "tf", text: "c", answer: true, points: 1 },
  ]);
  const r = async (sql, params) => (await pg.query(sql, params)).rows[0].r;
  const begin = async (key) => { await as("anon"); await pg.query("select public.start_quiz($1, 'ql')", [key]); };
  const save = async (key, answers, rev) => { await as("anon"); return r("select public.save_quiz_answers($1, 'ql', $2::jsonb, $3) as r", [key, JSON.stringify(answers), rev]); };
  const submit = async (key, answers) => { await as("anon"); return r("select public.submit_quiz($1, 'ql', $2::jsonb) as r", [key, JSON.stringify(answers)]); };
  const age = async (key, interval) => { await pg.exec("reset role"); await pg.query(`update public.quiz_attempts set started = now() - interval '${interval}' where quiz_id = 'ql' and key = $1`, [key]); };
  const stored = async (key) => { await pg.exec("reset role"); return (await pg.query("select a.points::int as points, a.late, a.answers, (e.scores ->> 'li')::numeric::int as grade from public.quiz_attempts a join public.enrollments e on e.key = a.key where a.quiz_id = 'ql' and a.key = $1", [key])).rows[0]; };
  const ALL = { a: true, b: true, c: true };
  beforeAll(async () => {
    await as("authenticated", ADMIN);
    await pg.query(`select public.save_sections('[{"id":"late","name":"Late"}]')`);
    await pg.query(`select public.upsert_students('[{"id":"L1","name":"One","sec":"late","pin":"1","key":"kl1"},{"id":"L2","name":"Two","sec":"late","pin":"2","key":"kl2"},{"id":"L3","name":"Three","sec":"late","pin":"3","key":"kl3"}]')`);
    await pg.query(`insert into public.quizzes (id, sec, title, item_key, item_max, questions, published, time_limit, show_answers) values ('ql', 'late', 'Late', 'li', 100, $1::jsonb, true, 10, true)`, [QS]);
  });
  it("counts what was saved before the cutoff, and nothing added or changed afterwards", async () => {
    await begin("kl1");
    await save("kl1", { a: true, b: false }, 1);                 // saved in time: one right, one wrong
    await age("kl1", "11 minutes");
    expect(await save("kl1", ALL, 2)).toBeNull();                // too late to save the rest
    const out = await submit("kl1", ALL);                        // sends perfect answers, late
    expect(out).toMatchObject({ late: true, points: 2, total: 4, graded: 2, review: null });
    expect(Number(out.score)).toBe(50);
    expect(await stored("kl1")).toEqual({ points: 2, late: true, answers: { a: true, b: false }, grade: 50 });
  });
  it("scores 0 when nothing was saved in time", async () => {
    await begin("kl2");
    await age("kl2", "11 minutes");
    expect(await submit("kl2", ALL)).toMatchObject({ late: true, points: 0, graded: 0 });
    expect(await stored("kl2")).toEqual({ points: 0, late: true, answers: {}, grade: 0 });
  });
  it("still grades what is sent when the submit is within the 30 seconds of grace", async () => {
    await begin("kl3");
    await save("kl3", { a: false }, 1);
    await age("kl3", "10 minutes 20 seconds");
    const out = await submit("kl3", ALL);
    expect(out).toMatchObject({ late: false, points: 4 });
    expect(out.graded).toBeNull();
    await as("authenticated", ADMIN);
    await pg.query("select public.delete_section('late')");
  });
});

describe("profile pictures", () => {
  const PIC = "data:image/webp;base64,/9j/4AAQ", PIC2 = "data:image/jpeg;base64,/9j/4BBB=";
  const one = async (sql, params) => (await pg.query(sql, params)).rows[0].r;
  const set = (key, photo) => one("select public.set_student_photo($1, $2) as r", [key, photo]);
  const mine = (key) => one("select public.get_student_photo($1) as r", [key]);
  beforeAll(async () => {
    await as("authenticated", ADMIN);
    await pg.query(`select public.save_sections('[{"id":"pa","name":"PA"},{"id":"pb","name":"PB"}]')`);
    await pg.query(`select public.upsert_students('[{"id":"P1","name":"Pia","sec":"pa","pin":"1","key":"kp1"},{"id":"P1@pb","name":"Pia","sec":"pb","pin":"1","key":"kp1b"},{"id":"P2","name":"Paz","sec":"pa","pin":"2","key":"kp2"}]')`);
  });
  it("lets a student save, replace and remove their own picture, in every section they are in", async () => {
    await as("anon");
    expect(await mine("kp1")).toBeNull();
    expect(await set("kp1", PIC)).toBe(true);
    expect(await mine("kp1b")).toBe(PIC);
    expect(await mine("kp2")).toBeNull();          // nobody else's changes
    expect(await set("kp1b", PIC2)).toBe(true);
    expect(await mine("kp1")).toBe(PIC2);
    expect(await set("kp1", null)).toBe(true);
    expect(await mine("kp1")).toBeNull();
    expect(await set("wrong", PIC)).toBe(false);
  });
  it("refuses anything that is not a small WebP or JPEG", async () => {
    await as("anon");
    for (const bad of ["https://example.com/x.jpg", "data:image/svg+xml;base64,PHN2Zz4=", "data:text/html;base64,PGI+", PIC + '" onerror="x', "", "data:image/jpeg;base64," + "A".repeat(80000)]) await rejects(set("kp1", bad), /check constraint/);
  });
  it("cannot be read or listed directly, or through the instructor functions, by students", async () => {
    await as("anon");
    await rejects(pg.query("select * from public.student_photos"), /permission denied/);
    await rejects(pg.query("select public.get_section_photos('pa')"), /permission denied/);
    await rejects(pg.query("select public.remove_student_photo('P1')"), /permission denied/);
  });
  it("shows an instructor the pictures of their own sections only, and lets only them remove one", async () => {
    await as("anon");
    await set("kp1", PIC);
    for (const [uid] of [[TEACHER2], [OTHER]]) {
      await as("authenticated", uid);
      await rejects(pg.query("select public.get_section_photos('pa')"), /not allowed/);
      await rejects(pg.query("select public.remove_student_photo('P1')"), /not allowed/);
      await rejects(pg.query("select * from public.student_photos"), /permission denied/);
    }
    await as("authenticated", ADMIN);
    expect(await one("select public.get_section_photos('pa') as r")).toEqual({ P1: PIC });
    await pg.query("select public.remove_student_photo('P1')");
    expect(await one("select public.get_section_photos('pa') as r")).toEqual({});
  });
  it("goes away with the student, but not with one of their sections", async () => {
    await as("anon");
    await set("kp1", PIC);
    await as("authenticated", ADMIN);
    await pg.query("select public.delete_section('pa')");
    expect(await mine("kp1b")).toBe(PIC);
    await pg.query("select public.delete_section('pb')");
    await pg.exec("reset role");
    expect((await pg.query("select * from public.student_photos")).rows).toEqual([]);
  });
});
