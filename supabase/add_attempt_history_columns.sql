-- Migration: Track both Practice and Exam attempts with elapsed duration
-- Safe to run multiple times (idempotent) in Supabase SQL Editor.

alter table public.attempts
  add column if not exists mode text not null default 'exam';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'attempts_mode_check'
  ) then
    alter table public.attempts
      add constraint attempts_mode_check check (mode in ('exam', 'practice'));
  end if;
end $$;

alter table public.attempts
  add column if not exists duration_seconds integer;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'attempts_duration_seconds_check'
  ) then
    alter table public.attempts
      add constraint attempts_duration_seconds_check
      check (duration_seconds is null or duration_seconds >= 0);
  end if;
end $$;

create index if not exists idx_attempts_user_created
  on public.attempts(user_id, created_at desc);
