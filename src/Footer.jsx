import React from "react";

const LINKS = [["/terms", "Terms of Use"], ["/privacy", "Privacy Notice"], ["/privacy#your-rights", "Your Data Rights"]];

/* newTab: from the portal the pages open beside it, because leaving would sign the student out. Hidden while a quiz runs (styles.css):
   opening one would count as leaving the quiz. */
export default function Footer({ newTab = true }) {
  return (
    <footer className="footer noprint">
      <div className="footer-in">
        <div className="footer-brand">
          <span className="cict" role="img" aria-label="Seal of the BULSU College of Information and Communications Technology" />
          <p>Copyright © {new Date().getFullYear()} BULSU College of Information and Communications Technology</p>
        </div>
        <div className="footer-side">
          <nav aria-label="Legal">
            {LINKS.map(([href, label]) => <a key={href} href={href} {...(newTab ? { target: "_blank", rel: "noopener" } : {})}>{label}{newTab && <span className="sr-only"> (opens in a new tab)</span>}</a>)}
          </nav>
          <p>Run by the instructor. Not an official Bulacan State University website.</p>
        </div>
      </div>
    </footer>
  );
}
