import React from "react";
import { CELLS, COLUMNS } from "./icons3d/order.js";

/* A large 3D icon: one square of the theme's picture (see src/icons3d/icons3d.css), so it changes colour with the theme by itself.
   Decoration only: there is always a text label beside it. Small buttons keep the flat Icon, which stays sharp at 16px.
   `on` is the version for the chosen tab. */
export default function Icon3D({ name, on = false, size = 34 }) {
  let n = CELLS.findIndex(([icon, chosen]) => icon === name && chosen === on);
  if (n < 0) n = CELLS.findIndex(([icon]) => icon === name);
  if (n < 0) return null;
  const at = (i) => (i * 100) / (COLUMNS - 1) + "%";
  return <span className="icon3d" aria-hidden="true" style={{ width: size, height: size, backgroundPosition: at(n % COLUMNS) + " " + at(Math.floor(n / COLUMNS)) }} />;
}
