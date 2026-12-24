import React, { useEffect, useState } from "react";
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
import { RetentionWarning } from "./Retention.jsx";

const WHO = "remember-instructor";

function SignIn() {
  const [email, setEmail] = useState(() => remembered(WHO));
  const [keep, setKeep] = useState(() => !!remembered(WHO));
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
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
      const { data, error: err } = register ? await getAuth().signUp(creds) : await getAuth().signInWithPassword(creds);
      if (err) throw err;
      if (!register) remember(WHO, keep, creds.email);
      if (register) {
        // With email confirmation on, Supabase answers an existing address with a user that has no identities
        if (data.user && data.user.identities && data.user.identities.length === 0) throw Object.assign(new Error("exists"), { code: "user_already_exists" });
        if (!data.session) {
          setNotice("Account created. Check your email for the confirmation link, then sign in.");
          setRegister(false);
          setPassword("");
          setConfirm("");
        }
      }
    } catch (err) {
      console.error("Sign in failed:", err);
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

function NotAdmin({ user }) {
  return (
    <main className="shell narrow">
      <div className="card">
        <h1><Icon name="lock" size={22} /> No access yet</h1>
        <p>This account is signed in but is not marked as an instructor. In Supabase, open the SQL Editor and run:</p>
        <pre className="code">{`insert into public.admins (user_id)\nvalues ('${user.id}');`}</pre>
        <p className="muted small">Then reload this page.</p>
        <button className="btn" onClick={() => getAuth().signOut()}><Icon name="logout" /> Sign out</button>
      </div>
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
  const [manager, setManager] = useState(true);   // may change the settings every instructor shares (the database checks it too)

  // Each instructor works with their own sections; a "super" instructor (public.admins.is_super) sees all of them.
  useEffect(() => {
    let alive = true;
    Promise.resolve(db.from("admins").select("*").eq("user_id", user.id).maybeSingle())
      .then(({ data }) => { if (!alive) return; setManager(!data || data.manager !== false); setSuperUser(Boolean(data && data.is_super)); })
      .catch(() => alive && setSuperUser(false));
    return () => { alive = false; };
  }, [db, user.id]);

  useEffect(() => {
    const onErr = () => setError("Lost access to the database. Check your connection or the rules.");
    const offs = [
      listen(db, "meta", setMeta, onErr),
      listen(db, "sections", setSections, onErr),
      listenEnrollments(db, setRoster, setRecords, onErr),
      listen(db, "quizzes", setQuizzes, onErr),
      listen(db, "attempts", setAttempts, onErr),
    ];
    return () => offs.forEach((off) => off());
  }, [db]);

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
        <QuizzesTab {...ctx} />
      ) : tab === "import" ? (
        <ImportTab {...ctx} />
      ) : (
        <SettingsTab {...ctx} />
      )}
      </TabPanel>
    </main>
  );
}

export default function TeacherApp() {
  const [user, setUser] = useState(undefined);
  const [admin, setAdmin] = useState(undefined);
  const [checkError, setCheckError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const { data } = getAuth().onAuthStateChange((_event, session) => {
      const next = session ? session.user : null;
      // Supabase re-announces the same session (token refresh, tab focus); only a different person matters.
      setUser((prev) => (prev && next && prev.id === next.id ? prev : next));
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const uid = user ? user.id : null;
  useEffect(() => {
    if (!user) return;
    let alive = true;
    setAdmin(undefined);
    setCheckError("");
    isTeacher(getDb(), user)
      .then((v) => alive && setAdmin(v))
      .catch((err) => {
        console.error("Access check failed:", err);
        if (alive) setCheckError(err && err.code === "timeout" ? "The database did not answer in time." : "Could not reach the database (" + ((err && (err.code || err.message)) || "unknown error") + ").");
      });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, attempt]);

  if (user === undefined) return <main className="shell narrow"><Loading /></main>;
  if (!user) return <SignIn />;
  if (checkError) {
    return (
      <main className="shell narrow">
        <div className="card">
          <Siklab pose="worry" size={112} />
          <h1><Icon name="alert" size={22} /> Can't check access</h1>
          <p className="error" role="alert"><Icon name="alert" /> {checkError}</p>
          <p className="muted small">Check your internet connection, then try again.</p>
          <div className="row">
            <button className="btn primary" onClick={() => setAttempt((n) => n + 1)}><Icon name="refresh" /> Try again</button>
            <button className="btn" onClick={() => getAuth().signOut()}><Icon name="logout" /> Sign out</button>
          </div>
        </div>
      </main>
    );
  }
  if (admin === undefined) return <main className="shell narrow"><Loading>Checking access…</Loading></main>;
  if (!admin) return <NotAdmin user={user} />;
  return <Dashboard user={user} />;
}
