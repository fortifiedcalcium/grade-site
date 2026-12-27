import React, { useEffect, useState } from "react";
import { getAuth } from "../../supabase.js";
import { onboardingRpc, onboardingSupportEmail } from "../../lib/onboarding.js";
import { Loading } from "../../Siklab.jsx";

function Support() {
  return <p>Contact {onboardingSupportEmail
    ? <a href={"mailto:" + onboardingSupportEmail}>ALAB instructor support</a>
    : "your department"} for help.</p>;
}

export default function InstructorApplication({ onRefresh }) {
  const [application, setApplication] = useState(undefined);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [request, setRequest] = useState(0);
  const refresh = () => setRequest((value) => value + 1);

  useEffect(() => {
    let alive = true;
    setBusy(true);
    setError("");
    onboardingRpc("onboarding_application_status").then((value) => {
      if (alive) setApplication(value);
    }).catch(() => {
      if (alive) setError("Could not check your application. Try refreshing your status.");
    }).finally(() => { if (alive) setBusy(false); });
    return () => { alive = false; };
  }, [request]);
  useEffect(() => {
    if (application?.access === "active") onRefresh();
  }, [application, onRefresh]);

  const submit = async (event) => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      const updated = await onboardingRpc("onboarding_submit_application", {
        p_name: fields.get("fullName"),
        p_unit: fields.get("unit"),
        p_revision: application.revision,
      });
      setApplication(updated);
    } catch {
      setError("Could not submit your application. Check your details and try again.");
    } finally { setBusy(false); }
  };

  const status = application?.status;
  const access = application?.access;
  const canEdit = access === "applicant" && (!status || status === "returned");
  return <main className="shell narrow">
    <section className="card login">
      {error && <p role="alert">{error}</p>}
      {!application && busy && <Loading inline>Checking application…</Loading>}
      {access === "suspended" ? <><h1>Access suspended</h1><Support /></>
        : access === "active" ? <h1>Opening instructor workspace…</h1>
        : access === "unverified" ? <><h1>Verify your email</h1><p>Open the confirmation link from Supabase, then sign in again.</p><Support /></>
        : canEdit ? <>
          <h1>{status === "returned" ? "Update your application" : "Apply for instructor access"}</h1>
          {application.reason && <p>{application.reason}</p>}
          <form className="login" onSubmit={submit} key={application.revision ?? "new"}>
            <label>Verified email<input type="email" value={application.email} readOnly /></label>
            <label>Full name<input name="fullName" autoComplete="name" defaultValue={application.full_name || ""} maxLength={120} required /></label>
            <label>Department or unit<input name="unit" defaultValue={application.unit || ""} maxLength={120} required /></label>
            <button className="btn primary" disabled={busy}>{status === "returned" ? "Resubmit application" : "Submit application"}</button>
          </form>
        </> : status === "pending" ? <><h1>Pending review</h1><p>The ALAB administrator will review your application.</p></>
        : status === "declined" ? <><h1>Application declined</h1>{application.reason && <p>{application.reason}</p>}<Support /></>
        : status === "approved" ? <><h1>Application approved</h1><Support /></> : null}
      <div className="row">
        <button className="btn" disabled={busy} onClick={() => { refresh(); onRefresh(); }}>Refresh status</button>
        <button className="btn" onClick={() => getAuth().signOut()}>Sign out</button>
      </div>
    </section>
  </main>;
}
