-- ============================================================================
-- Tinat Pro (ጥናት) — Migration 0002: Basic/Pro Settings, Full Name & Video Tutorials
-- Run this in Supabase SQL Editor after 0001_initial_schema.sql
-- ============================================================================

-- 1. Add explicit Basic vs Pro pricing, AI limits, and Telebirr/CBE fields to app_settings
alter table public.app_settings
  add column if not exists pro_price_etb int not null default 300,
  add column if not exists basic_daily_ai_limit int not null default 2,
  add column if not exists pro_daily_ai_limit int not null default 20,
  add column if not exists telebirr_account text not null default '',
  add column if not exists cbe_account text not null default '';

update public.app_settings
set
  telebirr_account = coalesce(nullif(telebirr_account, ''), payment_instructions->'telebirr'->>'account', ''),
  cbe_account = coalesce(nullif(cbe_account, ''), payment_instructions->'cbe'->>'account', '')
where id = 'global';

-- 2. Add full_name to profiles (keeps nickname synced for display)
alter table public.profiles
  add column if not exists full_name text;

-- 3. Make receipt_path optional on payments so SMS Transaction Reference submissions work with or without image upload
alter table public.payments
  alter column receipt_path drop not null;

-- 4. Create video_tutorials table
create table if not exists public.video_tutorials (
  id uuid primary key default gen_random_uuid(),
  subject text not null,
  grade text not null check (grade in ('9', '10', '11', '12', 'exam_prep')),
  title text not null,
  youtube_url text not null,
  youtube_video_id text not null,
  is_pro boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists idx_video_tutorials_filter
  on public.video_tutorials (subject, grade, deleted_at, created_at desc);

drop trigger if exists trg_video_tutorials_updated on public.video_tutorials;
create trigger trg_video_tutorials_updated
  before update on public.video_tutorials
  for each row execute function public.touch_updated_at();

alter table public.video_tutorials enable row level security;

drop policy if exists "video_tutorials_select_active_or_admin" on public.video_tutorials;
create policy "video_tutorials_select_active_or_admin" on public.video_tutorials
  for select to authenticated
  using (deleted_at is null or public.is_admin());

drop policy if exists "video_tutorials_admin_all" on public.video_tutorials;
create policy "video_tutorials_admin_all" on public.video_tutorials
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- 5. Ensure schema, table, sequence & function privileges exist for all roles
grant usage on schema public to anon, authenticated, service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant execute on all functions in schema public to authenticated, service_role;
