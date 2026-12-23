import React from "react";
import logo from "./logo.js";

/* The wavy badge shape of the design: a circle whose edge goes in and out `waves` times. Decoration only.
   `alive` stacks two of them that turn in opposite directions, so the outline ripples like something breathing (see "movement" in
   styles.css). The frame around them clips the turning corners, which would otherwise make the page scroll sideways. */
export const path = (waves, depth) => {
  const points = [];
  for (let a = 0; a < 360; a += 1.5) {
    const t = (a * Math.PI) / 180, r = 49 - depth + depth * Math.cos(waves * t);
    points.push((50 + r * Math.cos(t)).toFixed(2) + " " + (50 + r * Math.sin(t)).toFixed(2));
  }
  return "M" + points.join("L") + "z";
};
const SHAPES = { badge: path(12, 3), clover: path(4, 9) };

const Wave = ({ d }) => <svg viewBox="0 0 100 100" focusable="false"><path d={d} fill="currentColor" /></svg>;

export default function Shape({ name = "badge", alive = false, className = "" }) {
  return (
    <span className={"shape " + (alive ? "alive " : "") + className} aria-hidden="true">
      <Wave d={SHAPES[name]} />
      {alive && <Wave d={SHAPES[name]} />}
    </span>
  );
}

/* Large, faint shapes behind every page. */
export function Backdrop() {
  return (
    <div className="backdrop noprint" aria-hidden="true">
      <Shape alive className="b1" />
      <Shape name="clover" className="b2" />
      <Shape alive className="b3" />
      <Shape name="clover" className="b4" />
      <Shape name="clover" className="b5" />
    </div>
  );
}

/* The university seal (or a student's own picture) on its moving shape: the headers and sign-in cards of both the student and the instructor pages. */
export function Seal({ className = "", photo = null }) {
  return (
    <div className={"seal " + className}>
      <Shape alive className="seal-back" />
      {photo ? <img className="seal-photo" src={photo} alt="" /> : <img className="logo" src={logo} alt="Bulacan State University" />}
      <Shape name="clover" className="seal-clover" />
    </div>
  );
}

/* The one number a page is about, on the wavy badge: a student's grade, a class average, a quiz average. */
export function Badge({ label, value, word, children }) {
  return (
    <section className="badge" aria-label={label}>
      <Shape alive className="badge-back" />
      <Shape name="clover" className="badge-clover" />
      <div className="badge-text">
        <span className="badge-label">{label}</span>
        <strong className={word ? "badge-word" : "badge-value"}>{word || value}</strong>
        <span className="badge-note">{children}</span>
      </div>
    </section>
  );
}
