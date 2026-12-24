/* Keeps a student signed in when the page is refreshed. Only this browser tab has it (sessionStorage): the keys that open the
   student's own records, never the PIN. It ends on Sign out, when the tab is closed, and after 30 minutes without activity; the
   time is checked again when the page opens, because a browser can bring a closed tab back with everything in it. */
const NAME = "student-session";
export const IDLE_MS = 30 * 60000;
const STEP_MS = 10000;   // activity is written down at most this often

let quizOpen = 0;

const read = () => { try { return JSON.parse(window.sessionStorage.getItem(NAME)); } catch { return null; } };
const write = (s) => { try { window.sessionStorage.setItem(NAME, JSON.stringify(s)); } catch { /* storage blocked: a refresh signs out, as before */ } };

export function clearSession() { try { window.sessionStorage.removeItem(NAME); } catch { /* storage blocked */ } }

/* { key, keys, quiz } of whoever was signed in here, or null. One that is too old is removed. */
export function readSession(now = Date.now()) {
  const s = read();
  if (!s || typeof s.key !== "string" || !Array.isArray(s.keys) || !(Math.abs(now - s.at) < IDLE_MS)) { clearSession(); return null; }
  return { key: s.key, keys: s.keys, quiz: Boolean(s.quiz) };
}

export function saveSession(key, keys) { write({ key, keys, quiz: quizOpen > 0, at: Date.now() }); }

/* For as long as a quiz is being taken, nobody is signed out for being still, and a refresh comes back to the quizzes.
   Returns the function that ends it. */
export function holdForQuiz() {
  const mark = () => { const s = read(); if (s) write({ ...s, quiz: quizOpen > 0, at: Date.now() }); };
  quizOpen += 1;
  mark();
  return () => { quizOpen -= 1; mark(); };
}

/* Calls onIdle after 30 minutes without a touch, a key or a scroll. Returns a function that stops watching. */
export function watchIdle(onIdle) {
  let last = Date.now(), written = last;
  const active = () => {
    const now = Date.now();
    if (now - last >= IDLE_MS && !quizOpen) return onIdle();   // the first touch after a long sleep is not activity
    last = now;
    if (now - written < STEP_MS) return undefined;
    written = now;
    const s = read();
    if (s) write({ ...s, at: now });
    return undefined;
  };
  const check = () => { if (quizOpen) active(); else if (Date.now() - last >= IDLE_MS) onIdle(); };
  const seen = () => { if (document.visibilityState === "visible") check(); };
  const events = ["pointerdown", "keydown", "scroll"];
  events.forEach((e) => window.addEventListener(e, active, { passive: true, capture: true }));
  document.addEventListener("visibilitychange", seen);
  const timer = setInterval(check, 20000);
  return () => {
    clearInterval(timer);
    events.forEach((e) => window.removeEventListener(e, active, { capture: true }));
    document.removeEventListener("visibilitychange", seen);
  };
}
