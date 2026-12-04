-- ============================================================================
-- Tinat Pro (ጥናት) — Complete Supabase Postgres Schema, Triggers, RLS & Storage
-- Paste directly into Supabase SQL Editor and run once.
-- Admin email configured: temexblack@gmail.com
-- ============================================================================

create extension if not exists "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. UTILITY FUNCTIONS
-- ----------------------------------------------------------------------------

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- 2. PROFILES & APP SETTINGS
-- ----------------------------------------------------------------------------

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  nickname text not null default 'Student',
  role text not null default 'student' check (role in ('student', 'admin')),
  tier text not null default 'free' check (tier in ('free', 'pro', 'vip')),
  tier_expires_at timestamptz,
  grade text check (grade in ('9', '10', '11', '12', 'exam_prep')),
  stream text check (stream in ('natural', 'social', 'general')),
  study_track text,
  selected_subjects text[] not null default '{}',
  language text not null default 'en' check (language in ('en', 'am')),
  daily_goal_minutes int not null default 60 check (daily_goal_minutes between 10 and 600),
  championship_opt_in boolean not null default false,
  points int not null default 0,
  deletion_requested_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Safe admin helper (SECURITY DEFINER avoids infinite RLS recursion on profiles)
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$;

-- Prevent students from escalating role, tier, or points via client updates
create or replace function public.guard_profile_privileged_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.role() <> 'service_role' and not public.is_admin() then
    new.role := old.role;
    new.tier := old.tier;
    new.tier_expires_at := old.tier_expires_at;
    new.points := old.points;
    new.email := old.email;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_guard_profile on public.profiles;
create trigger trg_guard_profile
  before update on public.profiles
  for each row execute function public.guard_profile_privileged_fields();

-- Auto-create profile on signup; assign admin strictly to temexblack@gmail.com
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  assigned_role text := 'student';
begin
  if lower(coalesce(new.email, '')) = 'temexblack@gmail.com' then
    assigned_role := 'admin';
  end if;

  insert into public.profiles (id, email, nickname, role)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(nullif(split_part(coalesce(new.email, ''), '@', 1), ''), 'Student'),
    assigned_role
  )
  on conflict (id) do update
    set email = excluded.email,
        role = case
          when lower(excluded.email) = 'temexblack@gmail.com' then 'admin'
          else public.profiles.role
        end;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Backfill profiles for any users that already signed up before this migration
insert into public.profiles (id, email, nickname, role)
select
  u.id,
  coalesce(u.email, ''),
  coalesce(nullif(split_part(coalesce(u.email, ''), '@', 1), ''), 'Student'),
  case when lower(coalesce(u.email, '')) = 'temexblack@gmail.com' then 'admin' else 'student' end
from auth.users u
on conflict (id) do update
  set role = case
    when lower(excluded.email) = 'temexblack@gmail.com' then 'admin'
    else public.profiles.role
  end;

-- Global application settings (single row 'global')
create table if not exists public.app_settings (
  id text primary key default 'global',
  daily_ai_budget int not null default 500,
  max_pdf_pages int not null default 30,
  plans jsonb not null default '[
    {"tier":"free","price":0,"period":"forever","ai":2,"live":1},
    {"tier":"pro","price":300,"period":"monthly","ai":20,"live":10},
    {"tier":"vip","price":800,"period":"monthly","ai":100,"live":50}
  ]'::jsonb,
  payment_instructions jsonb not null default '{
    "telebirr": {"label": "Telebirr", "account": "Configure in Admin Settings"},
    "cbe": {"label": "CBE", "account": "Configure in Admin Settings"}
  }'::jsonb,
  updated_at timestamptz not null default now()
);

insert into public.app_settings (id)
values ('global')
on conflict (id) do nothing;

-- ----------------------------------------------------------------------------
-- 3. CURRICULUM CONTENT & PRACTICE QUESTION BANK
-- ----------------------------------------------------------------------------

create table if not exists public.learning_content (
  id uuid primary key default gen_random_uuid(),
  subject text not null,
  grade text not null check (grade in ('9', '10', '11', '12', 'exam_prep')),
  topic text not null,
  kind text not null check (kind in ('material', 'video')),
  title text not null,
  body text not null default '',
  source text,
  storage_path text,
  video_url text,
  review_status text not null default 'draft' check (review_status in ('draft', 'reviewed', 'archived')),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists idx_learning_content_filter
  on public.learning_content (subject, grade, review_status, updated_at);

drop trigger if exists trg_learning_content_updated on public.learning_content;
create trigger trg_learning_content_updated
  before update on public.learning_content
  for each row execute function public.touch_updated_at();

create table if not exists public.practice_questions (
  id uuid primary key default gen_random_uuid(),
  subject text not null,
  grade text not null check (grade in ('9', '10', '11', '12', 'exam_prep')),
  topic text not null,
  question text not null,
  options jsonb not null,
  correct_index int not null check (correct_index >= 0),
  explanation text not null default '',
  is_exam_question boolean not null default false,
  review_status text not null default 'reviewed' check (review_status in ('draft', 'reviewed', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists idx_practice_questions_filter
  on public.practice_questions (subject, grade, review_status, updated_at);

drop trigger if exists trg_practice_questions_updated on public.practice_questions;
create trigger trg_practice_questions_updated
  before update on public.practice_questions
  for each row execute function public.touch_updated_at();

-- ----------------------------------------------------------------------------
-- 4. OFFLINE-FIRST STUDENT TABLES (UUID PK + updated_at + deleted_at tombstones)
-- ----------------------------------------------------------------------------

create table if not exists public.study_tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  subject text,
  scheduled_date date not null,
  duration_minutes int not null default 30 check (duration_minutes between 5 and 480),
  source text not null default 'manual' check (source in ('manual', 'ai_suggested', 'wrong_answer')),
  completed boolean not null default false,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists idx_study_tasks_user_sync
  on public.study_tasks (user_id, updated_at);

drop trigger if exists trg_study_tasks_updated on public.study_tasks;
create trigger trg_study_tasks_updated
  before update on public.study_tasks
  for each row execute function public.touch_updated_at();

create table if not exists public.study_notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  subject text,
  grade text,
  title text not null,
  content text not null default '',
  ai_job_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists idx_study_notes_user_sync
  on public.study_notes (user_id, updated_at);

drop trigger if exists trg_study_notes_updated on public.study_notes;
create trigger trg_study_notes_updated
  before update on public.study_notes
  for each row execute function public.touch_updated_at();

create table if not exists public.flashcards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  subject text,
  front text not null,
  back text not null,
  page_ref int,
  source_job_id uuid,
  due_at timestamptz not null default now(),
  interval_days int not null default 0,
  ease_factor numeric(4,2) not null default 2.50,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists idx_flashcards_user_sync
  on public.flashcards (user_id, updated_at);

drop trigger if exists trg_flashcards_updated on public.flashcards;
create trigger trg_flashcards_updated
  before update on public.flashcards
  for each row execute function public.touch_updated_at();

create table if not exists public.focus_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  mode text not null check (mode in ('focus', 'short_break', 'long_break')),
  planned_seconds int not null check (planned_seconds > 0),
  actual_seconds int not null default 0 check (actual_seconds >= 0),
  subject text,
  task_id uuid references public.study_tasks(id) on delete set null,
  ambient_sound text not null default 'off',
  started_at timestamptz not null,
  ended_at timestamptz,
  completed boolean not null default false,
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists idx_focus_sessions_user_sync
  on public.focus_sessions (user_id, updated_at);

drop trigger if exists trg_focus_sessions_updated on public.focus_sessions;
create trigger trg_focus_sessions_updated
  before update on public.focus_sessions
  for each row execute function public.touch_updated_at();

create table if not exists public.practice_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  question_id uuid references public.practice_questions(id) on delete set null,
  subject text not null,
  topic text not null,
  selected_index int not null,
  is_correct boolean not null,
  exam_session_id uuid,
  answered_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_practice_attempts_user_sync
  on public.practice_attempts (user_id, updated_at);

drop trigger if exists trg_practice_attempts_updated on public.practice_attempts;
create trigger trg_practice_attempts_updated
  before update on public.practice_attempts
  for each row execute function public.touch_updated_at();

create table if not exists public.bookmarks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  content_id uuid not null references public.learning_content(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (user_id, content_id)
);

drop trigger if exists trg_bookmarks_updated on public.bookmarks;
create trigger trg_bookmarks_updated
  before update on public.bookmarks
  for each row execute function public.touch_updated_at();

-- ----------------------------------------------------------------------------
-- 5. AI PROCESSING, QUOTAS & LIVEKIT STUDY ROOMS
-- ----------------------------------------------------------------------------

create table if not exists public.uploads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('document', 'receipt')),
  storage_path text not null,
  mime_type text not null,
  size_bytes int not null check (size_bytes > 0),
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.ai_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  upload_id uuid references public.uploads(id) on delete set null,
  request_id text not null,
  day_key text not null, -- YYYY-MM-DD in Africa/Addis_Ababa
  status text not null check (status in ('processing', 'completed', 'failed')),
  result jsonb,
  error text,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (user_id, request_id)
);

create table if not exists public.daily_quotas (
  user_id uuid not null references public.profiles(id) on delete cascade,
  day_key text not null, -- YYYY-MM-DD in Africa/Addis_Ababa (UTC+3)
  ai_used int not null default 0,
  live_used int not null default 0,
  primary key (user_id, day_key)
);

create table if not exists public.ai_daily_budgets (
  day_key text primary key,
  count int not null default 0
);

create table if not exists public.study_rooms (
  id uuid primary key default gen_random_uuid(),
  room_code text not null unique,
  title text not null,
  subject text not null,
  host_id uuid not null references public.profiles(id) on delete cascade,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  closed_at timestamptz
);

-- ----------------------------------------------------------------------------
-- 6. BILLING, ANNOUNCEMENTS, REPORTS & AUDIT LOGS
-- ----------------------------------------------------------------------------

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  requested_tier text not null check (requested_tier in ('pro', 'vip')),
  amount_etb int not null check (amount_etb > 0),
  payment_method text not null,
  transaction_ref text not null,
  payment_date date not null,
  receipt_path text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  admin_note text,
  reviewed_by uuid references public.profiles(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_payments_status_created
  on public.payments (status, created_at desc);

create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null,
  target_grade text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  target_type text not null check (target_type in ('content', 'ai_answer', 'study_room')),
  target_id text not null,
  reason text not null,
  status text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
  reviewed_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 7. ADMIN RPCs & PRIVACY-SAFE LEADERBOARD VIEW
-- ----------------------------------------------------------------------------

create or replace function public.approve_payment(
  p_payment_id uuid,
  p_approve boolean,
  p_admin_note text default null
)
returns public.payments
language plpgsql
security definer
set search_path = public
as $$
declare
  v_payment public.payments;
begin
  if not public.is_admin() then
    raise exception 'Administrator access required.' using errcode = '42501';
  end if;

  select * into v_payment from public.payments where id = p_payment_id for update;
  if not found then
    raise exception 'Payment record not found.';
  end if;
  if v_payment.status <> 'pending' then
    raise exception 'Payment has already been reviewed.';
  end if;

  update public.payments
  set status = case when p_approve then 'approved' else 'rejected' end,
      admin_note = p_admin_note,
      reviewed_by = auth.uid(),
      reviewed_at = now()
  where id = p_payment_id
  returning * into v_payment;

  if p_approve then
    update public.profiles
    set tier = v_payment.requested_tier,
        tier_expires_at = greatest(coalesce(tier_expires_at, now()), now()) + interval '30 days'
    where id = v_payment.user_id;
  end if;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  values (
    auth.uid(),
    case when p_approve then 'payment_approved' else 'payment_rejected' end,
    'payments',
    p_payment_id::text,
    jsonb_build_object(
      'user_id', v_payment.user_id,
      'requested_tier', v_payment.requested_tier,
      'amount_etb', v_payment.amount_etb,
      'note', p_admin_note
    )
  );

  return v_payment;
end;
$$;

-- Safe leaderboard RPC (returns only opt-in nicknames & points; never emails/notes/payments)
create or replace function public.get_weekly_leaderboard()
returns table (
  nickname text,
  grade text,
  points int
)
language sql
stable
security definer
set search_path = public
as $$
  select p.nickname, p.grade, p.points
  from public.profiles p
  where p.championship_opt_in = true
    and p.role = 'student'
  order by p.points desc
  limit 50;
$$;

-- ----------------------------------------------------------------------------
-- 8. ROW LEVEL SECURITY (RLS) POLICIES
-- ----------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.app_settings enable row level security;
alter table public.learning_content enable row level security;
alter table public.practice_questions enable row level security;
alter table public.study_tasks enable row level security;
alter table public.study_notes enable row level security;
alter table public.flashcards enable row level security;
alter table public.focus_sessions enable row level security;
alter table public.practice_attempts enable row level security;
alter table public.bookmarks enable row level security;
alter table public.uploads enable row level security;
alter table public.ai_jobs enable row level security;
alter table public.daily_quotas enable row level security;
alter table public.ai_daily_budgets enable row level security;
alter table public.study_rooms enable row level security;
alter table public.payments enable row level security;
alter table public.announcements enable row level security;
alter table public.reports enable row level security;
alter table public.audit_logs enable row level security;

-- profiles
create policy "profiles_select_own_or_admin" on public.profiles
  for select using (id = auth.uid() or public.is_admin());
create policy "profiles_update_own_or_admin" on public.profiles
  for update using (id = auth.uid() or public.is_admin())
  with check (id = auth.uid() or public.is_admin());

-- app_settings
create policy "settings_select_authenticated" on public.app_settings
  for select to authenticated using (true);
create policy "settings_admin_all" on public.app_settings
  for all using (public.is_admin()) with check (public.is_admin());

-- learning_content
create policy "content_student_select_reviewed" on public.learning_content
  for select to authenticated
  using ((review_status = 'reviewed' and deleted_at is null) or public.is_admin());
create policy "content_admin_all" on public.learning_content
  for all using (public.is_admin()) with check (public.is_admin());

-- practice_questions
create policy "questions_student_select_reviewed" on public.practice_questions
  for select to authenticated
  using ((review_status = 'reviewed' and deleted_at is null) or public.is_admin());
create policy "questions_admin_all" on public.practice_questions
  for all using (public.is_admin()) with check (public.is_admin());

-- student-owned offline tables
create policy "study_tasks_owner_crud" on public.study_tasks
  for all using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid());

create policy "study_notes_owner_crud" on public.study_notes
  for all using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid());

create policy "flashcards_owner_crud" on public.flashcards
  for all using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid());

create policy "focus_sessions_owner_crud" on public.focus_sessions
  for all using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid());

create policy "practice_attempts_owner_crud" on public.practice_attempts
  for all using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid());

create policy "bookmarks_owner_crud" on public.bookmarks
  for all using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid());

create policy "uploads_owner_crud" on public.uploads
  for all using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid());

-- ai_jobs & quotas (Edge Functions insert/update via service_role)
create policy "ai_jobs_select_own_or_admin" on public.ai_jobs
  for select using (user_id = auth.uid() or public.is_admin());

create policy "daily_quotas_select_own_or_admin" on public.daily_quotas
  for select using (user_id = auth.uid() or public.is_admin());

create policy "ai_daily_budgets_admin_select" on public.ai_daily_budgets
  for select using (public.is_admin());

-- study_rooms
create policy "study_rooms_select_active_or_admin" on public.study_rooms
  for select to authenticated using (is_active = true or host_id = auth.uid() or public.is_admin());
create policy "study_rooms_insert_host" on public.study_rooms
  for insert to authenticated with check (host_id = auth.uid());
create policy "study_rooms_update_host_or_admin" on public.study_rooms
  for update using (host_id = auth.uid() or public.is_admin())
  with check (host_id = auth.uid() or public.is_admin());

-- payments
create policy "payments_select_own_or_admin" on public.payments
  for select using (user_id = auth.uid() or public.is_admin());
create policy "payments_insert_own_pending" on public.payments
  for insert to authenticated
  with check (user_id = auth.uid() and status = 'pending');
create policy "payments_admin_update" on public.payments
  for update using (public.is_admin()) with check (public.is_admin());

-- announcements
create policy "announcements_select_authenticated" on public.announcements
  for select to authenticated using (true);
create policy "announcements_admin_all" on public.announcements
  for all using (public.is_admin()) with check (public.is_admin());

-- reports
create policy "reports_insert_own" on public.reports
  for insert to authenticated with check (reporter_id = auth.uid());
create policy "reports_select_own_or_admin" on public.reports
  for select using (reporter_id = auth.uid() or public.is_admin());
create policy "reports_admin_update" on public.reports
  for update using (public.is_admin()) with check (public.is_admin());

-- audit_logs
create policy "audit_logs_admin_select" on public.audit_logs
  for select using (public.is_admin());
create policy "audit_logs_admin_insert" on public.audit_logs
  for insert with check (public.is_admin());

-- Ensure schema & table privileges exist alongside RLS policies
grant usage on schema public to anon, authenticated, service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant execute on all functions in schema public to authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 9. STORAGE BUCKETS & OBJECT POLICIES
-- ----------------------------------------------------------------------------

insert into storage.buckets (id, name, public)
values
  ('private-uploads', 'private-uploads', false),
  ('payment-receipts', 'payment-receipts', false),
  ('public-materials', 'public-materials', false)
on conflict (id) do nothing;

-- private-uploads: path convention <user_id>/<filename>
create policy "private_uploads_owner_all" on storage.objects
  for all to authenticated
  using (
    bucket_id = 'private-uploads'
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'private-uploads'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- payment-receipts: owner uploads/reads own folder; admin reads all
create policy "payment_receipts_owner_insert" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'payment-receipts'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "payment_receipts_select_owner_or_admin" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'payment-receipts'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin())
  );

-- public-materials: authenticated students read; admins manage
create policy "public_materials_authenticated_read" on storage.objects
  for select to authenticated
  using (bucket_id = 'public-materials');

create policy "public_materials_admin_write" on storage.objects
  for all to authenticated
  using (bucket_id = 'public-materials' and public.is_admin())
  with check (bucket_id = 'public-materials' and public.is_admin());

-- ----------------------------------------------------------------------------
-- 10. STARTER CURRICULUM SEED (Safe to run multiple times)
-- ----------------------------------------------------------------------------

insert into public.learning_content (subject, grade, topic, kind, title, body, source, review_status)
select * from (values
  ('mathematics', '12', 'Limits & Continuity', 'material', 'Introduction to Limits and Derivatives',
   E'A limit describes the value a function approaches as the input approaches a target point.\n\nKey Rules:\n1. Direct substitution works when the function is continuous at x = a.\n2. Factoring or rationalizing removes 0/0 indeterminate forms.\n3. Power rule for derivatives: d(x^n)/dx = n·x^(n-1).\n\nPractice Tip: Sketch the left-hand and right-hand behavior whenever checking continuity.',
   'Tinat Curriculum Foundation', 'reviewed'),
  ('physics', '11', 'Kinematics', 'material', 'Uniformly Accelerated Motion',
   E'When acceleration (a) is constant, three core equations link displacement (s), initial velocity (u), final velocity (v), and time (t):\n\n1. v = u + a·t\n2. s = u·t + 1/2·a·t²\n3. v² = u² + 2·a·s\n\nAlways define your positive direction first before substituting signs for gravity (g ≈ 9.8 m/s²).',
   'Tinat Curriculum Foundation', 'reviewed'),
  ('chemistry', '10', 'Stoichiometry', 'material', 'Mole Concept & Molar Mass',
   E'One mole contains 6.022 × 10²³ particles (Avogadro''s number).\n\nCore Formula:\nn = m / M\nwhere n = moles, m = mass in grams, and M = molar mass in g/mol.\n\nAlways balance the chemical equation before comparing mole ratios between reactants and products.',
   'Tinat Curriculum Foundation', 'reviewed'),
  ('biology', '12', 'Cellular Respiration', 'material', 'Glycolysis, Krebs Cycle & Electron Transport',
   E'Cells extract energy (ATP) from glucose in three main stages:\n\n1. Glycolysis (cytoplasm, anaerobic): Glucose → 2 Pyruvate + 2 net ATP + 2 NADH.\n2. Krebs Cycle (mitochondrial matrix): Produces CO₂, NADH, FADH₂, and 2 ATP.\n3. Electron Transport Chain (inner membrane): Uses O₂ as final electron acceptor to generate ~32–34 ATP.',
   'Tinat Curriculum Foundation', 'reviewed'),
  ('aptitude', 'exam_prep', 'Quantitative Reasoning', 'material', 'Number Series & Ratio Shortcuts',
   E'National Exam Aptitude questions reward pattern recognition under time pressure.\n\nStrategy:\n• Check first differences, second differences, and alternating terms.\n• For percentage changes: multiply directly (e.g., +20% then -20% = 1.2 × 0.8 = 0.96, a 4% net drop).',
   'Tinat Exam Prep', 'reviewed')
) as seed(subject, grade, topic, kind, title, body, source, review_status)
where not exists (select 1 from public.learning_content limit 1);

insert into public.practice_questions (subject, grade, topic, question, options, correct_index, explanation, is_exam_question, review_status)
select * from (values
  ('mathematics', '12', 'Limits & Continuity',
   'What is the derivative of f(x) = 3x² - 4x + 7?',
   '["6x - 4", "3x - 4", "6x + 7", "x² - 4"]'::jsonb, 0,
   'By the power rule, d/dx(3x²) = 6x, d/dx(-4x) = -4, and d/dx(7) = 0.', true, 'reviewed'),
  ('mathematics', '12', 'Limits & Continuity',
   'Evaluate lim (x → 2) of (x² - 4) / (x - 2).',
   '["0", "2", "4", "Undefined"]'::jsonb, 2,
   'Factor numerator as (x - 2)(x + 2). Cancel (x - 2) for x ≠ 2, then substitute x = 2 to get 4.', true, 'reviewed'),
  ('physics', '11', 'Kinematics',
   'A car accelerates uniformly from rest at 3 m/s² for 4 seconds. What distance does it cover?',
   '["12 m", "24 m", "36 m", "48 m"]'::jsonb, 1,
   'Using s = ut + ½at² with u = 0: s = 0 + ½(3)(4²) = 24 m.', false, 'reviewed'),
  ('chemistry', '10', 'Stoichiometry',
   'How many moles are in 36 g of water (H₂O, molar mass = 18 g/mol)?',
   '["0.5 mol", "1 mol", "2 mol", "4 mol"]'::jsonb, 2,
   'n = m / M = 36 g / 18 g/mol = 2 mol.', false, 'reviewed'),
  ('biology', '12', 'Cellular Respiration',
   'Where does glycolysis take place inside a eukaryotic cell?',
   '["Mitochondrial matrix", "Cytoplasm", "Chloroplast stroma", "Nucleus"]'::jsonb, 1,
   'Glycolysis occurs in the cytoplasm and does not require oxygen.', true, 'reviewed'),
  ('aptitude', 'exam_prep', 'Quantitative Reasoning',
   'An item''s price increases by 20% and then decreases by 20%. Compared to the original price, the final price is:',
   '["Same as original", "4% higher", "4% lower", "2% lower"]'::jsonb, 2,
   '1.20 × 0.80 = 0.96, which is 4% lower than the original price.', true, 'reviewed')
) as qseed(subject, grade, topic, question, options, correct_index, explanation, is_exam_question, review_status)
where not exists (select 1 from public.practice_questions limit 1);
