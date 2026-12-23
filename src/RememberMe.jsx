import React, { useId } from "react";

/* "Remember me" on the sign-in forms: keeps who signs in (student number or email) on this device, so only the PIN or password is typed next time.
   NEVER store the PIN, password or record key here: students share computers. Off until the person ticks it; signing in without the tick forgets. */
export const remembered = (key) => { try { return window.localStorage.getItem(key) || ""; } catch { return ""; } };
export const remember = (key, on, who) => {
  try { if (on) window.localStorage.setItem(key, who); else window.localStorage.removeItem(key); } catch { /* storage blocked */ }
};

export default function RememberMe({ on, onChange, children }) {
  const id = useId();
  return (
    <div className="remember">
      <label className="inline"><input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} aria-describedby={id} /> Remember me</label>
      <p className="muted small" id={id}>{children}</p>
    </div>
  );
}
