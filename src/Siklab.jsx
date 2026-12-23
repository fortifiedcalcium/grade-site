import React from "react";
import { POSES } from "./siklab/poses.js";

/* Siklab ("a sudden blaze"), the portal's mascot: the flame of ALAB. Decoration only, there is always text beside it.
   Not used while a quiz is being answered, nor beside a low grade. pose: one of POSES. Drawn by scripts/icons3d/siklab.mjs. */
export default function Siklab({ pose = "wave", size = 112 }) {
  return <span className="siklab" data-pose={pose} aria-hidden="true" style={{ width: size, height: size, backgroundPosition: (Math.max(0, POSES.indexOf(pose)) * 100) / (POSES.length - 1) + "% 0" }} />;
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
