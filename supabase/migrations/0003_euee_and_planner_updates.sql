-- ============================================================================
-- Tinat Pro (ጥናት) — Migration 0003: EUEE Chapter/Year Questions,
-- Study Task Start Time & Automatic Profile Initialization
-- Run this in Supabase SQL Editor.
-- ============================================================================

-- 1. Extend practice_questions for EUEE Chapters & Exam Years
alter table public.practice_questions
  add column if not exists chapter text,
  add column if not exists exam_year int;

create index if not exists idx_practice_questions_euee
  on public.practice_questions (grade, subject, exam_year, chapter)
  where deleted_at is null;

-- 2. Optional dedicated euee_questions table (mirrors practice_questions + EUEE metadata)
create table if not exists public.euee_questions (
  id uuid primary key default gen_random_uuid(),
  subject text not null,
  grade text not null default 'exam_prep' check (grade in ('9', '10', '11', '12', 'exam_prep')),
  chapter text,
  exam_year int,
  topic text not null default 'General',
  question text not null,
  options jsonb not null default '[]'::jsonb,
  correct_index int not null default 0,
  explanation text not null default '',
  review_status text not null default 'reviewed' check (review_status in ('draft', 'reviewed', 'archived')),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists idx_euee_questions_filter
  on public.euee_questions (subject, exam_year, chapter)
  where deleted_at is null;

drop trigger if exists trg_euee_questions_updated on public.euee_questions;
create trigger trg_euee_questions_updated
  before update on public.euee_questions
  for each row execute function public.touch_updated_at();

alter table public.euee_questions enable row level security;

drop policy if exists "euee_questions_select_reviewed_or_admin" on public.euee_questions;
create policy "euee_questions_select_reviewed_or_admin" on public.euee_questions
  for select to authenticated
  using ((review_status = 'reviewed' and deleted_at is null) or public.is_admin());

drop policy if exists "euee_questions_admin_all" on public.euee_questions;
create policy "euee_questions_admin_all" on public.euee_questions
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- 3. Add start time support to study_tasks for student-owned Notion/Calendar planner
alter table public.study_tasks
  add column if not exists scheduled_time text;

-- 4. Guarantee new auth signups always get a profile row & can upsert their own row safely
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
begin
  v_name := coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'), ''), 'Student');
  insert into public.profiles (id, email, full_name, nickname, role)
  values (new.id, coalesce(new.email, ''), v_name, v_name, 'student')
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles
  for insert to authenticated
  with check (id = auth.uid());

grant select, insert, update, delete on public.euee_questions to authenticated;
grant all on public.euee_questions to service_role;
