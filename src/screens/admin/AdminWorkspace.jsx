import React, { useEffect, useState } from "react";
import { ask } from "../../Dialog.jsx";
import { Tab, TabPanel, Tabs } from "../../Tabs.jsx";
import TableBox from "../../TableBox.jsx";
import { Loading } from "../../Siklab.jsx";
import { onboardingRpc } from "../../lib/onboarding.js";
import AdminGrants from "./AdminGrants.jsx";

const PAGE_SIZE = 25;
const labels = { all: "All applications", pending: "Pending review", approved: "Approved", declined: "Declined", returned: "Returned for edits" };
const actions = { submitted: "Submitted", resubmitted: "Resubmitted", approved: "Approved", declined: "Declined",
  returned: "Returned for edits", reopened: "Reopened", suspended: "Suspended", restored: "Restored",
  admin_granted: "Admin access granted", admin_revoked: "Admin access revoked", admin_regranted: "Admin access restored",
  admin_replaced: "Admin replaced" };
const date = (value) => value ? new Date(value).toLocaleString() : "—";

function useRequest(name, args, onDenied) {
  const key = JSON.stringify(args);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState(null);
  useEffect(() => {
    let alive = true;
    onboardingRpc(name, JSON.parse(key)).then((data) => {
      if (alive) setResult({ key, revision, data });
    }).catch((error) => {
      if (!alive) return;
      setResult({ key, revision, failed: true });
      if (error.code === "42501" || error.code === "PGRST301") onDenied();
    });
    return () => { alive = false; };
  }, [name, key, revision, onDenied]);
  return { result: result?.key === key && result.revision === revision ? result : null,
    reload: () => setRevision((value) => value + 1) };
}

function RequestState({ result, retry }) {
  if (!result) return <Loading inline>Loading…</Loading>;
  if (!result.failed) return null;
  return <div className="row"><p role="alert">Could not load this view.</p><button className="btn" onClick={retry}>Try again</button></div>;
}

function Pagination({ page, onPage, more }) {
  return <nav className="row" aria-label="Pagination">
    <button className="btn" disabled={!page} onClick={() => onPage(page - 1)}>Previous</button>
    <span>Page {page + 1}</span>
    <button className="btn" disabled={!more || page >= 3999} onClick={() => onPage(page + 1)}>Next</button>
  </nav>;
}

function ActivityTable({ items, label }) {
  if (!items.length) return <p>No activity recorded.</p>;
  return <TableBox label={label} className="grid stack">
    <thead><tr><th>Time</th><th>Actor</th><th>Target</th><th>Action</th><th>Reason</th></tr></thead>
    <tbody>{items.slice(0, PAGE_SIZE).map((item) => <tr key={item.id}>
      <td>{date(item.occurred_at)}</td><td data-label="Actor">{item.actor}</td><td data-label="Target">{item.target}</td>
      <td data-label="Action">{actions[item.action] || item.action}</td><td data-label="Reason">{item.reason || "—"}</td>
    </tr>)}</tbody>
  </TableBox>;
}

function ApplicationDetail({ id, close, onDenied }) {
  const [historyPage, setHistoryPage] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [failure, setFailure] = useState("");
  const { result, reload } = useRequest("onboarding_application_detail", { p_user: id, p_history_page: historyPage }, onDenied);
  const application = result?.data;

  const decide = async (action, reason = null) => {
    if (action === "decline" && !reason?.trim()) {
      setFailure("Enter an applicant-facing reason.");
      return;
    }
    setBusy(true);
    setFailure("");
    setMessage("");
    try {
      const response = await onboardingRpc("onboarding_decide_application", { p_user: id,
        p_action: action, p_revision: application.revision, p_reason: reason });
      setMessage(response.changed ? "Decision saved." : "This application changed. The latest status is shown below.");
      setHistoryPage(0);
      reload();
    } catch (error) {
      if (error.code === "42501" || error.code === "PGRST301") onDenied();
      setFailure("Could not save the decision. Refresh the application and try again.");
    } finally { setBusy(false); }
  };

  return <section className="card">
    <button className="btn" onClick={close} disabled={busy}>Back to applications</button>
    <RequestState result={result} retry={reload} />
    {message && <p role="status">{message}</p>}
    {failure && <p role="alert">{failure}</p>}
    {result && !result.failed && !application && <p>This application is unavailable.</p>}
    {application && <>
      <h2>{application.full_name || "Application"}</h2>
      <dl>
        <dt>Submitted email</dt><dd>{application.email || "Expired"}</dd>
        <dt>Department or unit</dt><dd>{application.unit || "—"}</dd>
        <dt>Submitted</dt><dd>{date(application.submitted_at)}</dd>
        <dt>Status</dt><dd>{labels[application.status]}</dd>
        {application.reason && <><dt>Applicant-facing reason</dt><dd>{application.reason}</dd></>}
      </dl>
      {application.status === "pending" && <>
        {application.email_changed ? <>
          <p role="status">The submitted email no longer matches the account’s current verified email.</p>
          <button className="btn" disabled={busy} onClick={() => decide("return")}>Return for edits</button>
        </> : <button className="btn primary" disabled={busy} onClick={() => decide("approve")}>Approve application</button>}
        <form className="login" key={application.revision} onSubmit={(event) => {
          event.preventDefault();
          void decide("decline", new FormData(event.currentTarget).get("reason"));
        }}>
          <label>Applicant-facing reason<textarea name="reason" maxLength={500} required /></label>
          <button className="btn" disabled={busy}>Decline application</button>
        </form>
      </>}
      {application.status === "declined" && <button className="btn" disabled={busy} onClick={() => decide("reopen")}>Reopen for edits</button>}
      <h3>Decision history</h3>
      <ActivityTable items={application.history} label="Application history" />
      <Pagination page={historyPage} onPage={setHistoryPage} more={application.history.length > PAGE_SIZE} />
    </>}
  </section>;
}

function Applications({ onDenied }) {
  const [status, setStatus] = useState("pending");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState(null);
  const { result, reload } = useRequest("onboarding_list_applications", { p_status: status, p_search: search, p_page: page }, onDenied);
  const items = result?.data?.items;
  if (selected) return <ApplicationDetail id={selected} onDenied={onDenied} close={() => { setSelected(null); reload(); }} />;
  return <section className="card">
    <h2>Applications</h2>
    {result?.data && <p role="status">{result.data.pending} pending</p>}
    <form className="row" onSubmit={(event) => {
      event.preventDefault();
      setSearch(new FormData(event.currentTarget).get("search").trim());
      setPage(0);
    }}>
      <label>Search by name or email<input type="search" name="search" maxLength={120} defaultValue={search} /></label>
      <button className="btn">Search</button>
      <label>Status<select value={status} onChange={(event) => { setStatus(event.target.value); setPage(0); }}>
        {Object.entries(labels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
      </select></label>
    </form>
    <RequestState result={result} retry={reload} />
    {items?.length ? <TableBox label="Instructor applications" className="grid stack">
      <thead><tr><th>Name</th><th>Verified email</th><th>Unit</th><th>Submitted</th><th>Status</th></tr></thead>
      <tbody>{items.slice(0, PAGE_SIZE).map((item) => <tr key={item.user_id}>
        <td><button className="btn" onClick={() => setSelected(item.user_id)}>{item.full_name || "View application"}</button></td>
        <td data-label="Verified email">{item.email || "—"}</td><td data-label="Unit">{item.unit || "—"}</td>
        <td data-label="Submitted">{date(item.submitted_at)}</td><td data-label="Status">{labels[item.status]}</td>
      </tr>)}</tbody>
    </TableBox> : items && <p>No matching applications.</p>}
    {items && <Pagination page={page} onPage={setPage} more={items.length > PAGE_SIZE} />}
  </section>;
}

function Directory({ onDenied }) {
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [failure, setFailure] = useState("");
  const { result, reload } = useRequest("onboarding_list_instructors", { p_page: page }, onDenied);
  const items = result?.data?.items;
  const action = selected?.suspended ? "Restore" : "Suspend";
  const update = async (event) => {
    event.preventDefault();
    const reason = new FormData(event.currentTarget).get("reason").trim();
    if (!reason) {
      setFailure("Enter an internal reason.");
      return;
    }
    setBusy(true);
    setNotice("");
    setFailure("");
    try {
      const confirmed = await ask({ title: action + " instructor access?",
        text: selected.email, points: !selected.suspended && selected.sections > 0
          ? ["This instructor owns sections. Arrange teaching coverage before suspending access."] : undefined,
        confirm: action, tone: selected.suspended ? "ok" : "danger" });
      if (!confirmed) return;
      const response = await onboardingRpc("onboarding_instructor_access", {
        p_user: selected.user_id, p_action: action.toLowerCase(), p_revision: selected.revision, p_reason: reason,
      });
      setNotice(response.changed ? "Instructor access updated." : "Instructor access changed. Review the latest status.");
      setSelected(null);
      reload();
    } catch (error) {
      if (error.code === "42501" || error.code === "PGRST301") onDenied();
      setFailure("Could not update instructor access. Refresh the directory and try again.");
    } finally { setBusy(false); }
  };
  return <section className="card">
    <h2>Instructor directory</h2>
    <RequestState result={result} retry={reload} />
    {notice && <p role="status">{notice}</p>}
    {failure && <p role="alert">{failure}</p>}
    {items?.length ? <TableBox label="Instructor directory" className="grid stack">
      <thead><tr><th>Instructor</th><th>Email</th><th>Access</th><th>Owned sections</th><th>Action</th></tr></thead>
      <tbody>{items.slice(0, PAGE_SIZE).map((item) => <tr key={item.user_id}>
        <td>{item.full_name || "—"}</td><td data-label="Email">{item.email}</td>
        <td data-label="Access">{item.suspended ? "Suspended" : "Active"}</td><td data-label="Owned sections">{item.sections}</td>
        <td data-label="Action">{item.privileged ? "Managed by operator" : <button className="btn" disabled={busy}
          onClick={() => { setSelected(item); setFailure(""); }}>{item.suspended ? "Restore access" : "Suspend access"}</button>}</td>
      </tr>)}</tbody>
    </TableBox> : items && <p>No instructors to show.</p>}
    {items && <Pagination page={page} onPage={(next) => { if (!busy) { setSelected(null); setPage(next); } }} more={items.length > PAGE_SIZE} />}
    {selected && <form onSubmit={update} className="login" key={selected.user_id}>
      <h3>{action} access for {selected.email}</h3>
      {!selected.suspended && selected.sections > 0 && <p role="status">This instructor owns {selected.sections} {selected.sections === 1 ? "section" : "sections"}. Arrange teaching coverage.</p>}
      <label>Internal reason<textarea name="reason" maxLength={500} required /></label>
      <div className="row">
        <button className="btn primary" disabled={busy}>Review {action.toLowerCase()} action</button>
        <button className="btn" type="button" disabled={busy} onClick={() => setSelected(null)}>Cancel</button>
      </div>
    </form>}
  </section>;
}

function History({ onDenied }) {
  const [page, setPage] = useState(0);
  const { result, reload } = useRequest("onboarding_list_activity", { p_page: page }, onDenied);
  const items = result?.data?.items;
  return <section className="card">
    <h2>Activity history</h2>
    <RequestState result={result} retry={reload} />
    {items && <><ActivityTable items={items} label="Onboarding activity" />
      <Pagination page={page} onPage={setPage} more={items.length > PAGE_SIZE} /></>}
  </section>;
}

export default function AdminWorkspace({ onDenied, signOut }) {
  const [tab, setTab] = useState("applications");
  return <main className="shell wide">
    <header className="topbar">
      <h1>ALAB admin</h1>
      <button className="btn" onClick={signOut}>Sign out</button>
    </header>
    <Tabs className="tabs" label="Admin pages">
      {[["applications", "Applications"], ["directory", "Instructor directory"], ["history", "Activity history"],
        ["admins", "Manage admins"]].map(([id, label]) =>
        <Tab key={id} id={id} on={tab === id} onPick={setTab}>{label}</Tab>)}
    </Tabs>
    <TabPanel id={tab} className="tab-body">
      {tab === "applications" ? <Applications onDenied={onDenied} />
        : tab === "directory" ? <Directory onDenied={onDenied} />
        : tab === "admins" ? <AdminGrants onDenied={onDenied} />
        : <History onDenied={onDenied} />}
    </TabPanel>
  </main>;
}
