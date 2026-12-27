# ALAB Student Portal (Next.js + Supabase)

<p>
  <a href="pubmat/1-overview.png"><img src="pubmat/1-overview.png" width="49%" alt="Overview: new and current features of the student portal"></a>
  <a href="pubmat/2-whats-new.png"><img src="pubmat/2-whats-new.png" width="49%" alt="What's new: profile pictures, ten color themes, easier reading options, clearer messages and 3D icons"></a>
  <a href="pubmat/3-still-here.png"><img src="pubmat/3-still-here.png" width="49%" alt="Still here: final grade, every score, grade scale and online quizzes"></a>
  <a href="pubmat/4-for-instructors.png"><img src="pubmat/4-for-instructors.png" width="49%" alt="For instructors: grades, class record import, live proctoring, quizzes, students and PINs"></a>
</p>

<sub>The screens show made-up students and grades.</sub>

* `/` – students sign in with **student number + PIN** and see their grades (same frame as the instructor page: header, tabs, cards and tables).
* `/admin` – designated onboarding administrators review instructor applications and manage ordinary instructor access after MFA.
* `/teacher` – you sign in with email + password, edit scores in a spreadsheet-style grid, import the Excel class record, add and delete students and sections, see/reset PINs, and edit weights and maximum scores.

Stack: Next.js 16 (static export), React 19, Supabase (Postgres + Auth + Realtime), hosted on Firebase Hosting.

## 1. Supabase setup (about 10 minutes)

1. https://supabase.com → **New project**. Pick a region near your students and save the database password.
2. **SQL Editor → New query**: paste all of `supabase/schema.sql` and **Run**. This creates the tables, the access rules, and live updates. It is safe to run again.
3. **Project Settings → API**: copy the **Project URL** and the **anon public** key (never the `service_role` key).
4. **Authentication → Sign In / Providers → Email**: enable **Confirm email** and keep secure email changes enabled. Verify email delivery and the project Auth rate limits in staging. If the project previously auto-confirmed accounts, review existing applicant accounts before rollout. An Auth confirmation timestamp alone does not establish that a previously auto-confirmed applicant received an email.
5. **Authentication → URL Configuration**: set **Site URL** to the HTTPS ALAB origin. Add the exact `/teacher`, `/admin/invite`, and `/admin/recovery` URLs for that origin to the redirect allowlist.

## 2. Move the existing data (only if you used the old Firebase version)

```
npx firebase database:get / > fb-export.json
npm run migrate-data -- fb-export.json
```

Paste `supabase/seed.local.sql` into the SQL Editor and run it (after `schema.sql`). Students keep their PINs. The file has names and PINs, so git ignores it; delete it and `fb-export.json` afterwards.

## 3. Configure instructor onboarding

1. Apply `supabase/schema.sql` before deploying the updated site. Existing instructors, managers, super instructors, and section owners retain their roles. For a fresh deployment, register and confirm the designated portal manager at `/teacher`. In the SQL Editor, explicitly grant that verified account standard teaching membership with `manager = true`, using its Auth UUID. Review any unowned legacy sections before explicitly assigning them to an instructor. Routine instructor approvals use `/admin`.
2. Set the Supabase Auth **Invite user** email template link to `{{ .RedirectTo }}#token_hash={{ .TokenHash }}`. The seed supplies the exact `/admin/invite` redirect. For operator-assisted password recovery, configure the **Reset password** template to use the exact hosted `/admin/recovery#token_hash={{ .TokenHash }}` URL. Use the pilot project’s own host when testing. Keep Supabase’s regular confirmation link for instructor signups, which returns to `/teacher` and asks the instructor to sign in.
3. In a secure operator environment, set `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and the HTTPS `ALAB_ADMIN_ORIGIN` in your terminal or the project’s git-ignored `.env.local`. The seed reads exported variables first, then `.env.local`, then `.env`. Set `ALAB_ADMIN_EMAIL` to the intended admin’s email and run `node scripts/seed-onboarding-admin.mjs`. Repeat with a different email to add another admin. If the email is already present without a link, verify the intended Auth UUID and run `node scripts/seed-onboarding-admin.mjs adopt <verified-auth-uuid>` with that email configured. Follow the same adoption procedure if invitation linkage failed. An operator can issue a recovery link for the verified intended account when its invitation expires.
4. Each admin opens their invitation, verifies the link, sets a password, and signs in at `/admin`. Each enrolls a TOTP authenticator with the setup key and confirms a code. Console access is independent of instructor roles. Applicants verify their email, fill in their name and department or unit, and check their status at `/teacher`. Reviewers verify eligibility using the institution’s approved process. Use the directory to suspend or restore ordinary instructors and arrange coverage for owned sections.
5. Set the institution-approved support email and retention periods in the public build settings shown in `.env.example`. In the SQL Editor, call `public.onboarding_configure_retention(application_days, activity_days)` with those same day counts. Run `select public.onboarding_expire();` on synthetic staging records to verify the policy. Schedule the operator-owned expiry job in Supabase Cron, for example `select cron.schedule('onboarding-expiry', '30 18 * * *', 'select public.onboarding_expire()');`. Check job results. Expiry erases application details, removes old activity, and leaves the account and access state available while required by the workflow.

### Revoke or restore admin access

Verify the affected Auth UUID in Supabase. Set `ALAB_ADMIN_ACCESS_REASON` for the audit record and run `node scripts/seed-onboarding-admin.mjs revoke <auth-uuid>`. The account loses console access on its next request. Its instructor privileges, if any, and the other admins’ console access continue independently.

To grant access to that account again, verify its current email and UUID, set `ALAB_ADMIN_EMAIL` and `ALAB_ADMIN_ACCESS_REASON`, and run `node scripts/seed-onboarding-admin.mjs regrant <auth-uuid>`. The admin signs out and starts a fresh password and MFA session. Regular `seed` and `adopt` runs only create or confirm existing grants.

### Grant admin access from the console

An onboarding admin can open **Manage admins** in `/admin` and enter the exact verified email of an existing ALAB account. Confirm the recipient, enter a reason, and verify with your authenticator. The grant appears in **Activity history** with the acting admin and recipient. The recipient starts a fresh password and MFA session to open `/admin`.

The operator commands above handle new-account invitations, revoked memberships, and recovery. Before enabling console grants on live ALAB, verify on staging that Supabase MFA refreshes the same session, that a second submission writes one grant event, and that revoking the acting admin blocks an in-progress grant.

### Admin recovery and replacement

The recovery owner first verifies the admin’s identity out of band. Use Supabase Auth recovery for the same account when possible. If the factor is unavailable, use the verified operator recovery procedure in Supabase to revoke sessions and remove the lost factor before re-enrollment. Check that the new password session again requires an authenticator.

For a handoff that also terminates the departing account’s Auth sessions, verify the replacement account and its confirmed address, set `ALAB_ADMIN_REPLACEMENT_REASON`, and run `node scripts/seed-onboarding-admin.mjs replace <former-auth-uuid> <replacement-auth-uuid>` from the secure operator environment. This changes the two specified memberships, records the handoff, and removes the departing account’s sessions in one transaction. Verify the replacement’s password and MFA sign-in. Verify after any Auth upgrade that removing those session records prevents refresh on hosted Supabase.

### Rollout checks

Run the schema in a staging Supabase project first. An installation with a single existing onboarding admin carries that account forward during the schema update. Deploy the updated `send-pins` Edge Function and the static site against staging. Verify the signup and invite links, MFA, Firebase direct navigation and headers, competing reviewer decisions, and instructor suspension with a second tab and an active quiz. Sign in as two admins, revoke one from the operator environment, and check that their next console request is denied while the other account retains access. Regrant the revoked account and verify that it needs a fresh sign-in. Test that a suspended sender stops before the next provider submission and that student sign-in and section records survive. Ensure the privacy notice matches the configured retention policy before production. If the web deployment needs to be rolled back, keep the updated database and PIN email enforcement while restoring the prior static release.

## 4. Run and deploy

```
cp .env.example .env     # fill in NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY
npm install
npm run dev              # http://localhost:3000  (teacher: /teacher)
npm run deploy           # builds and publishes to Firebase Hosting
```

The keys are read when the site is built, so run `npm run deploy` from a machine that has the `.env` file.

The site is a Next.js app exported as plain files (`out/`), so Firebase Hosting serves it with no Next.js server. The student page is
`app/page.jsx`, the instructor page is `app/teacher/page.jsx`, and the screens themselves are in `src/screens`. After the build,
`scripts/external-scripts.mjs` moves Next.js's inline scripts into files so the strict Content-Security-Policy in `firebase.json` still
holds. `npm run preview` serves the finished build on http://localhost:5050 with the same rules and headers as the live site. An older
`.env` with the `VITE_` names keeps working.

### Color themes

Each visitor picks a theme (Berry, Ocean, Forest, Grape, Sunset, Honey, Mint, Cobalt, Candy or Slate) with **Colors** and light or dark next to it; the choice is kept on that device.
All colors are in `src/themes.css`. To add a theme, copy a light and a dark block there and add one line to `PALETTES` in `src/lib/theme.js`;
run `npm run icons3d` to draw the theme's 3D icons (needs a Chromium browser on the computer; see `scripts/icons3d/render.mjs`).
`npm test` then checks that no color or icon picture is missing and that the text stays readable.

### Siklab, the mascot

Siklab ("a sudden blaze") is the flame of ALAB. It waves on the sign-in pages, thinks on empty pages, worries when something did not work, and cheers
(75% and up) or gives a thumbs-up after a quiz. It never appears while a quiz is being answered. Wherever the page makes someone wait, it runs: `<Busy>` over the page and `<Loading>` in it. Use it with `<Siklab pose="wave" />` from `src/Siklab.jsx`;
the shape is in `scripts/icons3d/siklab.frag` and `npm run siklab` draws it again, with the steps of the run.

### Sharing a grade

A student who passed can press **Share my grade** on Summary to make a picture for an Instagram story, in one of three designs. `src/lib/storycard.js` draws it
on their device; nothing is stored or posted by the portal. Their picture is left out unless they tick it, and the student number is never on it.

### Profile pictures

A short tour (`src/GetStarted.jsx`) opens the first time a student signs in on a device; they can open it again from the sign-in page or the Summary tab.

**Refreshing** does not sign a student out: `src/lib/studentSession.js` keeps the record's key (never the PIN) in that browser tab until Sign out, the tab closing, or 30 minutes without activity.
**Remember me** on the sign-in pages (`src/RememberMe.jsx`) keeps only the student number or the instructor's email on the device, never a PIN or password.

Students can add their own picture by pressing the logo in their header; it then shows there instead of the logo. It is cropped to a
square and shrunk on their device first to WebP (JPEG on Safari, which cannot make WebP; usually well under 30 KB, without the photo's location data) and stored in `student_photos`, which has no
public address: only the student (with their key) and the instructors of their sections can see it. Instructors see it beside the name
in **Students & PINs** and can remove it there. For a database set up before this existed, run `supabase/schema.sql` again; until then
the button does not appear.

## 5. First use

1. Go to `/teacher`, sign in, open **Import**, choose your class record `.xlsx`, review the summary, **Import**.
2. **Students & PINs** → download or print the PIN list and give each student their own PIN privately.
3. Edit scores in **Grades**; each cell saves when you leave it. Students see updates when they open the page or press Refresh.
4. **Settings** adds and deletes sections, categories and score items. **Grades** and **Students & PINs** add and delete students.

Before importing, you can check a workbook from the terminal:
`npm run check-workbook -- "Class Record.xlsx"`

## A student in more than one section

The same student number can be in several sections (one sheet each when importing, or **Add** in each section).
The student keeps one PIN, signs in once, and a **Section** menu switches between their sections. This also holds when the sections belong
to different instructors: each of them sees the same PIN, and a reset by one changes it in all classes (the `SHARED PIN` part of
`supabase/schema.sql`). So an instructor who knows the PIN could open the student's other classes with it, as the privacy notice says.
If a student still has two PINs from before, **Students & PINs** shows it with a **Use one PIN** button. Behind the scenes
the first section uses the plain student number as its row id and later sections use `<number>@<section id>`;
screens and exports always show the plain number. Re-importing a student that moved to another section adds the new
section; tick "remove students missing from the file" to drop the old one. Run `supabase/schema.sql` before deploying:
student sign-in now uses the new `get_records` function.

## Sending PINs by email

**Students & PINs > Email PINs** emails each student their own PIN from the site. Type each student's email in the
**Email** column (or use **Import emails (CSV)** next to it, with "Student no." and "Email" columns), write the message, press
**Send a test to me**, then **Send PINs**. Students already emailed are skipped unless you untick the box; changing a
student's email or resetting their PIN makes them "not emailed" again. A student's email is stored with the student (the `students`
table), which only instructors can read. **Preview the email** shows what students will see, with a sample PIN.

The look is in `src/lib/emaildesign.js` and its pictures in `public/email` (they load from the live site, so deploy before sending). The
message stays yours to edit: its lines `Student number: {{Student no.}}` and `PIN: {{PIN}}` become the box, and `Website: {{Link}}` the button.

One-time setup by whoever runs the Supabase project (instructors need nothing else):

1. Run `supabase/schema.sql` again (adds the email columns and functions; safe to repeat).
2. Make a Gmail account for sending (for example `bulsucictgradeviewer@gmail.com`), turn on **2-Step Verification**
   (https://myaccount.google.com/security), then create an **App Password** at https://myaccount.google.com/apppasswords
   (name it "Grade portal"). Google shows a 16-letter password once.
3. Deploy the function and give it the address and App Password:
   ```
   npx supabase login
   npx supabase link --project-ref <your-project-ref>
   npx supabase secrets set SMTP_USER=bulsucictgradeviewer@gmail.com SMTP_PASS="abcd efgh ijkl mnop"
   npx supabase functions deploy send-pins
   ```

Gmail allows roughly 500 emails a day this way. If you own a domain you can use Resend instead: set `RESEND_API_KEY`
and `MAIL_FROM` rather than the two SMTP secrets.

Only accounts in `public.admins` can use the function. Replies go to the instructor's own address. The old Google
Sheets mail merge (`mailmerge/README.md`) still works if you prefer to send from your own Gmail.

## How it protects grades

Students have no accounts. Each record is stored under a secret key derived (PBKDF2) from student number + PIN + a private salt. Row level security gives students no access to the `enrollments` table at all; the only door is the `get_record(key)` function, which returns **one** record for a key and never lists. Only active accounts in `public.admins` can make instructor changes. The onboarding admin grants and revokes ordinary memberships through protected operations. Each section has an **owner** (the instructor who created or imported it): an instructor only sees and changes the students, PINs and scores of their own sections, enforced by row level security and by the write functions. An account with `is_super = true` in `public.admins` (set by the deployment operator) sees every section. Section names and grading schemes stay publicly readable so students can see their breakdown, and the page title/term/salt (`meta`) is shared. Each fact is stored once: a student (number, name, email) is one row in `students` however many sections they are in, a subject (code, description) is one row in `subjects`, and each section points at its subject. A student's PIN, key and scores belong to one enrollment (`enrollments`, one per student per section). Two instructors can teach the same student: the student row is shared, but each instructor sees only the enrollments, PINs and scores of their own sections. Nobody is a "super" instructor unless you set it by hand (see the end of `schema.sql`).

Things to know:
* **No lockout**: guesses are not rate-limited. Random 6-character PINs (about 887 million combinations) make guessing impractical, but do not replace them with short or easy PINs.
* PINs are stored in plain text in `enrollments` (readable by the student's instructors; an instructor who enters a student number to add it also gets its PIN) so you can look them up and re-issue them.
* Accessibility: text size, contrast, font and movement options are behind the person icon in the display settings, the round button at the lower right of every page (`src/DisplayOptions.jsx`). Give every new input and table a name (`src/TableBox.jsx`), and never signal something by color alone.
* The privacy notice (`/privacy`) and terms (`/terms`) are in `src/screens/Legal.jsx`. They describe what the portal really does, so update them when it stores, shares or records something new, and delete sections one year after their semester, as the notice promises.
* Data Privacy Act (RA 10173): grades are personal data. Keep the Supabase project private, share PINs individually, and delete data when no longer needed.
* **Live proctoring.** While a quiz is open, the student's page checks in every 5 seconds, and at once when they leave, come back or answer. The instructor's
  quiz dashboard shows who is on the page, off it, or quiet (away or offline: many phones stop the page as soon as the student leaves, so nothing more arrives), and how many questions are answered (never which answers). It is the `LIVE STATUS` part of
  `supabase/schema.sql`. It uses no camera, microphone or screen recording, and a closed tab or weak internet looks the same as leaving.
* **Automatic deletion.** Every night the database deletes each section whose semester ended more than a year ago, with its enrollments, quizzes
  and answers, and the students who are in no other section. It cannot be undone. The dates come from the semester's name (1st Semester ends
  January 31, 2nd July 31, Summer August 31); other names are never deleted, and a section changed in the last 30 days waits. **Settings** shows
  the dates, warns 30 days ahead and can keep a section 90 days longer. It is the `RETENTION` part of `supabase/schema.sql` and uses the `pg_cron` extension; turn it
  off with `select cron.unschedule('delete-expired-sections');`.
* Students use plain HTTPS requests, so there is no cap on how many can open the page at once. Free Supabase projects pause after a week without activity; open the dashboard to resume.

## Tests

`npm test` – grading, keys, import, the sign-in screen, the Supabase data layer, and **the database rules**: `supabase/schema.sql` is run in an in-process Postgres (PGlite) and checked for who can read and write what.


## Upgrading a database from the older layout (roster + records)

Running the new `supabase/schema.sql` once converts the data in place: the section details move out of the `data` json into real
columns, subjects and students become their own tables, and `roster` + `records` become `enrollments`. Every student keeps their PIN
and key. The old tables stay as `roster_old` and `records_old` (and `sections.legacy_data`), locked away from the app; drop them
once you are happy: `drop table public.roster_old, public.records_old; alter table public.sections drop column legacy_data;`.
Deploy the new site right after running it: the previous version of the site reads the old tables.
