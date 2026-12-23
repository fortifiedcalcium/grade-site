import React, { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import Icon from "../Icon.jsx";
import { downloadBlob } from "../lib/util.js";
import { LOOKS, drawStory, storyWords, toPicture } from "../lib/storycard.js";

/* Instagram lets only installed apps, not websites, put a picture straight into a story. The nearest a website gets is the phone's share menu:
   the student picks Instagram there, then Story. Where there is no such menu they save the picture and open Instagram. */
const onPhone = () => !!(window.matchMedia && window.matchMedia("(pointer: coarse)").matches);

/* "Share my grade": the student picks a design and what is on it, sees it, and then shares or saves it themselves (src/lib/storycard.js).
   Their picture starts off: a grade and a face are both theirs to give, so neither is put together unasked. */
export default function ShareGrade({ record, section, grade, photo, onClose }) {
  const id = useId();
  const box = useRef(null), first = useRef(null), canvases = useRef({}), wanted = useRef(LOOKS[0][0]);
  const [look, setLook] = useState(LOOKS[0][0]);
  const [showName, setShowName] = useState(true);
  const [showPhoto, setShowPhoto] = useState(false);
  const [files, setFiles] = useState({});   // one per design, ready before the button is pressed: phones only open the share menu right after a tap
  const [note, setNote] = useState("");
  const [saved, setSaved] = useState(false);
  const file = files[look] || null;
  const phone = onPhone();
  const canShare = !!(file && navigator.canShare && navigator.canShare({ files: [file] }));

  useLayoutEffect(() => {
    const el = box.current, before = document.activeElement;
    if (el.showModal) el.showModal(); else el.setAttribute("open", "");   // as in Dialog.jsx
    first.current.focus();
    return () => {
      if (el.close && el.open) el.close();
      if (before && before.isConnected && before.focus) before.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    let current = true;
    setFiles({}); setNote(""); setSaved(false);
    (async () => {
      try {
        // the chosen design first, so its buttons are ready soonest
        for (const key of [wanted.current, ...LOOKS.map(([k]) => k).filter((k) => k !== wanted.current)]) {
          const page = document.createElement("canvas");   // drawn aside, so a slow one never lands on top of a newer choice
          await drawStory(page, key, storyWords({ record, section, grade, look: key, showName }), showPhoto ? photo : null);
          const made = await toPicture(page);
          if (!current) return;
          const g = canvases.current[key].getContext("2d");
          if (g) { g.imageSmoothingQuality = "high"; g.drawImage(page, 0, 0, 540, 960); }
          setFiles((f) => ({ ...f, [key]: made }));
        }
      } catch (e) { if (current) setNote(e.message || "The picture could not be made. Please try again."); }
    })();
    return () => { current = false; };
  }, [showName, showPhoto, photo, record, section, grade]);

  const pick = (key) => {
    wanted.current = key;
    setLook(key); setNote(""); setSaved(false);
    canvases.current[key].scrollIntoView?.({ inline: "center", block: "nearest" });
  };

  const share = async () => {
    // with a title, Instagram is reported to offer only Reels
    try { await navigator.share({ files: [file], title: "" }); } catch (e) { if (e.name !== "AbortError") setNote("Sharing did not work here. Save the picture, then add it to your story."); }
  };
  const save = () => { downloadBlob(file, file.name); setSaved(true); setNote(phone ? "Saved. In Instagram, start a new story and choose this picture." : "Saved to your downloads. Send it to your phone to add it to your story."); };

  return (
    <dialog ref={box} className="dialog share" aria-modal="true" aria-labelledby={id} onCancel={(e) => { e.preventDefault(); onClose(); }} onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); onClose(); } }}>
      <div className="dialog-box">
        <button type="button" className="btn small tour-close" onClick={onClose} aria-label="Close" title="Close"><Icon name="close" /></button>
        <h2 id={id}>Share my grade</h2>
        <div className="dialog-body">
          <p className="share-note small"><strong>Sharing is up to you.</strong> Anyone who sees your story sees everything on this picture{look === "card" ? ", including your points in every category," : ""} and can save it. The portal does not post it or keep a copy.</p>
          <fieldset className="looks">
            <legend className="sr-only">Choose a design</legend>
            {LOOKS.map(([key, label], i) => (
              <label key={key}>
                <input type="radio" name={id} ref={i ? null : first} checked={look === key} onChange={() => pick(key)} />
                <canvas ref={(el) => { canvases.current[key] = el; }} width="540" height="960" aria-hidden="true" />
                <span>{look === key && <Icon name="check" />} {label}</span>
              </label>
            ))}
          </fieldset>
          <div className="share-options">
            <label className="inline"><input type="checkbox" checked={showName} onChange={(e) => setShowName(e.target.checked)} /> Show my name</label>
            {photo && <label className="inline"><input type="checkbox" checked={showPhoto} onChange={(e) => setShowPhoto(e.target.checked)} /> Show my picture</label>}
          </div>
        </div>
        <p className="small share-status" role="status">{note || (canShare && phone ? "In the menu that opens, choose Instagram, then Story." : "")}</p>
        {saved && phone && <a className="btn" href="https://www.instagram.com/" target="_blank" rel="noopener noreferrer"><Icon name="external" /> Open Instagram</a>}
        <div className="dialog-buttons">
          <button type="button" className={"btn" + (canShare ? "" : " primary")} disabled={!file} onClick={save}><Icon name="download" /> Save picture</button>
          {canShare && <button type="button" className="btn primary" onClick={share}><Icon name="share" /> {phone ? "Instagram story" : "Share"}</button>}
        </div>
      </div>
    </dialog>
  );
}
