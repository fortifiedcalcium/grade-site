import React, { useEffect, useState } from "react";
import Icon from "../Icon.jsx";
import { onboardingSupportEmail } from "../lib/onboarding.js";

/* The privacy notice and the terms of use. The notice covers what section 16(b) of the Data Privacy Act of 2012 (RA 10173) asks for:
   what is kept, why, how, who receives it, who is responsible, for how long, and the student's rights.
   KEEP IT TRUE: when the portal starts to store, share or record something else, change this page and its date with it. */
const UPDATED = "December 27, 2026";
const APPLICATION_DAYS = Number(process.env.NEXT_PUBLIC_ALAB_APPLICATION_RETENTION_DAYS);
const HISTORY_DAYS = Number(process.env.NEXT_PUBLIC_ALAB_ACTIVITY_RETENTION_DAYS);
const CONTACT = "bulsucictgradeviewer@gmail.com";
const DPA = "https://www.lawphil.net/statutes/repacts/ra2012/ra_10173_2012.html";
const CYBER = "https://www.lawphil.net/statutes/repacts/ra2012/ra_10175_2012.html";

const Mail = () => <a href={"mailto:" + CONTACT}>{CONTACT}</a>;
const Out = ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer">{children}<span className="sr-only"> (opens in a new tab)</span></a>;

function Privacy() {
  return (
    <>
      <h1>Privacy Notice</h1>
      <p className="muted small">Last updated {UPDATED}</p>
      <p>This notice explains what the ALAB Student Portal keeps about you, why, and what you can do about it. It follows the <Out href={DPA}>Data Privacy Act of 2012 (Republic Act No. 10173)</Out>.</p>

      <h2>Who is responsible</h2>
      <p>The portal is run by the instructor for their own classes. The instructor of your section, named on your Summary page, decides what is recorded about you. The portal is not an official system of Bulacan State University.</p>
      <p>For questions, corrections or requests, write to <Mail /></p>

      <h2>What is kept</h2>
      <ul>
        <li><strong>About you:</strong> your name, student number, section, subject and semester, and your email address if your instructor adds it.</li>
        <li><strong>Your sign-in PIN.</strong> You use the same one for all of your classes on the portal. Every instructor you have here can see it, so they can give it to you again or replace it. When a new instructor adds you to a class, they get it only after you sign in and say that the class is yours.</li>
        <li><strong>Your scores and grades,</strong> and when you pressed "I acknowledge my grade".</li>
        <li><strong>Your quizzes:</strong> your answers, score, start and submit times, and warnings for things like leaving the page, copying or pasting. While a quiz is open, your instructor can also see live whether you are connected, whether you are on the quiz page, and how many questions you have answered. This live status and the warnings are recorded only while a quiz is open, and the live status is removed when you submit.</li>
        <li><strong>Your profile picture,</strong> only if you choose to add one. You can remove it at any time.</li>
        <li><strong>A picture of your grade,</strong> only if you press "Share my grade". It is made on your own device and the portal keeps no copy. You choose what it shows, and what happens to it after you post it is up to you and the app you post it on.</li>
      </ul>
      <p>Your name, number, email and scores come from your instructor's class record. The rest comes from you when you use the portal. It does not use your camera, microphone or location.</p>

      <h2>Why it is kept</h2>
      <ul>
        <li>To record and compute your grades, and show them to you privately.</li>
        <li>To give and check quizzes, and keep them fair.</li>
        <li>To send you your PIN and answer your questions.</li>
      </ul>
      <p>Your information is not sold, used for advertising, or used to make decisions without a person. Quizzes are scored automatically, but your instructor is responsible for your grade. A quiz can be submitted automatically when time runs out or after too many warnings; you can ask your instructor to look at it.</p>

      <h2>Who can see it</h2>
      <ul>
        <li><strong>You,</strong> with your student number and PIN.</li>
        <li><strong>The instructor of your section.</strong> An administrator of the portal may also have access to keep it working.</li>
        <li><strong>The services that run the portal:</strong> Supabase (database), Google Firebase (website) and the email service that sends PINs. They process data for the portal, and their servers may be outside the Philippines. Like most websites, they may log technical details such as your IP address.</li>
      </ul>
      <p>Final grades are also submitted to the university in the usual way. Section names, instructor names and the grading breakdown (not anyone's grades) can be read without signing in.</p>

      <h2>How it is protected</h2>
      <p>The connection is encrypted, each record opens only with the right student number and PIN, and an instructor's account opens only their own sections. Because your instructors share your PIN, one of them could use it to open your other classes; they may use it only to help you sign in. No system is perfectly safe, so keep your PIN private. If a data breach puts you at real risk, you and the National Privacy Commission will be told as the law requires.</p>

      <h2>How long it is kept</h2>
      <p>One year after the semester ends, to allow for grade questions and completion of incomplete grades. The portal then deletes the section automatically, along with its scores, PINs, quizzes and answers. Your name, student number, email and picture are deleted with it, unless you are still in another section.</p>
      <p>Your instructor can delete a section earlier, or keep it a little longer while a grade question or an incomplete grade is still open. A section that was changed recently is also kept until it has not been used for 30 days.</p>

      <h2>Instructor applications</h2>
      <p>When you apply for instructor access, ALAB keeps your full name, verified email address, department or unit, application status and decision reason. Designated onboarding administrators use this information to review eligibility and manage instructor access. Access history records who acted, when, what they changed and any reason entered.</p>
      {Number.isInteger(APPLICATION_DAYS) && APPLICATION_DAYS > 0 && Number.isInteger(HISTORY_DAYS) && HISTORY_DAYS > 0
        ? <p>Application details are kept for {APPLICATION_DAYS} days after the latest submission or decision. Activity records are kept for {HISTORY_DAYS} days after each event. The account and the application and access status stay while the account exists.</p>
        : <p>Ask the portal operator about the retention periods for application details and access activity.</p>}
      <p>For help with an instructor application, contact {onboardingSupportEmail
        ? <a href={"mailto:" + onboardingSupportEmail}>{onboardingSupportEmail}</a>
        : "your department"}.</p>

      <h2>What stays on your device</h2>
      <p>Your browser remembers your color theme, your accessibility options and that you have seen the tour. If you tick "Remember me", it also keeps your student number, but never your PIN; sign in without the tick to remove it. It keeps a copy of your answers while a quiz is open so you do not lose them. While you are signed in, this browser tab also holds the private key that opens your record, but not your PIN, so a refresh does not sign you out. It is removed when you press Sign out, when you close the tab, or after 30 minutes without activity (a quiz in progress counts as activity). Some browsers can reopen a tab you closed, so on a shared device always press Sign out. The portal has no advertising or tracking cookies.</p>

      <h2 id="your-rights">Your data rights</h2>
      <p>Under the Data Privacy Act, you have the right to:</p>
      <ul>
        <li><strong>Be informed</strong> about how your information is used.</li>
        <li><strong>See it</strong> and get a copy, including in a common electronic format.</li>
        <li><strong>Correct it</strong> when something is wrong.</li>
        <li><strong>Object</strong> to a use of it, or withdraw a consent you gave, such as for your picture.</li>
        <li><strong>Have it blocked or deleted</strong> when it is false, outdated, unlawfully obtained or no longer needed.</li>
        <li><strong>Be compensated</strong> for damage caused by wrong or misused information.</li>
        <li><strong>Complain</strong> to the <Out href="https://privacy.gov.ph/">National Privacy Commission</Out>.</li>
      </ul>
      <p>To use any of these, write to <Mail /> or talk to your instructor. You may be asked to show that the record is yours. Some records may have to stay while they are needed for your official grade; if so, you will be told why.</p>

      <h2>Changes</h2>
      <p>If this notice changes in a way that matters to you, your instructor will tell you before the change applies.</p>
    </>
  );
}

function Terms() {
  return (
    <>
      <h1>Terms of Use</h1>
      <p className="muted small">Last updated {UPDATED}</p>
      <p>These terms apply when you use the ALAB Student Portal. Please also read the <a href="/privacy">Privacy&nbsp;Notice</a>.</p>

      <h2>What the portal is</h2>
      <p>A tool an instructor uses to share scores, grades and quizzes with their own students. It is not an official system of Bulacan State University. <strong>The grades on your official university records are the ones that count.</strong> If a grade here looks different or wrong, tell your instructor.</p>

      <h2>Your PIN</h2>
      <ul>
        <li>Use only your own student number and PIN, and do not share your PIN.</li>
        <li>If someone else may know it, ask your instructor for a new one.</li>
      </ul>

      <h2>Quizzes</h2>
      <ul>
        <li>Answer on your own unless your instructor says otherwise.</li>
        <li>The rules are shown before you start. Leaving the page, copying and pasting are recorded, and too many warnings can submit the quiz automatically.</li>
        <li>If you had a real problem, such as a lost connection, tell your instructor.</li>
      </ul>

      <h2>What is not allowed</h2>
      <ul>
        <li>Opening, or trying to open, another person's record.</li>
        <li>Changing scores, guessing PINs, or getting around the portal's security.</li>
        <li>Sharing another student's grades or personal information.</li>
        <li>Uploading a picture that is offensive, or that shows someone else without their permission.</li>
      </ul>
      <p>Getting into a computer system without permission is a crime under the <Out href={CYBER}>Cybercrime Prevention Act of 2012 (Republic Act No. 10175)</Out>. Misusing personal information may also be punished under the <Out href={DPA}>Data Privacy Act of 2012 (Republic Act No. 10173)</Out>.</p>

      <h2>Accessibility</h2>
      <p>Text size, contrast, font and movement can be changed at the lower right of every page: press the gear button, then the person icon. If a part of the portal is hard for you to use, or you need more time or another way to take a quiz, tell your instructor before the quiz or write to <Mail /></p>

      <h2>If something goes wrong</h2>
      <p>The portal is kept as accurate and available as is reasonable, but it can be slow, offline or mistaken at times. Nothing in these terms takes away rights that Philippine law gives you.</p>

      <h2>Names and logos</h2>
      <p>The names and seals of Bulacan State University and its College of Information and Communications Technology belong to the university.</p>

      <h2>Law and contact</h2>
      <p>These terms follow the laws of the Republic of the Philippines. For questions, write to <Mail />. If they change in a way that matters to you, your instructor will tell you.</p>
    </>
  );
}

/* The same three stops as the footer, in the same order. Previous and Next go around, so both always lead somewhere. */
const STOPS = [["/terms", "Terms of Use"], ["/privacy", "Privacy Notice"], ["/privacy#your-rights", "Your Data Rights"]];

function Carousel({ at, place }) {
  const step = (by) => STOPS[(at + by + STOPS.length) % STOPS.length];
  const [prev, next] = [step(-1), step(1)];
  return (
    <nav className="carousel" aria-label={"Documents, " + place}>
      <a className="btn primary" href={prev[0]} aria-label={"Previous: " + prev[1]}><Icon name="back" /><span> Previous</span></a>
      <p>
        <strong>{STOPS[at][1]}</strong><span className="sr-only">, {at + 1} of {STOPS.length}</span>
        <span className="dots" aria-hidden="true">{STOPS.map(([href], i) => <i key={href} className={i === at ? "on" : ""} />)}</span>
      </p>
      <a className="btn primary" href={next[0]} aria-label={"Next: " + next[1]}><span>Next </span><Icon name="next" /></a>
    </nav>
  );
}

export default function Legal({ page }) {
  const [rights, setRights] = useState(false);
  useEffect(() => {   // the page is drawn after it loads, so the browser cannot find "#your-rights" by itself
    const go = () => {
      const el = window.location.hash.length > 1 && document.getElementById(window.location.hash.slice(1));
      setRights(!!el && el.id === "your-rights");
      if (el && el.scrollIntoView) el.scrollIntoView();
    };
    go();
    window.addEventListener("hashchange", go);
    return () => window.removeEventListener("hashchange", go);
  }, []);
  const at = page === "terms" ? 0 : rights ? 2 : 1;
  return (
    <main className="shell legal">
      <Carousel at={at} place="top" />
      <article className="card">{page === "terms" ? <Terms /> : <Privacy />}</article>
      <Carousel at={at} place="bottom" />
      <a className="btn" href="/"><Icon name="back" /> Go to the portal</a>
    </main>
  );
}
