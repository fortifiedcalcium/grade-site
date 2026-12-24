/* The numbers behind the instructor's quiz dashboard, for one section. Plain functions, so they can be tested.

   quizzes: [[id, quiz]] of the section; attempts: every attempt (others are ignored); students: [[key, record]] of the section.
   Only published quizzes count towards completion and averages. A "late" attempt is graded only on the answers saved in
   time, so it is listed for review but left out of the averages and the question statistics. */
import { EVENT_LABEL, questionStats } from "./quiz.js";

const GRACE_MS = 30000;   // the server accepts a submit this long after the limit
const SILENT_MS = 60000;  // the quiz page checks in every 20 seconds: after three missed ones it counts as disconnected
const ORDER = { away: 0, silent: 1, here: 2, unknown: 2 };

/* What a student taking a quiz is doing now, from the last check-in of their page. "unknown": it has not checked in. */
function statusOf(p, last, now) {
  if (!p) return { status: "unknown", forMs: null };
  // a phone may record the warning and then freeze the page before it can check in
  const left = p.awaySince || (last && last.type === "left-page" && last.t > p.seen ? last.t : null);
  if (left) return { status: "away", forMs: Math.max(0, now - left) };
  if (now - p.seen > SILENT_MS) return { status: "silent", forMs: now - p.seen };
  return { status: "here", forMs: null };
}

const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const percent = (a) => (a.total > 0 ? (a.points / a.total) * 100 : null);

export function buildDashboard({ quizzes, attempts, students, presence = {}, now = Date.now() }) {
  const names = new Map(students.map(([key, r]) => [key, r.name]));
  const all = Object.values(attempts || {}).filter((a) => names.has(a.key));
  const live = [], review = [], hardest = [];

  const rows = quizzes.map(([id, q]) => {
    const mine = all.filter((a) => a.quizId === id);
    const submitted = mine.filter((a) => a.submitted);
    const scores = submitted.filter((a) => !a.late).map(percent).filter((v) => v != null);
    let inProgress = 0, expired = 0, flagged = 0;

    mine.forEach((a) => {
      const ends = q.timeLimit && a.started ? a.started + q.timeLimit * 60000 : null;
      const open = !a.submitted;
      const over = open && ends != null && now > ends + GRACE_MS;
      if (over) expired++;
      else if (open) {
        inProgress++;
        const seen = presence[id + "|" + a.key];
        const last = (a.events || []).at(-1);
        live.push({ ...statusOf(seen, last, now), answered: seen ? seen.answered : null, questions: (q.questions || []).length, last: last ? { t: last.t, what: EVENT_LABEL[last.type] || last.type } : null, quizId: id, quiz: q.title, key: a.key, name: names.get(a.key), started: a.started, leftMs: ends == null ? null : Math.max(0, ends - now), violations: a.violations, limit: q.lockdown ? q.maxViolations : null });
      }
      const atLimit = q.lockdown && a.violations >= q.maxViolations;
      if (a.violations > 0) flagged++;
      const reasons = [
        a.violations > 0 && a.violations + " warning" + (a.violations === 1 ? "" : "s") + (atLimit ? " (reached the limit)" : ""),
        a.late && "submitted late: " + (a.points ?? 0) + " / " + (a.total ?? 0) + " from answers saved in time",
        over && "time ran out, never submitted",
      ].filter(Boolean);
      const kinds = [a.violations > 0 && "warning", a.late && "late", over && "unsubmitted"].filter(Boolean);   // same order as reasons
      if (reasons.length) review.push({ quizId: id, quiz: q.title, key: a.key, name: names.get(a.key), reasons, kinds, violations: a.violations, serious: Boolean(atLimit || a.late || over) });
    });

    questionStats(q, submitted).forEach((s, n) => {
      if (s.taken > 0) hardest.push({ quizId: id, quiz: q.title, number: n + 1, text: s.q.text, right: s.right, taken: s.taken, pct: s.pct });
    });

    const started = new Set(mine.map((a) => a.key));
    return {
      id, title: q.title, published: q.published,
      submitted: submitted.length, inProgress, expired, flagged, expected: students.length,
      notStarted: students.filter(([key]) => !started.has(key)).map(([, r]) => r.name).sort((a, b) => a.localeCompare(b)),
      average: mean(scores), highest: scores.length ? Math.max(...scores) : null, lowest: scores.length ? Math.min(...scores) : null,
      scores,
    };
  });

  const published = rows.filter((r) => r.published);
  const expected = published.reduce((a, r) => a + r.expected, 0);
  const done = published.reduce((a, r) => a + r.submitted, 0);
  return {
    totals: {
      published: published.length,
      drafts: rows.length - published.length,
      students: students.length,
      submitted: done,
      expected,
      completion: expected ? (done / expected) * 100 : null,
      average: mean(published.flatMap((r) => r.scores)),
      inProgress: live.length,
      toReview: review.length,
    },
    rows,
    // whoever needs a look first, then the least time left
    live: live.sort((a, b) => ORDER[a.status] - ORDER[b.status] || (a.leftMs ?? Infinity) - (b.leftMs ?? Infinity) || a.name.localeCompare(b.name)),
    review: review.sort((a, b) => b.serious - a.serious || b.violations - a.violations || a.name.localeCompare(b.name)),
    hardest: hardest.sort((a, b) => a.pct - b.pct || b.taken - a.taken).slice(0, 5),
  };
}
