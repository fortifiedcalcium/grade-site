import React, { useCallback, useEffect, useState } from "react";
import { Tab, TabPanel, Tabs } from "../../Tabs.jsx";
import Icon from "../../Icon.jsx";
import Icon3D from "../../Icon3D.jsx";
import Siklab, { Loading } from "../../Siklab.jsx";
import Busy from "../../Busy.jsx";
import { Seal } from "../../Shape.jsx";
import RememberMe, { remember, remembered } from "../../RememberMe.jsx";
import { getAuth, getDb } from "../../supabase.js";
import { isTeacher, listen, listenEnrollments } from "../../lib/db.js";
import { describeAuthError } from "../../lib/authErrors.js";
import GradesTab from "./GradesTab.jsx";
import PinsTab from "./PinsTab.jsx";
import ImportTab from "./ImportTab.jsx";
import QuizzesTab from "./QuizzesTab.jsx";
import SettingsTab from "./SettingsTab.jsx";
import { dismissDialogs } from "../../Dialog.jsx";
import InstructorApplication from "./InstructorApplication.jsx";
import { RetentionWarning } from "./Retention.jsx";

const WHO = "remember-instructor";

function SignIn({ confirmation }) {
  const [email, setEmail] = useState(() => remembered(WHO));
  const [keep, setKeep] = useState(() => !!remembered(WHO));
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(confirmation || "");
  const [confirm, setConfirm] = useState("");
  const [register, setRegister] = useState(false);
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setError("");
    setNotice("");
    if (register && password !== confirm) {
      setError("Passwords don't match.");
      return;
    }
    setBusy(true);
    try {
      const creds = { email: email.trim(), password };
      const { data, error: err } = register ? await getAuth().signUp({ ...creds, options: { emailRedirectTo: window.location.origin + "/teacher" } }) : await getAuth().signInWithPassword(creds);
      if (register && (!err || err.code === "user_already_exists" || err.code === "email_exists")) {
        if (!data?.session) {
          setNotice("Check your email for a confirmation link. If you already have an account, sign in.");
          setRegister(false);
          setPassword("");
          setConfirm("");
        }
        return;
      }
      if (err) throw err;
      remember(WHO, keep, creds.email);
    } catch (err) {
      setError(describeAuthError(err, register));
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="shell narrow">
      <Busy show={busy} text={register ? "Creating your account…" : "Signing you in…"} />
      <form className="card login" onSubmit={submit}>
        <div className="login-mark"><Seal className="large" /><Siklab pose="wave" size={112} /></div>
        <h1>{register ? "Create instructor account" : "Instructor sign in"}</h1>
        <label><Icon name="mail" /> Email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" /></label>
        <label><Icon name="key" /> Password<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={register ? "new-password" : "current-password"} /></label>
        {register && <label><Icon name="key" /> Confirm password<input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" /></label>}
        {!register && <RememberMe on={keep} onChange={setKeep}>Only your email is saved, not your password. Best for your own device.</RememberMe>}
        {notice && <p className="banner info" role="status"><Icon name="info" /> {notice}</p>}
        {error && <p className="error" role="alert"><Icon name="alert" /> {error}</p>}
        <button className="btn primary" disabled={busy}><Icon name="login" /> {busy ? (register ? "Creating…" : "Signing in…") : (register ? "Create account" : "Sign in")}</button>
        <div className="login-more">
          <button type="button" className="btn" disabled={busy} onClick={() => { setRegister(!register); setError(""); setNotice(""); }}><Icon name={register ? "login" : "plus"} /> {register ? "Sign in" : "Register"}</button>
          <a className="btn" href="/"><Icon name="back" /> Student view</a>
        </div>
      </form>
    </main>
  );
}

const TABS = [
  ["grades", "Grades", "grades"],
  ["pins", "Students", "users", " & PINs"],
  ["quizzes", "Quizzes", "quiz"],
  ["import", "Import", "import"],
  ["settings", "Settings", "settings"],
];

/* A column beside the page on wide screens, a row above it on tablets, and a bar at the bottom on phones, where a tab shows its short name. */
export function TeacherTabs({ tab, onPick }) {
  return (
    <Tabs className="tabs rail dock" label="Instructor pages">
      {TABS.map(([id, label, icon, more]) => (
        <Tab key={id} id={id} on={tab === id} onPick={onPick}>
          <span className="tab-icon"><Icon3D name={icon} on={tab === id} /></span> <span>{label}{more && <span className="tab-more">{more}</span>}</span>
        </Tab>
      ))}
    </Tabs>
  );
}

export function Dashboard({ user, initialTab = "grades" }) {
  const db = getDb();
  const [tab, setTab] = useState(initialTab);
  const [meta, setMeta] = useState(undefined);
  const [sections, setSections] = useState(undefined);
  const [roster, setRoster] = useState(undefined);
  const [records, setRecords] = useState(undefined);
  const [quizzes, setQuizzes] = useState(undefined);
  const [attempts, setAttempts] = useState(undefined);
  const [error, setError] = useState("");
  const [superUser, setSuperUser] = useState(undefined);
  const [manager, setManager] = useState(false);   // may change the settings every instructor shares (the database checks it too)

  // Each instructor works with their own sections; a "super" instructor (public.admins.is_super) sees all of them.
  useEffect(() => {
    let alive = true;
    Promise.resolve(db.from("admins").select("*").eq("user_id", user.id).maybeSingle())
      .then(({ data }) => { if (!alive) return; setManager(data?.manager === true); setSuperUser(Boolean(data && data.is_super)); })
      .catch(() => alive && setSuperUser(false));
    return () => { alive = false; };
  }, [db, user.id]);

  useEffect(() => {
    const onErr = () => setError("Lost access to the database. Check your connection or the rules.");
    const offs = [
      listen(db, "meta", setMeta, onErr),
      listen(db, "sections", setSections, onErr),
      listenEnrollments(db, setRoster, setRecords, onErr, false),
      listen(db, "quizzes", setQuizzes, onErr, 8000, false),
    ];
    return () => { offs.forEach((off) => off()); dismissDialogs(); };
  }, [db]);

  // asks every 2 seconds what changed and reads only that (see `pulse` in lib/db.js)
  useEffect(() => listen(db, "attempts", setAttempts, () => setError("Could not refresh quiz attempts.")), [db]);

  const loading = [meta, sections, roster, records, quizzes, attempts, superUser].some((x) => x === undefined);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!loading) return;
    const t = setTimeout(() => setSlow(true), 12000);
    return () => clearTimeout(t);
  }, [loading]);
  const allSections = sections || {};
  const mine = Object.fromEntries(Object.entries(allSections).filter(([, x]) => superUser || x.owner === user.id));
  const takenIds = new Set(Object.keys(allSections).filter((id) => !mine[id]));
  const ctx = { db, manager, meta: meta || {}, sections: mine, takenIds, roster: roster || {}, records: records || {}, quizzes: quizzes || {}, attempts: attempts || {} };

  return (
    <main className="shell wide with-rail with-dock">
      <header className="topbar">
        <div className="brand">
          <Seal />
          <div>
            <h1>ALAB Student Portal – Instructor</h1>
            <p className="muted small">{user.email}</p>
          </div>
        </div>
        <div className="row">
          <a className="btn ghost" href="/"><Icon name="eye" /> Student view</a>
          <button className="btn ghost" onClick={() => getAuth().signOut()}><Icon name="logout" /> Sign out</button>
        </div>
      </header>
      <TeacherTabs tab={tab} onPick={setTab} />
      <TabPanel id={tab} className="tab-body">
      {error && <div className="banner" role="alert"><Icon name="alert" /> {error}</div>}
      {!loading && tab !== "settings" && <RetentionWarning db={db} sections={mine} onOpen={() => setTab("settings")} />}
      {loading ? (   /* when it fails or drags on, the box gives way: the error and Sign out must be within reach */
        <Loading inline={!!error || slow}>Loading data…{slow && " This is taking longer than usual. Check your connection, then reload the page."}</Loading>
      ) : tab === "grades" ? (
        <GradesTab {...ctx} goImport={() => setTab("import")} />
      ) : tab === "pins" ? (
        <PinsTab {...ctx} user={user} />
      ) : tab === "quizzes" ? (
        <QuizzesTab {...ctx} realtime={false} />
      ) : tab === "import" ? (
        <ImportTab {...ctx} />
      ) : (
        <SettingsTab {...ctx} />
      )}
      </TabPanel>
    </main>
  );
}

function InstructorEntry({ user }) {
  const [admin, setAdmin] = useState(undefined);
  const [checkError, setCheckError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const refresh = useCallback(() => setAttempt((value) => value + 1), []);
  const uid = user.id;

  useEffect(() => {
    let alive = true;
    let pending = false;
    const check = async () => {
      if (pending) return;
      pending = true;
      try {
        const active = await isTeacher(getDb(), { id: uid });
        if (alive) {
          setAdmin(active);
          setCheckError("");
        }
      } catch {
        if (alive) {
          setAdmin(undefined);
          setCheckError("Could not verify instructor access. Check your connection and try again.");
        }
      } finally { pending = false; }
    };
    void check();
    window.addEventListener("focus", check);
    const timer = setInterval(() => { if (!document.hidden) void check(); }, 30000);
    return () => {
      alive = false;
      clearInterval(timer);
      window.removeEventListener("focus", check);
    };
  }, [uid, attempt]);

  if (checkError) return <main className="shell narrow"><section className="card">
    <h1>Can’t check access</h1>
    <p role="alert">{checkError}</p>
    <div className="row">
      <button className="btn primary" onClick={refresh}>Try again</button>
      <button className="btn" onClick={() => getAuth().signOut()}>Sign out</button>
    </div>
  </section></main>;
  if (admin === undefined) return <main className="shell narrow"><Loading>Checking access…</Loading></main>;
  if (!admin) return <InstructorApplication onRefresh={refresh} />;
  return <Dashboard user={user} />;
}

export default function TeacherApp() {
  const [user, setUser] = useState(undefined);
  const [confirmation, setConfirmation] = useState("");
  useEffect(() => {
    if (window.location.pathname === "/teacher") {
      const authReturn = new URLSearchParams(window.location.hash.slice(1));
      if (authReturn.get("type") === "signup" || authReturn.has("error_code")) {
        window.history.replaceState(window.history.state, "", "/teacher");
        setConfirmation(authReturn.has("error_code")
          ? "The confirmation link could not be used. Sign in if your account was already confirmed."
          : "Sign in to continue with your confirmed account.");
      }
    }

    const { data } = getAuth().onAuthStateChange((_event, session) => setUser(session?.user ?? null));
    return () => data.subscription.unsubscribe();
  }, []);
  if (user === undefined) return <main className="shell narrow"><Loading /></main>;
  if (!user) return <SignIn confirmation={confirmation} />;
  return <InstructorEntry key={user.id} user={user} />;
}
