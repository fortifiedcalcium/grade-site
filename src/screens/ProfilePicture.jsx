import React, { useRef } from "react";
import Icon from "../Icon.jsx";
import Busy, { useBusy } from "../Busy.jsx";
import { Seal } from "../Shape.jsx";
import { ask, tell, tellFailed } from "../Dialog.jsx";
import { shrinkPhoto } from "../lib/photo.js";

/* The seal in the student's header: their own picture once they add one, the university logo until then.
   photo: a data: address, null (none yet), or undefined (not loaded, or the database does not have pictures: just the logo).
   onChange(photo or null) saves it and rejects when that fails. */
export default function ProfilePicture({ photo, onChange }) {
  const file = useRef(null);
  const [w, working] = useBusy();
  if (photo === undefined || !onChange) return <Seal />;

  const save = async (next, label) => {
    try { await working(label, () => onChange(next)); } catch (e) { tellFailed(next ? "Picture not saved" : "Picture not removed", e && e.code ? null : e); }
  };
  const press = async () => {
    // the file picker takes the student out of the page, which a quiz counts as a warning
    if (document.querySelector(".quiz-run")) { tell({ title: "Finish your quiz first", text: "Choosing a picture leaves the quiz page, which counts as a warning." }); return; }
    if (photo) {
      const answer = await ask({ title: "Your profile picture", image: photo, text: "Only you and your instructors can see it, unless you share it yourself.", confirm: "Change", other: "Remove", cancel: "Close" });
      if (answer === "other") { save(null, "Removing your picture…"); return; }
      if (!answer) return;
    }
    file.current.click();
  };
  const picked = async (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!f) return;
    let small;
    try { small = await working("Preparing your picture…", () => shrinkPhoto(f)); } catch (err) { tellFailed("Picture not used", err); return; }
    if (await ask({ title: "Use this picture?", image: small, text: "A picture is optional. By saving it, you agree that the portal keeps it. Only you and your instructors can see it, unless you share it yourself. You can remove it at any time, and your instructor can remove it if it is not appropriate.", confirm: "Save picture" })) save(small, "Saving your picture…");
  };
  return (
    <>
      <Busy show={!!w} text={w || ""} />
      <button type="button" className="photo-button" onClick={press} aria-label={photo ? "Change your profile picture" : "Add your profile picture"} title={photo ? "Change your profile picture" : "Add your profile picture"}>
        <Seal photo={photo} />
        <span className="photo-cam"><Icon name="camera" size={15} /></span>
      </button>
      <input ref={file} type="file" accept="image/*" hidden aria-label="Profile picture file" onChange={picked} />
    </>
  );
}
