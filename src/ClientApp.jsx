"use client";
import dynamic from "next/dynamic";
import { Loading } from "./Siklab.jsx";
import { applyDisplay, applyPalette, applyTheme, getDisplay, getPalette, getTheme } from "./lib/theme.js";

if (typeof window !== "undefined") { applyTheme(getTheme()); applyPalette(getPalette()); applyDisplay(getDisplay()); }

/* Browser only: the screens read the saved theme, the session and the address, none of which exist when the site is built. */
const App = dynamic(() => import("./App.jsx"), { ssr: false, loading: () => <main className="shell narrow"><Loading /></main> });

export default function ClientApp({ page }) { return <App page={page} />; }
