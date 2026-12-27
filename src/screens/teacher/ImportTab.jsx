import React, { useState } from "react";
import Icon from "../../Icon.jsx";
import TableBox from "../../TableBox.jsx";
import { tellFailed } from "../../Dialog.jsx";
import Busy from "../../Busy.jsx";
import { sheetsFromWorkbook, parseClassRecord } from "../../lib/importer.js";
import { importData } from "../../lib/db.js";
import { LEGACY_TERM, termsOf } from "../../lib/terms.js";
import TermSelect from "../../lib/TermSelect.jsx";

export default function ImportTab({ db, meta, sections, roster, takenIds, manager = true }) {
  const [parsed, setParsed] = useState(null);
  const [fileName, setFileName] = useState("");
  const [details, setDetails] = useState({ title: meta.title || "", term: meta.term || "", note: meta.note || "" });
  const knownTerms = termsOf(sections);
  const [term, setTerm] = useState(() => knownTerms[0] || LEGACY_TERM);
  const [removeMissing, setRemoveMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");

  const onFile = async (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    setError(""); setResult(null); setParsed(null); setFileName(f.name);
    try {
      const XLSX = await import("xlsx");
      const res = parseClassRecord(sheetsFromWorkbook(XLSX, await f.arrayBuffer(), "array"));
      if (res.errors.length) { setError(res.errors.join(" ")); return; }
      setParsed(res);
      setDetails((d) => ({ title: d.title || res.title || "", term: d.term || res.term || "", note: d.note }));
    } catch (err) {
      setError("Could not read that file. Use the .xlsx class record.");
    }
  };

  const run = async () => {
    setBusy(true); setError(""); setProgress(0);
    try {
      setResult(await importData(db, parsed, { meta, sections, roster, details, term, taken: takenIds, removeMissing, manager, onProgress: setProgress }));
      setParsed(null);
    } catch (err) {
      setError("Import failed: " + (err.message || "unknown error"));
      tellFailed("Import failed", err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Busy show={busy} text={"Importing students… " + progress + (parsed ? " of " + parsed.students.length : "")} />
      <div className="card">
        <h2><Icon name="import" /> Import class record (.xlsx)</h2>
        <p className="muted">
          Reads every visible sheet of your class record into the semester you choose below; earlier semesters are left untouched. Scores in the file replace the scores in the database for the same students. A blank cell changes nothing, so quiz scores stay; to erase a score, empty it under Grades.
          Existing students keep their PINs; new students get a new PIN.
        </p>
        <input type="file" aria-label="Class record file" accept=".xlsx,.xlsm,.xls,.csv" onChange={onFile} disabled={busy} />
        {error && <p className="error" role="alert"><Icon name="alert" /> {error}</p>}
      </div>

      {parsed && (
        <div className="card">
          <h2><Icon name="check" /> Ready to import: {fileName}</h2>
          <TableBox label="Sections to import">
            <thead><tr><th>Section</th><th className="num">Students</th><th>Categories</th></tr></thead>
            <tbody>
              {parsed.sections.map((s) => (
                <tr key={s.id}><td>{s.name}</td><td className="num">{s.count}</td><td>{s.scheme.categories.map((c) => c.title + " " + c.weight + "%").join(", ")}</td></tr>
              ))}
            </tbody>
          </TableBox>
          {parsed.notes.map((n, i) => <p key={"n" + i} className="muted small">{n}</p>)}
          {parsed.warnings.length > 0 && (
            <details open>
              <summary>{parsed.warnings.length} warning(s)</summary>
              <ul>{parsed.warnings.map((w, i) => <li key={i} className="small">{w}</li>)}</ul>
            </details>
          )}
          {parsed.mismatches.length > 0 && (
            <details open>
              <summary>Final grade differs from your file for {parsed.mismatches.length} student(s)</summary>
              <p className="muted small">The app recomputes grades from the raw scores. Check these rows in your spreadsheet, the formula may be off.</p>
              <ul>{parsed.mismatches.map((m, i) => <li key={i} className="small">{m.id} ({m.section}): file {m.sheet}, app {m.app}</li>)}</ul>
            </details>
          )}
          <div className="form-grid three">
            {manager && <label><Icon name="tag" /> Page title<input value={details.title} onChange={(e) => setDetails({ ...details, title: e.target.value })} /></label>}
            <label><Icon name="calendar" /> Semester of these sections<TermSelect value={term} known={knownTerms} onChange={setTerm} /></label>
            {manager && <label><Icon name="calendar" /> Term shown to students<TermSelect value={details.term} blank="None" known={knownTerms} onChange={(v) => setDetails({ ...details, term: v })} /></label>}
            {manager && <label className="span2"><Icon name="note" /> Note shown to students<input value={details.note} onChange={(e) => setDetails({ ...details, note: e.target.value })} /></label>}
          </div>
          <label className="inline"><input type="checkbox" checked={removeMissing} onChange={(e) => setRemoveMissing(e.target.checked)} /> Delete students of this semester that are in the database but not in this file</label>
          <p><button className="btn primary" onClick={run} disabled={busy}><Icon name="import" /> {busy ? "Importing… " + progress + "/" + parsed.students.length : "Import " + parsed.students.length + " students"}</button></p>
        </div>
      )}

      {result && (
        <div className="banner info">
          Imported {result.total} students ({result.created} new with new PINs, {result.kept} kept their PIN{result.removed ? ", " + result.removed + " removed" : ""}).{result.waiting ? " " + result.waiting + (result.waiting === 1 ? " already has a PIN from another instructor and is" : " already have a PIN from another instructor and are") + " asked to confirm your class at the next sign-in." : ""}
          Open "Students & PINs" to hand out PINs.
        </div>
      )}
    </>
  );
}
