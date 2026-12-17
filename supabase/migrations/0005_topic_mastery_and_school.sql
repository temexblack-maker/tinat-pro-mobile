-- ============================================================================
-- Tinat Pro (ጥናት) — Migration 0005: Topic Mastery & School Leaderboard
-- Paste into Supabase SQL Editor and run once.
-- ============================================================================

alter table public.profiles
  add column if not exists school_name text;

create table if not exists public.topic_mastery (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  subject text not null,
  topic text not null,
  correct_count int not null default 0,
  total_count int not null default 0,
  updated_at timestamptz not null default now()
);

create unique index if not exists idx_topic_mastery_user_subject_topic
  on public.topic_mastery (user_id, subject, topic);

alter table public.topic_mastery enable row level security;

drop policy if exists "topic_mastery_select_own" on public.topic_mastery;
create policy "topic_mastery_select_own"
  on public.topic_mastery
  for select
  using (auth.uid() = user_id);

drop policy if exists "topic_mastery_upsert_own" on public.topic_mastery;
create policy "topic_mastery_upsert_own"
  on public.topic_mastery
  for insert
  with check (auth.uid() = user_id);

drop policy if exists "topic_mastery_update_own" on public.topic_mastery;
create policy "topic_mastery_update_own"
  on public.topic_mastery
  for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

grant select, insert, update on public.topic_mastery to authenticated;
