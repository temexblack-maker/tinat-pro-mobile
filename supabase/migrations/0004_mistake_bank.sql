-- ============================================================================
-- Tinat Pro (ጥናት) — Migration 0004: Personal Mistake Bank & Cleanup
-- Run this in Supabase SQL Editor.
-- ============================================================================

create table if not exists public.mistake_bank (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  subject text not null,
  question text not null,
  options jsonb not null default '[]'::jsonb,
  correct_index int not null default 0,
  user_wrong_index int not null default 0,
  explanation text not null default '',
  mastered boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists idx_mistake_bank_user_active
  on public.mistake_bank (user_id, mastered, updated_at desc)
  where deleted_at is null;

drop trigger if exists trg_mistake_bank_updated on public.mistake_bank;
create trigger trg_mistake_bank_updated
  before update on public.mistake_bank
  for each row execute function public.touch_updated_at();

alter table public.mistake_bank enable row level security;

drop policy if exists "mistake_bank_owner_all" on public.mistake_bank;
create policy "mistake_bank_owner_all" on public.mistake_bank
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

grant select, insert, update, delete on public.mistake_bank to authenticated;
grant all on public.mistake_bank to service_role;

-- Remove any legacy university Software Engineering sample flashcards
delete from public.flashcards
where front ilike '%UML%'
   or front ilike '%OCL%'
   or front ilike '%Business Entity%'
   or back ilike '%UML%'
   or back ilike '%OCL%'
   or back ilike '%Business Entity%';
