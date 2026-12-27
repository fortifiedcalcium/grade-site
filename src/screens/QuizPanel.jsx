import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Icon from "../Icon.jsx";
import { Empty } from "../Siklab.jsx";
import Busy from "../Busy.jsx";
import { ask, dismissDialogs, tell } from "../Dialog.jsx";
import { answerLabel, fmtClock, presentQuestions } from "../lib/quiz.js";
import { fmtNum } from "../lib/util.js";
import { draftName, readDraft, removeDraft, restoreDraft, writeDraft } from "../lib/quizDraft.js";
import { holdForQuiz } from "../lib/studentSession.js";

const ERR = {
  timeout: "The connection timed out. Check your internet and try again.",
  P0001: "You already submitted this quiz.",
  P0002: "This quiz is not available.",
};
const errText = (e) => ERR[e && e.code] || ERR[e && e.message] || "Something went wrong. Please try again.";

/* The outcome of a submitted quiz in one sentence. */
const resultText = (r) => {
  const score = fmtNum(Number(r.points)) + " / " + fmtNum(Number(r.total));
  if (r.over && !r.late) return "Your submit arrived after the warning limit, so only the " + fmtNum(r.graded || 0) + " answer" + (r.graded === 1 ? "" : "s") + " saved before it " + (r.graded === 1 ? "was" : "were") + " graded: " + score + ".";
  if (!r.late) return (r.title ? r.title + ": " : "") + "you scored " + score + ".";
  if (r.graded > 0) return "Your submit arrived after the time limit, so only the " + r.graded + " answer" + (r.graded === 1 ? "" : "s") + " saved in time " + (r.graded === 1 ? "was" : "were") + " graded: " + score + ".";
  return "Your submit arrived after the time limit" + (r.graded === 0 ? " and no answers were saved in time" : "") + ", so this attempt scored 0.";
};

/* The anti-cheat rules in plain words. Keep these in step with what QuizRun really records (report() below): a rule listed
   here that the page cannot notice, or the other way round, would mislead students. */
function QuizRules({ maxViolations, open }) {
  return (
    <details className="quiz-rules" open={open}>
      <summary><Icon name="lock" /> What counts as cheating (read before you start)</summary>
      <p className="small">Each of these is <strong>1 warning</strong>:</p>
      <ul className="small">
        <li>Switching to another browser tab or window.</li>
        <li>Opening another app, such as Messenger, Google, notes, the camera or an AI chatbot.</li>
        <li>Minimizing the browser, going to your phone's home screen, or switching between apps.</li>
        <li>Clicking outside the quiz page, such as the address bar, a second monitor, or the other side of a split screen.</li>
        <li>Locking your phone, or letting the screen turn off.</li>
        <li>Answering a call, or tapping a notification that takes you out of the quiz.</li>
        <li>Copying, cutting or pasting text, for example from your phone's press-and-hold menu.</li>
        <li>Pressing the Print Screen key.</li>
      </ul>
      <p className="small">Blocked, but not counted: selecting text, right-clicking, and keyboard shortcuts such as Ctrl or Cmd + C, V, X, A, P, S or U.</p>
      <p className="small">After <strong>{maxViolations} warning{maxViolations === 1 ? "" : "s"}</strong> your quiz is submitted automatically with the answers you have so far.</p>
      <p className="small"><strong>Good to know:</strong></p>
      <ul className="small">
        <li>Things that happen within 1.5 seconds of each other count once.</li>
        <li>Your instructor sees each warning and the time it happened.</li>
        <li>While the quiz is open, your instructor can also see live whether you are connected and on this page, and how many questions you have answered.</li>
        <li>Closing or reloading the page does not stop the timer or clear your warnings.</li>
        <li>Your answers are saved as you go: if the page closes, sign in again and press Resume quiz.</li>
        <li>If your submit arrives after the time limit or the warning limit, only the answers that were saved online in time are graded: answers shown as "Saved on this device only" do not count.</li>
      </ul>
      <p className="small"><strong>Before you start:</strong> turn on Do Not Disturb, close other apps and tabs, charge your device, and keep your screen from turning off by itself.</p>
    </details>
  );
}

/* One attempt in progress. Anti-cheat: the server owns the clock and the scoring; this page only shuffles, watches and reports.
   Leaving the tab or window, copying, pasting and the right-click menu are logged (and counted against the quiz's limit when
   it has lockdown on). Reaching the limit, or running out of time, submits what is answered so far. */
function QuizRun({ session, quizKey, api, onFinished }) {
  const { id, title, lockdown, maxViolations, shuffle } = session;
  const questions = useMemo(() => presentQuestions(session.questions, { shuffle, seed: quizKey + "|" + id }), [session, shuffle, quizKey, id]);
  // answers saved earlier (reload, closed browser, other device) come back: the newer of the device copy and the database copy
  const draft = draftName(quizKey, id, session.started);
  const [restored] = useState(() => restoreDraft(session, readDraft(draft)));
  const [answers, setAnswers] = useState(restored.answers);
  const [saveState, setSaveState] = useState(restored.rev > restored.serverRev ? "saving" : restored.rev ? "saved" : "");
  const deviceOk = useRef(true);
  const rev = useRef(restored.rev);               // goes up with every change
  const savedRev = useRef(restored.serverRev);    // the newest revision the database has
  const saveTimer = useRef(null);
  const saving = useRef(false);
  const [violations, setViolations] = useState(session.violations || 0);
  const count = useRef(session.violations || 0);
  const [left, setLeft] = useState(session.remainingMs);
  const [notice, setNotice] = useState("");
  const [barOpen, setBarOpen] = useState(true);   // phones only: the floating panel can be hidden (see styles.css)
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const deadline = useRef(session.remainingMs == null ? null : Date.now() + session.remainingMs);
  const sent = useRef(false);
  const lastEvent = useRef(0);
  const presence = useRef({ gone: false, backAt: 0 });   // for counting one leave once
  const answersRef = useRef(answers);
  answersRef.current = answers;

  // send the newest answers to the database: one request at a time, retried while the connection is down
  const sync = useCallback(async () => {
    clearTimeout(saveTimer.current);
    if (sent.current || saving.current || rev.current <= savedRev.current) return;
    if (!api.save) return setSaveState("device");
    saving.current = true;
    const sending = rev.current;
    let wait = null;
    try {
      const stored = await api.save(id, answersRef.current, sending);
      if (stored == null) setSaveState("device");               // the attempt is closed or its time is up
      else {
        if (stored > sending) rev.current = Math.max(rev.current, stored + 1);   // another device saved: this one is in use now
        else savedRev.current = sending;
        if (rev.current <= savedRev.current) setSaveState("saved");
        else wait = 800;
      }
    } catch {
      setSaveState("device");
      wait = 5000;
    }
    saving.current = false;
    if (wait != null && !sent.current) saveTimer.current = setTimeout(sync, wait);
  }, [api, id]);

  const saveSoon = useCallback((ms) => {
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(sync, ms);
  }, [sync]);

  const choose = (questionId, value) => {
    if (lockdown && count.current >= maxViolations) return;   // over: see `locked`
    const next = { ...answersRef.current, [questionId]: value };
    answersRef.current = next;
    setAnswers(next);
    rev.current += 1;
    deviceOk.current = writeDraft(draft, next, rev.current);   // first on the device, at once
    setSaveState("saving");
    saveSoon(800);
  };

  useEffect(() => {
    if (rev.current > savedRev.current) saveSoon(0);   // the device copy was ahead
    const now = () => { sync(); };
    const hidden = () => { if (document.visibilityState === "hidden") sync(); };   // leaving: do not wait
    window.addEventListener("online", now);
    window.addEventListener("pagehide", now);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      clearTimeout(saveTimer.current);
      window.removeEventListener("online", now);
      window.removeEventListener("pagehide", now);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [sync, saveSoon]);

  const locked = lockdown && violations >= maxViolations;   // the limit is reached: nothing can be answered any more
  const tries = useRef({ last: 0, at: 0, done: false });

  /* why: "button", "warnings" (the limit was reached) or "time" (both are tried again until one gets through). A phone can freeze a
     submit halfway, so an automatic one no longer waits for a try older than `patience`. A second submit is harmless: the server
     takes only the first and answers "already submitted" to the rest. */
  const submit = useCallback(async (why, patience = 10000) => {
    const t = tries.current;
    if (t.done || (sent.current && (why === "button" || Date.now() - t.at < patience))) return;
    sent.current = true;
    const mine = ++t.last;
    t.at = Date.now();
    dismissDialogs();   // a question or warning still open no longer matters
    setBusy(true);
    setError("");
    clearTimeout(saveTimer.current);
    const finish = (result) => {
      if (t.done) return;
      t.done = true;
      sent.current = true;
      removeDraft(draft);
      onFinished(result, why);
    };
    try {
      finish(await api.submit(id, answersRef.current));
    } catch (e) {
      if (e && e.code === "P0001") return finish(null);   // an earlier try did arrive, only its answer was lost
      if (t.done || mine !== t.last) return undefined;    // a newer try is on its way
      sent.current = false;
      setError(errText(e));
      setBusy(false);
      if (why === "button") tell({ title: "Your quiz is not submitted yet", text: errText(e) + " Then press Submit quiz.", tone: "danger", slot: "quiz" });
      saveSoon(2000);
    }
    return undefined;
  }, [api, id, onFinished, draft, saveSoon]);

  // the countdown comes from the server's remaining time, so a wrong clock on the student's device changes nothing
  useEffect(() => {
    if (deadline.current == null) return undefined;
    const tick = () => {
      const r = deadline.current - Date.now();
      setLeft(Math.max(0, r));
      if (r <= 0) submit("time");
    };
    tick();
    const t = setInterval(tick, 500);
    return () => clearInterval(t);
  }, [submit]);

  const report = useCallback((type, message) => {
    if (!lockdown || sent.current || count.current >= maxViolations) return;
    const now = Date.now();
    if (now - lastEvent.current < 1500) return;   // blur and visibilitychange fire together: count one
    lastEvent.current = now;
    count.current += 1;
    const n = count.current;
    setViolations(n);
    setNotice(message);
    setBarOpen(true);   // a new warning must be seen, even if the panel was hidden
    api.event(id, type);
    if (n < maxViolations) {   // at the limit the quiz is submitted, and that message says why
      const more = maxViolations - n;
      tell({ title: "Warning " + n + " of " + maxViolations, text: message + "\n\n" + more + " more warning" + (more === 1 ? "" : "s") + " and your quiz is submitted automatically.", confirm: "Continue quiz", tone: "danger", slot: "quiz" });
    }
  }, [api, id, lockdown, maxViolations]);

  useEffect(() => {
    if (!locked) return undefined;
    submit("warnings");
    const t = setInterval(() => submit("warnings"), 2000);
    const back = () => { if (document.visibilityState === "visible") submit("warnings", 1000); };
    document.addEventListener("visibilitychange", back);
    window.addEventListener("online", back);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", back); window.removeEventListener("online", back); };
  }, [locked, submit]);

  useEffect(() => {
    if (!lockdown) return undefined;
    /* One leave is one warning, however many events the browser sends for it: a phone says "blur" when the app switcher opens and
       "hidden" only when another app is chosen. Nothing more is counted until the student is back. */
    const touch = !!window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
    const SETTLE_MS = 1500;
    const was = presence.current;   // kept outside: this effect may run again while the student is away
    let check = null;
    const away = () => { clearTimeout(check); if (was.gone) return; was.gone = true; report("left-page", "You left the quiz page. This was recorded."); };
    const back = (e) => {
      if (e.type === "focus" && e.target.nodeType) return;   // only a box on the page taking the focus, like the warning itself
      if (was.gone && document.visibilityState === "visible") { was.gone = false; was.backAt = Date.now(); }
    };
    const onBlur = () => {
      if (was.gone) return;
      if (Date.now() - was.backAt >= SETTLE_MS) { away(); return; }
      // a stray blur is common while the page comes back; on a computer, look again in a moment whether the student really left
      clearTimeout(check);
      if (!touch) check = setTimeout(() => { if (!document.hasFocus()) away(); }, SETTLE_MS);
    };
    const onVis = (e) => { if (document.visibilityState === "hidden") away(); else back(e); };
    const returns = ["focus", "pageshow", "pointerdown", "keydown", "click"];   // whoever uses the page is on it (a screen reader only clicks)
    returns.forEach((name) => window.addEventListener(name, back, true));
    const block = (type, message) => (e) => { e.preventDefault(); report(type, message); };
    const onCopy = block("copy", "Copying is not allowed during the quiz. This was recorded.");
    const onCut = block("cut", "Cutting is not allowed during the quiz. This was recorded.");
    const onPaste = block("paste", "Pasting is not allowed during the quiz. This was recorded.");
    const onMenu = (e) => e.preventDefault();
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && ["c", "x", "v", "a", "p", "s", "u"].includes(String(e.key).toLowerCase())) e.preventDefault();
      if (e.key === "PrintScreen") report("screenshot-key", "Screenshots are not allowed during the quiz. This was recorded.");
    };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("blur", onBlur);
    document.addEventListener("copy", onCopy);
    document.addEventListener("cut", onCut);
    document.addEventListener("paste", onPaste);
    document.addEventListener("contextmenu", onMenu);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("blur", onBlur);
      returns.forEach((name) => window.removeEventListener(name, back, true));
      clearTimeout(check);
      document.removeEventListener("copy", onCopy);
      document.removeEventListener("cut", onCut);
      document.removeEventListener("paste", onPaste);
      document.removeEventListener("contextmenu", onMenu);
      document.removeEventListener("keydown", onKey);
    };
  }, [lockdown, report]);

  useEffect(() => {
    const warn = (e) => { if (!sent.current) { e.preventDefault(); e.returnValue = ""; } };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  useEffect(holdForQuiz, []);   // no idle sign-out during a quiz

  // the instructor's live view: checks in every 5 seconds, and at once when the student leaves, comes back or answers
  const answered = questions.filter((q) => answers[q.id] !== undefined).length;
  const answeredRef = useRef(answered);
  answeredRef.current = answered;
  const checkIn = useRef(() => {});
  useEffect(() => {
    if (!api.status) return undefined;
    const LOST_MS = 1000;   // a phone can freeze a request halfway: after this long the next check-in no longer waits for it
    let alive = true, asked = 0, turn = 0, again = false, repeat = 0, timer = null;   // asked: when the unanswered check-in was sent, 0 when there is none
    let away = document.visibilityState === "hidden";
    const later = () => {
      timer = setTimeout(() => {
        if (away && document.visibilityState === "visible" && document.hasFocus()) away = false;   // the browser missed telling us
        send();
      }, repeat-- > 0 ? 2500 : 5000);
    };
    const send = async () => {
      clearTimeout(timer);
      if (!alive) return;
      if (away && lockdown && api.leaving && api.leaving(id, answeredRef.current)) {   // at once: a phone is about to pause this page
        turn += 1;
        asked = 0;
        again = false;
        later();
        return;
      }
      // one at a time, so "back" does not arrive before "away"
      const wait = asked ? asked + LOST_MS - Date.now() : 0;
      if (wait > 0) { again = true; timer = setTimeout(send, wait); return; }
      again = false;
      const mine = ++turn;
      asked = Date.now();   // also while the quiz is being submitted: that can take long, and the server ignores it once it is done
      try { await api.status(id, answeredRef.current, lockdown && away); } catch { /* the quiz goes on without it */ }
      if (mine !== turn) return;   // given up on: a newer one is on its way
      asked = 0;
      clearTimeout(timer);
      if (alive && again) timer = setTimeout(send, 0); else if (alive) later();
    };
    checkIn.current = send;
    const touch = !!window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
    const is = (value) => () => { away = value(); repeat = 3; send(); };   // told again a few times: a phone can deliver an old "away" after "back"
    // phones often do not say that the page has the focus again: there, a page that is on the screen counts as open
    const left = is(() => true), back = is(() => false), seen = is(() => document.visibilityState === "hidden" || (!touch && !document.hasFocus()));
    const used = () => { if (away) back(); };   // whoever touches or types in the quiz is on it
    const events = [[window, "blur", left], [window, "pagehide", left], [window, "pageshow", seen], [window, "focus", back], [window, "online", send], [window, "pointerdown", used], [window, "keydown", used], [document, "visibilitychange", seen]];
    events.forEach(([on, name, fn]) => on.addEventListener(name, fn));
    send();
    return () => { alive = false; clearTimeout(timer); events.forEach(([on, name, fn]) => on.removeEventListener(name, fn)); };
  }, [api, id, lockdown]);
  useEffect(() => {
    const t = setTimeout(() => checkIn.current(), 1000);   // several quick answers are one check-in
    return () => clearTimeout(t);
  }, [answered]);

  // answers saved nowhere at all is too important to stay hidden
  const unsafe = saveState === "device" && !deviceOk.current;
  useEffect(() => { if (unsafe) setBarOpen(true); }, [unsafe]);

  const unanswered = questions.length - answered;
  const clickSubmit = async () => {
    if (unanswered && !(await ask({ title: unanswered + " question" + (unanswered === 1 ? " is" : "s are") + " unanswered", text: "Submit anyway? You cannot change your answers afterwards.", confirm: "Submit anyway", cancel: "Go back", tone: "danger" }))) return;
    submit("button");
  };

  return (
    <div className={"quiz-run" + (lockdown ? " quiz-lock" : "") + (barOpen ? "" : " bar-closed")}>
      <section className="card quiz-bar" id="quiz-bar" aria-label="Quiz status">
        <button type="button" className="btn small quiz-hide" onClick={() => setBarOpen(false)} aria-controls="quiz-bar" aria-expanded="true"><Icon name="close" /> Hide</button>
        <h2><Icon name="quiz" size={20} /> {title}</h2>
        <div className="row">
          {left != null && <strong className={"tag" + (left < 60000 ? " warn" : "")} aria-label="Time left">{fmtClock(left)}</strong>}
          {lockdown && <span className="small">Warnings: <strong>{violations}</strong> / {maxViolations}</span>}
          <span className="small">{questions.length - unanswered} / {questions.length} answered</span>
          {saveState && (
            <span className="small" aria-label="Autosave status">
              {saveState === "saved" ? "✓ Answers saved" : saveState === "saving" ? "Saving…"
                : deviceOk.current ? "Saved on this device only, not online yet" : "Answers are not being saved: do not close or reload this page"}
            </span>
          )}
        </div>
        {Object.keys(restored.answers).length > 0 && <p className="muted small">Your saved answers were restored. Check them before you submit.</p>}
        {lockdown && <p className="muted small">Stay on this page. Leaving it, copying or pasting is recorded and shown to your instructor; after {maxViolations} warnings the quiz is submitted automatically.</p>}
        {notice && <p className="banner" role="alert"><Icon name="alert" /> {notice}</p>}
      </section>
      {/* read aloud: the ticking clock itself is not, or a screen reader would say every second */}
      <p className="sr-only" role="status">{[left == null ? "" : left <= 60000 ? "Less than 1 minute left." : left <= 300000 ? "Less than 5 minutes left." : "", saveState === "device" ? (deviceOk.current ? "Answers are saved on this device only, not online yet." : "Answers are not being saved: do not close or reload this page.") : ""].filter(Boolean).join(" ")}</p>
      {!barOpen && (
        <button type="button" className={"quiz-pill" + (left != null && left < 60000 ? " warn" : "")} onClick={() => setBarOpen(true)} aria-controls="quiz-bar" aria-expanded="false">
          {left != null && <span><Icon name="clock" /> <span className="sr-only">Time left </span>{fmtClock(left)}</span>}
          {lockdown && <span><Icon name="flag" /> <span className="sr-only">Warnings </span>{violations}/{maxViolations}</span>}
          <span><Icon name="check" /> <span className="sr-only">Answered </span>{questions.length - unanswered}/{questions.length}</span>
          {saveState === "device" && <span><Icon name="alert" /> Not saved online</span>}
          <span className="quiz-pill-show">Show</span>
        </button>
      )}
      {lockdown && <section className="card"><QuizRules maxViolations={maxViolations} /></section>}

      {questions.map((q, n) => (
        <section className="card" key={q.id}>
          <p id={"question-" + n}><strong>{n + 1}.</strong> {q.text} <span className="muted small quiz-pts">({fmtNum(Number(q.points) || 1)} pt{Number(q.points) === 1 ? "" : "s"})</span></p>
          <div className="quiz-opts" role="radiogroup" aria-labelledby={"question-" + n}>
            {q.type === "tf"
              ? [[true, "True"], [false, "False"]].map(([v, label]) => (
                <label className="inline quiz-opt" key={label}>
                  <input type="radio" name={"q-" + q.id} checked={answers[q.id] === v} disabled={locked} onChange={() => choose(q.id, v)} /> {label}
                </label>
              ))
              : q.options.map((o) => (
                <label className="inline quiz-opt" key={o.index}>
                  <input type="radio" name={"q-" + q.id} checked={answers[q.id] === o.index} disabled={locked} onChange={() => choose(q.id, o.index)} /> {o.label}
                </label>
              ))}
          </div>
        </section>
      ))}
      {error && <p className="error" role="alert"><Icon name="alert" /> {error}</p>}
      <Busy show={busy || locked} text={locked ? "You reached the warning limit, so your quiz is over. Submitting your answers… Please do not close this page." : "Submitting your quiz… Please do not close this page."} />
      <p><button type="button" className="btn cta" onClick={clickSubmit} disabled={busy || locked}><Icon name="check" /> {busy ? "Submitting…" : "Submit quiz"}</button></p>
    </div>
  );
}

/* What the student got right and wrong, with the correct answers. Shown only when the instructor allows it for the quiz. */
function Review({ review }) {
  const right = review.filter((r) => r.right).length;
  return (
    <section className="card" aria-label="Answer review">
      <h2><Icon name="check" size={20} /> Answer review</h2>
      <p className="muted small">{right} of {review.length} question{review.length === 1 ? "" : "s"} correct.</p>
      {review.map((r, n) => {
        const yours = answerLabel(r, r.yours);
        const correct = answerLabel(r, r.answer);
        return (
          <div className={"review-item " + (r.right ? "right" : "wrong")} key={r.id}>
            <p><strong>{n + 1}.</strong> {r.text} <span className={r.right ? "ok" : "bad"}>{r.right ? "Correct" : yours ? "Wrong" : "No answer"}</span></p>
            <p className="small">Your answer: <strong>{yours || "none"}</strong></p>
            {!r.right && <p className="small">Correct answer: <strong>{correct}</strong></p>}
          </div>
        );
      })}
    </section>
  );
}

/* onOpen(true or false): a quiz is on the screen. The page around it must not close it then: the warnings and the timer live here. */
export default function QuizPanel({ quizApi, quizKey, onSubmitted, onOpen }) {
  const [list, setList] = useState(null);
  const [error, setError] = useState("");
  const [session, setSession] = useState(null);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [busyText, setBusyText] = useState("Please wait…");
  const [review, setReview] = useState(null);   // { id, items } of the quiz whose answers are open

  const open = Boolean(session);
  useEffect(() => {
    if (!open || !onOpen) return undefined;
    onOpen(true);
    return () => onOpen(false);
  }, [open, onOpen]);

  const load = useCallback(async () => {
    try { setList(await quizApi.list()); setError(""); } catch (e) { setError(errText(e)); }
  }, [quizApi]);
  useEffect(() => { setList(null); setSession(null); setResult(null); load(); }, [load, quizKey]);

  const begin = async (q) => {
    const rules = [
      q.timeLimit && !q.started ? "You have " + q.timeLimit + " minute" + (q.timeLimit === 1 ? "" : "s") + ". The clock starts now and keeps running even if you close the page." : "",
      q.timeLimit && q.started ? "The clock has kept running since you started." : "",
      q.started ? "Your saved answers will be restored." : "Your answers are saved as you go.",
      q.timeLimit ? "If your submit arrives late, only answers saved online in time (\"Answers saved\") are graded." : "",
      q.lockdown ? "Leaving this page (another tab or app, home screen, screen lock), copying or pasting is recorded. After " + q.maxViolations + " warnings the quiz is submitted automatically. See \"What counts as cheating\" for the full list." : "",
      "You can submit only once.",
    ].filter(Boolean);
    if (!(await ask({ title: (q.started ? 'Resume "' : 'Start "') + q.title + '"?', points: rules, confirm: q.started ? "Resume quiz" : "Start quiz", cancel: "Not now", icon: "quiz" }))) return;
    setBusyText(q.started ? "Resuming your quiz…" : "Starting your quiz…");
    setBusy(true);
    setError("");
    try { setSession(await quizApi.start(q.id)); } catch (e) { setError(errText(e)); tell({ title: "The quiz did not open", text: errText(e), tone: "danger" }); load(); } finally { setBusy(false); }
  };

  const finished = useCallback((r, why) => {
    const done = r && { ...r, title: session && session.title };   // null: submitted, but the score did not reach this page
    setResult(done);
    tell({
      title: why === "time" ? "Time is up" : why === "warnings" ? "Your quiz was submitted automatically" : "Quiz submitted",
      text: (why === "time" ? "Your quiz was submitted with the answers you had.\n\n" : why === "warnings" ? "You reached the limit of " + session.maxViolations + " warning" + (session.maxViolations === 1 ? "" : "s") + ".\n\n" : "") + (done ? resultText(done) : "Your score is in the list of quizzes."),
      ...(!r || r.late || why === "warnings" ? { tone: "danger" } : { tone: "ok", siklab: Number(r.points) >= 0.75 * Number(r.total) ? "cheer" : "thumbs" }),   // no cheering at a low score
    });
    setReview(r && r.review ? { id: session && session.id, items: r.review } : null);
    setSession(null);
    load();
    if (onSubmitted) onSubmitted();
  }, [session, load, onSubmitted]);

  const openReview = async (q) => {
    if (review && review.id === q.id) return setReview(null);
    setBusyText("Loading your answers…");
    setBusy(true);
    setError("");
    try { setReview({ id: q.id, items: (await quizApi.review(q.id)) || [] }); } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  };

  if (session) return <QuizRun session={session} quizKey={quizKey} api={quizApi} onFinished={finished} />;

  return (
    <>
      <Busy show={busy || (list == null && !error)} text={busy ? busyText : "Loading quizzes…"} />
      {result && (
        <section className="card" role="status">
          <h2><Icon name="check" size={20} /> Quiz submitted</h2>
          <p className={result.late ? "bad" : "ok"}>{resultText(result)}</p>
          <p className="muted small">The score is now in your grades.</p>
        </section>
      )}
      {error && <p className="error" role="alert"><Icon name="alert" /> {error}</p>}
      {list && list.length === 0 && <Empty>There are no quizzes for your section right now.</Empty>}
      {(list || []).map((q) => (
        <section className="card" key={q.id}>
          <h2>{q.title}</h2>
          <p className="muted small">{q.count} question{q.count === 1 ? "" : "s"} · {fmtNum(Number(q.total))} points{q.timeLimit ? " · " + q.timeLimit + " min" : ""}</p>
          {q.submitted ? (
            <>
              <p className={q.late ? "bad" : "ok"}>{(q.late ? "Submitted late: " : "Done: ") + fmtNum(Number(q.points)) + " / " + fmtNum(Number(q.attemptTotal))}</p>
              {q.showAnswers && !q.late && <p><button type="button" className="btn small" disabled={busy} onClick={() => openReview(q)}><Icon name="eye" /> {review && review.id === q.id ? "Hide answers" : "Review answers"}</button></p>}
              {review && review.id === q.id && <Review review={review.items} />}
            </>
          ) : (
            <>
            {q.lockdown && <QuizRules maxViolations={q.maxViolations} open />}
            <button type="button" className="btn primary" disabled={busy} onClick={() => begin(q)}><Icon name="quiz" /> {q.started ? "Resume quiz" : "Start quiz"}</button>
            </>
          )}
        </section>
      ))}
    </>
  );
}
