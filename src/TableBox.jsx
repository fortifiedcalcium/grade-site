import React, { useEffect, useRef, useState } from "react";

/* A table with a name for screen readers, in a box that scrolls sideways when it does not fit. Only then the box itself can be
   reached with Tab, so that the arrow keys can scroll it. */
export default function TableBox({ label, className = "grid", tall = false, children }) {
  const box = useRef(null);
  const [scrolls, setScrolls] = useState(false);
  useEffect(() => {
    if (typeof ResizeObserver === "undefined") return undefined;
    const el = box.current;
    const look = () => setScrolls(el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1);
    const watch = new ResizeObserver(look);
    watch.observe(el);
    watch.observe(el.firstElementChild);
    return () => watch.disconnect();
  }, []);
  return (
    <div className={"scroll" + (tall ? " tall" : "")} ref={box} {...(scrolls ? { tabIndex: 0, role: "group", "aria-label": label + ", scrollable" } : {})}>
      <table className={className} aria-label={label}>{children}</table>
    </div>
  );
}
