import React from "react";

/* The row of tabs and the part of the page they change, connected for screen readers. The arrow keys, Home and End move between tabs
   and Enter opens one: moving alone opens nothing. `locked` keeps the other tabs shut while a quiz is being answered. */
const PANEL = "tab-panel";
const tabId = (id) => "tab-" + id;

function move(e) {
  const tabs = [...e.currentTarget.querySelectorAll("[role=tab]:not(:disabled)")];
  const at = tabs.indexOf(document.activeElement);
  const to = { ArrowRight: at + 1, ArrowDown: at + 1, ArrowLeft: at - 1, ArrowUp: at - 1, Home: 0, End: tabs.length - 1 }[e.key];
  if (at < 0 || to === undefined) return;
  e.preventDefault();
  tabs[(to + tabs.length) % tabs.length].focus();
}

export const Tabs = ({ className, label, children }) => <div className={className} role="tablist" aria-label={label} onKeyDown={move}>{children}</div>;

export const Tab = ({ id, on, onPick, locked, children }) => (
  <button type="button" role="tab" id={tabId(id)} aria-selected={on} aria-controls={PANEL} tabIndex={on ? 0 : -1} className={on ? "on" : ""} disabled={Boolean(locked && !on)} onClick={() => onPick(id)}>{children}</button>
);

export const TabPanel = ({ id, className, children }) => <div className={className} role="tabpanel" id={PANEL} aria-labelledby={tabId(id)}>{children}</div>;
