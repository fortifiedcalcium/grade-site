import React, { useCallback, useEffect, useState } from "react";
import { getAuth } from "../../supabase.js";
import { Loading } from "../../Siklab.jsx";
import AdminWorkspace from "./AdminWorkspace.jsx";
import { dismissDialogs } from "../../Dialog.jsx";
import { onboardingRpc } from "../../lib/onboarding.js";

function callbackFromLocation() {
  const mode = { "/admin/invite": "invite", "/admin/recovery": "recovery" }[location.pathname];
  if (!mode) return null;
  const token = new URLSearchParams(location.hash.slice(1)).get("token_hash");
  return { mode, token };
}

// This key preserves UI state only. The database authorizes the signed session on every request.
function authSessionScope(session) {
  if (!session?.access_token) return null;
  const token = session.access_token;
  try {
    const payload = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const sessionId = JSON.parse(atob(payload)).session_id;
    if (typeof sessionId === "string" && sessionId) return session.user.id + ":" + sessionId;
  } catch { /* Token changes reset the UI when there is no readable session ID. */ }
  return token;
}

function AdminCard({ title, children }) {
  return <main className="shell narrow"><section className="card login"><h1>{title}</h1>{children}</section></main>;
}

function AdminSignIn() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async (event) => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      const result = await getAuth().signInWithPassword({ email: fields.get("email").trim(), password: fields.get("password") });
      if (result.error) throw result.error;
    } catch {
      setError("Sign-in failed. Check your credentials and try again.");
    } finally {
      setBusy(false);
    }
  };
  return <AdminCard title="ALAB admin sign in">
    <form className="login" onSubmit={submit}>
      <label>Email<input name="email" type="email" autoComplete="username" required /></label>
      <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
      {error && <p role="alert">{error}</p>}
      <button className="btn primary" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
    </form>
    <a href="/teacher">Instructor sign in</a>
  </AdminCard>;
}

function Setup({ callback, close }) {
  const [verified, setVerified] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const verify = async () => {
    setBusy(true);
    setError("");
    try {
      const result = await getAuth().verifyOtp({ token_hash: callback.token, type: callback.mode });
      if (result.error) throw result.error;
      const gate = await onboardingRpc("onboarding_admin_gate");
      if (gate === "denied") throw new Error("Wrong account");
      setVerified(true);
    } catch {
      await getAuth().signOut({ scope: "local" }).catch(() => {});
      setError("This setup link could not be verified. Ask the deployment operator for a new link.");
    } finally {
      setBusy(false);
    }
  };
  const setPassword = async (event) => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const password = fields.get("password");
    if (password !== fields.get("confirm")) {
      setError("Passwords don’t match.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      if ((await onboardingRpc("onboarding_admin_gate")) === "denied") throw new Error("Access denied");
      const result = await getAuth().updateUser({ password });
      if (result.error) throw result.error;
      await getAuth().signOut({ scope: "local" });
      close();
    } catch {
      setError("Could not set your password. Check the password requirements and try again.");
    } finally {
      setBusy(false);
    }
  };
  return <AdminCard title="Set up your admin password">
    {error && <p role="alert">{error}</p>}
    {verified ? <form className="login" onSubmit={setPassword}>
      <label>New password<input name="password" type="password" autoComplete="new-password" minLength={12} required /></label>
      <label>Confirm password<input name="confirm" type="password" autoComplete="new-password" minLength={12} required /></label>
      <button className="btn primary" disabled={busy}>Save password</button>
    </form> : callback.token ? <button className="btn primary" disabled={busy} onClick={verify}>Verify setup link</button>
      : <p>Ask the deployment operator for a new setup link.</p>}
    <button className="btn" disabled={busy} onClick={async () => { if (verified) await getAuth().signOut({ scope: "local" }); close(); }}>Return to sign in</button>
  </AdminCard>;
}

function AdminMfa({ refresh }) {
  const [factor, setFactor] = useState(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const auth = getAuth();
  useEffect(() => {
    let active = true;
    auth.mfa.listFactors().then(({ data, error: failure }) => {
      if (!active) return;
      if (failure) setError("Could not check authenticator setup. Sign in again to retry.");
      else setFactor(data.totp[0] || null);
    }).catch(() => { if (active) setError("Could not check authenticator setup. Sign in again to retry."); });
    return () => { active = false; };
  }, [auth]);

  const run = async (operation) => {
    setError("");
    setBusy(true);
    try { await operation(); }
    catch { setError("Could not verify your authenticator. Check the code and try again."); }
    finally { setBusy(false); }
  };
  const enroll = () => run(async () => {
    const { data, error: failure } = await auth.mfa.enroll({ factorType: "totp" });
    if (failure) throw failure;
    setFactor({ id: data.id, secret: data.totp.secret });
  });
  const verify = (event) => {
    event.preventDefault();
    const code = new FormData(event.currentTarget).get("code");
    void run(async () => {
      const result = await auth.mfa.challengeAndVerify({ factorId: factor.id, code });
      if (result.error) throw result.error;
      refresh();
    });
  };
  return <AdminCard title="Verify your authenticator">
    {error && <p role="alert">{error}</p>}
    {factor === null && <button className="btn primary" disabled={busy} onClick={enroll}>Set up authenticator</button>}
    {factor === undefined && !error && <Loading inline>Checking authenticator…</Loading>}
    {factor && <form className="login" onSubmit={verify}>
      {factor.secret && <p>Add an entry in your authenticator app with this setup key <code>{factor.secret}</code></p>}
      <label>Six-digit code<input name="code" inputMode="numeric" pattern="[0-9]{6}" autoComplete="one-time-code" required /></label>
      <button className="btn primary" disabled={busy}>Verify code</button>
    </form>}
    <button className="btn" onClick={() => auth.signOut({ scope: "local" })}>Sign out</button>
  </AdminCard>;
}

export default function AdminApp() {
  const [callback, setCallback] = useState(callbackFromLocation);
  const [session, setSession] = useState(undefined);
  const [gate, setGate] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const refresh = useCallback(() => setAttempt((value) => value + 1), []);
  const deny = useCallback(() => {
    dismissDialogs();
    setGate(null);
    refresh();
  }, [refresh]);
  const token = session?.access_token;
  const scope = authSessionScope(session);
  useEffect(() => {
    if (callback) history.replaceState(history.state, "", "/admin");
  }, [callback]);
  useEffect(() => {
    const { data } = getAuth().onAuthStateChange((_event, current) => setSession(current));
    return () => data.subscription.unsubscribe();
  }, []);
  useEffect(() => {
    if (!token) return;
    let alive = true;
    let pending = false;
    const check = async () => {
      if (pending) return;
      pending = true;
      try {
        const state = await onboardingRpc("onboarding_admin_gate");
        if (alive) {
          if (state !== "ready") dismissDialogs();
          setGate({ token, scope, state });
        }
      } catch {
        if (alive) {
          dismissDialogs();
          setGate({ token, scope, state: "error" });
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
  }, [token, scope, attempt]);
  if (callback) return <Setup callback={callback} close={() => setCallback(null)} />;
  if (session === undefined) return <AdminCard title="ALAB admin"><Loading inline /></AdminCard>;
  if (!session) return <AdminSignIn />;
  const checking = gate?.token !== token;
  const preserveWorkspace = checking && gate?.state === "ready" && gate.scope === scope;
  if (checking && !preserveWorkspace) return <AdminCard title="ALAB admin"><Loading inline>Checking access…</Loading></AdminCard>;
  if (gate.state === "mfa") return <AdminMfa refresh={refresh} />;
  const signOut = () => { dismissDialogs(); return getAuth().signOut({ scope: "local" }); };
  if (gate.state === "reauthenticate") return <AdminCard title="Sign in again">
    <p>Sign out, then sign in with your admin password and authenticator.</p>
    <button className="btn primary" onClick={signOut}>Sign out</button>
  </AdminCard>;
  if (gate.state !== "ready") return <AdminCard title={gate.state === "error" ? "Can’t check access" : "Admin access required"}>
    {gate.state === "password" && <p>Sign in with your admin password before verifying your authenticator.</p>}
    {gate.state === "error" && <button className="btn" onClick={refresh}>Try again</button>}
    <button className="btn" onClick={signOut}>Sign out</button>
  </AdminCard>;
  return <>
    {checking && <AdminCard title="ALAB admin"><Loading inline>Checking access…</Loading></AdminCard>}
    <div hidden={checking} key={scope}><AdminWorkspace onDenied={deny} signOut={signOut} /></div>
  </>;
}
