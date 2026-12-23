import React, { useState } from "react";

/* "Remember me" on the sign-in forms: keeps who signs in (student number or email) on this device, so only the PIN or password is typed next time.
   NEVER store the PIN, password or record key here: students share computers. Off until the person ticks it; signing in without the tick forgets. */
export const remembered = (key) => { try { return window.localStorage.getItem(key) || ""; } catch { return ""; } };
export const remember = (key, on, who) => {
  try { if (on) window.localStorage.setItem(key, who); else window.localStorage.removeItem(key); } catch { /* storage blocked */ }
};

/* The note (children) appears when the box is ticked, the moment it matters; not on later visits, when it is ticked already. */
export default function RememberMe({ on, onChange, children }) {
  const [ticked, setTicked] = useState(false);
  return (
    <div className="remember">
      <label className="inline"><input type="checkbox" checked={on} onChange={(e) => { setTicked(e.target.checked); onChange(e.target.checked); }} /> Remember me</label>
      <div role="status">{on && ticked && <p className="small">{children}</p>}</div>
    </div>
  );
}
