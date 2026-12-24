import React, { useEffect, useState } from "react";
import Icon from "../../Icon.jsx";
import TableBox from "../../TableBox.jsx";
import { Empty } from "../../Siklab.jsx";
import Icon3D from "../../Icon3D.jsx";
import { Badge } from "../../Shape.jsx";
import { buildDashboard } from "../../lib/quizDashboard.js";
import { fmtClock } from "../../lib/quiz.js";
import { clockOffset, listen } from "../../lib/db.js";

const pct = (v) => (v == null ? "—" : Math.round(v) + "%");

/* A thin single-colour bar with its value written beside it (the number carries the meaning, the bar helps compare). */
function Meter({ value, text }) {
  return (
    <span className="meter">
      <span className="meter-track" aria-hidden="true"><span style={{ width: Math.max(0, Math.min(100, value || 0)) + "%" }} /></span>
      <span className="meter-text">{text}</span>
    </span>
  );
}

/* Icons are decoration beside a text label, never the only way to tell what something is. */
const REASON_ICON = { warning: "flag", late: "clock", unsubmitted: "hourglass" };
const Th = ({ icon, children, num }) => <th className={num ? "num" : undefined}><Icon name={icon} size={14} /> {children}</th>;

function Tile({ icon, label, value, note }) {
  return (
    <div className="stat-tile">
      <Icon3D name={icon} size={52} />
      <span className="stat-label">{label}</span>
      <strong className="stat-value">{value}</strong>
      <span className="stat-note">{note}</span>
    </div>
  );
}

const STATUS = {
  away: { icon: "alert", text: "Off the page" },
  silent: { icon: "hourglass", text: "Away or offline" },
  here: { icon: "eye", text: "On the quiz" },
};

/* What the open quiz pages report, live. Listens only while someone is taking a quiz. Stays empty when the database does not have
   the LIVE STATUS part of supabase/schema.sql yet: the rest of the dashboard works without it. */
function usePresence(db, on) {
  const [presence, setPresence] = useState({});
  const [offset, setOffset] = useState(0);
  useEffect(() => {
    if (!on || !db || !db.channel) return undefined;
    let alive = true;
    clockOffset(db).then((ms) => { if (alive) setOffset(ms); });
    const stop = listen(db, "presence", setPresence, () => {}, 1500);   // read often too, in case live updates are slow or missing: the rows are few and tiny
    return () => { alive = false; stop(); };
  }, [db, on]);
  return { presence, offset };
}

function Live({ live, open }) {
  const count = (status) => live.filter((a) => a.status === status).length;
  const known = live.some((a) => a.status !== "unknown");
  return (
    <section className="card flush" aria-label="Live proctoring">
      <h2 className="card-title"><Icon name="play" size={20} /> Live proctoring</h2>
      {known && <p className="card-note live-counts" role="status">{["away", "silent", "here"].filter(count).map((s) => <span className="reason" key={s}><Icon name={STATUS[s].icon} size={16} /> <strong>{count(s)}</strong> {STATUS[s].text.toLowerCase()}</span>)}</p>}
      <p className="muted small card-note">Updates by itself. "Away or offline" means the quiz page has gone quiet: many phones stop it the moment the student leaves or locks the screen, and lost internet looks the same. Neither it nor "Off the page" is proof of cheating.</p>
      <TableBox label="Quizzes in progress now" className="grid stack">
        <thead><tr><Th icon="user">Student</Th><Th icon="quiz">Quiz</Th><Th icon="eye">Right now</Th><Th icon="check">Answered</Th><Th icon="clock" num>Time left</Th><Th icon="flag" num>Warnings</Th><Th icon="alert">Last warning</Th></tr></thead>
        <tbody>
          {live.map((a) => {
            const s = STATUS[a.status];
            return (
              <tr key={a.quizId + a.key}>
                <td>{a.name}</td><td data-label="Quiz">{open(a.quizId, a.quiz)}</td>
                <td data-label="Right now">{!s ? "—" : <span className={"tag" + (a.status === "away" || a.status === "silent" ? " warn" : a.status === "here" ? " here" : "")}><Icon name={s.icon} size={14} /> {s.text}{a.forMs == null ? "" : " " + fmtClock(a.forMs)}</span>}</td>
                <td data-label="Answered">{a.answered == null ? "—" : <Meter value={a.questions ? (a.answered / a.questions) * 100 : 0} text={a.answered + " / " + a.questions} />}</td>
                <td className="num" data-label="Time left">{a.leftMs == null ? "no limit" : fmtClock(a.leftMs)}</td>
                <td className="num" data-label="Warnings">{a.violations}{a.limit ? " / " + a.limit : ""}</td>
                <td data-label="Last warning">{a.last ? a.last.what + ", " + new Date(a.last.t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "—"}</td>
              </tr>
            );
          })}
        </tbody>
      </TableBox>
    </section>
  );
}

export default function QuizDashboard({ db, quizzes, attempts, students, onOpenQuiz }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 2000);   // keeps "time left" moving between database updates
    return () => clearInterval(t);
  }, []);
  const ids = new Set(quizzes.map(([id]) => id));
  const { presence, offset } = usePresence(db, Object.values(attempts || {}).some((a) => !a.submitted && ids.has(a.quizId)));
  // a submit or a new attempt arrives with new data: measure it against the current time
  useEffect(() => { setNow(Date.now()); }, [attempts, quizzes, presence]);
  const d = buildDashboard({ quizzes, attempts, students, presence, now: now + offset });
  const t = d.totals;
  const open = (id, title) => <button type="button" className="linklike" onClick={() => onOpenQuiz(id)}>{title || "Untitled quiz"}</button>;

  if (!quizzes.length) return <Empty>No quizzes in this section yet. Press "New quiz" to build one; its results will show up here.</Empty>;

  return (
    <div aria-label="Quiz dashboard" role="region">
      <div className="lead">
      <Badge label="Average score" value={pct(t.average)}>{t.average == null ? "no on-time submissions yet" : "on-time submissions"}</Badge>
      <div className="lead-side">
      <div className="tiles">
        <Tile icon="quiz" label="Published quizzes" value={t.published} note={t.drafts ? t.drafts + " draft" + (t.drafts === 1 ? "" : "s") : "no drafts"} />
        <Tile icon="done" label="Completion" value={pct(t.completion)} note={t.expected ? t.submitted + " of " + t.expected + " submissions" : "nothing to submit yet"} />
        <Tile icon="play" label="Taking a quiz now" value={t.inProgress} note={t.students + " student" + (t.students === 1 ? "" : "s") + " in this section"} />
        <Tile icon="flag" label="To review" value={t.toReview} note="warnings, late or unsubmitted" />
      </div>
      </div>
      </div>

      {d.live.length > 0 && <Live live={d.live} open={open} />}

      <section className="card flush" aria-label="Quizzes at a glance">
        <h2 className="card-title"><Icon name="summary" size={20} /> Quizzes at a glance</h2>
        <TableBox label="Quizzes at a glance" className="grid stack">
            <thead><tr><Th icon="quiz">Quiz</Th><Th icon="done">Submitted</Th><Th icon="play" num>In progress</Th><Th icon="hourglass">Not started</Th><Th icon="star">Average score</Th><Th icon="trend" num>Lowest – highest</Th><Th icon="flag" num>With warnings</Th></tr></thead>
            <tbody>
              {d.rows.map((r) => (
                <tr key={r.id}>
                  <td>{open(r.id, r.title)} <span className="tag"><Icon name={r.published ? "eye" : "note"} size={13} /> {r.published ? "Published" : "Draft"}</span></td>
                  {/* students cannot see a draft, so nobody is "missing" from it */}
                  <td data-label="Submitted">{!r.published && !r.submitted ? "—" : <Meter value={r.expected ? (r.submitted / r.expected) * 100 : 0} text={r.submitted + " / " + r.expected} />}</td>
                  <td className="num" data-label="In progress">{r.inProgress}</td>
                  <td data-label="Not started">
                    {!r.published ? "—" : r.notStarted.length === 0 ? "0" : (
                      <details><summary>{r.notStarted.length} student{r.notStarted.length === 1 ? "" : "s"}</summary><ul className="names">{r.notStarted.map((n, i) => <li key={i}>{n}</li>)}</ul></details>
                    )}
                  </td>
                  <td data-label="Average score">{r.average == null ? "—" : <Meter value={r.average} text={pct(r.average)} />}</td>
                  <td className="num" data-label="Lowest – highest">{r.average == null ? "—" : pct(r.lowest) + " – " + pct(r.highest)}</td>
                  <td className="num" data-label="With warnings">{r.flagged}</td>
                </tr>
              ))}
            </tbody>
          </TableBox>
      </section>

      <section className="card flush" aria-label="Hardest questions">
        <h2 className="card-title"><Icon name="alert" size={20} /> Hardest questions</h2>
        {d.hardest.length === 0 ? <p className="muted small card-note">Appears after the first on-time submission.</p> : (
          <>
            <p className="muted small card-note">The five questions the fewest students got right. A blank answer counts as not right.</p>
            <TableBox label="Hardest questions" className="grid stack">
                <thead><tr><Th icon="quiz">Quiz</Th><th className="num">#</th><Th icon="note">Question</Th><Th icon="check">Answered correctly</Th></tr></thead>
                <tbody>
                  {d.hardest.map((h) => (
                    <tr key={h.quizId + h.number}>
                      <td>{open(h.quizId, h.quiz)}</td><td className="num" data-label="Number">{h.number}</td><td data-label="Question">{h.text}</td>
                      <td data-label="Got it right"><Meter value={h.pct} text={h.pct + "% (" + h.right + " / " + h.taken + ")"} /></td>
                    </tr>
                  ))}
                </tbody>
              </TableBox>
          </>
        )}
      </section>

      <section className="card flush" aria-label="To review">
        <h2 className="card-title"><Icon name="flag" size={20} /> To review</h2>
        {d.review.length === 0 ? <p className="muted small card-note">Nothing to review: no warnings, late or unsubmitted attempts.</p> : (
          <>
            <p className="muted small card-note">A warning is not proof of cheating: a call or a locked screen adds one too. Open the quiz to see the times.</p>
            <TableBox label="Attempts to review" className="grid stack">
                <thead><tr><Th icon="user">Student</Th><Th icon="quiz">Quiz</Th><Th icon="info">What happened</Th></tr></thead>
                <tbody>
                  {d.review.map((a) => (
                    <tr key={a.quizId + a.key}>
                      <td>{a.serious && <Icon name="alert" label="Check first" />} {a.name}</td><td data-label="Quiz">{open(a.quizId, a.quiz)}</td>
                      <td data-label="What happened">{a.reasons.map((reason, i) => <span className="reason" key={reason}><Icon name={REASON_ICON[a.kinds[i]]} size={14} /> {reason}</span>)}</td>
                    </tr>
                  ))}
                </tbody>
              </TableBox>
          </>
        )}
      </section>
    </div>
  );
}
