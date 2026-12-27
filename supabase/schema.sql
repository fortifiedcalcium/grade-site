-- ALAB Student Portal: Supabase schema, row level security and helper functions.
-- Run this once in Supabase > SQL Editor (it is safe to run again).
--
-- Tables (each fact is stored once)
--   subjects      code + description                                   (one row per subject, anyone can read)
--   sections      one class: name, semester, subject, instructor, grading scheme    (anyone can read)
--   students      student number + name + email                        (instructors, for their own students)
--   student_photos  a student's own profile picture (optional)          (that student by key; instructors, for their own students)
--   enrollments   one student in one section: PIN, secret key, scores, acknowledgment   (instructors, own sections)
--   quizzes, quiz_attempts, meta, admins
--   quiz_presence   who is connected to an open quiz right now      (instructors, own sections; removed on submit)
--   retention_log   which sections were deleted automatically, one year after their semester (no student data)
-- A database set up with the older layout (roster + records) is converted in place by the migration block below; the old
-- tables are kept as roster_old and records_old, and sections.data as sections.legacy_data, so nothing is lost.
--
-- Who can do what
--   anyone (students)   read meta, sections and subjects; read ONE student record, and only by its secret key (get_record)
--   instructors         everything for their own sections, if their account is listed in public.admins
--   onboarding admin   grants or revokes ordinary membership through protected operations

-- ---------------------------------------------------------------- tables
create table if not exists public.meta (
  id      int primary key default 1 check (id = 1),   -- a single row
  title   text not null default '',
  term    text not null default '',
  note    text not null default '',
  salt    text,
  updated timestamptz not null default now()
);

create table if not exists public.subjects (
  code        text primary key check (char_length(code) between 1 and 60),
  description text not null default ''
);

create table if not exists public.sections (
  id           text primary key,
  name         text not null,
  term         text not null default '',                 -- semester, e.g. "2026-2027 1st Semester"; empty counts as the first one
  subject_code text references public.subjects (code) on update cascade,
  instructor   text not null default '',
  room_time    text not null default '',
  headings     jsonb not null default '[]',
  scheme       jsonb not null default '{}',              -- grading categories, items, weights and the grade scale
  owner        uuid default auth.uid() references auth.users (id) on delete set null,   -- only this instructor (and a "super" one) manages it
  updated      timestamptz not null default now()
);
-- a database from before this layout has the old sections table: add the new columns (filled in by the migration below)
alter table public.sections add column if not exists name         text;
alter table public.sections add column if not exists term         text not null default '';
alter table public.sections add column if not exists subject_code text references public.subjects (code) on update cascade;
alter table public.sections add column if not exists instructor   text not null default '';
alter table public.sections add column if not exists room_time    text not null default '';
alter table public.sections add column if not exists headings     jsonb not null default '[]';
alter table public.sections add column if not exists scheme       jsonb not null default '{}';
alter table public.sections add column if not exists owner        uuid default auth.uid() references auth.users (id) on delete set null;
create index if not exists sections_subject_idx on public.sections (subject_code);

create table if not exists public.students (
  student_no text primary key,                           -- the number the student knows, e.g. 2024100934
  name       text not null check (char_length(name) < 200),
  email      text check (email is null or (char_length(email) <= 254 and email ~ '^[^[:space:]@,;<>]+@[^[:space:]@,;<>]+\.[^[:space:]@,;<>]+$'))
);

create or replace function public.valid_scores(s jsonb) returns boolean
  language sql immutable as $$
  select jsonb_typeof(s) = 'object' and not exists (
    select 1 from jsonb_each(s) e
    where not (jsonb_typeof(e.value) = 'number'
            or (jsonb_typeof(e.value) = 'string' and char_length(e.value #>> '{}') <= 20))
  )
$$;

-- "S1" is the first section of a student; a second section is "S1@<section id>" so its row and secret key stay unique.
-- Only the student number part is the student's.
create or replace function public.student_no_of(p_id text) returns text
  language sql immutable as $$ select split_part(p_id, '@', 1) $$;

create table if not exists public.enrollments (
  login_id     text primary key,                         -- the row id the secret key is made from (see src/lib/keys.js); never shown
  student_no   text not null references public.students (student_no) on update cascade,
  sec          text not null references public.sections (id) on delete cascade on update cascade,
  pin          text not null,
  key          text not null unique,                     -- hash of salt + login id + PIN: the only way a student reaches the record
  scores       jsonb not null default '{}' check (public.valid_scores(scores)),
  acknowledged timestamptz,                              -- when the student pressed "I acknowledge my grade"; cleared when scores change
  emailed      timestamptz,                              -- when the PIN email last went out
  updated      timestamptz not null default now(),
  unique (student_no, sec)
);
create index if not exists enrollments_sec_idx on public.enrollments (sec);
create index if not exists enrollments_student_idx on public.enrollments (student_no);
-- False while a class waits for the student. An instructor can add any student number, so a student who already has classes with someone
-- else must first say that the new class is theirs (confirm_class): until then its instructor gets no PIN and changes nothing outside it.
alter table public.enrollments add column if not exists confirmed boolean not null default true;

create table if not exists public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);

alter table public.admins add column if not exists is_super boolean not null default false;

-- ---------------------------------------------------------------- helpers
create or replace function public.is_admin() returns boolean
  language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid())
$$;

-- A "super" instructor (set in the SQL editor, see the end of this file) can see and manage every section.
create or replace function public.is_super() returns boolean
  language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid() and is_super)
$$;

-- True when the caller is an instructor who owns section p_sec (or is a super instructor).
create or replace function public.can_manage_section(p_sec text) returns boolean
  language sql stable security definer set search_path = public as $$
  select public.is_admin() and (
    public.is_super()
    or exists (select 1 from public.sections where id = p_sec and owner = auth.uid())
  )
$$;

-- True when the caller manages at least one section this student is enrolled in and (see enrollments.confirmed) belongs to.
create or replace function public.can_see_student(p_no text) returns boolean
  language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.enrollments e where e.student_no = p_no and e.confirmed and public.can_manage_section(e.sec))
$$;

-- True when an enrollment with this row id / key already belongs to a section the caller cannot manage. Security definer so it
-- can see rows that row level security hides from the caller.
create or replace function public.student_conflict(p_id text, p_key text) returns boolean
  language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.enrollments e where e.login_id = p_id and not public.can_manage_section(e.sec))
      or exists (select 1 from public.enrollments e where e.key = p_key and not public.can_manage_section(e.sec))
$$;

-- ---------------------------------------------------------------- quizzes (tables)
-- An instructor builds a quiz per section. The questions (with the answers) are readable by instructors only: a student
-- gets the questions WITHOUT the answers from start_quiz, one attempt per student, and the server does the scoring.
create table if not exists public.quizzes (
  id             text primary key,
  sec            text not null references public.sections (id) on delete cascade on update cascade,
  title          text not null check (char_length(title) < 200),
  item_key       text,                                   -- grade item that receives the score (null = do not record)
  item_max       numeric,                                -- that item's maximum score; the quiz score is scaled to it
  questions      jsonb not null default '[]' check (jsonb_typeof(questions) = 'array' and char_length(questions::text) < 200000),
  published      boolean not null default false,
  time_limit     int check (time_limit is null or time_limit between 1 and 600),   -- minutes, enforced by the server
  shuffle        boolean not null default true,          -- questions and choices come in a different order per student
  lockdown       boolean not null default true,          -- tab switches are logged; too many auto-submit the quiz
  max_violations int not null default 3 check (max_violations between 1 and 20),
  updated        timestamptz not null default now()
);
alter table public.quizzes add column if not exists show_answers boolean not null default false;   -- students may review their answers and the key after submitting
create index if not exists quizzes_sec_idx on public.quizzes (sec);

create table if not exists public.quiz_attempts (
  quiz_id    text not null references public.quizzes (id) on delete cascade,
  key        text not null references public.enrollments (key) on delete cascade on update cascade,   -- the student's enrollment
  started    timestamptz not null default now(),         -- set by the server: the time limit counts from here
  submitted  timestamptz,
  points     numeric,
  total      numeric,
  answers    jsonb,
  violations int not null default 0,
  events     jsonb not null default '[]',                -- [{ t (ms), type }]: what the page noticed (tab switch, paste, ...)
  late       boolean not null default false,             -- submitted after the time limit: graded only on answers saved in time
  primary key (quiz_id, key)
);

-- True when the caller manages the section the quiz belongs to.
create or replace function public.can_manage_quiz(p_quiz text) returns boolean
  language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.quizzes q where q.id = p_quiz and public.can_manage_section(q.sec))
$$;

-- ---------------------------------------------------------------- one-time migration from the old layout
-- Runs only while the old public.roster and public.records tables still exist, i.e. once. All-or-nothing: if a check fails the
-- whole block is undone and nothing changes. The old tables are renamed (roster_old, records_old), never dropped.
do $migrate$
declare
  n_roster int; n_skipped int; n_enr int; n_names int; n_attempts int;
begin
  if to_regclass('public.roster') is null or to_regclass('public.records') is null then
    return;
  end if;

  -- 1. sections: move the fields out of the old `data` json; subjects become their own rows
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'sections' and column_name = 'data') then
    insert into public.subjects (code, description)
      select x.code, coalesce((
          select t.d from (select btrim(s2.data -> 'subject' ->> 'desc') as d, count(*) as c
                             from public.sections s2
                            where btrim(coalesce(s2.data -> 'subject' ->> 'code', '')) = x.code
                              and btrim(coalesce(s2.data -> 'subject' ->> 'desc', '')) <> ''
                            group by btrim(s2.data -> 'subject' ->> 'desc')) t
           order by t.c desc, t.d limit 1), '')
        from (select distinct btrim(data -> 'subject' ->> 'code') as code from public.sections
               where btrim(coalesce(data -> 'subject' ->> 'code', '')) <> '') x
      on conflict (code) do nothing;
    update public.sections set
        name         = coalesce(nullif(btrim(data ->> 'name'), ''), id),
        term         = coalesce(btrim(data ->> 'term'), ''),
        subject_code = nullif(btrim(data -> 'subject' ->> 'code'), ''),
        instructor   = coalesce(data ->> 'instructor', ''),
        room_time    = coalesce(data ->> 'roomTime', ''),
        headings     = case when jsonb_typeof(data -> 'headings') = 'array' then data -> 'headings' else '[]'::jsonb end,
        scheme       = case when jsonb_typeof(data -> 'scheme') = 'object' then data -> 'scheme' else '{}'::jsonb end
      where name is null;
    alter table public.sections alter column name set not null;
    alter table public.sections rename column data to legacy_data;
    alter table public.sections alter column legacy_data drop not null;
  end if;

  -- 2. students: one row per student number (the roster kept the name once per section, and once more in records)
  select count(*) into n_names from (select public.student_no_of(student_id) as sno from public.roster
                                      group by 1 having count(distinct name) > 1) z;
  if n_names > 0 then
    raise notice 'migration: % student number(s) had different names in different sections; the name from the first section is kept', n_names;
  end if;
  insert into public.students (student_no, name, email)
    select distinct on (t.sno) t.sno, t.name, (select max(r2.email) from public.roster r2 where public.student_no_of(r2.student_id) = t.sno)
      from (select public.student_no_of(student_id) as sno, name, (position('@' in student_id) > 0) as tagged from public.roster
             where exists (select 1 from public.sections s where s.id = public.roster.sec)) t
     order by t.sno, t.tagged, t.name
    on conflict (student_no) do nothing;

  -- 3. enrollments: roster (PIN, key, email status) joined with records (scores, acknowledgment); every key stays the same
  insert into public.enrollments (login_id, student_no, sec, pin, key, scores, acknowledged, emailed, updated)
    select ro.student_id, public.student_no_of(ro.student_id), ro.sec, ro.pin, ro.key,
           coalesce(rc.s, '{}'::jsonb), rc.acknowledged, ro.emailed, coalesce(rc.updated, now())
      from public.roster ro
      left join public.records rc on rc.key = ro.key
     where exists (select 1 from public.sections s where s.id = ro.sec)
    on conflict do nothing;
  select count(*) into n_roster from public.roster;
  select count(*) into n_skipped from public.roster ro where not exists (select 1 from public.sections s where s.id = ro.sec);
  select count(*) into n_enr from public.enrollments;
  if n_skipped > 0 then
    raise notice 'migration: % roster row(s) belonged to a section that no longer exists and were not copied (kept in roster_old)', n_skipped;
  end if;
  if n_enr < n_roster - n_skipped then
    raise exception 'migration check failed: % roster rows (% skipped) but only % enrollments', n_roster, n_skipped, n_enr;
  end if;
  if exists (select 1 from public.enrollments e where e.key not in (select key from public.roster)) and n_enr > n_roster then
    raise notice 'migration: enrollments already held rows that are not in the old roster';
  end if;

  -- 4. quizzes and attempts: real links to sections and enrollments
  delete from public.quizzes q where not exists (select 1 from public.sections s where s.id = q.sec);
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'quiz_attempts' and column_name = 'student_id') then
    drop policy if exists attempts_read on public.quiz_attempts;
    drop policy if exists attempts_del  on public.quiz_attempts;
    drop policy if exists attempts_upd  on public.quiz_attempts;
    delete from public.quiz_attempts a where not exists (select 1 from public.enrollments e where e.key = a.key);
    alter table public.quiz_attempts drop column sec, drop column student_id, drop column name;
    select count(*) into n_attempts from public.quiz_attempts;
    raise notice 'migration: % quiz attempt(s) kept', n_attempts;
  end if;

  -- 5. the old tables: no policies, no access from the app, kept for safety (they hold PINs and scores)
  drop policy if exists roster_all  on public.roster;
  drop policy if exists records_all on public.records;
  revoke all on public.roster, public.records from anon, authenticated;
  begin
    alter publication supabase_realtime drop table public.roster, public.records;
  exception when others then null;
  end;
  alter table public.roster  rename to roster_old;
  alter table public.records rename to records_old;
  raise notice 'migration done: % students, % enrollments; old tables are now roster_old and records_old', (select count(*) from public.students), n_enr;
end
$migrate$;

-- links that older databases lack
do $links$
begin
  delete from public.quizzes q where not exists (select 1 from public.sections s where s.id = q.sec);
  if not exists (select 1 from pg_constraint where conname = 'quizzes_sec_fkey' and conrelid = 'public.quizzes'::regclass) then
    alter table public.quizzes add constraint quizzes_sec_fkey foreign key (sec) references public.sections (id) on delete cascade on update cascade;
  end if;
  delete from public.quiz_attempts a where not exists (select 1 from public.enrollments e where e.key = a.key);
  if not exists (select 1 from pg_constraint where conname = 'quiz_attempts_key_fkey' and conrelid = 'public.quiz_attempts'::regclass) then
    alter table public.quiz_attempts add constraint quiz_attempts_key_fkey foreign key (key) references public.enrollments (key) on delete cascade on update cascade;
  end if;
end
$links$;

-- Answers saved while a quiz is still open, so a reload, a closed browser or a change of device does not lose them. Nobody can
-- read or write this table directly (it is not part of the instructor's live updates either): only the functions below do.
create table if not exists public.quiz_drafts (
  quiz_id text not null,
  key     text not null,
  answers jsonb not null check (jsonb_typeof(answers) = 'object' and char_length(answers::text) < 20000),
  rev     bigint not null,                               -- counts up with every change, so a late, older save cannot replace a newer one
  updated timestamptz not null default now(),
  primary key (quiz_id, key),
  foreign key (quiz_id, key) references public.quiz_attempts (quiz_id, key) on delete cascade on update cascade
);
alter table public.quiz_drafts enable row level security;
revoke all on public.quiz_drafts from anon, authenticated;

-- A student's own profile picture: a small square WebP, or JPEG from browsers that cannot make WebP (the app shrinks it first), kept as text. Pictures are personal data, so there
-- is no public address for them and nobody can read or write this table directly: only the four functions further down do.
create table if not exists public.student_photos (
  student_no text primary key references public.students (student_no) on delete cascade on update cascade,
  photo      text not null check (char_length(photo) <= 80000 and photo ~ '^data:image/(webp|jpeg);base64,[A-Za-z0-9+/]+={0,2}$'),
  updated    timestamptz not null default now()
);
alter table public.student_photos enable row level security;
revoke all on public.student_photos from anon, authenticated;

-- ---------------------------------------------------------------- row level security
alter table public.meta          enable row level security;
alter table public.subjects      enable row level security;
alter table public.sections      enable row level security;
alter table public.students      enable row level security;
alter table public.enrollments   enable row level security;
alter table public.quizzes       enable row level security;
alter table public.quiz_attempts enable row level security;
alter table public.admins        enable row level security;

drop policy if exists meta_read        on public.meta;
drop policy if exists meta_write       on public.meta;
drop policy if exists subjects_read    on public.subjects;
drop policy if exists sections_read    on public.sections;
drop policy if exists sections_write   on public.sections;
drop policy if exists students_read    on public.students;
drop policy if exists enrollments_read on public.enrollments;
drop policy if exists quizzes_all      on public.quizzes;
drop policy if exists attempts_read    on public.quiz_attempts;
drop policy if exists attempts_del     on public.quiz_attempts;
drop policy if exists attempts_upd     on public.quiz_attempts;
drop policy if exists admins_self      on public.admins;

create policy meta_read        on public.meta        for select to anon, authenticated using (true);
create policy subjects_read    on public.subjects    for select to anon, authenticated using (true);
create policy sections_read    on public.sections    for select to anon, authenticated using (true);   -- students see their section's grading scheme
-- These two are written so the database works the caller out ONCE per query, not once per row: a helper function called for every
-- row (can_manage_section, can_see_student) made a full read of enrollments slow, because each row ran its own lookups and each
-- student row scanned enrollments again. The (select ...) parts are evaluated one time; "sec in (...)" is a hashed list of the
-- caller's sections. Who can see what is unchanged: an instructor sees the enrollments of the sections they own (a super
-- instructor, all of them), and a student's name only when one of those enrollments is theirs (enrollments_read already limits
-- the subquery to the caller's sections). The helper functions stay, for the other policies and the functions below.
create policy students_read    on public.students    for select to authenticated
  using (exists (select 1 from public.enrollments e where e.student_no = students.student_no));
create policy enrollments_read on public.enrollments for select to authenticated
  using ((select public.is_admin())
         and ((select public.is_super()) or sec in (select x.id from public.sections x where x.owner = (select auth.uid()))));
create policy quizzes_all      on public.quizzes     for all    to authenticated using (public.can_manage_section(sec)) with check (public.can_manage_section(sec));
create policy attempts_read    on public.quiz_attempts for select to authenticated using (public.can_manage_quiz(quiz_id));
create policy attempts_del     on public.quiz_attempts for delete to authenticated using (public.can_manage_quiz(quiz_id));
create policy admins_self      on public.admins      for select to authenticated using (user_id = auth.uid());

-- table privileges: RLS above decides which rows; this decides which roles may touch the tables at all.
-- Sections, subjects, students and enrollments can only be changed through the functions below.
revoke all on public.meta, public.subjects, public.sections, public.students, public.enrollments, public.quizzes, public.quiz_attempts, public.admins from anon, authenticated;
grant select on public.meta, public.subjects, public.sections to anon, authenticated;
grant insert, update on public.meta to authenticated;   -- which account may: see PORTAL MANAGER below
grant select on public.students, public.enrollments, public.admins to authenticated;
grant select, insert, update, delete on public.quizzes to authenticated;
grant select, delete on public.quiz_attempts to authenticated;

-- BEGIN PORTAL MANAGER
-- ---------------------------------------------------------------- the settings every instructor shares
-- The title, the term, the note (public.meta) and the salt behind every student's sign-in are the same for all instructors, so only
-- one account, the portal's manager, can change them. It gives no access to other instructors' sections (that is is_super).
alter table public.admins add column if not exists manager boolean not null default false;

create or replace function public.is_manager() returns boolean
  language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid() and manager)
$$;

-- Manager assignment is an explicit operator action. Existing assignments are preserved.
drop trigger if exists admins_first_manager on public.admins;
drop function if exists public.first_manager();

drop policy if exists meta_write on public.meta;
create policy meta_write on public.meta for all to authenticated using (public.is_manager()) with check (public.is_manager());
revoke delete on public.meta from authenticated;

-- With another salt no student could sign in any more, so once set it can only be changed in the SQL Editor.
create or replace function public.keep_salt() returns trigger
  language plpgsql set search_path = public as $$
begin
  if auth.uid() is not null and old.salt is not null and new.salt is distinct from old.salt then
    raise exception 'the salt cannot be changed: every student would be locked out' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists meta_keep_salt on public.meta;
create trigger meta_keep_salt before update on public.meta for each row execute function public.keep_salt();
-- END PORTAL MANAGER

-- ---------------------------------------------------------------- student lookup (no listing possible)
create or replace function public.get_record(p_key text) returns jsonb
  language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', e.login_id, 'name', st.name, 'sec', e.sec, 's', e.scores,
    'updated', (extract(epoch from e.updated) * 1000)::bigint,
    'ack', (extract(epoch from e.acknowledged) * 1000)::bigint)
  from public.enrollments e join public.students st on st.student_no = e.student_no
  where e.key = p_key
$$;

-- A student marks their grade as acknowledged (needs the same secret key as get_record). Returns the time in ms,
-- or null if the key matches no record. Pressing it again keeps the first time.
create or replace function public.acknowledge_grade(p_key text) returns bigint
  language sql security definer set search_path = public as $$
  update public.enrollments set acknowledged = coalesce(acknowledged, now()) where key = p_key
  returning (extract(epoch from acknowledged) * 1000)::bigint
$$;

-- Same as get_record for several keys at once (a student in more than one section has one record per section).
-- Returns only the records whose key matches; at most 50 keys per call, and nothing can be listed.
create or replace function public.get_records(p_keys text[]) returns jsonb
  language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'key', e.key, 'id', e.login_id, 'name', st.name, 'sec', e.sec, 's', e.scores,
    'ack', (extract(epoch from e.acknowledged) * 1000)::bigint,
    'updated', (extract(epoch from e.updated) * 1000)::bigint) order by st.name, e.sec), '[]'::jsonb)
  from public.enrollments e join public.students st on st.student_no = e.student_no
  where e.key = any (p_keys[1:50])
$$;

-- ---------------------------------------------------------------- profile pictures
-- The student's own picture, by the same secret key as get_record. Null when there is none.
create or replace function public.get_student_photo(p_key text) returns text
  language sql stable security definer set search_path = public as $$
  select p.photo from public.enrollments e join public.student_photos p on p.student_no = e.student_no where e.key = p_key
$$;

-- Saves the student's picture, or removes it (null). False when the key matches nobody. The table checks what a picture may be.
create or replace function public.set_student_photo(p_key text, p_photo text) returns boolean
  language plpgsql security definer set search_path = public as $$
declare v_no text;
begin
  select student_no into v_no from public.enrollments where key = p_key;
  if v_no is null then return false; end if;
  if p_photo is null then
    delete from public.student_photos where student_no = v_no;
  else
    insert into public.student_photos (student_no, photo) values (v_no, p_photo)
      on conflict (student_no) do update set photo = excluded.photo, updated = now();
  end if;
  return true;
end $$;

-- { student number: picture } for one section the caller manages.
create or replace function public.get_section_photos(p_sec text) returns jsonb
  language plpgsql stable security definer set search_path = public as $$
begin
  if not public.can_manage_section(p_sec) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return (select coalesce(jsonb_object_agg(p.student_no, p.photo), '{}'::jsonb)
            from public.enrollments e join public.student_photos p on p.student_no = e.student_no where e.sec = p_sec and public.can_see_student(e.student_no));
end $$;

-- An instructor takes down the picture of one of their own students.
create or replace function public.remove_student_photo(p_no text) returns void
  language plpgsql security definer set search_path = public as $$
begin
  if not public.can_see_student(p_no) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  delete from public.student_photos where student_no = p_no;
end $$;

revoke execute on function public.get_student_photo(text), public.set_student_photo(text, text), public.get_section_photos(text), public.remove_student_photo(text) from public, anon, authenticated;
grant execute on function public.get_student_photo(text), public.set_student_photo(text, text) to anon, authenticated;
grant execute on function public.get_section_photos(text), public.remove_student_photo(text) to authenticated;

-- ---------------------------------------------------------------- instructor operations (all-or-nothing)
create or replace function public.require_admin() returns void
  language plpgsql stable as $$
begin
  if not public.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
end $$;

-- Sets or clears (null) one score without touching the student's other scores.
create or replace function public.set_score(p_key text, p_item text, p_value jsonb) returns void
  language plpgsql security definer set search_path = public as $$
begin
  perform public.require_admin();
  update public.enrollments
     set scores = case when p_value is null or jsonb_typeof(p_value) = 'null'
                       then scores - p_item
                       else jsonb_set(scores, array[p_item], p_value, true) end,
         acknowledged = null,   -- the grade changed, so an earlier acknowledgment no longer applies
         updated = now()
   where key = p_key and public.can_manage_section(sec);
end $$;

-- Creates or updates sections. p_rows: [{ "id", "name", "term", "headings", "subject": { "code", "desc" }, "instructor", "roomTime", "scheme" }]
-- The subject is stored once (its description is shared by every section with that code). A new section belongs to the caller.
create or replace function public.save_sections(p_rows jsonb) returns void
  language plpgsql security definer set search_path = public as $$
declare r jsonb; v_id text; v_code text;
begin
  perform public.require_admin();
  if jsonb_typeof(p_rows) is distinct from 'array' then raise exception 'rows must be a list'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    v_id := r ->> 'id';
    if coalesce(v_id, '') = '' then raise exception 'section id missing'; end if;
    if exists (select 1 from public.sections where id = v_id) and not public.can_manage_section(v_id) then
      raise exception 'not allowed: that section belongs to another instructor' using errcode = '42501';
    end if;
    v_code := nullif(btrim(r #>> '{subject,code}'), '');
    if v_code is not null then
      insert into public.subjects (code, description) values (v_code, coalesce(btrim(r #>> '{subject,desc}'), ''))
        on conflict (code) do update
          set description = case when excluded.description <> '' then excluded.description else subjects.description end;
    end if;
    insert into public.sections (id, name, term, subject_code, instructor, room_time, headings, scheme, owner, updated)
      values (v_id, coalesce(nullif(btrim(r ->> 'name'), ''), v_id), coalesce(btrim(r ->> 'term'), ''), v_code,
              coalesce(r ->> 'instructor', ''), coalesce(r ->> 'roomTime', ''),
              coalesce(r -> 'headings', '[]'::jsonb), coalesce(r -> 'scheme', '{}'::jsonb), auth.uid(), now())
    on conflict (id) do update
      set name = excluded.name, term = excluded.term, subject_code = excluded.subject_code, instructor = excluded.instructor,
          room_time = excluded.room_time, headings = excluded.headings, scheme = excluded.scheme, updated = now();
  end loop;
  delete from public.subjects s where not exists (select 1 from public.sections x where x.subject_code = s.code);
end $$;

-- p_rows: [{ "id" (row id), "name", "sec", "pin", "key", "s" (optional scores), "keep" (optional) }]
-- With "keep" (an import) an item that "s" leaves out keeps the score it has, for example one a quiz wrote. Without it, "s" replaces all scores.
create or replace function public.upsert_students(p_rows jsonb) returns void
  language plpgsql security definer set search_path = public as $$
begin
  perform public.require_admin();
  if exists (select 1 from jsonb_array_elements(p_rows) r where not public.can_manage_section(r ->> 'sec')) then
    raise exception 'not allowed: that section belongs to another instructor' using errcode = '42501';
  end if;
  -- never overwrite another instructor's student (row ids and keys are shared across the whole database)
  if exists (select 1 from jsonb_array_elements(p_rows) r where public.student_conflict(r ->> 'id', r ->> 'key')) then
    raise exception 'not allowed: that student number is already used by another instructor' using errcode = '42501';
  end if;
  insert into public.students (student_no, name)
    select distinct on (public.student_no_of(r ->> 'id')) public.student_no_of(r ->> 'id'), r ->> 'name'
      from jsonb_array_elements(p_rows) r
     order by public.student_no_of(r ->> 'id')
  on conflict (student_no) do update set name = excluded.name
    where not exists (select 1 from public.enrollments e where e.student_no = students.student_no and not public.can_manage_section(e.sec));
  insert into public.enrollments (login_id, student_no, sec, pin, key, scores, confirmed, updated)
    select r ->> 'id', n.no, r ->> 'sec', r ->> 'pin', r ->> 'key',
           case when (r ->> 'keep')::boolean then
             coalesce((select jsonb_object_agg(o.key, o.value) from public.enrollments e, jsonb_each(e.scores) o
                        where e.login_id = r ->> 'id' and o.key in   -- only items the section still has
                          (select i ->> 'k' from public.sections x, jsonb_array_elements(x.scheme -> 'categories') c, jsonb_array_elements(c -> 'items') i
                            where x.id = r ->> 'sec')), '{}'::jsonb)
           else '{}'::jsonb end || coalesce(r -> 's', '{}'::jsonb),
           not exists (select 1 from public.enrollments e where e.student_no = n.no) or public.can_see_student(n.no), now()
      from jsonb_array_elements(p_rows) r cross join lateral (select public.student_no_of(r ->> 'id') as no) n
  on conflict (login_id) do update
    set student_no = excluded.student_no, sec = excluded.sec, pin = excluded.pin, key = excluded.key,
        scores = excluded.scores, updated = now(),
        acknowledged = case when enrollments.scores is distinct from excluded.scores then null else enrollments.acknowledged end;
end $$;

-- p_rows: [{ "id" (row id), "key" }]. Students left without any section are removed too.
create or replace function public.delete_students(p_rows jsonb) returns void
  language plpgsql security definer set search_path = public as $$
begin
  perform public.require_admin();
  if exists (select 1 from jsonb_array_elements(p_rows) r where public.student_conflict(r ->> 'id', r ->> 'key')) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  delete from public.enrollments
   where key in (select r ->> 'key' from jsonb_array_elements(p_rows) r)
      or login_id in (select r ->> 'id' from jsonb_array_elements(p_rows) r);
  delete from public.students st
   where st.student_no in (select public.student_no_of(r ->> 'id') from jsonb_array_elements(p_rows) r)
     and not exists (select 1 from public.enrollments e where e.student_no = st.student_no);
end $$;

-- Which of these row ids already belong to a section the caller does not manage? The same student can be in two instructors'
-- sections: the student row (number + name) is shared, but each enrollment has its own row id, key and scores (the PIN is the same, see SHARED PIN), so the app
-- gives the second instructor's enrollment a different row id ("<number>@<section id>").
create or replace function public.taken_login_ids(p_ids jsonb) returns jsonb
  language plpgsql stable security definer set search_path = public as $$
begin
  perform public.require_admin();
  return (select coalesce(jsonb_agg(e.login_id), '[]'::jsonb) from public.enrollments e
           where e.login_id in (select jsonb_array_elements_text(p_ids)) and not public.can_manage_section(e.sec));
end $$;

-- Gives a student a new PIN (and therefore a new key) and keeps their scores and quiz attempts.
create or replace function public.reset_pin(p_id text, p_old_key text, p_new_key text, p_pin text) returns void
  language plpgsql security definer set search_path = public as $$
begin
  perform public.require_admin();
  if not coalesce(public.can_manage_section((select sec from public.enrollments where login_id = p_id)), false) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.enrollments set pin = p_pin, key = p_new_key, emailed = null, updated = now() where login_id = p_id;
end $$;

-- p_rows: [{ "id" (row id), "email" }]; an empty or null email clears it. The email belongs to the student,
-- so a class that waits for the student (enrollments.confirmed) cannot change it.
create or replace function public.set_student_emails(p_rows jsonb) returns void
  language plpgsql security definer set search_path = public as $$
begin
  perform public.require_admin();
  -- a changed address means the PIN has not been emailed to it yet
  update public.enrollments e
     set emailed = case when lower(coalesce(nullif(btrim(r ->> 'email'), ''), '')) = lower(coalesce(st.email, '')) then e.emailed else null end
    from jsonb_array_elements(p_rows) r, public.students st
   where e.login_id = r ->> 'id' and st.student_no = e.student_no and public.can_manage_section(e.sec) and public.can_see_student(e.student_no);
  update public.students st
     set email = nullif(btrim(r ->> 'email'), '')
    from jsonb_array_elements(p_rows) r join public.enrollments e on e.login_id = r ->> 'id'
   where st.student_no = e.student_no and public.can_manage_section(e.sec) and public.can_see_student(e.student_no);
end $$;

-- p_ids: ["row id", ...]; called after the PIN email was sent
create or replace function public.mark_emailed(p_ids jsonb) returns void
  language plpgsql security definer set search_path = public as $$
begin
  perform public.require_admin();
  update public.enrollments set emailed = now()
   where login_id in (select jsonb_array_elements_text(p_ids)) and public.can_manage_section(sec);
end $$;

-- Deletes a section together with its enrollments, quizzes and scores. Returns how many students were enrolled in it.
create or replace function public.delete_section(p_id text) returns int
  language plpgsql security definer set search_path = public as $$
declare n int;
begin
  perform public.require_admin();
  if not public.can_manage_section(p_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select count(*) into n from public.enrollments where sec = p_id;
  delete from public.sections where id = p_id;   -- enrollments, quizzes and attempts go with it
  delete from public.students st where not exists (select 1 from public.enrollments e where e.student_no = st.student_no);
  delete from public.subjects s where not exists (select 1 from public.sections x where x.subject_code = s.code);
  return n;
end $$;

-- ---------------------------------------------------------------- quiz functions
-- Published quizzes of the student's section: no questions and no answers, only what is needed to list them.
create or replace function public.get_quizzes(p_key text) returns jsonb
  language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', q.id, 'title', q.title, 'count', jsonb_array_length(q.questions),
    'total', (select coalesce(sum(coalesce((x ->> 'points')::numeric, 1)), 0) from jsonb_array_elements(q.questions) x),
    'timeLimit', q.time_limit, 'lockdown', q.lockdown, 'maxViolations', q.max_violations, 'showAnswers', q.show_answers,
    'started', (extract(epoch from a.started) * 1000)::bigint,
    'submitted', (extract(epoch from a.submitted) * 1000)::bigint,
    'points', a.points, 'attemptTotal', a.total, 'late', a.late) order by q.updated, q.title), '[]'::jsonb)
  from public.enrollments r
  join public.quizzes q on q.sec = r.sec and q.published
  left join public.quiz_attempts a on a.quiz_id = q.id and a.key = r.key
  where r.key = p_key
$$;

-- A student's own answers next to the right ones, question by question. Only when the instructor turned on "show correct
-- answers" for the quiz, only after the student submitted in time, and only for the student who holds the key.
create or replace function public.quiz_review(p_key text, p_quiz text) returns jsonb
  language sql stable security definer set search_path = public as $$
  select case when q.show_answers and a.submitted is not null and not a.late then
    (select coalesce(jsonb_agg(jsonb_build_object(
        'id', x ->> 'id', 'type', x ->> 'type', 'text', x ->> 'text', 'choices', x -> 'choices',
        'points', coalesce((x ->> 'points')::numeric, 1), 'answer', x -> 'answer', 'yours', a.answers -> (x ->> 'id'),
        'right', coalesce(a.answers -> (x ->> 'id') = x -> 'answer', false)) order by ord), '[]'::jsonb)
       from jsonb_array_elements(q.questions) with ordinality t(x, ord))
  end
  from public.quiz_attempts a join public.quizzes q on q.id = a.quiz_id
  where a.quiz_id = p_quiz and a.key = p_key
$$;

-- Starts (or resumes) the student's one attempt and returns the questions WITHOUT their answers. The clock starts here.
create or replace function public.start_quiz(p_key text, p_quiz text) returns jsonb
  language plpgsql security definer set search_path = public as $$
declare r public.enrollments; q public.quizzes; a public.quiz_attempts; d public.quiz_drafts; left_ms bigint;
begin
  select * into r from public.enrollments where key = p_key;
  select * into q from public.quizzes where id = p_quiz and published and sec = r.sec;
  if r.key is null or q.id is null then raise exception 'quiz not available' using errcode = 'P0002'; end if;
  select * into a from public.quiz_attempts where quiz_id = q.id and key = r.key;
  if a.quiz_id is not null and a.submitted is not null then raise exception 'already submitted' using errcode = 'P0001'; end if;
  if a.quiz_id is null then
    -- two starts at the same moment: one creates the attempt, the other just reads it
    insert into public.quiz_attempts (quiz_id, key) values (q.id, r.key) on conflict (quiz_id, key) do nothing;
    select * into a from public.quiz_attempts where quiz_id = q.id and key = r.key;
    if a.submitted is not null then raise exception 'already submitted' using errcode = 'P0001'; end if;
  end if;
  select * into d from public.quiz_drafts where quiz_id = q.id and key = r.key;
  left_ms := case when q.time_limit is null then null
                  else greatest(0, (extract(epoch from (a.started + make_interval(mins => q.time_limit) - now())) * 1000)::bigint) end;
  return jsonb_build_object(
    'id', q.id, 'title', q.title, 'remainingMs', left_ms, 'violations', a.violations,
    'started', (extract(epoch from a.started) * 1000)::bigint, 'draft', d.answers, 'draftRev', coalesce(d.rev, 0),
    'timeLimit', q.time_limit, 'lockdown', q.lockdown, 'maxViolations', q.max_violations, 'shuffle', q.shuffle,
    'questions', (select coalesce(jsonb_agg(x - 'answer' order by ord), '[]'::jsonb) from jsonb_array_elements(q.questions) with ordinality t(x, ord)));
end $$;

-- The page tells the server what it noticed (switching tabs, pasting, ...). Returns the running count, null if there is nothing open.
create or replace function public.log_quiz_event(p_key text, p_quiz text, p_type text) returns int
  language sql security definer set search_path = public as $$
  update public.quiz_attempts
     set violations = violations + 1,
         events = case when jsonb_array_length(events) < 100
                       then events || jsonb_build_array(jsonb_build_object('t', (extract(epoch from now()) * 1000)::bigint, 'type', left(coalesce(p_type, ''), 30)))
                       else events end
   where key = p_key and quiz_id = p_quiz and submitted is null
  returning violations
$$;

-- True when the attempt reached the quiz's warning limit more than 30 seconds ago: the page submits by itself at the limit, so
-- whatever comes later was not answered on the page. Every warning adds one event, so the last allowed one tells when that was.
create or replace function public.quiz_warned_out(p_key text, p_quiz text) returns boolean
  language sql stable security definer set search_path = public as $$
  select coalesce(q.lockdown and a.violations >= q.max_violations
      and now() > coalesce(to_timestamp((a.events -> (q.max_violations - 1) ->> 't')::numeric / 1000), a.started) + interval '30 seconds', false)
    from public.quiz_attempts a join public.quizzes q on q.id = a.quiz_id where a.quiz_id = p_quiz and a.key = p_key
$$;

-- Saves the answers of an attempt that is still open, within its time and below its warning limit. Returns the newest revision stored (higher than p_rev
-- when another device is ahead), or null when there is nothing open to save to. It never changes the score or the clock.
create or replace function public.save_quiz_answers(p_key text, p_quiz text, p_answers jsonb, p_rev bigint) returns bigint
  language plpgsql security definer set search_path = public as $$
declare a public.quiz_attempts; v_limit int; v_rev bigint;
begin
  -- `for share`: a save arriving while the same attempt is being submitted waits, then sees it is closed
  select * into a from public.quiz_attempts where quiz_id = p_quiz and key = p_key for share;
  if a.quiz_id is null or a.submitted is not null then return null; end if;
  select time_limit into v_limit from public.quizzes where id = p_quiz;
  if v_limit is not null and now() > a.started + make_interval(mins => v_limit) + interval '30 seconds' then return null; end if;
  if public.quiz_warned_out(p_key, p_quiz) then return null; end if;
  if jsonb_typeof(p_answers) is distinct from 'object' or p_rev is null then return null; end if;
  insert into public.quiz_drafts as d (quiz_id, key, answers, rev) values (p_quiz, p_key, p_answers, p_rev)
  on conflict (quiz_id, key) do update set answers = excluded.answers, rev = excluded.rev, updated = now()
    where d.rev < excluded.rev;
  select rev into v_rev from public.quiz_drafts where quiz_id = p_quiz and key = p_key;
  return v_rev;
end $$;

-- Scores the answers on the server ({ questionId: choice index | true | false }) and puts the result in the grade item.
-- After the time limit (30 seconds of grace for the network) the attempt is recorded as late, and what is sent is ignored: only the
-- answers the server itself saved in time (save_quiz_answers refuses anything later) are graded. With none saved it scores 0.
-- The same goes for a submit that comes after the warning limit ("over"), which is not marked late.
create or replace function public.submit_quiz(p_key text, p_quiz text, p_answers jsonb) returns jsonb
  language plpgsql security definer set search_path = public as $$
declare q public.quizzes; a public.quiz_attempts; pts numeric := 0; tot numeric := 0; is_late boolean; is_over boolean; shown numeric; rev jsonb; graded jsonb;
begin
  -- `for update` locks the attempt: a second submit arriving at the same moment waits, then sees it is already submitted
  select * into a from public.quiz_attempts where quiz_id = p_quiz and key = p_key for update;
  if a.quiz_id is null then raise exception 'not started' using errcode = 'P0002'; end if;
  if a.submitted is not null then raise exception 'already submitted' using errcode = 'P0001'; end if;
  select * into q from public.quizzes where id = p_quiz;
  if jsonb_typeof(p_answers) is distinct from 'object' then p_answers := '{}'::jsonb; end if;
  is_late := q.time_limit is not null and now() > a.started + make_interval(mins => q.time_limit) + interval '30 seconds';
  is_over := public.quiz_warned_out(p_key, p_quiz);
  graded := p_answers;
  if is_late or is_over then
    select answers into graded from public.quiz_drafts where quiz_id = p_quiz and key = p_key;
    graded := coalesce(graded, '{}'::jsonb);
  end if;
  select coalesce(sum(coalesce((x ->> 'points')::numeric, 1)), 0),
         coalesce(sum(case when graded -> (x ->> 'id') = x -> 'answer' then coalesce((x ->> 'points')::numeric, 1) else 0 end), 0)
    into tot, pts from jsonb_array_elements(q.questions) x;
  update public.quiz_attempts set submitted = now(), points = pts, total = tot, late = is_late, answers = graded
   where quiz_id = p_quiz and key = p_key;
  delete from public.quiz_drafts where quiz_id = p_quiz and key = p_key;
  if q.item_key is not null and q.item_max is not null and tot > 0 then
    shown := round(pts / tot * q.item_max, 2);
    update public.enrollments set scores = jsonb_set(scores, array[q.item_key], to_jsonb(shown)), acknowledged = null, updated = now() where key = p_key;
  end if;
  rev := public.quiz_review(p_key, p_quiz);
  return jsonb_build_object('points', pts, 'total', tot, 'late', is_late, 'over', is_over, 'score', shown, 'review', rev,
    'graded', case when is_late or is_over then (select count(*) from jsonb_object_keys(graded)) end);   -- late or over: how many saved answers counted
end $$;

-- Lets a student take a quiz again: removes the attempt and the score it wrote.
create or replace function public.reset_quiz_attempt(p_quiz text, p_key text) returns void
  language plpgsql security definer set search_path = public as $$
declare q public.quizzes;
begin
  perform public.require_admin();
  select * into q from public.quizzes where id = p_quiz;
  if q.id is null or not public.can_manage_section(q.sec) then raise exception 'not allowed' using errcode = '42501'; end if;
  delete from public.quiz_attempts where quiz_id = p_quiz and key = p_key;
  if q.item_key is not null then
    update public.enrollments set scores = scores - q.item_key, acknowledged = null, updated = now() where key = p_key and sec = q.sec;
  end if;
end $$;

-- Removes every quiz attempt of a section (used by "Clear all scores", so students can retake those quizzes).
create or replace function public.clear_quiz_attempts(p_sec text) returns void
  language plpgsql security definer set search_path = public as $$
begin
  perform public.require_admin();
  if not public.can_manage_section(p_sec) then raise exception 'not allowed' using errcode = '42501'; end if;
  delete from public.quiz_attempts where quiz_id in (select id from public.quizzes where sec = p_sec);
end $$;

-- { quiz id: fingerprint } of the caller's quizzes. It changes when any attempt does, so the instructor's page can ask often and read
-- again only the quiz that changed. The attempts are not in the live updates: see "live updates" near the end.
create or replace function public.quiz_pulse() returns jsonb
  language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(x.quiz_id, x.mark), '{}'::jsonb) from (
    select a.quiz_id, md5(string_agg(concat_ws(' ', a.key, a.started, a.violations, a.submitted), ',' order by a.key)) as mark
      from public.quiz_attempts a join public.quizzes q on q.id = a.quiz_id join public.sections s on s.id = q.sec
     where public.is_admin() and (public.is_super() or s.owner = auth.uid())
     group by a.quiz_id) x
$$;

revoke execute on function public.quiz_warned_out(text, text), public.quiz_pulse(), public.save_quiz_answers(text, text, jsonb, bigint), public.quiz_review(text, text), public.get_quizzes(text), public.start_quiz(text, text), public.log_quiz_event(text, text, text),
  public.submit_quiz(text, text, jsonb), public.reset_quiz_attempt(text, text), public.clear_quiz_attempts(text) from public, anon, authenticated;
grant execute on function public.save_quiz_answers(text, text, jsonb, bigint), public.quiz_review(text, text), public.get_quizzes(text), public.start_quiz(text, text), public.log_quiz_event(text, text, text),
  public.submit_quiz(text, text, jsonb) to anon, authenticated;
grant execute on function public.reset_quiz_attempt(text, text), public.clear_quiz_attempts(text), public.quiz_pulse() to authenticated;

-- BEGIN LIVE STATUS (this part can be run on its own in a database that already has the rest)
-- ---------------------------------------------------------------- live proctoring: who is connected during a quiz
-- One small row per open attempt: when the page last checked in, how many questions are answered (never which answers) and since
-- when the student has been off the page. It is apart from quiz_attempts so that a class checking in every few seconds does not
-- make the instructor's screen read every attempt again. The row is removed when the quiz is submitted.
create table if not exists public.quiz_presence (
  quiz_id    text not null,
  key        text not null,
  seen       timestamptz not null default now(),
  answered   int not null default 0,
  away_since timestamptz,                                -- null while the student is on the quiz page
  primary key (quiz_id, key),
  foreign key (quiz_id, key) references public.quiz_attempts (quiz_id, key) on delete cascade on update cascade
);
alter table public.quiz_presence enable row level security;
revoke all on public.quiz_presence from anon, authenticated;
grant select on public.quiz_presence to authenticated;
drop policy if exists presence_read on public.quiz_presence;
create policy presence_read on public.quiz_presence for select to authenticated using (public.can_manage_quiz(quiz_id));

-- The quiz page checks in. False when there is no open attempt; it never changes the answers, the warnings, the score or the clock.
create or replace function public.quiz_status(p_key text, p_quiz text, p_answered int, p_away boolean) returns boolean
  language plpgsql security definer set search_path = public as $$
begin
  -- `for share`: a check-in arriving while the attempt is being submitted waits, then sees it is closed
  perform 1 from public.quiz_attempts where quiz_id = p_quiz and key = p_key and submitted is null for share;
  if not found then return false; end if;
  insert into public.quiz_presence as p (quiz_id, key, answered, away_since)
    values (p_quiz, p_key, least(greatest(coalesce(p_answered, 0), 0), 1000), case when p_away then now() end)
  on conflict (quiz_id, key) do update set seen = now(), answered = excluded.answered,
    away_since = case when p_away then coalesce(p.away_since, now()) end;
  return true;
end $$;

create or replace function public.end_quiz_presence() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  delete from public.quiz_presence where quiz_id = new.quiz_id and key = new.key;
  return null;
end $$;
drop trigger if exists quiz_presence_end on public.quiz_attempts;
create trigger quiz_presence_end after update of submitted on public.quiz_attempts
  for each row when (new.submitted is not null) execute function public.end_quiz_presence();

-- The server's time in ms, so a wrong clock on the instructor's computer does not make everyone look disconnected.
create or replace function public.server_time() returns bigint
  language sql volatile set search_path = public as $$ select (extract(epoch from now()) * 1000)::bigint $$;

revoke execute on function public.quiz_status(text, text, int, boolean), public.end_quiz_presence(), public.server_time() from public, anon, authenticated;
grant execute on function public.quiz_status(text, text, int, boolean) to anon, authenticated;
grant execute on function public.server_time() to authenticated;

-- END LIVE STATUS

revoke execute on function
  public.get_record(text), public.get_records(text[]), public.acknowledge_grade(text), public.is_admin(), public.require_admin(), public.set_score(text, text, jsonb),
  public.save_sections(jsonb), public.upsert_students(jsonb), public.delete_students(jsonb), public.reset_pin(text, text, text, text),
  public.delete_section(text), public.set_student_emails(jsonb), public.mark_emailed(jsonb), public.taken_login_ids(jsonb)
  from public, anon, authenticated;
grant execute on function public.get_record(text), public.get_records(text[]), public.acknowledge_grade(text) to anon, authenticated;
revoke execute on function public.is_super(), public.can_manage_section(text), public.can_manage_quiz(text), public.can_see_student(text), public.student_conflict(text, text) from public, anon, authenticated;
grant execute on function public.is_admin(), public.is_super(), public.can_manage_section(text), public.can_manage_quiz(text), public.can_see_student(text) to authenticated;
grant execute on function
  public.require_admin(), public.set_score(text, text, jsonb), public.save_sections(jsonb), public.upsert_students(jsonb),
  public.delete_students(jsonb), public.reset_pin(text, text, text, text), public.delete_section(text),
  public.set_student_emails(jsonb), public.mark_emailed(jsonb), public.taken_login_ids(jsonb)
  to authenticated;

-- BEGIN SHARED PIN (this part can be run on its own; it is safe to run again)
-- ---------------------------------------------------------------- one PIN per student, for all of their instructors
-- Each enrollment keeps its own row id and key, but a student uses the same PIN in every class, also with different instructors.
-- Every instructor of the student can see and replace it, once the student confirmed their class (enrollments.confirmed). The keys are made in the browser (src/lib/keys.js), so a change of PIN
-- has to bring the new key of every class.

-- p_nos: ["student number", ...]. For those who have a class: [{ "no", "pin", "mixed", "ids" }]. The PIN is the one of the class they were
-- added to first; mixed = their confirmed classes do not all have the same one; ids = the row ids of those. Except for "no", everything is
-- null when the student is not (or not yet) the caller's.
create or replace function public.student_pins(p_nos jsonb) returns jsonb
  language plpgsql stable security definer set search_path = public as $$
begin
  perform public.require_admin();
  return (select coalesce(jsonb_agg(case when x.mine then jsonb_build_object('no', x.student_no, 'pin', x.pin, 'mixed', x.mixed, 'ids', x.ids)
                                         else jsonb_build_object('no', x.student_no, 'pin', null, 'mixed', false, 'ids', null) end), '[]'::jsonb)
            from (select e.student_no, public.can_see_student(e.student_no) as mine,
                         (array_agg(e.pin order by (e.login_id = e.student_no) desc, e.login_id))[1] as pin,
                         count(distinct e.pin) > 1 as mixed, jsonb_agg(e.login_id order by e.login_id) as ids
                    from public.enrollments e
                   where e.confirmed and e.student_no in (select jsonb_array_elements_text(p_nos))
                   group by e.student_no) x);
end $$;

-- p_rows: [{ "no", "pin", "rows": [{ "id" (row id), "key" }] }], with every confirmed class of the student. All of them change, or none does.
create or replace function public.set_student_pins(p_rows jsonb) returns void
  language plpgsql security definer set search_path = public as $$
declare r jsonb; v_no text; v_pin text;
begin
  perform public.require_admin();
  for r in select x from jsonb_array_elements(p_rows) x order by x ->> 'no' loop
    v_no := r ->> 'no'; v_pin := r ->> 'pin';
    if not public.can_see_student(v_no) then raise exception 'not allowed' using errcode = '42501'; end if;
    if coalesce(v_pin, '') = '' or exists (select 1 from jsonb_array_elements(r -> 'rows') k where coalesce(k ->> 'key', '') = '') then
      raise exception 'PIN or key missing';
    end if;
    perform 1 from public.enrollments where student_no = v_no and confirmed order by login_id for update;
    if (select array_agg(e.login_id order by e.login_id) from public.enrollments e where e.student_no = v_no and e.confirmed)
       is distinct from (select array_agg(k ->> 'id' order by k ->> 'id') from jsonb_array_elements(r -> 'rows') k) then
      raise exception 'The classes of student % just changed. Please try again.', v_no;
    end if;
    update public.enrollments e
       set emailed = case when e.pin = v_pin then e.emailed end, pin = v_pin, key = k ->> 'key', updated = now()
      from jsonb_array_elements(r -> 'rows') k
     where e.login_id = k ->> 'id' and (e.pin, e.key) is distinct from (v_pin, k ->> 'key');
  end loop;
end $$;

-- Classes that wait for the student whose keys these are: [{ "id" (row id), "sec" }]. Only the key of a confirmed class counts, so an
-- instructor who added someone else's student cannot use the key of their own class to get further.
create or replace function public.new_classes(p_keys text[]) returns jsonb
  language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', e.login_id, 'sec', e.sec) order by e.sec), '[]'::jsonb)
    from public.enrollments e
   where not e.confirmed and e.student_no in (select k.student_no from public.enrollments k where k.key = any (p_keys[1:50]) and k.confirmed)
$$;

-- The student says that a waiting class is theirs: from now on it has the PIN they signed in with. p_key is the key that PIN gives for the
-- class (made in the browser). Scores and quiz attempts stay. False when the keys are not the student's or nothing waits.
create or replace function public.confirm_class(p_keys text[], p_id text, p_key text) returns boolean
  language plpgsql security definer set search_path = public as $$
declare v_no text; v_pin text;
begin
  select k.student_no, k.pin into v_no, v_pin from public.enrollments k
   where k.key = any (p_keys[1:50]) and k.confirmed and k.student_no = public.student_no_of(p_id) limit 1;
  if v_no is null or coalesce(p_key, '') !~ '^[0-9a-f]{32}$' then return false; end if;
  update public.enrollments set confirmed = true, pin = v_pin, key = p_key, emailed = null, updated = now()
   where login_id = p_id and student_no = v_no and not confirmed;
  return found;
end $$;

-- When a student's last confirmed class is deleted, the instructor who still has them becomes their instructor (the first one, if several).
create or replace function public.keep_one_confirmed() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.enrollments where student_no = old.student_no and confirmed) then
    update public.enrollments e set confirmed = true
      from public.sections s
     where e.student_no = old.student_no and s.id = e.sec and s.owner is not distinct from
           (select x.owner from public.enrollments n join public.sections x on x.id = n.sec where n.student_no = old.student_no order by n.login_id limit 1);
  end if;
  return null;
end $$;
drop trigger if exists enrollments_keep_confirmed on public.enrollments;
create trigger enrollments_keep_confirmed after delete on public.enrollments for each row execute function public.keep_one_confirmed();

revoke execute on function public.student_pins(jsonb), public.set_student_pins(jsonb), public.new_classes(text[]), public.confirm_class(text[], text, text), public.keep_one_confirmed() from public, anon, authenticated;
grant execute on function public.student_pins(jsonb), public.set_student_pins(jsonb) to authenticated;
grant execute on function public.new_classes(text[]), public.confirm_class(text[], text, text) to anon, authenticated;
-- END SHARED PIN

-- ---------------------------------------------------------------- automatic deletion, one year after the semester
-- BEGIN RETENTION (this part can be run on its own; it is safe to run again)
-- Every night the database deletes each section whose semester ended more than a year ago, with its enrollments (PINs, scores), quizzes,
-- answers and, when they are in no other section, its students (name, number, email, picture). THIS CANNOT BE UNDONE.
-- Safeguards: a section whose semester name is not understood is never deleted; one that was changed in the last 30 days waits until it has
-- been left alone for 30 days (so an import filed under a wrong, old semester is not deleted that night); an instructor can keep a section longer.
alter table public.sections add column if not exists keep_until date;

-- What was deleted and when. No student data. "owner" is only used to show an instructor their own lines.
create table if not exists public.retention_log (
  id       bigint generated always as identity primary key,
  section  text not null,
  term     text not null,
  students int not null,
  owner    uuid,
  deleted  timestamptz not null default now()
);
alter table public.retention_log enable row level security;
revoke all on public.retention_log from anon, authenticated;

-- The last day of a semester, from its name: "2026-2027 1st Semester" ends January 31, 2027, the 2nd July 31 and Summer August 31.
-- An empty name counts as the first semester the portal was used (LEGACY_TERM in src/lib/terms.js). Null when the name is something else.
create or replace function public.semester_end(p_term text) returns date
  language plpgsql immutable as $$
declare m text[]; y int;
begin
  m := regexp_match(coalesce(nullif(btrim(p_term), ''), '2026-2027 1st Semester'), '^(20[0-9]{2})-(20[0-9]{2}) +(1st|2nd|Summer)( +Semester)?$', 'i');
  if m is null or m[2]::int <> m[1]::int + 1 then return null; end if;
  y := m[2]::int;
  return case lower(m[3]) when '1st' then make_date(y, 1, 31) when '2nd' then make_date(y, 7, 31) else make_date(y, 8, 31) end;
end $$;

-- The day a section is deleted, or null for never.
create or replace function public.section_delete_on(p_id text) returns date
  language sql stable security definer set search_path = public as $$
  select case when public.semester_end(s.term) is not null then greatest(
      (public.semester_end(s.term) + interval '1 year')::date,
      s.keep_until,
      (greatest(s.updated, (select max(e.updated) from public.enrollments e where e.sec = s.id)) + interval '30 days')::date) end
    from public.sections s where s.id = p_id
$$;

-- Run by the nightly job only; nobody can call it from the app. Returns how many sections were deleted.
create or replace function public.delete_expired_sections() returns int
  language plpgsql security definer set search_path = public as $$
declare r record; v_nos text[]; n int := 0;
begin
  for r in select id, name, term, owner from public.sections where public.section_delete_on(id) <= current_date order by id for update loop
    select coalesce(array_agg(student_no), '{}') into v_nos from public.enrollments where sec = r.id;
    if to_regclass('public.roster_old') is not null then   -- the copies kept by the one-time migration hold PINs and scores too
      if to_regclass('public.records_old') is not null then
        execute 'delete from public.records_old where key in (select key from public.roster_old where sec = $1)' using r.id;
      end if;
      execute 'delete from public.roster_old where sec = $1' using r.id;
    end if;
    delete from public.sections where id = r.id;
    delete from public.students st where st.student_no = any (v_nos)
      and not exists (select 1 from public.enrollments e where e.student_no = st.student_no);
    insert into public.retention_log (section, term, students, owner) values (r.name, r.term, cardinality(v_nos), r.owner);
    n := n + 1;
  end loop;
  if n > 0 then
    delete from public.subjects s where not exists (select 1 from public.sections x where x.subject_code = s.code);
  end if;
  return n;
end $$;

-- For Settings: is the nightly job on, when is each of the caller's sections deleted, and what was deleted before.
create or replace function public.retention_status() returns jsonb
  language plpgsql stable security definer set search_path = public as $$
declare v_on boolean := false;
begin
  perform public.require_admin();
  if to_regclass('cron.job') is not null then
    execute 'select exists (select 1 from cron.job where jobname = ''delete-expired-sections'' and active)' into v_on;
  end if;
  return jsonb_build_object('on', v_on,
    'sections', (select coalesce(jsonb_object_agg(s.id, public.section_delete_on(s.id)), '{}'::jsonb) from public.sections s where public.can_manage_section(s.id)),
    'log', (select coalesce(jsonb_agg(jsonb_build_object('section', l.section, 'term', l.term, 'students', l.students, 'deleted', (extract(epoch from l.deleted) * 1000)::bigint) order by l.id desc), '[]'::jsonb)
              from (select * from public.retention_log where owner = auth.uid() or public.is_super() order by id desc limit 20) l));
end $$;

-- Keeps a section 90 days longer, for example while a grade question or an INC is still open. Returns the new date.
create or replace function public.keep_section_longer(p_id text) returns date
  language plpgsql security definer set search_path = public as $$
begin
  perform public.require_admin();
  if not public.can_manage_section(p_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.sections set keep_until = greatest(public.section_delete_on(p_id), current_date) + 90 where id = p_id;
  return public.section_delete_on(p_id);
end $$;

revoke execute on function public.semester_end(text), public.section_delete_on(text), public.delete_expired_sections(), public.retention_status(), public.keep_section_longer(text) from public, anon, authenticated;
grant execute on function public.retention_status(), public.keep_section_longer(text) to authenticated;

-- The nightly job, at 18:17 UTC (2:17 in the morning in the Philippines). Settings says so when it could not be turned on.
-- To turn automatic deletion off:  select cron.unschedule('delete-expired-sections');
do $cron$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('delete-expired-sections', '17 18 * * *', 'select public.delete_expired_sections()');
exception when others then
  raise notice 'automatic deletion is NOT on: % (turn on pg_cron under Database > Extensions, then run this part again)', sqlerrm;
end
$cron$;
-- END RETENTION

-- ---------------------------------------------------------------- live updates for the instructor screens
-- BEGIN LIVE UPDATES
-- Tables about students must stay OUT: a live "deleted" message goes to every listener, whatever the access rules say, and it carries the
-- primary key: the student number, and in quiz_attempts and quiz_presence even the student's secret key. The app reads them again every few seconds instead.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.meta;          exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.subjects;      exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.sections;      exception when duplicate_object then null; end;
    -- These sources are read through RLS instead. Postgres Changes DELETE payloads bypass RLS.
    begin alter publication supabase_realtime drop table public.students; exception when undefined_object or undefined_table then null; end;
    begin alter publication supabase_realtime drop table public.enrollments; exception when undefined_object or undefined_table then null; end;
    begin alter publication supabase_realtime drop table public.quizzes; exception when undefined_object or undefined_table then null; end;
    begin alter publication supabase_realtime drop table public.quiz_attempts; exception when undefined_object or undefined_table then null; end;
    begin alter publication supabase_realtime drop table public.quiz_presence; exception when undefined_object or undefined_table then null; end;
  end if;
end $$;
-- END LIVE UPDATES

-- BEGIN INSTRUCTOR ONBOARDING
begin;

create schema if not exists onboarding;
revoke all on schema onboarding from public, anon, authenticated;

create table if not exists onboarding.admin_identity (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table onboarding.admin_identity
  add column if not exists granted_at timestamptz not null default '-infinity',
  add column if not exists revoked_at timestamptz,
  add column if not exists revision integer not null default 1 check (revision > 0);
do $$
begin
  if exists (select 1 from pg_attribute where attrelid = 'onboarding.admin_identity'::regclass
    and attname = 'singleton' and not attisdropped) then
    -- The preexisting admin retains eligibility for sessions created before this migration.
    alter table onboarding.admin_identity drop column singleton;
    alter table onboarding.admin_identity add primary key (user_id),
      drop constraint admin_identity_user_id_fkey,
      add foreign key (user_id) references auth.users(id) on delete cascade;
  end if;
end $$;
alter table onboarding.admin_identity alter column granted_at set default clock_timestamp();
create table if not exists onboarding.activity (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default clock_timestamp(),
  actor_id uuid,
  target_id uuid not null,
  action text not null,
  reason text check (char_length(reason) between 1 and 500),
  previous_admin_id uuid
);
create index if not exists onboarding_activity_target_idx on onboarding.activity (target_id, id desc);
alter table onboarding.admin_identity enable row level security;
alter table onboarding.activity enable row level security;

create or replace function public.onboarding_admin_gate() returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  claims jsonb := auth.jwt();
  live_aal text;
  session_started timestamptz;
  membership_granted timestamptz;
begin
  select s.aal::text, s.created_at, a.granted_at into live_aal, session_started, membership_granted
    from onboarding.admin_identity a
    join auth.users u on u.id = a.user_id
    join auth.sessions s on s.user_id = a.user_id
    where a.user_id = auth.uid() and a.revoked_at is null and u.email_confirmed_at is not null
      and s.id::text = claims->>'session_id'
      and (s.not_after is null or s.not_after > now());
  if not found then return 'denied'; end if;
  if not coalesce((claims->'amr') @> '[{"method":"password"}]'::jsonb, false) then
    return 'password';
  end if;
  if session_started is null or session_started <= membership_granted then return 'reauthenticate'; end if;
  if claims->>'aal' is distinct from 'aal2' or live_aal is distinct from 'aal2' then return 'mfa'; end if;
  return 'ready';
end $$;

create or replace function onboarding.require_admin() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.onboarding_admin_gate() is distinct from 'ready' then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
end $$;

create or replace function public.onboarding_seed_status(p_email text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare candidate uuid; membership onboarding.admin_identity%rowtype;
begin
  select id into candidate from auth.users where lower(email) = lower(btrim(p_email));
  select * into membership from onboarding.admin_identity where user_id = candidate;
  return jsonb_build_object('candidate', candidate,
    'linked', case when membership.revoked_at is null then membership.user_id end,
    'revoked', membership.revoked_at is not null, 'revision', coalesce(membership.revision, 0));
end $$;

create or replace function public.onboarding_seed_link(p_email text, p_user uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from auth.users where id = p_user and lower(email) = lower(btrim(p_email)) for update;
  if not found then raise exception 'Auth account does not match the configured email'; end if;
  if exists (select 1 from onboarding.admin_identity where user_id = p_user and revoked_at is not null) then
    raise exception 'Admin access was revoked. Use an explicit regrant.';
  end if;
  insert into onboarding.admin_identity (user_id, granted_at) values (p_user, clock_timestamp())
    on conflict (user_id) do nothing;
  if found then
    insert into onboarding.activity (actor_id, target_id, action) values (auth.uid(), p_user, 'admin_granted');
  end if;
  return p_user;
end $$;

create or replace function public.onboarding_admin_membership_status(p_user uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((select jsonb_build_object('revision', revision,
    'status', case when revoked_at is null then 'active' else 'revoked' end)
    from onboarding.admin_identity where user_id = p_user), jsonb_build_object('revision', 0, 'status', 'missing'))
$$;

create or replace function public.onboarding_update_admin_membership(
  p_user uuid, p_action text, p_revision integer, p_reason text, p_email text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare target auth.users%rowtype; membership onboarding.admin_identity%rowtype; activity_action text;
begin
  if p_action is null or p_action not in ('revoke', 'regrant') or p_revision is null or p_revision < 1
    or coalesce(char_length(btrim(p_reason)), 0) not between 1 and 500 then
    raise exception 'Invalid admin membership action' using errcode = '22023';
  end if;
  select * into target from auth.users where id = p_user for update;
  select * into membership from onboarding.admin_identity where user_id = p_user;
  if membership.revision is distinct from p_revision
    or (p_action = 'revoke' and membership.revoked_at is not null)
    or (p_action = 'regrant' and membership.revoked_at is null) then
    return public.onboarding_admin_membership_status(p_user) || jsonb_build_object('changed', false);
  end if;
  if p_action = 'regrant' and (target.email_confirmed_at is null or p_email is null
    or lower(target.email) is distinct from lower(btrim(p_email))) then
    raise exception 'Verified Auth account does not match the configured email' using errcode = '22023';
  end if;
  update onboarding.admin_identity
    set revoked_at = case when p_action = 'revoke' then clock_timestamp() end,
      granted_at = case when p_action = 'regrant' then clock_timestamp() else granted_at end,
      revision = revision + 1
    where user_id = p_user;
  activity_action := case when p_action = 'revoke' then 'admin_revoked' else 'admin_regranted' end;
  insert into onboarding.activity (actor_id, target_id, action, reason)
    values (auth.uid(), p_user, activity_action, btrim(p_reason));
  return public.onboarding_admin_membership_status(p_user) || jsonb_build_object('changed', true);
end $$;

drop function if exists public.onboarding_replace_admin(uuid, uuid, text);
create or replace function public.onboarding_replace_admin(
  p_previous uuid, p_next uuid, p_previous_revision integer, p_next_revision integer, p_reason text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare previous_membership onboarding.admin_identity%rowtype; next_membership onboarding.admin_identity%rowtype;
begin
  if p_previous is null or p_next is null or p_previous = p_next
    or coalesce(char_length(btrim(p_reason)), 0) not between 1 and 500 then
    raise exception 'Invalid admin replacement' using errcode = '22023';
  end if;
  -- Match the per-account lock used by seed and revocation. Lock pairs in UUID order.
  perform 1 from auth.users where id in (p_previous, p_next) order by id for update;
  if not exists (select 1 from auth.users where id = p_next and email_confirmed_at is not null) then
    raise exception 'Replacement account must be verified' using errcode = '22023';
  end if;
  select * into previous_membership from onboarding.admin_identity where user_id = p_previous;
  select * into next_membership from onboarding.admin_identity where user_id = p_next;
  if previous_membership.user_id is null or previous_membership.revoked_at is not null
    or previous_membership.revision is distinct from p_previous_revision
    or coalesce(next_membership.revision, 0) is distinct from p_next_revision then
    raise exception 'Admin membership has changed';
  end if;
  update onboarding.admin_identity set revoked_at = clock_timestamp(), revision = revision + 1
    where user_id = p_previous;
  insert into onboarding.admin_identity as membership (user_id, granted_at) values (p_next, clock_timestamp())
    on conflict (user_id) do update set revoked_at = null, granted_at = excluded.granted_at,
      revision = membership.revision + 1 where membership.revoked_at is not null;
  insert into onboarding.activity (actor_id, target_id, action, reason, previous_admin_id)
    values (auth.uid(), p_next, 'admin_replaced', btrim(p_reason), p_previous);
  delete from auth.sessions where user_id = p_previous;
  return p_next;
end $$;

revoke all on all tables in schema onboarding from public, anon, authenticated;
revoke execute on all functions in schema onboarding from public, anon, authenticated;
revoke execute on function public.onboarding_admin_gate(), public.onboarding_seed_status(text),
  public.onboarding_seed_link(text, uuid), public.onboarding_admin_membership_status(uuid),
  public.onboarding_update_admin_membership(uuid, text, integer, text, text),
  public.onboarding_replace_admin(uuid, uuid, integer, integer, text)
  from public, anon, authenticated;
grant execute on function public.onboarding_admin_gate() to authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.onboarding_seed_status(text), public.onboarding_seed_link(text, uuid),
      public.onboarding_admin_membership_status(uuid), public.onboarding_update_admin_membership(uuid, text, integer, text, text),
      public.onboarding_replace_admin(uuid, uuid, integer, integer, text) to service_role;
  end if;
end $$;

create table if not exists onboarding.instructor_access (
  user_id uuid primary key references auth.users(id) on delete cascade,
  suspended boolean not null,
  revision integer not null check (revision > 0)
);
alter table onboarding.instructor_access enable row level security;
create index if not exists sections_owner_idx on public.sections (owner);

create or replace function public.onboarding_instructor_access(
  p_user uuid, p_action text, p_revision integer, p_reason text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  access_row onboarding.instructor_access%rowtype;
  membership public.admins%rowtype;
begin
  perform onboarding.require_admin();
  if p_action is null or p_action not in ('suspend', 'restore') or p_revision is null or p_revision < 0
    or coalesce(char_length(btrim(p_reason)), 0) not between 1 and 500 then
    raise exception 'Invalid access request' using errcode = '22023';
  end if;
  perform 1 from auth.users where id = p_user for update;
  if not found then raise exception 'Instructor not found' using errcode = 'P0002'; end if;
  select * into membership from public.admins where user_id = p_user for update;
  select * into access_row from onboarding.instructor_access where user_id = p_user;
  if coalesce(access_row.revision, 0) <> p_revision then
    return jsonb_build_object('changed', false);
  end if;
  if coalesce(membership.manager or membership.is_super, false) then
    raise exception 'Privileged instructor access is managed by the operator' using errcode = '42501';
  end if;
  if p_action = 'suspend' and membership.user_id is not null and not coalesce(access_row.suspended, false) then
    delete from public.admins where user_id = p_user;
  elsif p_action = 'restore' and access_row.suspended and membership.user_id is null then
    insert into public.admins (user_id, manager, is_super) values (p_user, false, false);
  else
    return jsonb_build_object('changed', false);
  end if;
  insert into onboarding.instructor_access (user_id, suspended, revision)
    values (p_user, p_action = 'suspend', p_revision + 1)
    on conflict (user_id) do update set suspended = excluded.suspended, revision = excluded.revision;
  insert into onboarding.activity (actor_id, target_id, action, reason)
    values (auth.uid(), p_user, case p_action when 'suspend' then 'suspended' else 'restored' end, btrim(p_reason));
  return jsonb_build_object('changed', true);
end $$;

revoke all on onboarding.instructor_access from public, anon, authenticated;
revoke execute on function public.onboarding_instructor_access(uuid, text, integer, text) from public, anon, authenticated;
grant execute on function public.onboarding_instructor_access(uuid, text, integer, text) to authenticated;

create table if not exists onboarding.applications (
  user_id uuid primary key references auth.users(id) on delete cascade,
  full_name text check (char_length(full_name) between 1 and 120),
  unit text check (char_length(unit) between 1 and 120),
  email text,
  status text not null check (status in ('pending', 'approved', 'declined', 'returned')),
  applicant_reason text check (char_length(applicant_reason) between 1 and 500),
  submitted_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  revision integer not null default 1 check (revision > 0),
  expired_at timestamptz
);
create index if not exists onboarding_applications_queue_idx on onboarding.applications (status, submitted_at, user_id);
alter table onboarding.applications enable row level security;
revoke all on onboarding.applications from public, anon, authenticated;

create or replace function public.onboarding_application_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  verified_email text;
  app onboarding.applications%rowtype;
  access_state text := 'applicant';
begin
  select email into verified_email from auth.users where id = auth.uid() and email_confirmed_at is not null;
  select * into app from onboarding.applications where user_id = auth.uid();
  if exists (select 1 from onboarding.instructor_access where user_id = auth.uid() and suspended) then
    access_state := 'suspended';
  elsif public.is_admin() then
    access_state := 'active';
  elsif verified_email is null then
    access_state := 'unverified';
  end if;
  return jsonb_build_object('access', access_state, 'email', verified_email, 'status', app.status,
    'full_name', app.full_name, 'unit', app.unit, 'revision', app.revision, 'reason', app.applicant_reason);
end $$;

create or replace function public.onboarding_submit_application(p_name text, p_unit text, p_revision integer default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  applicant uuid := auth.uid();
  verified_email text;
  app onboarding.applications%rowtype;
  activity_action text;
begin
  select email into verified_email from auth.users
    where id = applicant and email_confirmed_at is not null for update;
  if verified_email is null or public.is_admin()
    or exists (select 1 from onboarding.instructor_access where user_id = applicant and suspended) then
    raise exception 'Application unavailable for this account' using errcode = '42501';
  end if;
  select * into app from onboarding.applications where user_id = applicant for update;
  if (app.user_id is not null and (app.status <> 'returned' or app.revision is distinct from p_revision))
    or (app.user_id is null and p_revision is not null) then
    return public.onboarding_application_status();
  end if;
  if coalesce(char_length(btrim(p_name)), 0) not between 1 and 120
    or coalesce(char_length(btrim(p_unit)), 0) not between 1 and 120 then
    raise exception 'Enter a full name and a department or unit' using errcode = '22023';
  end if;
  if app.user_id is null then
    insert into onboarding.applications (user_id, full_name, unit, email, status)
      values (applicant, btrim(p_name), btrim(p_unit), verified_email, 'pending');
    activity_action := 'submitted';
  else
    update onboarding.applications set full_name = btrim(p_name), unit = btrim(p_unit), email = verified_email,
      status = 'pending', applicant_reason = null, submitted_at = clock_timestamp(), updated_at = clock_timestamp(),
      revision = revision + 1, expired_at = null where user_id = applicant;
    activity_action := 'resubmitted';
  end if;
  insert into onboarding.activity (actor_id, target_id, action) values (applicant, applicant, activity_action);
  return public.onboarding_application_status();
end $$;

revoke execute on function public.onboarding_application_status(), public.onboarding_submit_application(text, text, integer)
  from public, anon, authenticated;
grant execute on function public.onboarding_application_status(), public.onboarding_submit_application(text, text, integer)
  to authenticated;

create or replace function public.onboarding_list_applications(p_status text, p_search text, p_page integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare items jsonb; pending integer;
begin
  perform onboarding.require_admin();
  if p_status is null or p_status not in ('all', 'pending', 'approved', 'declined', 'returned')
    or p_page is null or p_page not between 0 and 3999 or coalesce(char_length(p_search), 0) > 120 then
    raise exception 'Invalid application filters' using errcode = '22023';
  end if;
  p_search := lower(btrim(coalesce(p_search, '')));
  select count(*)::integer into pending from onboarding.applications where status = 'pending';
  select coalesce(jsonb_agg(to_jsonb(q) order by q.submitted_at, q.user_id), '[]'::jsonb) into items
    from (
      select user_id, full_name, unit, email, status, submitted_at
      from onboarding.applications
      where (p_status = 'all' or status = p_status)
        and (p_search = '' or strpos(lower(full_name), p_search) > 0 or strpos(lower(email), p_search) > 0)
      order by submitted_at, user_id limit 26 offset p_page * 25
    ) q;
  return jsonb_build_object('items', items, 'pending', pending);
end $$;

create or replace function onboarding.activity_page(p_target uuid, p_application_only boolean, p_page integer)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(q) order by q.id desc), '[]'::jsonb)
  from (
    select a.id, a.occurred_at, a.action, a.reason,
      coalesce(actor.email, a.actor_id::text, 'Deployment operator') as actor,
      coalesce(target.email, a.target_id::text) as target
    from onboarding.activity a
    left join auth.users actor on actor.id = a.actor_id
    left join auth.users target on target.id = a.target_id
    where (p_target is null or a.target_id = p_target)
      and (not p_application_only or a.action in ('submitted', 'resubmitted', 'approved', 'declined', 'returned', 'reopened'))
    order by a.id desc limit 26 offset p_page * 25
  ) q
$$;

create or replace function public.onboarding_application_detail(p_user uuid, p_history_page integer default 0)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare detail jsonb;
begin
  perform onboarding.require_admin();
  if p_user is null or p_history_page is null or p_history_page not between 0 and 3999 then
    raise exception 'Invalid application request' using errcode = '22023';
  end if;
  select jsonb_build_object('user_id', a.user_id, 'full_name', a.full_name, 'unit', a.unit,
    'email', a.email, 'status', a.status, 'submitted_at', a.submitted_at, 'revision', a.revision,
    'reason', a.applicant_reason,
    'email_changed', u.email_confirmed_at is null or lower(u.email) is distinct from lower(a.email),
    'history', onboarding.activity_page(a.user_id, true, p_history_page))
    into detail from onboarding.applications a join auth.users u on u.id = a.user_id
    where a.user_id = p_user;
  return detail;
end $$;

create or replace function public.onboarding_decide_application(p_user uuid, p_action text, p_revision integer, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  app onboarding.applications%rowtype;
  target auth.users%rowtype;
  next_status text;
  reason text := nullif(btrim(p_reason), '');
  activity_action text;
  email_changed boolean;
begin
  perform onboarding.require_admin();
  if p_action is null or p_action not in ('approve', 'decline', 'return', 'reopen')
    or p_revision is null or p_revision < 1 or coalesce(char_length(reason), 0) > 500
    or (p_action = 'decline' and reason is null) then
    raise exception 'Invalid decision' using errcode = '22023';
  end if;
  select * into target from auth.users where id = p_user for update;
  if not found then raise exception 'Applicant not found' using errcode = 'P0002'; end if;
  select * into app from onboarding.applications where user_id = p_user for update;
  if not found then raise exception 'Application not found' using errcode = 'P0002'; end if;
  if app.revision <> p_revision
    or app.status <> (case p_action when 'reopen' then 'declined' else 'pending' end) then
    return jsonb_build_object('changed', false, 'status', app.status);
  end if;
  email_changed := target.email_confirmed_at is null or lower(target.email) is distinct from lower(app.email);
  if (p_action = 'approve' and email_changed) or (p_action = 'return' and not email_changed) then
    return jsonb_build_object('changed', false, 'email_changed', email_changed, 'status', app.status);
  end if;
  case p_action
    when 'approve' then
      if exists (select 1 from onboarding.instructor_access where user_id = p_user and suspended)
        or exists (select 1 from public.admins where user_id = p_user) then
        return jsonb_build_object('changed', false, 'status', app.status);
      end if;
      insert into public.admins (user_id, manager, is_super) values (p_user, false, false);
      next_status := 'approved'; activity_action := 'approved'; reason := null;
    when 'decline' then
      next_status := 'declined'; activity_action := 'declined';
    when 'return' then
      next_status := 'returned'; activity_action := 'returned';
      reason := coalesce(reason, 'Verify your current email address and resubmit your application.');
    when 'reopen' then
      next_status := 'returned'; activity_action := 'reopened';
      reason := coalesce(reason, 'Review and resubmit your application.');
  end case;
  update onboarding.applications set status = next_status, applicant_reason = reason,
    updated_at = clock_timestamp(), revision = revision + 1 where user_id = p_user;
  insert into onboarding.activity (actor_id, target_id, action, reason)
    values (auth.uid(), p_user, activity_action, reason);
  return jsonb_build_object('changed', true, 'status', next_status);
end $$;

create or replace function public.onboarding_list_instructors(p_page integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare items jsonb;
begin
  perform onboarding.require_admin();
  if p_page is null or p_page not between 0 and 3999 then
    raise exception 'Invalid page' using errcode = '22023';
  end if;
  with members as (
    select user_id from public.admins
    union
    select user_id from onboarding.instructor_access where suspended
  ), page as (
    select u.id as user_id, u.email, a.full_name, coalesce(s.suspended, false) as suspended,
      coalesce(s.revision, 0) as revision, coalesce(m.manager or m.is_super, false) as privileged
    from members x
    join auth.users u on u.id = x.user_id
    left join public.admins m on m.user_id = u.id
    left join onboarding.instructor_access s on s.user_id = u.id
    left join onboarding.applications a on a.user_id = u.id
    order by lower(u.email), u.id limit 26 offset p_page * 25
  )
  select coalesce(jsonb_agg(to_jsonb(q) order by lower(q.email), q.user_id), '[]'::jsonb) into items
    from (select page.*, (select count(*) from public.sections where owner = page.user_id) as sections from page) q;
  return jsonb_build_object('items', items);
end $$;

create or replace function public.onboarding_list_activity(p_page integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform onboarding.require_admin();
  if p_page is null or p_page not between 0 and 3999 then
    raise exception 'Invalid page' using errcode = '22023';
  end if;
  return jsonb_build_object('items', onboarding.activity_page(null, false, p_page));
end $$;

revoke execute on function onboarding.activity_page(uuid, boolean, integer) from public, anon, authenticated;
revoke execute on function public.onboarding_list_applications(text, text, integer),
  public.onboarding_application_detail(uuid, integer), public.onboarding_decide_application(uuid, text, integer, text),
  public.onboarding_list_instructors(integer), public.onboarding_list_activity(integer)
  from public, anon, authenticated;
grant execute on function public.onboarding_list_applications(text, text, integer),
  public.onboarding_application_detail(uuid, integer), public.onboarding_decide_application(uuid, text, integer, text),
  public.onboarding_list_instructors(integer), public.onboarding_list_activity(integer) to authenticated;

-- Each admin has one pending grant. Keep the lookup limit independent of the tab and request.
create table if not exists onboarding.admin_grant_limits (
  actor_id uuid primary key references auth.users(id) on delete cascade,
  window_started_at timestamptz not null,
  attempts integer not null check (attempts between 1 and 10)
);
create table if not exists onboarding.admin_grant_requests (
  actor_id uuid primary key references auth.users(id) on delete cascade,
  request_id uuid not null unique,
  session_id uuid not null,
  target_id uuid not null,
  email_digest bytea,
  requested_at timestamptz not null,
  challenge_id uuid unique,
  bound_at timestamptz,
  preceding_totp numeric,
  reason_digest bytea,
  completed_at timestamptz,
  check (actor_id <> target_id)
);
alter table onboarding.admin_grant_limits enable row level security;
alter table onboarding.admin_grant_requests enable row level security;
revoke all on onboarding.admin_grant_limits, onboarding.admin_grant_requests from public, anon, authenticated;

create or replace function onboarding.totp_timestamp() returns numeric
language plpgsql stable set search_path = '' as $$
begin
  return (select max(case when method->>'method' = 'totp' and jsonb_typeof(method->'timestamp') = 'number'
      then (method->>'timestamp')::numeric end)
    from jsonb_array_elements(
      case when jsonb_typeof(auth.jwt()->'amr') = 'array' then auth.jwt()->'amr' else '[]'::jsonb end
    ) as method);
end $$;
revoke execute on function onboarding.totp_timestamp() from public, anon, authenticated;

create or replace function public.onboarding_prepare_admin_grant(p_email text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  lookup_time timestamptz;
  email_input text := lower(btrim(p_email));
  matches uuid[];
  target uuid;
  request uuid := gen_random_uuid();
begin
  perform onboarding.require_admin();
  perform 1 from auth.users where id = actor for update;
  perform onboarding.require_admin();
  lookup_time := clock_timestamp();

  insert into onboarding.admin_grant_limits as limits (actor_id, window_started_at, attempts)
    values (actor, lookup_time, 1)
    on conflict (actor_id) do update set
      window_started_at = case when limits.window_started_at <= lookup_time - interval '5 minutes'
        then lookup_time else limits.window_started_at end,
      attempts = case when limits.window_started_at <= lookup_time - interval '5 minutes'
        then 1 else limits.attempts + 1 end
    where limits.window_started_at <= lookup_time - interval '5 minutes' or limits.attempts < 10;
  if not found then return jsonb_build_object('status', 'rate_limited'); end if;

  delete from onboarding.admin_grant_requests where actor_id = actor;
  if email_input is null or char_length(email_input) > 254
    or email_input !~ '^[^[:space:]@,;<>]+@[^[:space:]@,;<>]+\.[^[:space:]@,;<>]+$' then
    return jsonb_build_object('status', 'ineligible');
  end if;
  select array(select u.id from auth.users u where lower(u.email) = email_input limit 2) into matches;
  if cardinality(matches) = 0 then return jsonb_build_object('status', 'not_found'); end if;
  if cardinality(matches) <> 1 then return jsonb_build_object('status', 'ineligible'); end if;
  target := matches[1];
  if target = actor or exists (select 1 from onboarding.admin_identity where user_id = target and revoked_at is not null) then
    return jsonb_build_object('status', 'ineligible');
  end if;
  if not exists (select 1 from auth.users where id = target and email_confirmed_at is not null) then
    return jsonb_build_object('status', 'email_unverified');
  end if;
  if exists (select 1 from onboarding.admin_identity where user_id = target) then
    return jsonb_build_object('status', 'already_admin');
  end if;

  insert into onboarding.admin_grant_requests (actor_id, request_id, session_id, target_id, email_digest, requested_at)
    values (actor, request, (auth.jwt()->>'session_id')::uuid, target, sha256(convert_to(email_input, 'UTF8')), lookup_time);
  return jsonb_build_object('status', 'ready', 'email', email_input, 'request_id', request);
end $$;

create or replace function public.onboarding_bind_admin_grant(p_request uuid, p_challenge uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  grant_request onboarding.admin_grant_requests%rowtype;
  reason_input text := btrim(p_reason);
  reason_hash bytea;
  bind_time timestamptz;
begin
  perform onboarding.require_admin();
  if coalesce(char_length(reason_input), 0) not between 1 and 500 then
    raise exception 'Enter a reason for granting admin access' using errcode = '22023';
  end if;
  reason_hash := sha256(convert_to(reason_input, 'UTF8'));
  perform 1 from auth.users where id = actor for update;
  perform onboarding.require_admin();
  select * into grant_request from onboarding.admin_grant_requests
    where actor_id = actor and request_id = p_request and session_id::text = auth.jwt()->>'session_id' for update;
  bind_time := clock_timestamp();
  if not found or grant_request.completed_at is not null or grant_request.requested_at <= bind_time - interval '5 minutes' then
    return jsonb_build_object('status', 'request_expired');
  end if;

  if not exists (
    select 1 from auth.mfa_challenges c join auth.mfa_factors f on f.id = c.factor_id
    where c.id = p_challenge and f.user_id = actor and f.factor_type = 'totp' and f.status = 'verified'
      and c.created_at >= grant_request.requested_at and c.created_at <= bind_time and c.verified_at is null
  ) then return jsonb_build_object('status', 'challenge_invalid'); end if;
  if grant_request.challenge_id is not null then
    return jsonb_build_object('status', case when grant_request.challenge_id = p_challenge
      and grant_request.reason_digest = reason_hash then 'bound' else 'challenge_invalid' end);
  end if;
  update onboarding.admin_grant_requests set
    challenge_id = p_challenge, bound_at = bind_time,
    preceding_totp = onboarding.totp_timestamp(), reason_digest = reason_hash
    where actor_id = actor;
  return jsonb_build_object('status', 'bound');
end $$;

create or replace function public.onboarding_complete_admin_grant(p_request uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  target uuid;
  grant_request onboarding.admin_grant_requests%rowtype;
  reason_input text := btrim(p_reason);
  decision_time timestamptz;
  totp_time numeric;
  grant_status text;
begin
  perform onboarding.require_admin();
  if coalesce(char_length(reason_input), 0) not between 1 and 500 then
    raise exception 'Enter a reason for granting admin access' using errcode = '22023';
  end if;
  select target_id into target from onboarding.admin_grant_requests
    where actor_id = actor and request_id = p_request and session_id::text = auth.jwt()->>'session_id';
  if not found then return jsonb_build_object('status', 'request_expired'); end if;

  -- Match the Auth row locks used by operator grants and revocations.
  perform 1 from auth.users where id in (actor, target) order by id for update;
  perform onboarding.require_admin();
  select * into grant_request from onboarding.admin_grant_requests
    where actor_id = actor and request_id = p_request and session_id::text = auth.jwt()->>'session_id' for update;
  decision_time := clock_timestamp();
  if not found or grant_request.requested_at <= decision_time - interval '5 minutes' then
    return jsonb_build_object('status', 'request_expired');
  end if;
  if grant_request.completed_at is not null then
    return jsonb_build_object('status', case when exists (
      select 1 from onboarding.admin_identity where user_id = target and revoked_at is null
    ) then 'already_admin' else 'request_expired' end);
  end if;
  if grant_request.challenge_id is null then return jsonb_build_object('status', 'mfa_required'); end if;
  if grant_request.reason_digest is distinct from sha256(convert_to(reason_input, 'UTF8')) then
    return jsonb_build_object('status', 'request_expired');
  end if;

  -- Auth stores challenge verification with sub-second precision and signs AMR in whole seconds.
  -- Require a new AMR entry from this session that matches the bound challenge's verification.
  totp_time := onboarding.totp_timestamp();
  if totp_time is null or totp_time <= coalesce(grant_request.preceding_totp, -1) or not exists (
    select 1 from auth.mfa_challenges c
    join auth.mfa_factors f on f.id = c.factor_id
    join auth.sessions s on s.id = grant_request.session_id and s.user_id = actor and s.factor_id = f.id
    where c.id = grant_request.challenge_id and f.user_id = actor and f.factor_type = 'totp' and f.status = 'verified'
      and c.verified_at >= grant_request.bound_at and c.verified_at <= decision_time
      and totp_time between floor(extract(epoch from c.verified_at)) and ceil(extract(epoch from c.verified_at))
  ) then return jsonb_build_object('status', 'mfa_required'); end if;

  if not exists (select 1 from auth.users where id = target and email_confirmed_at is not null
      and sha256(convert_to(lower(email), 'UTF8')) = grant_request.email_digest)
    or exists (select 1 from onboarding.admin_identity where user_id = target and revoked_at is not null) then
    grant_status := 'ineligible';
  else
    insert into onboarding.admin_identity (user_id, granted_at) values (target, clock_timestamp())
      on conflict (user_id) do nothing;
    if found then
      insert into onboarding.activity (actor_id, target_id, action, reason)
        values (actor, target, 'admin_granted', reason_input);
      grant_status := 'granted';
    else
      grant_status := 'already_admin';
    end if;
  end if;
  update onboarding.admin_grant_requests set completed_at = clock_timestamp(), email_digest = null, reason_digest = null
    where actor_id = actor;
  return jsonb_build_object('status', grant_status);
end $$;

revoke execute on function public.onboarding_prepare_admin_grant(text), public.onboarding_bind_admin_grant(uuid, uuid, text),
  public.onboarding_complete_admin_grant(uuid, text) from public, anon, authenticated;
grant execute on function public.onboarding_prepare_admin_grant(text), public.onboarding_bind_admin_grant(uuid, uuid, text),
  public.onboarding_complete_admin_grant(uuid, text) to authenticated;

create table if not exists onboarding.retention_policy (
  singleton boolean primary key default true check (singleton),
  application_days integer not null check (application_days between 1 and 36500),
  activity_days integer not null check (activity_days between 1 and 36500)
);
alter table onboarding.retention_policy enable row level security;
revoke all on onboarding.retention_policy from public, anon, authenticated;

create or replace function public.onboarding_configure_retention(p_application_days integer, p_activity_days integer)
returns void language sql security definer set search_path = '' as $$
  insert into onboarding.retention_policy (application_days, activity_days)
    values (p_application_days, p_activity_days)
    on conflict (singleton) do update
    set application_days = excluded.application_days, activity_days = excluded.activity_days
$$;

create or replace function public.onboarding_expire() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare policy onboarding.retention_policy%rowtype; applications integer; history integer;
begin
  select * into policy from onboarding.retention_policy;
  if not found then raise exception 'Set the approved onboarding retention periods first'; end if;
  delete from onboarding.admin_grant_requests where requested_at <= clock_timestamp() - interval '5 minutes';
  delete from onboarding.admin_grant_limits where window_started_at <= clock_timestamp() - interval '5 minutes';
  -- Preserve only the state needed to enforce one application per Auth account.
  update onboarding.applications set full_name = null, unit = null, email = null, applicant_reason = null,
    status = case when status = 'pending' then 'returned' else status end,
    expired_at = now(), revision = revision + 1
    where expired_at is null and updated_at < now() - make_interval(days => policy.application_days);
  get diagnostics applications = row_count;
  delete from onboarding.activity where occurred_at < now() - make_interval(days => policy.activity_days);
  get diagnostics history = row_count;
  return jsonb_build_object('applications', applications, 'activity', history);
end $$;

revoke execute on function public.onboarding_configure_retention(integer, integer), public.onboarding_expire()
  from public, anon, authenticated;

commit;
-- END INSTRUCTOR ONBOARDING
