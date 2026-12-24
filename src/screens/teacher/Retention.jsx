import React, { useCallback, useEffect, useState } from "react";
import Busy from "../../Busy.jsx";
import { Loading } from "../../Siklab.jsx";
import Icon from "../../Icon.jsx";
import TableBox from "../../TableBox.jsx";
import { ask, tellFailed } from "../../Dialog.jsx";
import { keepSectionLonger, retentionStatus } from "../../lib/db.js";
import { termOf } from "../../lib/terms.js";

/* Automatic deletion, one year after the semester. The database decides the dates and does the deleting every night (the RETENTION part of
   supabase/schema.sql); these screens only show it. */
const SOON = 30;
const dayMs = 86400000;
const show = (d) => new Date(d + "T00:00:00").toLocaleDateString("en-PH", { year: "numeric", month: "long", day: "numeric" });
const daysLeft = (d) => Math.max(0, Math.ceil((new Date(d + "T00:00:00") - Date.now()) / dayMs));
const inDays = (n) => (n === 0 ? "tonight" : "in " + n + " day" + (n === 1 ? "" : "s"));

/* undefined while loading, null when the database does not have it yet */
function useRetention(db, sections) {
  const [status, setStatus] = useState(undefined);
  const changed = JSON.stringify(Object.entries(sections).map(([id, s]) => [id, s.term]).sort());   // a new semester means a new date
  const load = useCallback(() => retentionStatus(db).then(setStatus, () => setStatus(null)), [db]);
  useEffect(() => { load(); }, [load, changed]);
  const dated = status ? Object.keys(sections).filter((id) => status.sections[id]).map((id) => ({ id, name: sections[id].name || id, term: termOf(sections[id]), on: status.sections[id], left: daysLeft(status.sections[id]) })).sort((a, b) => a.on.localeCompare(b.on) || a.name.localeCompare(b.name, undefined, { numeric: true })) : [];
  return { status, load, dated };
}

/* On every instructor screen in the last 30 days, so nobody is surprised. */
export function RetentionWarning({ db, sections, onOpen }) {
  const { status, dated } = useRetention(db, sections);
  const soon = dated.filter((s) => s.left <= SOON);
  if (!status || !status.on || !soon.length) return null;
  return (
    <div className="banner info noprint" role="status">
      <p><Icon name="alert" /> {soon.length === 1 ? soon[0].name + " (" + soon[0].term + ") is" : soon.length + " sections are"} deleted automatically {inDays(soon[0].left)}{soon.length > 1 ? " or later" : ""}, with all student records. Export the grades first if you still need them.</p>
      {onOpen && <button type="button" className="btn small" onClick={onOpen}><Icon name="settings" /> See the dates</button>}
    </div>
  );
}

export default function Retention({ db, sections }) {
  const { status, load, dated } = useRetention(db, sections);
  const [busy, setBusy] = useState(false);
  const never = status ? Object.keys(sections).filter((id) => id in status.sections && !status.sections[id]) : [];
  const keep = async (s) => {
    if (!(await ask({ title: "Keep " + s.name + " longer?", text: "It is kept 90 more days. Do this only while you still need it, for example for a grade question or an INC.", confirm: "Keep 90 days", icon: "refresh" }))) return;
    setBusy(true);
    try { await keepSectionLonger(db, s.id); await load(); } catch (e) { tellFailed("Date not changed", e); } finally { setBusy(false); }
  };
  if (status === undefined) return <Loading inline>Loading the deletion dates…</Loading>;
  return (
    <>
      <Busy show={busy} text="Changing the date…" />
      <h2><Icon name="trash" /> Automatic deletion</h2>
      <div className="card">
        {!status || !status.on ? (
          <p className="banner info" role="status"><Icon name="info" /> Automatic deletion is not on yet. Run the newest supabase/schema.sql in the Supabase SQL Editor to turn it on (see the README).</p>
        ) : (
          <p className="muted small">One year after its semester ends, a section is deleted with its scores, PINs, quizzes and answers. Its students are deleted too, unless they are in another section. This cannot be undone, so export the grades from the Grades tab first. A section changed in the last 30 days waits.</p>
        )}
        {status && dated.length > 0 && (
          <TableBox label="Deletion dates" className="grid stack">
            <thead><tr><th>Section</th><th>Semester</th><th>{status.on ? "Deleted on" : "Would be deleted on"}</th><th><span className="sr-only">Keep longer</span></th></tr></thead>
            <tbody>
              {dated.map((s) => (
                <tr key={s.id}>
                  <td data-label="Section">{s.name}</td>
                  <td data-label="Semester">{s.term}</td>
                  <td data-label="Deleted on">{show(s.on)}{s.left <= SOON && <strong> ({inDays(s.left)})</strong>}</td>
                  <td>{s.left <= SOON && <button type="button" className="btn small" disabled={busy} aria-label={"Keep " + s.name + " 90 more days"} onClick={() => keep(s)}>Keep 90 more days</button>}</td>
                </tr>
              ))}
            </tbody>
          </TableBox>
        )}
        {never.length > 0 && <p className="small"><Icon name="alert" /> Never deleted automatically, because the semester name is not a standard one: {never.map((id) => sections[id].name || id).join(", ")}. Choose a semester for {never.length === 1 ? "it" : "them"} under Sections, or delete {never.length === 1 ? "it" : "them"} there yourself.</p>}
        {status && status.log.length > 0 && (
          <details>
            <summary>Already deleted ({status.log.length})</summary>
            <ul>{status.log.map((l) => <li key={l.deleted + l.section}>{l.section}, {l.term || termOf({})}: {l.students} student{l.students === 1 ? "" : "s"}, {new Date(l.deleted).toLocaleDateString("en-PH", { year: "numeric", month: "long", day: "numeric" })}</li>)}</ul>
          </details>
        )}
      </div>
    </>
  );
}
