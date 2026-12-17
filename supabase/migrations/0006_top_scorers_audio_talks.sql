-- ============================================================================
-- Tinat Pro (ጥናት) — Migration 0006: Top Scorers Talks (Video & Audio Podcasts)
-- Run this in Supabase SQL Editor
-- ============================================================================

-- 1. Allow 'top_scorers' category in video_tutorials.grade
alter table public.video_tutorials
  drop constraint if exists video_tutorials_grade_check;

alter table public.video_tutorials
  add constraint video_tutorials_grade_check
  check (grade in ('9', '10', '11', '12', 'exam_prep', 'top_scorers'));

-- 2. Support both YouTube Videos and lightweight Audio Podcasts
alter table public.video_tutorials
  add column if not exists media_type text not null default 'video'
    check (media_type in ('video', 'audio')),
  add column if not exists audio_url text;

alter table public.video_tutorials
  alter column youtube_url set default '',
  alter column youtube_video_id set default '';
