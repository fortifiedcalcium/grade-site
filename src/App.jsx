import React, { Suspense, lazy } from "react";
import Icon from "./Icon.jsx";
import StudentPortal from "./screens/StudentPortal.jsx";
import ThemeToggle from "./ThemeToggle.jsx";
import { Backdrop } from "./Shape.jsx";
import { Dialogs } from "./Dialog.jsx";
import { Loading } from "./Siklab.jsx";
import Footer from "./Footer.jsx";
import Legal from "./screens/Legal.jsx";
import { isConfigured } from "./supabase.js";

const AdminApp = lazy(() => import("./screens/admin/AdminApp.jsx"));
const TeacherApp = lazy(() => import("./screens/teacher/TeacherApp.jsx"));

function NotConfigured() {
  return (
    <main className="shell narrow">
      <div className="card">
        <h1><Icon name="alert" size={22} /> The database is not set up yet</h1>
        <p>
          Copy <code>.env.example</code> to <code>.env</code> and fill in your Supabase project URL and anon key,
          then rebuild. See the README for the steps.
        </p>
      </div>
    </main>
  );
}

const isLegal = (page) => page === "privacy" || page === "terms";

function Page({ page }) {
  if (isLegal(page)) return <Legal page={page} />;
  if (!isConfigured) return <NotConfigured />;
  if (page === "teacher" || page === "admin") {
    return (
      <Suspense fallback={<main className="shell narrow"><Loading /></main>}>
        {page === "admin" ? <AdminApp /> : <TeacherApp />}
      </Suspense>
    );
  }
  return <StudentPortal />;
}

/* First on every page: past the header and tabs with one key press. It is hidden until the keyboard reaches it. */
function SkipLink() {
  const go = () => {
    const to = document.querySelector("[role=tabpanel]") || document.querySelector("main");
    if (!to) return;
    to.tabIndex = -1;
    to.focus();
  };
  return <button type="button" className="btn primary skip noprint" onClick={go}>Skip to content</button>;
}

/* page is set by the route in app/. */
export default function App({ page = "student" }) {
  return (
    <>
      <SkipLink />
      <Backdrop />
      <ThemeToggle />
      <Page page={page} />
      <Footer newTab={!isLegal(page)} />
      <Dialogs />
    </>
  );
}
