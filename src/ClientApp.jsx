"use client";
import dynamic from "next/dynamic";
import { applyDisplay, applyPalette, applyTheme, getDisplay, getPalette, getTheme } from "./lib/theme.js";

if (typeof window !== "undefined") { applyTheme(getTheme()); applyPalette(getPalette()); applyDisplay(getDisplay()); }

/* Browser only: the screens read the saved theme, the session and the address, none of which exist when the site is built. */
const App = dynamic(() => import("./App.jsx"), { ssr: false });

export default function ClientApp({ page }) { return <App page={page} />; }
