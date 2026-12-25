import React, { useMemo, useState } from "react";
import Icon from "../../Icon.jsx";
import TableBox from "../../TableBox.jsx";
import { Empty } from "../../Siklab.jsx";
import Busy from "../../Busy.jsx";
import Menu from "../../Menu.jsx";
import { Badge } from "../../Shape.jsx";
import { ask, tell, tellFailed } from "../../Dialog.jsx";
import { computeGrade, inRecordOrder, isNum } from "../../lib/grading.js";
import { studentNo } from "../../lib/keys.js";
import { SectionPicker, useSectionPicker } from "../../lib/sectionPicker.jsx";
import { addStudent, clearSectionScores, removeStudent, removeStudents, saveScore } from "../../lib/db.js";
import { useSelection } from "../../lib/useSelection.js";
import { buildStats, filterAndSort, namesText, SORT_OPTIONS, STATUS_OPTIONS } from "../../lib/stats.js";
import { buildReport, FORMATS } from "../../lib/report.js";
import { downloadBlob, loadAssets, makeReportFile } from "../../lib/exporters.js";
import { parseScoreInput, fmt2, fmtNum } from "../../lib/util.js";

function ScoreCell({ label, value, max, onCommit }) {
  const shown = value == null ? "" : String(value);
  const [text, setText] = useState(shown);
  const [state, setState] = useState("");
  const [prev, setPrev] = useState(shown);
  if (shown !== prev) { // database changed (e.g. another device): show it
    setPrev(shown);
    setText(shown);
  }
  const over = isNum(parseScoreInput(text)) && parseScoreInput(text) > max;
  const shownNum = parseScoreInput(text);
  // colour hint only: below 75% of the maximum fails, 75% up to 78.5% is borderline (see DEFAULT_SCALE)
  const perf = isNum(shownNum) && max > 0 ? (shownNum / max < 0.75 ? "fail" : shownNum / max < 0.785 ? "borderline" : "pass") : undefined;
  const commit = async () => {
    if (text.trim() === shown) return;
    const v = parseScoreInput(text);
    setState("saving");
    try {
      await onCommit(v);
      setState("");
    } catch (e) {
      setState("error");
      // not while another score is being typed: the box would take the keyboard and save half a number
      if (!document.activeElement || !document.activeElement.matches("input.cell")) tell({ title: "Score not saved", text: "The score you typed is still in the box, outlined in red. " + ((e && e.message) || "Check your connection") + "\n\nClick the box, then press Enter to try again.", tone: "danger", slot: "score" });
    }
  };
  return (
    <input
      className={"cell" + (over ? " over" : "") + (state === "error" ? " err" : "") + (state === "saving" ? " saving" : "")}
      data-perf={perf}
      value={text}
      inputMode="decimal"
      aria-label={label + ", out of " + fmtNum(max)}
      aria-invalid={over || state === "error" || undefined}
      title={over ? "Higher than the maximum of " + max : state === "error" ? "Not saved – try again" : ""}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { setText(shown); e.currentTarget.blur(); } }}
    />
  );
}

export default function GradesTab({ db, meta, sections, roster, records, goImport }) {
  const picker = useSectionPicker(sections);
  const secIds = picker.allIds;
  const [q, setQ] = useState("");
  const [form, setForm] = useState({ id: "", name: "" });
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [status, setStatus] = useState("all");
  const [sort, setSort] = useState("name");
  const [show, setShow] = useState("both");
  const [hiddenCats, setHiddenCats] = useState([]);
  const [showFinal, setShowFinal] = useState(true);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const sec = useMemo(() => inRecordOrder(sections[picker.activeId]) || null, [sections, picker.activeId]);   // columns in class record order
  const activeId = picker.activeId;

  const everyone = useMemo(() => {
    if (!sec) return [];
    return Object.entries(roster)
      .filter(([, r]) => r.sec === activeId)
      .map(([id, r]) => {
        const s = (records[r.key] && records[r.key].s) || {};
        return { id, name: r.name, key: r.key, s, ack: records[r.key] && records[r.key].ack, g: computeGrade(sec.scheme, s) };
      });
  }, [roster, records, activeId, sec]);
  const graded = useMemo(() => everyone.filter((r) => !q || (r.id + " " + r.name).toLowerCase().includes(q.toLowerCase())), [everyone, q]);
  const totals = useMemo(() => {   // the whole section, whatever is searched or filtered
    const done = everyone.filter((r) => !r.g.pending);
    const passed = done.filter((r) => r.g.remarks === "Passed").length;
    return { average: done.length ? done.reduce((a, r) => a + r.g.total, 0) / done.length : null, passed, failed: done.length - passed, pending: everyone.length - done.length };
  }, [everyone]);
  const rows = useMemo(() => filterAndSort(graded, status, sort), [graded, status, sort]);

  const sel = useSelection(rows.map((r) => r.id));

  if (!secIds.length) {
    return (
      <Empty more={<button className="btn primary" onClick={goImport}><Icon name="import" /> Go to Import</button>}>No sections yet. Import your class record, or add a section under Settings.</Empty>
    );
  }

  const guard = async (fn) => {
    setBusy(true);
    setMsg("");
    try { await fn(); } catch (e) { setMsg(e.message || "Something went wrong."); tellFailed("That did not work", e); } finally { setBusy(false); }
  };
  const add = (e) => {
    e.preventDefault();
    guard(async () => {
      const r = await addStudent(db, meta, { id: form.id, name: form.name, sec: activeId }, roster);
      setForm({ id: "", name: "" });
      setMsg("Added " + r.no + ". PIN: " + r.pin + " (also under Students & PINs)");
      tell({ title: "Student added", text: "Student number " + r.no + ". " + (r.hadPin ? "They already have a PIN from another class, and it opens this one too:" : "Give this PIN to the student privately (it is also under Students & PINs):"), code: r.pin, tone: "ok" });
    });
  };
  const removeSelected = async () => {
    const list = rows.filter((r) => sel.has(r.id)).map((r) => ({ id: r.id, key: r.key }));
    if (!list.length) return;
    if (!(await ask({ title: "Delete " + list.length + " selected student" + (list.length === 1 ? "" : "s") + "?", text: "All of their scores are deleted too. This cannot be undone.", confirm: "Delete", tone: "danger", icon: "trash" }))) return;
    guard(async () => { await removeStudents(db, list); sel.clear(); setMsg("Deleted " + list.length + " student" + (list.length === 1 ? "" : "s") + "."); });
  };
  const clearScores = async () => {
    const n = Object.values(roster).filter((r) => r.sec === activeId).length;
    if (!n) return setMsg("This section has no students.");
    if (!(await ask({ title: 'Clear ALL scores in "' + sec.name + '"?', text: "The scores of " + n + " student" + (n === 1 ? "" : "s") + " are deleted. Students and PINs stay. This cannot be undone.", confirm: "Clear scores", tone: "danger", icon: "trash" }))) return;
    guard(async () => { await clearSectionScores(db, activeId, roster); setMsg("Cleared the scores of " + n + " student" + (n === 1 ? "" : "s") + "."); });
  };
  const remove = async (r) => { if (await ask({ title: "Delete " + r.name + "?", text: "All of their scores are deleted too. This cannot be undone.", confirm: "Delete", tone: "danger", icon: "trash" })) guard(() => removeStudent(db, r.id, r.key)); };

  const allCats = sec.scheme.categories;
  const cats = allCats.filter((c) => !hiddenCats.includes(c.id));
  const items = cats.flatMap((c) => (c.items || []).map((i) => ({ ...i, cat: c.id })));
  const showStudents = show !== "stats";
  const showStats = show !== "students";
  const stats = buildStats(sec, rows, cats.map((c) => c.id));
  const statCells = [["Highest", "max"], ["Lowest", "min"], ["Average", "avg"]];
  const fmtStat = (v) => (isNum(v) ? fmt2(v) : "—");
  const toggleCat = (id) => setHiddenCats((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  /* how many of the choices under Filters are not the usual ones: shown on the button, so a hidden filter is never a surprise */
  const colsHidden = hiddenCats.some((id) => allCats.some((c) => c.id === id)) || !showFinal;
  const changed = [status !== "all", sort !== "name", show !== "both", colsHidden].filter(Boolean).length;
  const resetFilters = () => { setStatus("all"); setSort("name"); setShow("both"); setHiddenCats([]); setShowFinal(true); };

  /* one line describing what is filtered, shown above the table and printed on the exports */
  const filterNote = [
    status !== "all" && "Status: " + STATUS_OPTIONS.find(([id]) => id === status)[1],
    q && 'Search: "' + q + '"',
    colsHidden && "Columns: " + [...cats.map((c) => c.title), ...(showFinal ? ["Final grade"] : [])].join(", "),
    sort !== "name" && "Sorted by: " + SORT_OPTIONS.find(([id]) => id === sort)[1],
    show !== "both" && (show === "stats" ? "Statistics only" : "Students only"),
  ].filter(Boolean).join("  ·  ");

  const exportReport = async (format) => {
    setExporting(true);
    setMsg("");
    try {
      const report = buildReport({ sec, meta, students: rows.map((r) => ({ id: studentNo(r.id), name: r.name, s: r.s, ack: r.ack })), view: { hiddenCats, showFinal, show, filterNote } });
      const assets = format === "csv" ? null : await loadAssets();
      const { blob, filename } = await makeReportFile(format, report, assets);
      downloadBlob(blob, filename);
      setMsg("Exported " + filename + " (" + rows.length + " student" + (rows.length === 1 ? "" : "s") + ").");
    } catch (e) {
      console.error("Export failed:", e);
      setMsg("Could not export: " + (e.message || "unknown error"));
      tellFailed("Could not export", e);
    } finally {
      setExporting(false);
    }
  };

  return (
    <>
      <Busy show={busy || exporting} text={exporting ? "Preparing your file…" : "Saving your changes…"} />
      <SectionPicker picker={picker} sections={sections} />
      <div className="lead">
      <Badge label="Class average" value={totals.average == null ? "—" : fmt2(totals.average)}>{everyone.length} student{everyone.length === 1 ? "" : "s"}</Badge>
      <div className="lead-side">
      <dl className="tiles kpis" aria-label={"Class summary of " + sec.name}>
        <div className="kpi"><dt>passed</dt><dd>{totals.passed}</dd></div>
        <div className="kpi"><dt>failed</dt><dd>{totals.failed}</dd></div>
        <div className="kpi"><dt>waiting for a final exam score</dt><dd>{totals.pending}</dd></div>
      </dl>
      </div>
      </div>
      <div className="tools noprint">
        <input className="search" type="search" aria-label="Search name or number" placeholder="Search name or number" value={q} onChange={(e) => setQ(e.target.value)} />
        <button type="button" className="btn" aria-label={`Filters${changed > 0 ? `, ${changed} on` : ""}`} aria-expanded={filtersOpen} aria-controls="grade-filters" onClick={() => setFiltersOpen(!filtersOpen)}><Icon name="filter" /> Filters{changed > 0 && <span className="count" aria-hidden="true">{changed}</span>} <Icon name="down" className="chevron" /></button>
        <Menu label={exporting ? "Exporting…" : "Export"} icon="download" disabled={exporting || !rows.length} items={FORMATS.map(([id, label]) => ({ id, label, onPick: () => exportReport(id) }))} />
      </div>
      <div className="card filters noprint" id="grade-filters" hidden={!filtersOpen}>
        <div className="filter-fields">
          <label><Icon name="info" /> Status
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              {STATUS_OPTIONS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
          <label><Icon name="sort" /> Sort
            <select value={sort} onChange={(e) => setSort(e.target.value)}>
              {SORT_OPTIONS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
          <label><Icon name="eye" /> View
            <select value={show} onChange={(e) => setShow(e.target.value)}>
              <option value="both">Students and statistics</option>
              <option value="students">Students only</option>
              <option value="stats">Statistics only</option>
            </select>
          </label>
        </div>
        <fieldset className="cols">
          <legend>Columns shown</legend>
          {allCats.map((c) => (
            <label className="inline" key={c.id}><input type="checkbox" checked={!hiddenCats.includes(c.id)} onChange={() => toggleCat(c.id)} /> {c.title}</label>
          ))}
          <label className="inline"><input type="checkbox" checked={showFinal} onChange={(e) => setShowFinal(e.target.checked)} /> Final grade</label>
        </fieldset>
      </div>
      <div className="row tools-note noprint">
        <span className="muted small" role="status">{rows.length === everyone.length ? rows.length : rows.length + " of " + everyone.length} student{everyone.length === 1 ? "" : "s"}{filterNote && "  ·  " + filterNote}</span>
        {(changed > 0 || q) && <button type="button" className="btn small" onClick={() => { resetFilters(); setQ(""); }}><Icon name="close" /> Clear filters</button>}
      </div>
      {sel.selected.length > 0 && (
        <div className="row toolbar">
          <button className="btn danger" disabled={busy} onClick={removeSelected}><Icon name="trash" /> Delete selected ({sel.selected.length})</button>
          <button className="btn ghost" onClick={sel.clear}><Icon name="close" /> Clear selection</button>
        </div>
      )}
      <div className="card flush">
        <TableBox label="Scores" className="grid sheet" tall>
            <thead>
              <tr>
                <th rowSpan={2} className="stick l1">
                  <label className="inline"><input type="checkbox" aria-label="Select all students" checked={sel.allOn} onChange={(e) => sel.setAll(e.target.checked)} /> No.</label>
                </th>
                <th rowSpan={2} className="stick l2">Name</th>
                {cats.map((c) => <th key={c.id} data-cat={c.id} colSpan={(c.items || []).length} className="grp">{c.title} ({fmtNum(c.weight)}%)</th>)}
                {showFinal && <><th rowSpan={2} className="num final-col">Final</th><th rowSpan={2} className="num final-col">Eq.</th><th rowSpan={2} className="final-col">Remarks</th></>}
                <th rowSpan={2}>Posting</th>
                <th rowSpan={2}><span className="sr-only">Delete</span></th>
              </tr>
              <tr>
                {cats.flatMap((c) => (c.items || []).map((i) => <th key={i.k} data-cat={c.id} className="num sub" title={i.label}>{i.label}<br /><span className="muted">/{fmtNum(i.max)}</span></th>))}
              </tr>
            </thead>
            <tbody>
              {showStudents && rows.map((r) => {
                const g = r.g;
                return (
                  <tr key={r.id}>
                    <td className="stick l1">
                      <label className="inline"><input type="checkbox" aria-label={"Select " + r.name} checked={sel.has(r.id)} onChange={() => sel.toggle(r.id)} /> {studentNo(r.id)}</label>
                    </td>
                    <td className="stick l2">{r.name}</td>
                    {items.map((i) => (
                      <td key={i.k} className="num">
                        <ScoreCell label={r.name + ", " + i.label} value={r.s[i.k]} max={i.max} onCommit={(v) => saveScore(db, r.key, i.k, v)} />
                      </td>
                    ))}
                    {showFinal && (
                      <>
                        <td className="num"><strong>{g.pending ? "—" : fmt2(g.total)}</strong></td>
                        <td className="num">{g.pending ? "—" : g.equiv.toFixed(2)}</td>
                        <td><span className={g.pending ? "wait" : g.remarks === "Passed" ? "ok" : "bad"}>{g.pending ? "Pending" : g.remarks}</span></td>
                      </>
                    )}
                    <td>
                      {/* empty until the student presses "I acknowledge my grade"; their scores changing clears it again */}
                      {r.ack ? <span className="ok" title={"Acknowledged " + new Date(r.ack).toLocaleString()}><Icon name="check" /> Ready for posting</span> : null}
                    </td>
                    <td><button className="btn small danger" disabled={busy} aria-label={"Delete " + r.name} onClick={() => remove(r)}><Icon name="trash" /> Delete</button></td>
                  </tr>
                );
              })}
              {!rows.length && <tr><td colSpan={items.length + (showFinal ? 3 : 0) + 4} className="muted">No students found.</td></tr>}
            </tbody>
            {showStats && rows.length > 0 && (
              <tfoot>
                {statCells.map(([label, pick]) => (
                  <tr key={pick} className="stat">
                    <th className="stick l1">{label}</th>
                    <td className="stick l2"></td>
                    {items.map((i) => <td key={i.k} className="num">{fmtStat(stats.items[i.k][pick])}</td>)}
                    {showFinal && (
                      <>
                        <td className="num">{fmtStat(stats.final[pick])}</td>
                        <td className="num">{pick === "avg" ? fmtStat(stats.equiv.avg) : "—"}</td>
                        <td></td>
                      </>
                    )}
                    <td></td>
                    <td></td>
                  </tr>
                ))}
              </tfoot>
            )}
          </TableBox>
      </div>
      {showStats && rows.length > 0 && (
        <section className="card flush" aria-label="Statistics by component">
          <h2 className="card-title"><Icon name="summary" /> Statistics</h2>
          <p className="muted small card-note">Points earned out of each component's weight, for the {rows.length} student{rows.length === 1 ? "" : "s"} shown. Blank scores are not counted. "Average scored by" is the student whose points are closest to the average.</p>
          <TableBox label="Highest, lowest and average points">
              <thead><tr><th>Component</th><th className="num">Weight</th><th className="num">Counted</th><th className="num">Highest</th><th className="num">Lowest</th><th className="num">Average</th><th>Highest scored by</th><th>Lowest scored by</th><th>Average scored by</th></tr></thead>
              <tbody>
                {stats.cats.map((c) => (
                  <tr key={c.id}>
                    <td>{c.title}</td><td className="num">{fmtNum(c.weight)}%</td><td className="num">{c.n}</td>
                    <td className="num">{fmtStat(c.max)}</td><td className="num">{fmtStat(c.min)}</td><td className="num">{fmtStat(c.avg)}</td>
                    <td>{namesText(c.highest)}</td><td>{namesText(c.lowest)}</td><td>{namesText(c.closest)}</td>
                  </tr>
                ))}
                {showFinal && (
                  <tr className="hl">
                    <td>Final grade</td><td className="num">{fmtNum(allCats.reduce((a, c) => a + (isNum(c.weight) ? c.weight : 0), 0))}%</td><td className="num">{stats.final.n}</td>
                    <td className="num">{fmtStat(stats.final.max)}</td><td className="num">{fmtStat(stats.final.min)}</td><td className="num">{fmtStat(stats.final.avg)}</td>
                    <td>{namesText(stats.final.highest)}</td><td>{namesText(stats.final.lowest)}</td><td>{namesText(stats.final.closest)}</td>
                  </tr>
                )}
              </tbody>
            </TableBox>
        </section>
      )}
      {msg && <div className="banner info" role="status"><Icon name="info" /> {msg}</div>}
      <form className="card row noprint" onSubmit={add}>
        <strong>Add a student to this section</strong>
        <input aria-label="Student number" placeholder="Student number" value={form.id} onChange={(e) => setForm({ ...form, id: e.target.value })} />
        <input aria-label="Full name" placeholder="Full name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <button className="btn primary" disabled={busy}><Icon name="plus" /> Add</button>
      </form>
      <p className="muted small">Scores save automatically and appear on students' screens when they refresh. Leave a cell empty for no score (counts as 0). Text such as INC or DRP is shown to the student but counts as 0.</p>
      <section className="card row danger-zone noprint" aria-labelledby="clear-title">
        <div>
          <h2 id="clear-title">Clear scores</h2>
          <p className="muted small">Deletes every score in {sec.name}. Students and PINs stay.</p>
        </div>
        <button className="btn danger" disabled={busy} onClick={clearScores}><Icon name="trash" /> Clear all scores</button>
      </section>
    </>
  );
}
