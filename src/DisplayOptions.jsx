import React, { useState } from "react";
import Icon from "./Icon.jsx";
import { DISPLAY, getDisplay, saveDisplay } from "./lib/theme.js";

/* The accessibility options, opened from the floating buttons (ThemeToggle.jsx): larger text, stronger contrast, a plainer font and less movement. Remembered on this
   device. They never leave the page, so they are safe to use during a quiz. */
const SWITCHES = [["contrast", "Stronger contrast"], ["font", "Easy-to-read font"], ["motion", "Less movement"]];
const SIZES = [["normal", "Normal text"], ["large", "Large text"], ["largest", "Largest text"]];

export default function DisplayOptions() {
  const [now, setNow] = useState(getDisplay);
  const [said, setSaid] = useState("");
  const set = (key, value, message) => { saveDisplay(key, value); setNow(getDisplay()); setSaid(message); };
  return (
    <>
      <div className="options-sizes" role="group" aria-label="Text size">
        <span aria-hidden="true">Text size</span>
        {SIZES.map(([value, label]) => <button type="button" key={value} className={"btn size-" + value} aria-label={label} title={label} aria-pressed={now.text === value} onClick={() => set("text", value, label)}>A</button>)}
      </div>
      {SWITCHES.map(([key, label]) => {
        const [off, on] = DISPLAY[key];
        const pressed = now[key] === on;
        return <button type="button" key={key} className="look-choice" aria-pressed={pressed} onClick={() => set(key, pressed ? off : on, label + (pressed ? " off" : " on"))}><span className="options-tick">{pressed && <Icon name="check" />}</span> {label}</button>;
      })}
      <p className="sr-only" role="log">{said}</p>
    </>
  );
}
