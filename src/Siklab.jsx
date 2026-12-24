import React from "react";
import { POSES } from "./siklab/poses.js";

/* Siklab ("a sudden blaze"), the portal's mascot: the flame of ALAB. Decoration only, there is always text beside it.
   Not used while a quiz is being answered (only once it is being handed in), nor beside a low grade. pose: one of POSES. Drawn by scripts/icons3d/siklab.mjs. */
export default function Siklab({ pose = "wave", size = 112 }) {
  return <span className="siklab" data-pose={pose} aria-hidden="true" style={{ width: size, height: size, backgroundPosition: (Math.max(0, POSES.indexOf(pose)) * 100) / (POSES.length - 1) + "% 0" }} />;
}

/* Siklab running: shown wherever the page makes someone wait. He stands still for people who asked for less motion. */
export function Running({ size = 120 }) {
  return <span className="runner" aria-hidden="true"><span className="siklab" data-pose="run" style={{ width: size, height: size }} /></span>;
}

/* A page that is still being fetched: the same box over a blurred page as Busy.jsx. Shown at once: an animation that reveals it later may
   never start on a page with nothing else on it. It is drawn in place, not in <body>, because the built page has it before any script runs.
   inline: for one part of a page that can already be used, without the box. */
export function Loading({ children = "Loading…", inline }) {
  if (inline) return <div className="loading" role="status"><Running /><p>{children}</p></div>;
  return <div className="busy-overlay" role="status"><div className="busy-box"><Running /><p className="busy-text">{children}</p></div></div>;
}

/* A page or list with nothing in it yet. more: what to do about it, such as a button. */
export function Empty({ children, more }) {
  return (
    <section className="card empty">
      <Siklab pose="think" size={104} />
      <div className="empty-text"><p>{children}</p>{more}</div>
    </section>
  );
}
