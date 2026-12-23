import React, { useId, useLayoutEffect, useRef, useState } from "react";
import Icon from "./Icon.jsx";
import Icon3D from "./Icon3D.jsx";
import Shape from "./Shape.jsx";
import Siklab from "./Siklab.jsx";

/* The short tour for students. It opens by itself after the first sign-in on a device (StudentPortal.jsx) and again from a button.
   KEEP IT TRUE: when a tab or button it names changes, change the words here too. */
const STEPS = [
  { siklab: "wave", title: "Welcome to your portal", text: "Your grades, scores and quizzes are all here. This quick tour shows you around.", tip: "Keep your PIN private. Anyone who has it can see your grades." },
  { icon: "summary", title: "See your grade", text: "Summary shows your grade and the points you have earned so far. It says Pending until your final exam is recorded.", tip: "When your final grade is in, review it, then press “I acknowledge my grade” if you agree." },
  { icon: "scores", title: "Check every score", text: "Scores lists each activity, quiz and exam. Grade scale shows what your total is equal to.", tip: "Is a score missing or wrong? Tell your instructor." },
  { icon: "quiz", title: "Take your quizzes", text: "Open Quizzes to start one. Your answers are saved as you go.", tip: "Read the rules before you start. In some quizzes, leaving the page, copying or pasting counts as a warning." },
  { siklab: "cheer", title: "Make it yours", text: "Press the gear button at the lower right for colors, dark mode and larger text. Press the logo at the top to add your picture.", tip: "You can open this tour again from the Summary tab." },
];

const KEY = "get-started-seen";
let seenNow = false;   // for a browser that does not let the page remember anything
export const tourSeen = () => { try { return seenNow || window.localStorage.getItem(KEY) === "1"; } catch { return seenNow; } };
const remember = () => { seenNow = true; try { window.localStorage.setItem(KEY, "1"); } catch { /* it opens again next time */ } };

export default function GetStarted({ onClose }) {
  const id = useId();
  const box = useRef(null);
  const forward = useRef(null);
  const words = useRef(null);
  const [at, setAt] = useState(0);
  const step = STEPS[at], last = at === STEPS.length - 1;
  const close = () => { remember(); onClose(); };
  useLayoutEffect(() => {
    const el = box.current;
    const before = document.activeElement;
    if (el.showModal) el.showModal(); else el.setAttribute("open", "");   // as in Dialog.jsx
    forward.current.focus();
    return () => {
      if (el.close && el.open) el.close();
      if (before && before.isConnected && before.focus) before.focus({ preventScroll: true });
    };
  }, []);
  useLayoutEffect(() => { words.current.scrollTop = 0; }, [at]);   // large text on a small phone scrolls; each step starts at its top
  const onKeyDown = (e) => {
    if (e.key === "Escape") { e.preventDefault(); close(); }
    if (e.key === "ArrowRight" && !last) setAt(at + 1);
    if (e.key === "ArrowLeft" && at > 0) setAt(at - 1);
  };
  return (
    <dialog ref={box} className="dialog tour" aria-modal="true" aria-labelledby={id} onCancel={(e) => { e.preventDefault(); close(); }} onKeyDown={onKeyDown}>
      <div className="dialog-box">
        <button type="button" className="btn small tour-close" onClick={close} aria-label="Close the tour" title="Close"><Icon name="close" /></button>
        <div className={"dialog-mark" + (step.siklab ? " with-siklab" : "")} key={at}><Shape />{step.siklab ? <Siklab pose={step.siklab} size={124} /> : <Icon3D name={step.icon} size={68} />}</div>
        <div className="dialog-body" ref={words} tabIndex={0} aria-live="polite">
          <p className="sr-only">Step {at + 1} of {STEPS.length}</p>
          <h2 id={id}>{step.title}</h2>
          <p>{step.text}</p>
          <p className="tour-tip">{step.tip}</p>
        </div>
        <span className="dots" aria-hidden="true">{STEPS.map((s, i) => <i key={s.title} className={i === at ? "on" : ""} />)}</span>
        <div className="dialog-buttons">
          <button type="button" className="btn" onClick={() => (at ? setAt(at - 1) : close())}>{at ? <><Icon name="back" /> Previous</> : "Skip"}</button>
          <button type="button" ref={forward} className="btn primary" onClick={() => (last ? close() : setAt(at + 1))}>{last ? "Get started" : <>Next <Icon name="next" /></>}</button>
        </div>
      </div>
    </dialog>
  );
}
