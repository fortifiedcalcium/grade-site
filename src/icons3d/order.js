/* The 3D icons, in the order scripts/icons3d/clay.frag numbers them. The tab icons have a second version for the chosen tab. */
export const ORDER = ["summary", "scores", "scale", "quiz", "grades", "users", "import", "settings", "done", "play", "flag", "alert", "info", "trash", "key", "mail", "refresh"];
export const TABS = ORDER.slice(0, 8);
/* What is in each square of a theme's picture, left to right and top to bottom: [icon, chosen]. */
export const CELLS = [...ORDER.map((name) => [name, false]), ...TABS.map((name) => [name, true])];
export const COLUMNS = 5;
