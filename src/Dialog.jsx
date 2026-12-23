import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import Icon3D from "./Icon3D.jsx";
import Shape from "./Shape.jsx";
import Siklab from "./Siklab.jsx";

/* The site's own message box, used instead of the browser's confirm() and alert().
     if (!(await ask({ title: "Delete Ana?", text: "This cannot be undone.", confirm: "Delete", tone: "danger", icon: "trash" }))) return;
     tell({ title: "New PIN", code: "ABC123", tone: "ok" });
   title, text (blank lines and line breaks are kept), points (a bulleted list), code (large, to read out or copy), icon,
   siklab (the mascot in this pose instead of an icon; not while a quiz is being answered), image (a picture to look at), other (a third button; the answer is then "other"),
   tone: "danger" | "ok", confirm/cancel (button labels), slot (a new message replaces an open one with the same slot).
   <Dialogs /> in App.jsx draws them. Without it the answer is "no", so nothing is ever deleted unasked. */
let host = null;
let lastId = 0;
const open = (d) => new Promise((resolve) => { if (host) host.add({ ...d, id: ++lastId, resolve }); else resolve(false); });
export const ask = (d) => open({ confirm: "OK", cancel: "Cancel", ...d });
export const tell = (d) => open({ confirm: "OK", ...d, cancel: null });
/* A request the person made did not go through. */
export const tellFailed = (title, e) => tell({ title, text: (e && e.message) || "Something went wrong. Please try again.", tone: "danger", siklab: "worry" });
/* Closes whatever is open, answering "no" (a quiz whose time ran out while it was asking something). */
export const dismissDialogs = () => { if (host) host.clear(); };

function Dialog({ d, done }) {
  const id = useId();
  const box = useRef(null);
  const yes = useRef(null);
  const no = useRef(null);
  const danger = d.tone === "danger";
  useLayoutEffect(() => {
    const el = box.current;
    const before = document.activeElement;
    // showModal keeps the keyboard inside and draws above everything; the attribute is for browsers without it
    if (el.showModal) el.showModal(); else el.setAttribute("open", "");
    (danger && no.current ? no : yes).current.focus();   // Enter must not delete by accident
    return () => {
      if (el.close && el.open) el.close();
      if (before && before.isConnected && before.focus) before.focus({ preventScroll: true });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <dialog ref={box} className={"dialog" + (d.tone ? " " + d.tone : "")} role="alertdialog" aria-modal="true" aria-labelledby={id + "t"} aria-describedby={id + "b"}
      onCancel={(e) => { e.preventDefault(); done(false); }} onClose={(e) => { if (!e.currentTarget.open) done(false); }}
      onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); done(false); } }}
      onPointerDown={(e) => { if (d.cancel && e.target === e.currentTarget) done(false); }}>
      <div className="dialog-box">
        {d.image ? <img className="dialog-image" src={d.image} alt="" /> : <div className={"dialog-mark" + (d.siklab ? " with-siklab" : "")}><Shape />{d.siklab ? <Siklab pose={d.siklab} size={124} /> : <Icon3D name={d.icon || (danger ? "alert" : d.tone === "ok" ? "done" : "info")} size={62} />}</div>}
        <h2 id={id + "t"}>{d.title}</h2>
        <div id={id + "b"} className="dialog-body" tabIndex={d.points || d.text ? 0 : undefined}>
          {d.text && <p>{d.text}</p>}
          {d.points && <ul>{d.points.map((p) => <li key={p}>{p}</li>)}</ul>}
          {d.code && <p className="dialog-code">{d.code}</p>}
        </div>
        <div className="dialog-buttons">
          {d.cancel && <button type="button" ref={no} className="btn" onClick={() => done(false)}>{d.cancel}</button>}
          {d.other && <button type="button" className="btn" onClick={() => done("other")}>{d.other}</button>}
          <button type="button" ref={yes} className={"btn " + (danger && d.cancel ? "solid-danger" : "primary")} onClick={() => done(true)}>{d.confirm}</button>
        </div>
      </div>
    </dialog>
  );
}

export function Dialogs() {
  const [list, setList] = useState([]);
  const now = useRef([]);
  const drop = useCallback((gone, answer) => {
    const out = now.current.filter(gone);
    if (!out.length) return;
    now.current = now.current.filter((d) => !out.includes(d));
    setList(now.current);
    out.forEach((d) => d.resolve(answer));
  }, []);
  useEffect(() => {
    const me = {
      add: (d) => {
        if (d.slot) drop((x) => x.slot === d.slot, false);
        now.current = [...now.current, d];
        setList(now.current);
      },
      clear: () => drop(() => true, false),
    };
    host = me;
    return () => { me.clear(); if (host === me) host = null; };
  }, [drop]);
  return list.map((d) => <Dialog key={d.id} d={d} done={(answer) => drop((x) => x.id === d.id, answer)} />);
}
