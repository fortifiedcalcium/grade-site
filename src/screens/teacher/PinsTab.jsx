import React, { useEffect, useMemo, useRef, useState } from "react";
import Icon from "../../Icon.jsx";
import TableBox from "../../TableBox.jsx";
import { Empty } from "../../Siklab.jsx";
import { ask, tell, tellFailed } from "../../Dialog.jsx";
import Busy from "../../Busy.jsx";
import Menu from "../../Menu.jsx";
import { addedText, addStudent, removeStudent, removeStudents, resetPin, mixedPins, unifyPins, saveEmails, markEmailed, removeStudentPhoto, sectionPhotos } from "../../lib/db.js";
import { useSelection } from "../../lib/useSelection.js";
import { csvCell, downloadText } from "../../lib/util.js";
import { buildMailMergeRows, mailMergeCsv } from "../../lib/mailmerge.js";
import { isValidEmail, parseEmailCsv } from "../../lib/emailpins.js";
import { studentNo, safeId } from "../../lib/keys.js";
import EmailPanel from "./EmailPanel.jsx";
import { SectionPicker, useSectionPicker, codeOf } from "../../lib/sectionPicker.jsx";
import { compareTerms, termOf } from "../../lib/terms.js";

export default function PinsTab({ db, meta, sections, roster, user }) {
  const picker = useSectionPicker(sections);
  const secIds = picker.allIds;
  const [q, setQ] = useState("");
  const [show, setShow] = useState(false);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [emailing, setEmailing] = useState(false);
  const fileRef = useRef(null);
  const [form, setForm] = useState({ id: "", name: "" });
  const activeId = picker.activeId;
  const [photos, setPhotos] = useState({});   // student number -> picture, for the section on screen
  useEffect(() => {
    let alive = true;
    setPhotos({});
    if (activeId) sectionPhotos(db, activeId).then((p) => { if (alive) setPhotos(p); });
    return () => { alive = false; };
  }, [db, activeId]);

  const [mixed, setMixed] = useState([]);   // students whose classes have different PINs (see mixedPins)
  const pinState = useMemo(() => Object.entries(roster).map(([id, r]) => id + ":" + r.pin).sort().join("|"), [roster]);
  useEffect(() => {
    let alive = true;
    mixedPins(db, roster).then((list) => { if (alive) setMixed(list); }).catch(() => { if (alive) setMixed([]); });
    return () => { alive = false; };
  }, [db, pinState]);

  // the same students under each of this instructor's own classes: semester, then subject, then section
  const mixedGroups = useMemo(() => {
    const nos = new Set(mixed.map((m) => m.no)), by = {};
    for (const [id, r] of Object.entries(roster)) if (nos.has(studentNo(id))) (by[r.sec] = by[r.sec] || []).push(r.name + " (" + studentNo(id) + ")");
    const several = new Set(Object.values(sections).map(termOf)).size > 1;
    return Object.entries(by).map(([sec, names]) => {
      const x = sections[sec] || {}, code = codeOf(x), name = x.name || sec, term = termOf(x);
      return { sec, code, name, term, names: names.sort(), title: [several && term, code || "No subject", name].filter(Boolean).join(" · ") };
    }).sort((a, b) => compareTerms(a.term, b.term) || a.code.localeCompare(b.code) || a.name.localeCompare(b.name));
  }, [mixed, roster, sections]);

  const rows = useMemo(
    () =>
      Object.entries(roster)
        .filter(([, r]) => r.sec === activeId)
        .filter(([id, r]) => !q || (id + " " + r.name).toLowerCase().includes(q.toLowerCase()))
        .sort((a, b) => a[1].name.localeCompare(b[1].name)),
    [roster, activeId, q]
  );

  const waiting = rows.filter(([, r]) => r.waiting).length;
  const sel = useSelection(rows.map(([id]) => id));
  const removeSelected = async () => {
    const list = rows.filter(([id]) => sel.has(id)).map(([id, r]) => ({ id, key: r.key }));
    if (!list.length) return;
    if (!(await ask({ title: "Delete " + list.length + " selected student" + (list.length === 1 ? "" : "s") + "?", text: "All of their scores are deleted too. This cannot be undone.", confirm: "Delete", tone: "danger", icon: "trash" }))) return;
    guard(async () => { await removeStudents(db, list); sel.clear(); setMsg("Deleted " + list.length + " student" + (list.length === 1 ? "" : "s") + "."); });
  };

  const guard = async (fn) => {
    setBusy(true);
    setMsg("");
    try { await fn(); } catch (e) { setMsg(e.message || "Something went wrong."); tellFailed("That did not work", e); } finally { setBusy(false); }
  };

  const newPin = async (id, r) => {
    if (!(await ask({ title: "Make a new PIN for " + r.name + "?", text: r.waiting ? "It opens only this class. The PIN from their other instructor stays the same." : "The old PIN will stop working in all of their classes, also those with other instructors.", confirm: "Make new PIN", icon: "key" }))) return;
    guard(async () => {
      const p = await resetPin(db, meta, id, r);
      setMsg("New PIN for " + studentNo(id) + ": " + p);
      tell({ title: "New PIN for " + r.name, text: "The old PIN no longer works. Give this one to the student privately:", code: p, tone: "ok" });
    });
  };
  const useOnePin = async () => {
    const n = mixed.length + " student" + (mixed.length === 1 ? "" : "s");
    if (!(await ask({ title: "Use one PIN for " + n + "?", text: "Each keeps the PIN of the class they were added to first, and it opens all of their classes. Their other PIN stops working, so send the PIN again to those marked as not emailed. Scores and quizzes stay as they are.", confirm: "Use one PIN", icon: "key" }))) return;
    guard(async () => { await unifyPins(db, meta, mixed); setMixed([]); setMsg("Done: " + n + " now " + (mixed.length === 1 ? "has" : "have") + " one PIN for all classes."); });
  };
  const showPhoto = async (id, r) => {
    const no = studentNo(id);
    if (!(await ask({ title: r.name, image: photos[no], text: "Added by the student. If you remove it, the university logo shows instead; the student can add another one.", confirm: "Remove picture", cancel: "Close", tone: "danger" }))) return;
    guard(async () => { await removeStudentPhoto(db, no); setPhotos(({ [no]: gone, ...rest }) => rest); setMsg("Removed the picture of " + r.name + "."); });
  };
  const removeOne = async (id, r) => {
    if (await ask({ title: "Delete " + r.name + "?", text: "All of their scores are deleted too. This cannot be undone.", confirm: "Delete", tone: "danger", icon: "trash" })) guard(() => removeStudent(db, id, r.key));
  };

  const add = (e) => {
    e.preventDefault();
    guard(async () => {
      const r = await addStudent(db, meta, { id: form.id, name: form.name, sec: activeId }, roster);
      setForm({ id: "", name: "" });
      setMsg("Added " + r.no + ". PIN: " + r.pin);
      tell({ title: "Student added", text: addedText(r), code: r.pin, tone: "ok" });
    });
  };

  const changeEmail = (id, r, value) => {
    const v = value.trim();
    if (v === (r.email || "")) return;
    if (v && !isValidEmail(v)) { setMsg("\"" + v + "\" is not a valid email address."); tell({ title: "Email not saved", text: "\"" + v + "\" is not a valid email address.", tone: "danger" }); return; }
    guard(async () => { await saveEmails(db, [{ id, email: v }]); });
  };

  /* A CSV with "Student no." and "Email" columns; rows whose Status starts with "Sent" are marked as already emailed */
  const importEmails = (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file) return;
    guard(async () => {
      const rows = parseEmailCsv(await file.text());
      // a student in several sections has one roster row per section; the email applies to all of them
      const rowIds = (no) => Object.keys(roster).filter((id) => studentNo(id) === safeId(no) && !roster[id].waiting);
      const good = rows.filter((r) => rowIds(r.id).length && isValidEmail(r.email)).flatMap((r) => rowIds(r.id).map((id) => ({ ...r, id })));
      const bad = rows.length - rows.filter((r) => rowIds(r.id).length && isValidEmail(r.email)).length;
      if (!good.length) throw new Error("No usable rows. The file needs a 'Student no.' column and an 'Email' column.");
      await saveEmails(db, good.map((r) => ({ id: r.id, email: r.email })));
      const sent = good.filter((r) => r.sent).map((r) => r.id);
      if (sent.length) await markEmailed(db, sent);
      setMsg("Saved " + good.length + " email" + (good.length === 1 ? "" : "s") + (sent.length ? "; " + sent.length + " marked as already emailed" : "") + (bad ? "; ignored " + bad + " row" + (bad === 1 ? "" : "s") + " (unknown student number, invalid email, or a student who has not confirmed your class yet)." : "."));
    });
  };

  const exportCsv = () => {
    const lines = [["Student no.", "Name", "Section", "PIN"].join(",")];
    rows.forEach(([id, r]) => lines.push([studentNo(id), r.name, sections[r.sec] ? sections[r.sec].name : r.sec, r.pin].map(csvCell).join(",")));
    downloadText("pins-" + (sections[activeId] ? sections[activeId].name : "section") + ".csv", lines.join("\n"));
  };

  const exportMailMerge = () => {
    const list = buildMailMergeRows(roster, sections, window.location.origin);
    downloadText("pin-mail-merge.csv", mailMergeCsv(list));
    setMsg("Downloaded pin-mail-merge.csv with " + list.length + " students from all sections. Add their emails, then follow mailmerge/README.md to send the PINs from Gmail.");
  };

  if (!secIds.length) return <Empty>No sections yet. Import your class record or add a section under Settings first.</Empty>;

  return (
    <>
      <Busy show={busy} text="Saving your changes…" />
      <SectionPicker picker={picker} sections={sections} />
      <div className="tools noprint">
        <input className="search" type="search" aria-label="Search name or number" placeholder="Search name or number" value={q} onChange={(e) => setQ(e.target.value)} />
        <button type="button" className="btn" onClick={() => setShow(!show)}><Icon name="eye" /> {show ? "Hide PINs" : "Show PINs"}</button>
        <button type="button" className="btn primary" aria-expanded={emailing} onClick={() => setEmailing((x) => !x)}><Icon name="mail" /> Email PINs</button>
        <Menu label="PIN files" icon="download" items={[
          { id: "list", label: "Download PIN list", note: "This section, as CSV", onPick: exportCsv },
          { id: "print", label: "Print", note: "This list on paper", icon: "print", onPick: () => window.print() },
          { id: "merge", label: "Mail merge file", note: "All sections, for Gmail", icon: "mail", onPick: exportMailMerge },
          { id: "import", label: "Import emails (CSV)", note: "Student no. and Email columns", icon: "upload", disabled: busy, onPick: () => fileRef.current && fileRef.current.click() },
        ]} />
        <input ref={fileRef} type="file" accept=".csv,.txt,text/csv" hidden onChange={importEmails} aria-label="Email CSV file" />
      </div>
      {sel.selected.length > 0 && (
        <div className="row toolbar">
          <button className="btn danger" disabled={busy} onClick={removeSelected}><Icon name="trash" /> Delete selected ({sel.selected.length})</button>
          <button className="btn ghost" onClick={sel.clear}><Icon name="close" /> Clear selection</button>
        </div>
      )}
      {msg && <div className="banner info" role="status"><Icon name="info" /> {msg}</div>}
      {waiting > 0 && (
        <p className="banner info noprint"><Icon name="hourglass" /> {waiting === 1 ? "1 student here already has" : waiting + " students here already have"} a PIN from another instructor. The next time they sign in with it, they are asked if your class is theirs. After they say yes, that PIN opens your class too and you can see it here. Until then the PIN shown opens only your class.</p>
      )}
      {mixed.length > 0 && (
        <section className="banner info noprint shared-pins" aria-label="Students with more than one PIN">
          <p><Icon name="key" /> {mixed.length === 1 ? "1 student has" : mixed.length + " students have"} a different PIN in another class. A student can use one PIN for all of their classes; scores stay separate.</p>
          <details>
            <summary>See them by subject and section</summary>
            <div className="shared-groups">
              {mixedGroups.map((g) => (
                <div key={g.sec}><strong>{g.title}</strong> <span className="small">({g.names.length})</span>
                  <ul className="names">{g.names.map((n) => <li key={n}>{n}</li>)}</ul></div>
              ))}
            </div>
          </details>
          <button type="button" className="btn" disabled={busy} onClick={useOnePin}>Use one PIN</button>
        </section>
      )}
      {emailing && <EmailPanel db={db} user={user} roster={roster} sections={sections} activeId={activeId} termIds={picker.allIds} term={picker.showTerm ? picker.term : ""} selectedIds={sel.selected} onClose={() => setEmailing(false)} />}
      <div className="card flush">
        <TableBox label="Students and PINs" className="grid stack pins" tall>
            <thead><tr><th className="noprint"><input type="checkbox" aria-label="Select all students" checked={sel.allOn} onChange={(e) => sel.setAll(e.target.checked)} /></th><th>Student no.</th><th>Name</th><th>Email</th><th>PIN</th><th className="noprint"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {rows.map(([id, r]) => (
                <tr key={id}>
                  <td className="noprint"><input type="checkbox" aria-label={"Select " + r.name} checked={sel.has(id)} onChange={() => sel.toggle(id)} /></td>
                  <td>{studentNo(id)}</td>
                  <td>{photos[studentNo(id)]
                    ? <span className="who"><button type="button" className="avatar noprint" onClick={() => showPhoto(id, r)} aria-label={"Picture of " + r.name}><img src={photos[studentNo(id)]} alt="" /></button>{r.name}</span>
                    : r.name}</td>
                  <td className="noprint" data-label="Email"><input type="email" aria-label={"Email of " + r.name} disabled={r.waiting} defaultValue={r.email || ""} key={id + (r.email || "")} placeholder="name@example.com" onBlur={(e) => changeEmail(id, r, e.target.value)} />
                    {r.emailed ? <div className="muted small">PIN emailed {new Date(r.emailed).toLocaleDateString()}</div> : null}</td>
                  <td className="mono" data-label="PIN">{show ? r.pin : "••••••"}{r.waiting && <div className="muted small waiting-note">Waiting for the student</div>}</td>
                  <td className="noprint right"><div className="actions">
                    <button className="btn small" disabled={busy} onClick={() => newPin(id, r)}><Icon name="key" /> Reset PIN</button>
                    <button className="btn small danger" disabled={busy} onClick={() => removeOne(id, r)}><Icon name="trash" /> Delete</button></div></td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={6} className="muted">No students.</td></tr>}
            </tbody>
          </TableBox>
      </div>
      <form className="card row noprint" onSubmit={add}>
        <strong>Add a student to this section</strong>
        <input aria-label="Student number" placeholder="Student number" value={form.id} onChange={(e) => setForm({ ...form, id: e.target.value })} />
        <input aria-label="Full name" placeholder="Full name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <button className="btn primary" disabled={busy}><Icon name="plus" /> Add</button>
      </form>
      <p className="muted small noprint">Give each student their own PIN privately. A student has one PIN for all of their classes, and each of their instructors can see and reset it once the student has confirmed the class. Treat the PIN list like a grade sheet: it is personal data.</p>
    </>
  );
}
