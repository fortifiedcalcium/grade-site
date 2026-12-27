import { describe, it, expect } from "vitest";
import { createStudentApi, importData, listen, isTeacher } from "../src/lib/db.js";
import { recordKey } from "../src/lib/keys.js";
import { describeAuthError } from "../src/lib/authErrors.js";

/* A stand-in for the Supabase client that supports just the calls db.js makes. */
function fakeClient({ tables = {}, rpc = {} } = {}) {
  const handlers = [];
  const reads = [];
  const client = {
    reads,
    from(table) {
      const q = { rows: tables[table] || [], filters: [], order: [], range: null, log: (c, v) => reads.push([table, c, v]) };
      reads.push([table, "read"]);
      const api = {
        select() { return api; },
        order(col) { q.order.push(col); return api; },
        range(a, b) { q.range = [a, b]; reads.push([table, "range", a, b]); return api; },
        eq(col, val) { q.filters.push([col, val]); return api; },
        in(col, vals) { q.filters.push([col, vals]); q.log && q.log(col, vals); return api; },
        maybeSingle() { return Promise.resolve({ data: result()[0] || null, error: null }); },
        then(res, rej) { return Promise.resolve({ data: result(), error: null }).then(res, rej); },
      };
      const result = () => {
        let out = q.rows.filter((r) => q.filters.every(([c, v]) => (Array.isArray(v) ? v.includes(r[c]) : r[c] === v)));
        if (q.order.length) out = [...out].sort((x, y) => { for (const c of q.order) { if (x[c] < y[c]) return -1; if (x[c] > y[c]) return 1; } return 0; });
        return q.range ? out.slice(q.range[0], q.range[1] + 1) : out;
      };
      return api;
    },
    rpc: (name, args) => Promise.resolve({ data: rpc[name] ? rpc[name](args) : null, error: null }),
    channel() {
      let first = true;
      const ch = { on: (_t, f, cb) => { handlers.push({ table: f && f.table, primary: first, cb }); first = false; return ch; }, subscribe: () => ch };
      return ch;
    },
    removeChannel() {},
    /* like Supabase, an event goes only to the listeners of its own table (payload.table; the listener's main table when absent) */
    emit: (payload) => handlers.filter((h) => (payload.table ? h.table === payload.table : h.primary)).forEach((h) => h.cb(payload)),
  };
  return client;
}

describe("student lookup", () => {
  it("finds a record from student number + PIN, and rejects a wrong PIN", async () => {
    const key = await recordKey("salt", "2026-00001", "ABC234");
    const db = fakeClient({
      tables: {
        meta: [{ id: 1, title: "T", term: "Term", note: "", salt: "salt", updated: "2026-01-01T00:00:00Z" }],
        sections: [{ id: "a", name: "Section A", term: "2026-2027 1st Semester", subject_code: "IT 101", subjects: { description: "Intro" }, headings: [], instructor: "Dr. X", room_time: "Rm 1", scheme: { categories: [] } }],
      },
      rpc: { get_records: ({ p_keys }) => (p_keys.includes(key) ? [{ key, id: "2026-00001", name: "Ana", sec: "a", s: { q1: 9 }, updated: 1 }] : []) },
    });
    const api = createStudentApi(db);
    const ok = await api.login("2026-00001", "abc234");
    expect(ok.record.name).toBe("Ana");
    expect(ok.section.name).toBe("Section A");
    // the subject is stored once and joined in; the section still looks the way the screens expect
    expect(ok.section).toMatchObject({ term: "2026-2027 1st Semester", subject: { code: "IT 101", desc: "Intro" }, instructor: "Dr. X", roomTime: "Rm 1" });
    expect(ok.meta.updated).toBe(Date.parse("2026-01-01T00:00:00Z"));
    await expect(api.login("2026-00001", "WRONG1")).rejects.toMatchObject({ code: "nomatch" });
  });
  it("acknowledges a grade and rejects an unknown key", async () => {
    const db = fakeClient({ tables: {}, rpc: { acknowledge_grade: ({ p_key }) => (p_key === "good" ? 1234 : null) } });
    const api = createStudentApi(db);
    await expect(api.acknowledge("good")).resolves.toBe(1234);
    await expect(api.acknowledge("bad")).rejects.toMatchObject({ code: "nomatch" });
  });
  it("says grades are not published when there is no salt yet", async () => {
    const db = fakeClient({ tables: { meta: [], sections: [] } });
    await expect(createStudentApi(db).login("1", "2")).rejects.toMatchObject({ code: "notpublished" });
  });
});

describe("listen", () => {
  it("patches a plain table from realtime events", async () => {
    const db = fakeClient({ tables: { quizzes: [{ id: "q1", sec: "a", title: "One", questions: [], published: false, updated: null }] } });
    const seen = [];
    const stop = listen(db, "quizzes", (v) => seen.push(v), () => {});
    await new Promise((r) => setTimeout(r, 0));
    expect(Object.keys(seen.at(-1))).toEqual(["q1"]);
    db.emit({ eventType: "UPDATE", new: { id: "q1", sec: "a", title: "Renamed", questions: [], published: true, updated: null } });
    expect(seen.at(-1).q1).toMatchObject({ title: "Renamed", published: true });
    db.emit({ eventType: "INSERT", new: { id: "q2", sec: "a", title: "Two", questions: [], updated: null } });
    expect(Object.keys(seen.at(-1))).toEqual(["q1", "q2"]);
    db.emit({ eventType: "DELETE", old: { id: "q1" } });
    expect(Object.keys(seen.at(-1))).toEqual(["q2"]);
    stop();
  });
  it("builds the roster and the records from the same enrollments joined with their students", async () => {
    const enr = { login_id: "S1", student_no: "S1", sec: "a", pin: "ABC234", key: "k1", scores: { q1: 1 }, acknowledged: null, emailed: null, updated: null, students: { name: "Ana", email: "ana@example.com" } };
    const db = fakeClient({ tables: { enrollments: [enr] } });
    const roster = [], records = [];
    const stopA = listen(db, "roster", (v) => roster.push(v), () => {});
    const stopB = listen(db, "records", (v) => records.push(v), () => {});
    await new Promise((r) => setTimeout(r, 0));
    expect(roster.at(-1)).toEqual({ S1: { name: "Ana", sec: "a", pin: "ABC234", key: "k1", email: "ana@example.com", emailed: null } });
    expect(records.at(-1)).toEqual({ k1: { id: "S1", name: "Ana", sec: "a", s: { q1: 1 }, updated: null, ack: null } });
    stopA(); stopB();
  });
  it("reads a joined table again when something changes, instead of patching it", async () => {
    const table = [{ login_id: "S1", sec: "a", pin: "P", key: "k1", scores: {}, students: { name: "Ana" } }];
    const db = fakeClient({ tables: { enrollments: table } });
    const seen = [];
    const stop = listen(db, "records", (v) => seen.push(v), () => {});
    await new Promise((r) => setTimeout(r, 0));
    table.push({ login_id: "S2", sec: "a", pin: "P", key: "k2", scores: {}, students: { name: "Ben" } });
    db.emit({ eventType: "INSERT", new: { login_id: "S2" } });   // the event has no student name; the table is read again
    await new Promise((r) => setTimeout(r, 300));
    expect(Object.values(seen.at(-1)).map((r) => r.name)).toEqual(["Ana", "Ben"]);
    stop();
  });
  it("reads again only the rows an event names, and several events share one read", async () => {
    const table = [
      { login_id: "S1", sec: "a", pin: "P", key: "k1", scores: {}, students: { name: "Ana" } },
      { login_id: "S2", sec: "a", pin: "P", key: "k2", scores: {}, students: { name: "Ben" } },
    ];
    const db = fakeClient({ tables: { enrollments: table } });
    const seen = [];
    const stop = listen(db, "records", (v) => seen.push(v), () => {});
    await new Promise((r) => setTimeout(r, 0));
    db.reads.length = 0;
    table[0].scores = { q1: 5 };
    db.emit({ eventType: "UPDATE", new: { key: "k1", login_id: "S1" } });
    db.emit({ eventType: "UPDATE", new: { key: "k1", login_id: "S1" } });
    await new Promise((r) => setTimeout(r, 400));
    expect(db.reads.filter((x) => x[1] === "key")).toEqual([["enrollments", "key", ["k1"]]]);   // one read, for that one row
    expect(db.reads.filter((x) => x[1] === "read")).toHaveLength(1);                           // the table was not read in full
    expect(seen.at(-1).k1.s).toEqual({ q1: 5 });
    expect(seen.at(-1).k2.name).toBe("Ben");
    stop();
  });
  it("notices a changed attempt without live updates, and reads again only the quiz it is in", async () => {
    const row = (quiz_id, key) => ({ quiz_id, key, enrollments: { login_id: key, students: { name: key } } });
    const table = [row("q", "k1"), row("q", "k2"), row("other", "k9")];
    const marks = { q: "1", other: "1" };
    const db = fakeClient({ tables: { quiz_attempts: table }, rpc: { quiz_pulse: () => ({ ...marks }) } });
    db.channel = () => { throw new Error("no live updates here"); };
    const seen = [];
    const stop = listen(db, "attempts", (v) => seen.push(v), () => {});
    await new Promise((r) => setTimeout(r, 20));
    expect(Object.keys(seen.at(-1)).sort()).toEqual(["other|k9", "q|k1", "q|k2"]);
    db.reads.length = 0;
    await new Promise((r) => setTimeout(r, 2100));
    expect(db.reads).toHaveLength(0);          // nothing changed, nothing read
    table.splice(0, 1);
    table.push(row("q", "k3"));
    marks.q = "2";
    await new Promise((r) => setTimeout(r, 2100));
    expect(Object.keys(seen.at(-1)).sort()).toEqual(["other|k9", "q|k2", "q|k3"]);
    expect(db.reads.filter((x) => x[1] === "quiz_id")).toEqual([["quiz_attempts", "quiz_id", ["q"]]]);
    table.splice(0, table.length, row("other", "k9"));
    delete marks.q;                            // the last attempt of a quiz was removed
    await new Promise((r) => setTimeout(r, 2100));
    expect(Object.keys(seen.at(-1))).toEqual(["other|k9"]);
    stop();
  }, 15000);
  it("reads the whole table when a student or subject changes, or an event does not say which row", async () => {
    const table = [{ login_id: "S1", sec: "a", pin: "P", key: "k1", scores: {}, students: { name: "Ana" } }];
    const db = fakeClient({ tables: { enrollments: table } });
    const seen = [];
    const stop = listen(db, "roster", (v) => seen.push(v), () => {});
    await new Promise((r) => setTimeout(r, 0));
    db.reads.length = 0;
    table[0].students = { name: "Anna" };
    db.emit({ eventType: "UPDATE", new: { student_no: "S1" }, table: "students" });   // no login_id on the event
    await new Promise((r) => setTimeout(r, 400));
    expect(db.reads.filter((x) => x[1] === "read")).toHaveLength(1);
    expect(db.reads.filter((x) => x[1] === "login_id")).toHaveLength(0);
    expect(seen.at(-1).S1.name).toBe("Anna");
    stop();
  });
  it("reports a failed read and recovers on the next refresh", async () => {
    let fail = true;
    const table = [{ login_id: "S1", sec: "a", pin: "P", key: "k1", scores: {}, students: { name: "Ana" } }];
    const db = fakeClient({ tables: { enrollments: table } });
    const real = db.from;
    db.from = (t) => { const a = real(t); const then = a.then; a.then = (res, rej) => (fail ? Promise.resolve({ data: null, error: { message: "boom" } }).then(res, rej) : then(res, rej)); return a; };
    const seen = [], errors = [];
    const stop = listen(db, "roster", (v) => seen.push(v), (e) => errors.push(e));
    await new Promise((r) => setTimeout(r, 0));
    expect(errors).toHaveLength(1);
    expect(seen).toHaveLength(0);
    fail = false;
    db.emit({ eventType: "UPDATE", new: { login_id: "S1" } });
    await new Promise((r) => setTimeout(r, 400));
    expect(seen.at(-1).S1.name).toBe("Ana");
    stop();
  });
  it("reads a table longer than one page in pages, in order, so no row is lost", async () => {
    const table = Array.from({ length: 1230 }, (_, i) => ({ login_id: "S" + String(i).padStart(4, "0"), sec: "a", pin: "P", key: "k" + i, scores: {}, students: { name: "N" + i } }));
    const db = fakeClient({ tables: { enrollments: table } });
    const seen = [];
    const stop = listen(db, "roster", (v) => seen.push(v), () => {});
    await new Promise((r) => setTimeout(r, 20));
    expect(Object.keys(seen.at(-1))).toHaveLength(1230);
    expect(db.reads.filter((x) => x[1] === "range").map((x) => [x[2], x[3]])).toEqual([[0, 499], [500, 999], [1000, 1499]]);
    stop();
  });
  it("reads a table of exactly one page, and an empty one, without losing or inventing rows", async () => {
    const { readPages, PAGE } = await import("../src/lib/db.js");
    const rows = Array.from({ length: PAGE }, (_, i) => ({ id: i }));
    const db = fakeClient({ tables: { t: rows, e: [] } });
    const build = (t) => () => db.from(t).select("*");
    expect(await readPages(build("t"), ["id"])).toHaveLength(PAGE);   // a full page is followed by one more read, which is empty
    expect(await readPages(build("e"), ["id"])).toEqual([]);
  });
  it("stops and reports when a page fails", async () => {
    const { readPages } = await import("../src/lib/db.js");
    const bad = () => ({ select() { return this; }, order() { return this; }, range: () => Promise.resolve({ data: null, error: { message: "boom" } }) });
    await expect(readPages(() => bad(), ["id"])).rejects.toMatchObject({ message: "boom" });
  });
  it("serves the roster and the records from one read of enrollments", async () => {
    const enr = { login_id: "S1", student_no: "S1", sec: "a", pin: "ABC234", key: "k1", scores: { q1: 1 }, acknowledged: null, emailed: null, updated: null, students: { name: "Ana", email: "ana@example.com" } };
    const db = fakeClient({ tables: { enrollments: [enr] } });
    const roster = [], records = [];
    const { listenEnrollments } = await import("../src/lib/db.js");
    const stop = listenEnrollments(db, (v) => roster.push(v), (v) => records.push(v), () => {});
    await new Promise((r) => setTimeout(r, 20));
    expect(roster.at(-1)).toEqual({ S1: { name: "Ana", sec: "a", pin: "ABC234", key: "k1", email: "ana@example.com", emailed: null } });
    expect(records.at(-1)).toEqual({ k1: { id: "S1", name: "Ana", sec: "a", s: { q1: 1 }, updated: null, ack: null } });
    expect(db.reads.filter((x) => x[0] === "enrollments" && x[1] === "read")).toHaveLength(1);   // one read, not two
    db.reads.length = 0;
    enr.scores = { q1: 9 };
    db.emit({ eventType: "UPDATE", new: { login_id: "S1", key: "k1" } });
    await new Promise((r) => setTimeout(r, 400));
    expect(db.reads.filter((x) => x[1] === "login_id")).toEqual([["enrollments", "login_id", ["S1"]]]);   // and only that row again
    expect(records.at(-1).k1.s).toEqual({ q1: 9 });
    stop();
  });
  it("saves a section through save_sections, without its count or owner", async () => {
    const { saveSection } = await import("../src/lib/db.js");
    const calls = [];
    const db = { rpc: (name, args) => { calls.push([name, args]); return Promise.resolve({ data: null, error: null }); } };
    await saveSection(db, "a", { name: "A", count: 3, owner: "u1", term: "T", subject: { code: "X", desc: "D" }, scheme: { categories: [] } });
    expect(calls).toEqual([["save_sections", { p_rows: [{ id: "a", name: "A", term: "T", subject: { code: "X", desc: "D" }, scheme: { categories: [] } }] }]]);
  });
});

describe("instructor check", () => {
  it("is true only for users listed in admins", async () => {
    const db = fakeClient({ tables: { admins: [{ user_id: "u1" }] } });
    expect(await isTeacher(db, { id: "u1" })).toBe(true);
    expect(await isTeacher(db, { id: "u2" })).toBe(false);
  });
});

describe("sign-in errors", () => {
  it("explains the common Supabase auth failures", () => {
    expect(describeAuthError({ code: "invalid_credentials" }, false)).toMatch(/Wrong email or password/);
    expect(describeAuthError({ code: "email_not_confirmed" }, false)).toMatch(/confirm/i);
    expect(describeAuthError({ code: "user_already_exists" }, true)).toMatch(/already exists/);
    expect(describeAuthError({ code: "weak_password" }, true)).toMatch(/at least 6/);
    expect(describeAuthError({ name: "AuthRetryableFetchError", message: "Failed to fetch" }, false)).toMatch(/Network/);
    expect(describeAuthError({ code: "invalid_credentials" }, true)).toMatch(/^Registration failed/);
  });
});

describe("bulk operations", () => {
  const rpcLog = () => {
    const calls = [];
    return { calls, db: { rpc: (name, args) => { calls.push([name, args]); return Promise.resolve({ data: null, error: null }); } } };
  };
  it("clearSectionScores blanks scores for one section only and keeps PINs", async () => {
    const { clearSectionScores } = await import("../src/lib/db.js");
    const { calls, db } = rpcLog();
    const roster = {
      S1: { name: "Ana", sec: "a", pin: "111111", key: "k1" },
      S2: { name: "Ben", sec: "b", pin: "222222", key: "k2" },
      S3: { name: "Cy", sec: "a", pin: "333333", key: "k3" },
    };
    expect(await clearSectionScores(db, "a", roster)).toBe(2);
    expect(calls).toHaveLength(2);
    expect(calls[0]).toEqual(["clear_quiz_attempts", { p_sec: "a" }]);   // quiz attempts go too, so quizzes can be retaken
    expect(calls[1][0]).toBe("upsert_students");
    expect(calls[1][1].p_rows).toEqual([
      { id: "S1", name: "Ana", sec: "a", pin: "111111", key: "k1", s: {} },
      { id: "S3", name: "Cy", sec: "a", pin: "333333", key: "k3", s: {} },
    ]);
  });
  it("removeStudents sends big lists in chunks", async () => {
    const { removeStudents } = await import("../src/lib/db.js");
    const { calls, db } = rpcLog();
    const list = Array.from({ length: 450 }, (_, i) => ({ id: "S" + i, key: "k" + i }));
    expect(await removeStudents(db, list)).toBe(450);
    expect(calls.map((c) => c[1].p_rows.length)).toEqual([200, 200, 50]);
  });
});

describe("students shared by two instructors", () => {
  it("gives the new enrollment its own row id (and so its own key and PIN) when another instructor already uses the plain one", async () => {
    const { addStudent } = await import("../src/lib/db.js");
    const calls = [];
    const db = { rpc: (name, args) => { calls.push([name, args]); return Promise.resolve({ data: name === "taken_login_ids" ? ["2026-00001"] : null, error: null }); } };
    const r = await addStudent(db, { salt: "salt" }, { id: "2026-00001", name: "Ana", sec: "mine" }, {});
    expect(r.id).toBe("2026-00001@mine");
    expect(r.no).toBe("2026-00001");
    const row = calls.find((c) => c[0] === "upsert_students")[1].p_rows[0];
    expect(row).toMatchObject({ id: "2026-00001@mine", name: "Ana", sec: "mine" });
    // a free number keeps the plain row id
    const free = { rpc: (name, args) => { calls.push([name, args]); return Promise.resolve({ data: null, error: null }); } };
    expect((await addStudent(free, { salt: "salt" }, { id: "2026-00002", name: "Ben", sec: "mine" }, {})).id).toBe("2026-00002");
  });
});

describe("one PIN for all of a student's instructors", () => {
  const make = (pins, extra = {}) => {
    const calls = [];
    const db = { from: () => ({ upsert: async () => ({ data: null, error: null }) }), rpc: async (name, args) => {
      calls.push([name, args]);
      if (name === "student_pins") return pins === "missing" ? { data: null, error: { code: "PGRST202", message: "no function" } } : pins === "down" ? { data: null, error: { code: "500", message: "down" } } : { data: pins, error: null };
      return { data: name === "taken_login_ids" ? extra.taken || [] : null, error: null };
    } };
    return { db, calls, sent: (n) => calls.filter((c) => c[0] === n).map((c) => c[1].p_rows).flat() };
  };
  it("adding or importing a student uses the PIN they already have with another instructor", async () => {
    const { addStudent } = await import("../src/lib/db.js");
    const had = [{ no: "S1", pin: "AAA111", mixed: false, ids: null }];
    const one = make(had, { taken: ["S1"] });
    expect(await addStudent(one.db, { salt: "salt" }, { id: "S1", name: "Ana", sec: "c" }, {})).toMatchObject({ id: "S1@c", pin: "AAA111", hadPin: true });
    expect(one.sent("upsert_students")[0].key).toBe(await recordKey("salt", "S1@c", "AAA111"));
    const many = make(had, { taken: ["S1"] });
    await importData(many.db, { sections: [{ id: "c", name: "C", scheme: { categories: [] }, headings: [], count: 1 }], students: [{ id: "S1", name: "Ana", sec: "c", s: {} }] },
      { meta: { salt: "salt" }, sections: {}, roster: {}, details: {}, term: "2026-2027 1st Semester", taken: new Set() });
    expect(many.sent("upsert_students")[0]).toMatchObject({ pin: "AAA111" });
    const fresh = await addStudent(make([]).db, { salt: "salt" }, { id: "S9", name: "New", sec: "c" }, {});
    expect(fresh.hadPin).toBe(false);
    await expect(addStudent(make("down").db, { salt: "salt" }, { id: "S1", name: "Ana", sec: "c" }, {})).rejects.toBeTruthy();   // never a second PIN because of an error
  });
  it("does not learn the PIN of another instructor's student: the class gets its own and waits for the student", async () => {
    const { addStudent, addedText } = await import("../src/lib/db.js");
    const theirs = [{ no: "S1", pin: null, mixed: false, ids: null }];
    const one = make(theirs, { taken: ["S1"] });
    const r = await addStudent(one.db, { salt: "salt" }, { id: "S1", name: "Ana", sec: "c" }, {});
    expect(r).toMatchObject({ id: "S1@c", hadPin: false, waiting: true });
    expect(r.pin).toMatch(/^[A-Z2-9]{6}$/);
    expect(addedText(r)).toMatch(/asked if the class is theirs/);
    const many = make(theirs, { taken: ["S1"] });
    const done = await importData(many.db, { sections: [{ id: "c", name: "C", scheme: { categories: [] }, headings: [], count: 1 }], students: [{ id: "S1", name: "Ana", sec: "c", s: {} }] },
      { meta: { salt: "salt" }, sections: {}, roster: {}, details: {}, term: "2026-2027 1st Semester", taken: new Set() });
    expect(done).toMatchObject({ created: 1, waiting: 1 });
    expect(many.sent("upsert_students")[0].keep).toBe(true);   // blank cells keep the scores
  });
  it("a reset makes the key of every class, and still works before the SQL is run", async () => {
    const { resetPin } = await import("../src/lib/db.js");
    const t = make([{ no: "S1", pin: "AAA111", mixed: false, ids: ["S1", "S1@c"] }]);
    const pin = await resetPin(t.db, { salt: "salt" }, "S1@c", { key: "old" });
    expect(t.sent("set_student_pins")).toEqual([{ no: "S1", pin, rows: [{ id: "S1", key: await recordKey("salt", "S1", pin) }, { id: "S1@c", key: await recordKey("salt", "S1@c", pin) }] }]);
    const old = make("missing");
    await resetPin(old.db, { salt: "salt" }, "S1", { key: "old" });
    expect(old.calls.map((c) => c[0])).toContain("reset_pin");
  });
});

describe("importing as an instructor who does not manage the portal", () => {
  const parsed = { sections: [{ id: "s1", name: "BSIT 1-A", scheme: { categories: [] }, headings: [], count: 1 }], students: [{ id: "2026-00009", name: "Gia", sec: "s1", s: {} }] };
  const run = async (manager, meta) => {
    const calls = [];
    const db = { from: (t) => ({ upsert: async (row) => { calls.push([t, row]); return { data: null, error: null }; } }), rpc: async (name) => { calls.push([name]); return { data: name === "taken_login_ids" ? [] : null, error: null }; } };
    const result = await importData(db, parsed, { meta, sections: {}, roster: {}, details: { title: "Mine", term: "", note: "" }, term: "2026-2027 1st Semester", taken: new Set(), manager });
    return { calls: calls.map(([n]) => n), result };
  };
  it("adds their sections and students and leaves the shared settings alone", async () => {
    const { calls, result } = await run(false, { salt: "salt" });
    expect(calls).toEqual(expect.arrayContaining(["save_sections", "upsert_students"]));
    expect(calls).not.toContain("meta");
    expect(result.created).toBe(1);
    expect((await run(true, { salt: "salt" })).calls).toContain("meta");
  });
  it("stops before writing anything when the portal has no salt, instead of making up another one", async () => {
    await expect(run(false, {})).rejects.toThrow(/manager/i);
  });
});
