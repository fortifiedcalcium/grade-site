import React, { useEffect, useRef, useState } from "react";
import Icon from "./Icon.jsx";
import DisplayOptions from "./DisplayOptions.jsx";
import { applyPalette, applyTheme, getPalette, getTheme, PALETTES, savePalette, saveTheme } from "./lib/theme.js";

/* Accessibility options, colour theme and light/dark, chosen per person and remembered on this device. They rise out of one round button and fold
   back into it on a press elsewhere, so they never stay over the page. Floats at the lower right, so it is in reach while scrolling. */
export default function ThemeToggle() {
  const [theme, setTheme] = useState(getTheme);
  const [palette, setPalette] = useState(getPalette);
  const [unfolded, setUnfolded] = useState(false);
  const [open, setOpen] = useState("");   // "access", "colors" or neither
  const box = useRef(null);
  const folder = useRef(null);
  const access = useRef(null);
  const colors = useRef(null);
  const dark = theme === "dark";
  const toggle = () => {
    const next = dark ? "light" : "dark";
    applyTheme(next);
    saveTheme(next);
    setTheme(next);
  };
  const fold = () => {
    setOpen("");
    setUnfolded(!unfolded);
  };
  const pick = (id) => {
    applyPalette(id);
    savePalette(id);
    setPalette(id);
  };
  useEffect(() => {
    if (!unfolded) return undefined;
    const outside = (e) => { if (!box.current.contains(e.target)) { setOpen(""); setUnfolded(false); } };
    const onKey = (e) => {   // one step back at a time
      if (e.key !== "Escape") return;
      if (open) { setOpen(""); (open === "access" ? access : colors).current.focus(); } else { setUnfolded(false); folder.current.focus(); }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", onKey); };
  }, [open, unfolded]);
  return (
    <section className="look noprint" aria-label="Display" ref={box}>
      <button type="button" ref={folder} className="btn small look-fold" aria-label="Display settings" title={unfolded ? "Hide display settings" : "Display settings"} aria-expanded={unfolded} aria-controls="look-buttons" onClick={fold}>
        <Icon name={unfolded ? "close" : "gear"} size={26} />
      </button>
      <div className={"look-buttons" + (unfolded ? " unfolded" : "")} id="look-buttons" inert={!unfolded}>
        <button type="button" ref={access} className="btn small look-access" title="Accessibility" aria-expanded={open === "access"} aria-controls="display-options" onClick={() => setOpen(open === "access" ? "" : "access")}>
          <Icon name="access" size={22} /> <span className="look-label">Accessibility</span>
        </button>
        <button type="button" ref={colors} className="btn small" aria-expanded={open === "colors"} aria-controls="color-themes" onClick={() => setOpen(open === "colors" ? "" : "colors")}>
          <Icon name="palette" size={18} /> <span className="look-label">Colors</span>
        </button>
        <button type="button" className="btn small" onClick={toggle} aria-label={dark ? "Light theme" : "Dark theme"}>
          <Icon name={dark ? "sun" : "moon"} size={18} /> <span className="look-label">{dark ? "Light" : "Dark"}</span>
        </button>
      {open === "access" && <div className="look-panel options-panel" id="display-options" role="group" aria-label="Accessibility"><DisplayOptions /></div>}
      {open === "colors" && (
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
    </section>
  );
}
