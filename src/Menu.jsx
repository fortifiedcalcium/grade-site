import React, { useEffect, useId, useRef, useState } from "react";
import Icon from "./Icon.jsx";

/* A button that opens a short list of actions, so that actions used now and then do not crowd the ones used all the time.
   `items` = [{ id, label, note, icon, onPick, disabled }]. Escape, a press outside or tabbing away closes it. */
export default function Menu({ label, icon, items, disabled }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  const opener = useRef(null);
  const id = useId();
  useEffect(() => {
    if (!open) return undefined;
    const outside = (e) => { if (!box.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === "Escape") { setOpen(false); opener.current.focus(); } };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("focusin", outside); document.removeEventListener("keydown", onKey); };
  }, [open]);
  const pick = (item) => { opener.current.focus(); setOpen(false); item.onPick(); };
  return (
    <div className="menu" ref={box}>
      <button type="button" ref={opener} className="btn" disabled={disabled} aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)}>
        <Icon name={icon} /> {label} <Icon name="down" className="chevron" />
      </button>
      {open && (
        <div className="menu-panel" id={id} role="group" aria-label={label}>
          {items.map((i) => (
            <button type="button" key={i.id} disabled={i.disabled} onClick={() => pick(i)}>
              <Icon name={i.icon || icon} /> <span>{i.label}{i.note && <span className="muted small">{i.note}</span>}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
