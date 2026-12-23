import React, { useEffect, useRef, useState } from "react";
import Icon from "./Icon.jsx";
import { applyPalette, applyTheme, getPalette, getTheme, PALETTES, savePalette, saveTheme } from "./lib/theme.js";

/* Colour theme and light/dark, chosen per person and remembered on this device. */
export default function ThemeToggle() {
  const [theme, setTheme] = useState(getTheme);
  const [palette, setPalette] = useState(getPalette);
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  const opener = useRef(null);
  const dark = theme === "dark";
  const toggle = () => {
    const next = dark ? "light" : "dark";
    applyTheme(next);
    saveTheme(next);
    setTheme(next);
  };
  const pick = (id) => {
    applyPalette(id);
    savePalette(id);
    setPalette(id);
  };
  useEffect(() => {
    if (!open) return undefined;
    const outside = (e) => { if (!box.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === "Escape") { setOpen(false); opener.current.focus(); } };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", onKey); };
  }, [open]);
  return (
    <div className="look noprint" ref={box}>
      <button type="button" ref={opener} className="btn small" aria-expanded={open} aria-controls="color-themes" onClick={() => setOpen(!open)}>
        <Icon name="palette" /> Colors
      </button>
      <button type="button" className="btn small" onClick={toggle} aria-pressed={dark} aria-label="Dark theme">
        <Icon name={dark ? "sun" : "moon"} /> {dark ? "Light" : "Dark"}
      </button>
      {open && (
        <div className="look-panel" id="color-themes" role="group" aria-label="Color theme">
          {PALETTES.map((p) => (
            <button type="button" key={p.id} className="look-choice" aria-pressed={palette === p.id} onClick={() => pick(p.id)}>
              <span className="look-swatch" aria-hidden="true">{p.swatch.map((c) => <span key={c} style={{ background: c }} />)}</span>
              {p.name}
              {palette === p.id && <Icon name="check" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
