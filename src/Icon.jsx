import React from "react";

/* Small inline SVG icon set (no external requests, so it works with the site's CSP).
   Icons are decorative by default: the visible text label stays the accessible name.
   Pass `label` for an icon that stands alone. */
const PATHS = {
  refresh: "M20 12a8 8 0 1 1-2.34-5.66M20 4v5h-5",
  logout: "M9 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h4M16 8l4 4-4 4M20 12H9",
  summary: "M4 20V10M10 20V4M16 20v-8M22 20H2",
  scores: "M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01",
  scale: "M4 20h16M6 20V10M12 20V4M18 20v-7",
  grades: "M4 5h16v14H4zM4 10h16M4 15h16M10 5v14",
  users: "M16 20v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 4 18.5V20M10 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM20 20v-1.5a3.5 3.5 0 0 0-2.5-3.35M15.5 4.15a3.5 3.5 0 0 1 0 6.7",
  import: "M12 3v12M7 10l5 5 5-5M4 20h16",
  download: "M12 3v12M7 10l5 5 5-5M4 20h16",
  share: "M12 15V3M8 7l4-4 4 4M5 12v8h14v-8",
  upload: "M12 15V3M7 8l5-5 5 5M4 20h16",
  access: "M12 3.2a1.6 1.6 0 1 0 0 3.2a1.6 1.6 0 1 0 0-3.2M4.5 8.6l7.5 1.6 7.5-1.6M12 10.2v4.3M12 14.5l-3.4 6M12 14.5l3.4 6",
  gear: "M10.3 5.3L10.5 2.5L13.5 2.5L13.7 5.3L15.6 6.1L17.6 4.2L19.8 6.4L17.9 8.4L18.7 10.3L21.5 10.5L21.5 13.5L18.7 13.7L17.9 15.6L19.8 17.6L17.6 19.8L15.6 17.9L13.7 18.7L13.5 21.5L10.5 21.5L10.3 18.7L8.4 17.9L6.4 19.8L4.2 17.6L6.1 15.6L5.3 13.7L2.5 13.5L2.5 10.5L5.3 10.3L6.1 8.4L4.2 6.4L6.4 4.2L8.4 6.1zM12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6",
  settings: "M4 7h10M18 7h2M4 17h2M10 17h10M16 4v6M8 14v6",
  print: "M7 9V4h10v5M7 17H5a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-2M7 14h10v6H7z",
  mail: "M4 6h16v12H4zM4 7l8 6 8-6",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6",
  close: "M6 6l12 12M18 6L6 18",
  plus: "M12 5v14M5 12h14",
  save: "M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6",
  key: "M8 20a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zM11.2 12.3L20 3.5M16 7.5l3 3",
  eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  back: "M10 6l-6 6 6 6M4 12h16",
  next: "M14 6l6 6-6 6M20 12H4",
  login: "M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M8 8l-4 4 4 4M4 12h11",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 20a8 8 0 0 1 16 0",
  check: "M5 12.5l4.5 4.5L19 7.5",
  alert: "M12 4l9 16H3zM12 10v4M12 17h.01",
  info: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5M12 8h.01",
  sun: "M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4",
  moon: "M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z",
  lock: "M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3M12 15v2",
  book: "M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2",
  calendar: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
  down: "M6 9l6 6 6-6",
  filter: "M4 6h16M7 12h10M10 18h4",
  sort: "M7 4v16M3 16l4 4 4-4M17 20V4M13 8l4-4 4 4",
  note: "M5 4h14v16H5zM8 9h8M8 13h8M8 17h4",
  tag: "M3 12V4h8l10 10-8 8zM7.5 8.5h.01",
  quiz: "M4 4h16v16H4zM9.5 9.5a2.5 2.5 0 1 1 3.6 2.2c-.7.4-1.1.9-1.1 1.8M12 16.5h.01",
  flag: "M5 21V4M5 5h12l-2.5 4L17 13H5",
  star: "M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9L3.5 9.7l5.9-.9z",
  play: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM10 8.5l6 3.5-6 3.5z",
  done: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8 12.5l2.8 2.8L16 9.7",
  hourglass: "M6 3h12M6 21h12M7 3c0 5 5 6 5 9s-5 4-5 9M17 3c0 5-5 6-5 9s5 4 5 9",
  trend: "M3 17l6-6 4 4 8-8M15 7h6v6",
  palette: "M12 21a9 9 0 1 1 9-9c0 2.5-2 3.5-4 3.5h-2a1.8 1.8 0 0 0-1.3 3.1c.8.9.3 2.4-1.7 2.4zM7.5 12h.01M9.5 8h.01M14.5 8h.01",
  camera: "M4 8h3.5L9 5.5h6L16.5 8H20v11H4zM12 16.5a3.3 3.3 0 1 0 0-6.6 3.3 3.3 0 0 0 0 6.6z",
  external: "M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5",
};

export default function Icon({ name, label, size = 16, className = "" }) {
  const d = PATHS[name];
  if (!d) return null;
  const a11y = label ? { role: "img", "aria-label": label } : { "aria-hidden": "true", focusable: "false" };
  return (
    <svg
      className={"icon " + className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...a11y}
    >
      <path d={d} />
    </svg>
  );
}
