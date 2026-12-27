import React, { useCallback, useEffect, useMemo, useState } from "react";
import Icon from "../Icon.jsx";
import TableBox from "../TableBox.jsx";
import { Tab, TabPanel, Tabs } from "../Tabs.jsx";
import Icon3D from "../Icon3D.jsx";
import Siklab, { Empty, Loading } from "../Siklab.jsx";
import Busy from "../Busy.jsx";
import { Badge, Seal } from "../Shape.jsx";
import ProfilePicture from "./ProfilePicture.jsx";
import { ask, dismissDialogs, tellFailed } from "../Dialog.jsx";
import GetStarted, { tourSeen } from "../GetStarted.jsx";
import { getDb } from "../supabase.js";
import { createStudentApi } from "../lib/db.js";
import { computeGrade, hasValue, inRecordOrder, isNum, usableScale } from "../lib/grading.js";
import { fmt2, fmtNum, fmtDate } from "../lib/util.js";
import { studentNo } from "../lib/keys.js";
import { termOf } from "../lib/terms.js";
import { clearSession, readSession, saveSession, watchIdle } from "../lib/studentSession.js";
import ShareGrade from "./ShareGrade.jsx";
import QuizPanel from "./QuizPanel.jsx";
import RememberMe, { remember, remembered } from "../RememberMe.jsx";

const WHO = "remember-student";

const ERRORS = {
  nomatch: "We couldn't find a record with that student number and PIN. Check both and try again.",
  notpublished: "Grades have not been published yet. Please check back later.",
  timeout: "The connection timed out. Check your internet and try again.",
};

const TABS = [
  ["summary", "Summary", "summary"],
  ["scores", "Scores", "scores"],
  ["scale", "Grade scale", "scale"],
];

/* Same frame as the instructor page: header with the logo, tab bar, then cards and grid tables. */
export function GradeView({ data, onRefresh, onLogout, onAcknowledge, onSwitch = () => {}, busy, initialTab = "summary", quizApi, onQuizSubmitted, photo, onPhoto, onTour }) {
  const { record, section, meta } = data;
  const [tab, setTab] = useState(initialTab);
  const [sharing, setSharing] = useState(false);
  const [inQuiz, setInQuiz] = useState(false);   // a quiz is being answered: nothing here may close it before it is submitted
  const view = useMemo(() => {
    if (!section || !section.scheme) return null;
    const ordered = inRecordOrder(section).scheme;   // Activities, Quizzes, Project, Attendance, Midterm, Final
    return { grade: computeGrade(ordered, record.s), scheme: ordered };
  }, [record, section]);

  const acknowledge = async () => {
    const g = view.grade;
    if (await ask({ title: "Acknowledge your grade?",
      text: "Your final grade is " + fmt2(g.total) + ", equivalent " + g.equiv.toFixed(2) + " (" + g.remarks + ").\n\nBy continuing, you tell your instructor that you agree with it and it is ready for posting. You cannot undo this yourself. If something looks wrong, talk to your instructor first.",
      confirm: "Yes, I agree", cancel: "Go back", icon: "done" })) onAcknowledge();
  };

  return (
    <main className="shell wide mid with-dock">
      <header className="topbar">
        <div className="brand">
          <ProfilePicture photo={photo} onChange={onPhoto} />
          <div>
            <h1>{meta.title || "ALAB Student Portal"}</h1>
            <p className="muted small">{[record.name, studentNo(record.id)].filter(Boolean).join(" · ")}{section ? " · " + termOf(section) : meta.term ? " · " + meta.term : ""}</p>
          </div>
        </div>
        <div className="row">
          {data.others && data.others.length > 1 && (
            <label className="inline">Section
              <select value={data.key} disabled={busy || inQuiz} onChange={(e) => onSwitch(e.target.value)} aria-label="Section">
                {data.others.map((o) => <option key={o.key} value={o.key}>{(o.section && o.section.term ? o.section.term + " · " : "") + (o.section && o.section.subject && o.section.subject.code ? o.section.subject.code + " · " : "") + ((o.section && o.section.name) || o.record.sec)}</option>)}
              </select>
            </label>
          )}
          <button className="btn ghost" onClick={onRefresh} disabled={busy || inQuiz}><Icon name="refresh" /> {busy ? "Refreshing…" : "Refresh"}</button>
          <button className="btn ghost" onClick={onLogout} disabled={inQuiz}><Icon name="logout" /> Sign out</button>
        </div>
      </header>
      <Tabs className="tabs dock" label="Your class record">
        {(quizApi ? [...TABS, ["quizzes", "Quizzes", "quiz"]] : TABS).map(([id, label, icon]) => (
          <Tab key={id} id={id} on={tab === id} onPick={setTab} locked={inQuiz}><Icon3D name={icon} on={tab === id} /> {label}</Tab>
        ))}
      </Tabs>
      {inQuiz && <p className="muted small quiz-locked"><Icon name="lock" size={16} /> The rest of the portal opens again after you submit your quiz.</p>}
      <TabPanel id={tab}>

      {tab === "quizzes" && quizApi && <QuizPanel quizApi={quizApi} quizKey={data.key} onSubmitted={onQuizSubmitted} onOpen={setInQuiz} />}

      {tab === "summary" && (
        <div className={"overview" + (view ? "" : " plain")}>
          {view && (
            view.grade.pending
              ? <Badge label="Final grade" word={view.grade.status}>{view.grade.mark ? "Your final exam is marked " + view.grade.mark + ", so there is no final grade. Talk to your instructor about it." : "The final exam has not been recorded yet."}</Badge>
              : <Badge label="Final grade" value={fmt2(view.grade.total)}><strong>{view.grade.remarks}</strong>, equivalent <strong>{view.grade.equiv.toFixed(2)}</strong></Badge>
          )}

          {!view ? (
            <Empty>Your section's grading details are not available yet.</Empty>
          ) : (
            <section className="points">
              <h2>Points earned</h2>
              <ul className="tiles">
                {view.grade.cats.map((c) => (
                  <li className="point" key={c.id}>
                    <span>{c.title}</span>
                    <span><strong className="point-value">{fmt2(c.pts)}</strong> / {fmtNum(c.weight)}</span>
                    {c.entered < c.count && <span className="small">{c.entered} of {c.count} recorded</span>}
                  </li>
                ))}
              </ul>
              <p className="point-total">{view.grade.pending ? "Total so far" : "Total"} <strong>{fmt2(view.grade.total)}</strong> / {fmtNum(view.grade.cats.reduce((a, c) => a + c.weight, 0))}</p>
            </section>
          )}

          {/* one block for both: on wide screens the layout has a single place under the grade */}
          {view && !view.grade.pending && (onAcknowledge || view.grade.remarks === "Passed") && (
            <section className="ack">
              {onAcknowledge && (record.ack ? (
                <p className="ok" role="status"><Icon name="check" /> You acknowledged your grade on {fmtDate(record.ack)}.</p>
              ) : (
                <>
                  <button type="button" className="btn cta" onClick={acknowledge} disabled={busy}><Icon name="check" size={22} /> I acknowledge my grade</button>
                  <p className="muted small">Press the button once you have reviewed your grade and agree with it. Your instructor will see that it is ready for posting.</p>
                </>
              ))}
              {view.grade.remarks === "Passed" && <button type="button" className="btn share-open" onClick={() => setSharing(true)}><Icon name="share" /> Share my grade</button>}
            </section>
          )}
          {sharing && view && <ShareGrade record={record} section={section} grade={view.grade} photo={photo} onClose={() => setSharing(false)} />}

          <section className="card about">
            <h2>{record.name}</h2>
            <dl className="facts">
              <div><dt>Student no.</dt><dd>{studentNo(record.id)}</dd></div>
              {section && <div><dt>Semester</dt><dd>{termOf(section)}</dd></div>}
              <div><dt>Section</dt><dd>{(section && section.name) || record.sec}</dd></div>
              {section && section.subject && (section.subject.code || section.subject.desc) && (
                <div><dt>Subject</dt><dd>{[section.subject.code, section.subject.desc].filter(Boolean).join(" – ")}</dd></div>
              )}
              {section && section.instructor && <div><dt>Instructor</dt><dd>{section.instructor}</dd></div>}
              {section && section.roomTime && <div><dt>Room / time</dt><dd>{section.roomTime}</dd></div>}
            </dl>
            {record.updated && <p className="muted small">Last updated {fmtDate(record.updated)}</p>}
            {onTour && <button type="button" className="btn small" onClick={onTour}><Icon name="eye" /> Take the tour</button>}
          </section>
        </div>
      )}

      {tab === "scores" && (!view ? (
        <Empty>Your section's grading details are not available yet.</Empty>
      ) : (
        <div className="score-list">
          {view.scheme.categories.map((c) => (
            <section className="card flush" key={c.id}>
              <TableBox label={c.title + " scores"}>
                  <thead><tr><th>{c.title} ({fmtNum(c.weight)}%)</th><th className="num">Score</th><th className="num">Max</th></tr></thead>
                  <tbody>
                    {(c.items || []).map((i) => {
                      const v = record.s && record.s[i.k];
                      return (
                        <tr key={i.k}>
                          <td>{i.label}</td>
                          <td className="num">{hasValue(v) ? (isNum(v) ? fmtNum(v) : v) : <span className="muted">–</span>}</td>
                          <td className="num">{fmtNum(i.max)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </TableBox>
            </section>
          ))}
        </div>
      ))}

      {tab === "scale" && (!view ? (
        <Empty>Your section's grading details are not available yet.</Empty>
      ) : (
        <section className="card flush">
          {view.scheme.scaleNote && <p className="muted small card-note" style={{ margin: "14px 0 12px" }}>{view.scheme.scaleNote}</p>}
          <TableBox label="Grade scale">
              <thead><tr><th>Range</th><th className="num">Equivalent</th></tr></thead>
              <tbody>
                {[...usableScale(view.scheme.scale)].sort((a, b) => b.min - a.min).map((r) => (
                  <tr key={r.min} className={r.eq === view.grade.equiv && !view.grade.pending ? "hl" : ""}>
                    <td>{r.range}{r.eq === view.grade.equiv && !view.grade.pending && <span className="sr-only"> (your grade)</span>}</td><td className="num">{r.eq.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </TableBox>
        </section>
      ))}
      </TabPanel>
      {meta.note && <p className="muted small note">{meta.note}</p>}
    </main>
  );
}

export default function StudentPortal() {
  const api = useMemo(() => createStudentApi(getDb()), []);
  const [id, setId] = useState(() => remembered(WHO));
  const [keep, setKeep] = useState(() => !!remembered(WHO));
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [what, setWhat] = useState("Please wait…");   // what the wait box says
  const [error, setError] = useState("");
  const [data, setData] = useState(null);
  const [saved] = useState(readSession);                                // signed in before a refresh
  const [back, setBack] = useState(saved ? "loading" : "");             // "loading", "failed" (no connection) or "" (done)
  const [startTab, setStartTab] = useState(saved && saved.quiz ? "quizzes" : "summary");   // refreshed during a quiz: back to it
  const [photo, setPhoto] = useState(undefined);   // see ProfilePicture; it belongs to the student, so it is the same in every section
  const photoKey = data && data.key;
  const [tour, setTour] = useState(false);
  const signedIn = !!data;
  useEffect(() => { if (signedIn && !tourSeen()) setTour(true); }, [signedIn]);   // only right after signing in, so never during a quiz
  useEffect(() => {
    if (!photoKey) { setPhoto(undefined); return undefined; }
    let alive = true;
    api.photo(photoKey).then((p) => { if (alive) setPhoto(p); });
    return () => { alive = false; };
  }, [api, photoKey]);

  const restore = useCallback(async () => {
    setBack("loading");
    try {
      setData(await api.restore(saved.keys, saved.key));
      setBack("");
    } catch (e) {
      if (e.code !== "nomatch") return setBack("failed");   // the sign-in is still good: only the connection is not
      clearSession();
      setError("Please sign in again. Your PIN or your section may have changed.");
      setBack("");
    }
    return undefined;
  }, [api, saved]);
  useEffect(() => { if (saved) restore(); }, [restore, saved]);
  useEffect(() => { if (data) saveSession(data.key, data.others && data.others.length ? data.others.map((o) => o.key) : [data.key]); }, [data]);

  const run = async (fn, label = "Please wait…") => {
    setWhat(label);
    setBusy(true);
    setError("");
    try {
      setData(await fn());
    } catch (e) {
      const why = ERRORS[e.code] || "Something went wrong. Please try again.";
      setError(why);
      if (data) tellFailed("That did not work", { message: why });   // on the sign-in card the message is right above the button
      if (e.code === "nomatch" && data) { clearSession(); setData(null); }
    } finally {
      setBusy(false);
    }
  };

  /* Another instructor added this student to a class: it opens, and that instructor sees the PIN, only after the student says it is theirs. */
  const askWaiting = async (found) => {
    const keys = found.others.map((o) => o.key);
    let next = found;
    for (const w of found.waiting || []) {
      const x = w.section, name = [x.subject && x.subject.code, x.name].filter(Boolean).join(" · ");
      setBusy(false);
      const yes = await ask({ title: "Is " + name + " your class?",
        text: (x.instructor || "An instructor") + " added you to it. If you say yes, your PIN opens this class too, and its instructor can see and reset your PIN.\n\nIf it is not your class, choose Not now and tell your own instructor.",
        confirm: "Yes, it is mine", cancel: "Not now", icon: "key" });
      setBusy(true);
      if (!yes) continue;
      try {
        await api.confirmClass(keys, w);
        keys.push(w.key);
        next = await api.restore(keys, found.key);
      } catch (e) { tellFailed("The class was not added", { message: (ERRORS[e.code] && e.code !== "nomatch" ? ERRORS[e.code] : "Something went wrong.") + " You will be asked again the next time you sign in." }); }
    }
    return next;
  };

  const submit = (e) => {
    e.preventDefault();
    if (!id.trim() || !pin.trim()) return setError("Enter your student number and PIN.");
    run(async () => {
      const found = await api.login(id, pin);
      remember(WHO, keep, id.trim());
      return askWaiting(found);
    }, "Signing you in…");
  };

  // a student in several sections: keep the list for the switcher, and refresh this section's entry in it
  const keepOthers = (next) => ({ ...next, others: ((data && data.others) || []).map((o) => (o.key === next.key ? { ...o, record: next.record, section: next.section } : o)) });

  const logout = useCallback((why) => {
    clearSession();
    setData(null);
    setBack("");
    setStartTab("summary");
    setPin("");
    if (!keep) setId("");
    setError(typeof why === "string" ? why : "");
  }, [keep]);
  useEffect(() => {
    if (!signedIn) return undefined;
    return watchIdle(() => { dismissDialogs(); logout("You were signed out after 30 minutes without activity."); });
  }, [signedIn, logout]);

  const quizApi = useMemo(() => data && ({
    list: () => api.quizzes(data.key),
    start: (qid) => api.startQuiz(data.key, qid),
    submit: (qid, answers) => api.submitQuiz(data.key, qid, answers),
    save: (qid, answers, rev) => api.saveQuizDraft(data.key, qid, answers, rev),
    review: (qid) => api.reviewQuiz(data.key, qid),
    event: (qid, type) => api.quizEvent(data.key, qid, type),
    leaving: (qid, answered) => api.quizLeaving(data.key, qid, answered),
    status: (qid, answered, away) => api.quizStatus(data.key, qid, answered, away),
  }), [api, data && data.key]); // eslint-disable-line react-hooks/exhaustive-deps

  if (data) {
    return (
      <>
        <Busy show={busy} text={what} />
        {tour && <GetStarted onClose={() => setTour(false)} />}
        {error && <div className="banner" role="alert"><Icon name="alert" /> {error}</div>}
        <GradeView data={data} busy={busy} initialTab={startTab}
          onRefresh={() => run(async () => keepOthers(await api.refresh(data.key)), "Refreshing your grades…")}
          onSwitch={(key) => run(async () => keepOthers(await api.refresh(key)), "Loading that class…")}
          onAcknowledge={() => run(async () => { await api.acknowledge(data.key); return keepOthers(await api.refresh(data.key)); }, "Saving your acknowledgment…")}
          photo={photo} onPhoto={async (next) => { await api.setPhoto(data.key, next); setPhoto(next); }}
          quizApi={quizApi} onTour={() => setTour(true)}
          onQuizSubmitted={() => run(async () => keepOthers(await api.refresh(data.key)), "Updating your grades…")}
          onLogout={logout} />
      </>
    );
  }

  if (back === "loading") return <main className="shell narrow"><Loading>Opening your grades…</Loading></main>;
  if (back === "failed") {
    return (
      <main className="shell narrow">
        <section className="card login">
          <h1>No connection</h1>
          <p role="alert">You are still signed in, but your grades could not be opened. Check your internet and try again.</p>
          <button type="button" className="btn primary" onClick={restore}><Icon name="refresh" /> Try again</button>
          <button type="button" className="btn" onClick={logout}><Icon name="logout" /> Sign out</button>
        </section>
      </main>
    );
  }

  return (
    <main className="shell narrow">
      <Busy show={busy} text={what} />
      {tour && <GetStarted onClose={() => setTour(false)} />}
      <form className="card login" onSubmit={submit}>
        <div className="login-mark"><Seal className="large" /><Siklab pose="wave" size={112} /></div>
        <h1>ALAB Student Portal</h1>
        <p className="muted intro">Enter your student number and the PIN your instructor gave you.</p>
        <label>
          <Icon name="user" /> Student number
          <input value={id} onChange={(e) => setId(e.target.value)} autoComplete="username" autoCapitalize="characters" inputMode="text" placeholder="e.g. 2026-00001" />
        </label>
        <label>
          <Icon name="key" /> PIN
          <input value={pin} onChange={(e) => setPin(e.target.value)} type="password" autoComplete="current-password" placeholder="6-character PIN" />
        </label>
        <RememberMe on={keep} onChange={setKeep}>Only your student number is saved, not your PIN. Best for your own device.</RememberMe>
        {error && <p className="error" role="alert"><Icon name="alert" /> {error}</p>}
        <button className="btn primary" disabled={busy}><Icon name="login" /> {busy ? "Signing in…" : "Sign in"}</button>
        <p className="muted login-note">Your grades are private, so keep your PIN to yourself. <a href="/privacy" target="_blank" rel="noopener">Privacy Notice<span className="sr-only"> (opens in a new tab)</span></a></p>
        <div className="login-more">
          <button type="button" className="btn" onClick={() => setTour(true)}><Icon name="eye" /> Take the tour</button>
          <a className="btn" href="/teacher"><Icon name="user" /> Instructor</a>
        </div>
      </form>
    </main>
  );
}
