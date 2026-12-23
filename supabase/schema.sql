-- ============================================================================
-- Examify Database Schema, Triggers, Atomic RPC Functions & RLS Policies
-- Target: Supabase PostgreSQL
-- ============================================================================

-- Enable pgcrypto if not already enabled (for gen_random_uuid)
create extension if not exists pgcrypto;

-- ============================================================================
-- 1. TABLES
-- ============================================================================

-- Table 1: profiles
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text,
  avatar_url text,
  credits integer not null default 2 check (credits >= 0),
  created_at timestamptz not null default now()
);

-- Ensure avatar_url exists on existing databases
alter table public.profiles add column if not exists avatar_url text;

-- Table 2: tryouts
create table if not exists public.tryouts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  share_code varchar(6) unique not null,
  max_shared_users integer not null default 10 check (max_shared_users >= 0),
  questions jsonb not null,
  question_count integer generated always as (
    case
      when jsonb_typeof(questions) = 'array' then jsonb_array_length(questions)
      else 0
    end
  ) stored,
  created_at timestamptz not null default now()
);

-- Ensure question_count generated column exists on existing databases
alter table public.tryouts
  add column if not exists question_count integer generated always as (
    case
      when jsonb_typeof(questions) = 'array' then jsonb_array_length(questions)
      else 0
    end
  ) stored;

-- Table 3: tryout_shares
create table if not exists public.tryout_shares (
  id uuid primary key default gen_random_uuid(),
  tryout_id uuid not null references public.tryouts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint tryout_shares_tryout_user_unique unique (tryout_id, user_id)
);

-- Table 4: attempts
create table if not exists public.attempts (
  id uuid primary key default gen_random_uuid(),
  tryout_id uuid not null references public.tryouts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  mode text not null default 'exam' check (mode in ('exam', 'practice')),
  duration_seconds integer check (duration_seconds is null or duration_seconds >= 0),
  score_percentage integer not null check (score_percentage >= 0 and score_percentage <= 100),
  correct_count integer not null check (correct_count >= 0),
  total_questions integer not null check (total_questions >= 0),
  created_at timestamptz not null default now()
);

-- Ensure attempt history columns exist on existing databases
alter table public.attempts
  add column if not exists mode text not null default 'exam' check (mode in ('exam', 'practice'));
alter table public.attempts
  add column if not exists duration_seconds integer check (duration_seconds is null or duration_seconds >= 0);

-- Table 5: transactions
create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  order_id text unique not null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  quota_amount integer not null check (quota_amount > 0),
  gross_amount integer not null check (gross_amount > 0),
  status text not null default 'pending' check (status in ('pending', 'paid', 'failed')),
  created_at timestamptz not null default now()
);

-- ============================================================================
-- 2. INDEXES
-- ============================================================================

create index if not exists idx_tryouts_user_id
  on public.tryouts(user_id);

create index if not exists idx_tryouts_user_created
  on public.tryouts(user_id, created_at desc);

create index if not exists idx_tryout_shares_tryout_id
  on public.tryout_shares(tryout_id);

create index if not exists idx_tryout_shares_user_id
  on public.tryout_shares(user_id);

create index if not exists idx_tryout_shares_user_created
  on public.tryout_shares(user_id, created_at desc);

create index if not exists idx_attempts_tryout_user_created
  on public.attempts(tryout_id, user_id, created_at desc);

create index if not exists idx_attempts_user_created
  on public.attempts(user_id, created_at desc);

create index if not exists idx_transactions_user_id
  on public.transactions(user_id);

-- ============================================================================
-- 3. TRIGGER: AUTO-CREATE PROFILE WITH ANTI-FARMING FREE CREDIT GUARD
-- ============================================================================

-- Normalizes email addresses to prevent +alias and Gmail dot-variant credit farming
create or replace function public.canonicalize_email(raw_email text)
returns text
language plpgsql
immutable
as $$
declare
  v_clean text;
  v_at integer;
  v_local text;
  v_domain text;
  v_plus integer;
begin
  v_clean := lower(btrim(coalesce(raw_email, '')));
  v_at := position('@' in v_clean);
  if v_at <= 1 then
    return v_clean;
  end if;

  v_local := substring(v_clean from 1 for v_at - 1);
  v_domain := substring(v_clean from v_at + 1);

  v_plus := position('+' in v_local);
  if v_plus > 0 then
    v_local := substring(v_local from 1 for v_plus - 1);
  end if;

  if v_domain = 'googlemail.com' then
    v_domain := 'gmail.com';
  end if;
  if v_domain = 'gmail.com' then
    v_local := replace(v_local, '.', '');
  end if;

  return v_local || '@' || v_domain;
end;
$$;

create index if not exists idx_profiles_canonical_email
  on public.profiles (public.canonicalize_email(email));

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text;
  v_canonical text;
  v_domain text;
  v_initial_credits integer := 2;
begin
  v_email := lower(btrim(coalesce(new.email, '')));
  v_canonical := public.canonicalize_email(v_email);
  v_domain := split_part(v_canonical, '@', 2);

  -- Deny free credits for disposable temp-mail domains or duplicate +alias / dot-variant accounts
  if v_canonical = ''
     or v_domain in (
       '10minutemail.com', '10minutemail.net', '20minutemail.com', 'burnermail.io',
       'dispostable.com', 'discard.email', 'emailondeck.com', 'fakeinbox.com',
       'fakemail.net', 'generator.email', 'getairmail.com', 'getnada.com',
       'guerrillamail.com', 'guerrillamail.net', 'guerrillamail.org', 'harakirimail.com',
       'mailcatch.com', 'maildrop.cc', 'mailinator.com', 'mailnesia.com',
       'mailsac.com', 'mohmal.com', 'mytemp.email', 'nada.email',
       'sharklasers.com', 'temp-mail.io', 'temp-mail.org', 'tempail.com',
       'tempmail.com', 'tempmail.dev', 'tempmail.plus', 'tempmailo.com',
       'throwawaymail.com', 'tmailor.com', 'trashmail.com', 'wegwerfmail.de',
       'yopmail.com', 'yopmail.fr', 'yopmail.net'
     )
     or exists (
       select 1
       from public.profiles p
       where public.canonicalize_email(p.email) = v_canonical
     ) then
    v_initial_credits := 0;
  end if;

  insert into public.profiles (id, email, full_name, credits)
  values (
    new.id,
    v_email,
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    v_initial_credits
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;

create trigger on_auth_user_created
  after insert on auth.users
  for each row
  execute function public.handle_new_user();

-- ============================================================================
-- 4. ATOMIC RPC FUNCTIONS (SERVER-SIDE / SERVICE_ROLE ONLY)
-- ============================================================================

-- RPC 1: Atomically decrement user credits
create or replace function public.decrement_credits(
  p_user_id uuid,
  p_amount integer default 1
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_amount is null or p_amount <= 0 then
    raise exception 'Amount must be positive';
  end if;

  update public.profiles
  set credits = credits - p_amount
  where id = p_user_id
    and credits >= p_amount;

  return found;
end;
$$;

-- RPC 2: Atomically increment user credits
create or replace function public.increment_credits(
  p_user_id uuid,
  p_amount integer
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_amount is null or p_amount <= 0 then
    raise exception 'Amount must be positive';
  end if;

  update public.profiles
  set credits = credits + p_amount
  where id = p_user_id;
end;
$$;

-- RPC 3: Atomically verify owner, spend 1 credit, and expand max_shared_users by +10
create or replace function public.expand_tryout_share_capacity(
  p_user_id uuid,
  p_tryout_id uuid
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner_id uuid;
  v_new_max integer;
begin
  -- Lock target tryout row and verify ownership
  select user_id
  into v_owner_id
  from public.tryouts
  where id = p_tryout_id
  for update;

  if not found or v_owner_id <> p_user_id then
    raise exception 'TRYOUT_NOT_FOUND_OR_FORBIDDEN';
  end if;

  -- Atomically deduct 1 credit from owner
  update public.profiles
  set credits = credits - 1
  where id = p_user_id
    and credits >= 1;

  if not found then
    raise exception 'INSUFFICIENT_CREDITS';
  end if;

  -- Expand share capacity by +10
  update public.tryouts
  set max_shared_users = max_shared_users + 10
  where id = p_tryout_id
  returning max_shared_users into v_new_max;

  return v_new_max;
end;
$$;

-- RPC 4: Atomically claim a share slot with row-level locking (eliminates capacity race condition)
create or replace function public.claim_tryout_share(
  p_tryout_id uuid,
  p_user_id uuid
)
returns table (
  status text,
  shared_count integer,
  max_shared_users integer
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner_id uuid;
  v_max_shared integer;
  v_current_count integer;
begin
  -- Lock target tryout row so concurrent share lookups serialize safely
  select t.user_id, t.max_shared_users
  into v_owner_id, v_max_shared
  from public.tryouts t
  where t.id = p_tryout_id
  for update;

  if not found then
    return query select 'not_found'::text, 0, 0;
    return;
  end if;

  select count(*)::integer
  into v_current_count
  from public.tryout_shares ts
  where ts.tryout_id = p_tryout_id;

  if v_owner_id = p_user_id then
    return query select 'owner'::text, v_current_count, v_max_shared;
    return;
  end if;

  if exists (
    select 1
    from public.tryout_shares ts
    where ts.tryout_id = p_tryout_id
      and ts.user_id = p_user_id
  ) then
    return query select 'already_shared'::text, v_current_count, v_max_shared;
    return;
  end if;

  if v_current_count >= v_max_shared then
    return query select 'full'::text, v_current_count, v_max_shared;
    return;
  end if;

  insert into public.tryout_shares (tryout_id, user_id)
  values (p_tryout_id, p_user_id)
  on conflict (tryout_id, user_id) do nothing;

  select count(*)::integer
  into v_current_count
  from public.tryout_shares ts
  where ts.tryout_id = p_tryout_id;

  return query select 'claimed'::text, v_current_count, v_max_shared;
end;
$$;

-- Restrict RPC execution strictly to service_role (prevent client-side credit/share tampering)
revoke all on function public.decrement_credits(uuid, integer) from public, anon, authenticated;
grant execute on function public.decrement_credits(uuid, integer) to service_role;

revoke all on function public.increment_credits(uuid, integer) from public, anon, authenticated;
grant execute on function public.increment_credits(uuid, integer) to service_role;

revoke all on function public.expand_tryout_share_capacity(uuid, uuid) from public, anon, authenticated;
grant execute on function public.expand_tryout_share_capacity(uuid, uuid) to service_role;

revoke all on function public.claim_tryout_share(uuid, uuid) from public, anon, authenticated;
grant execute on function public.claim_tryout_share(uuid, uuid) to service_role;

-- Defense-in-depth trigger: block non-service_role updates to sensitive tryout columns
create or replace function public.guard_tryout_protected_columns()
returns trigger
language plpgsql
as $$
begin
  if current_user not in ('service_role', 'postgres', 'supabase_admin') then
    if new.max_shared_users is distinct from old.max_shared_users
       or new.share_code is distinct from old.share_code
       or new.user_id is distinct from old.user_id then
      raise exception 'Direct modification of protected tryout columns is forbidden';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_tryout_protected_columns on public.tryouts;
create trigger trg_guard_tryout_protected_columns
  before update on public.tryouts
  for each row
  execute function public.guard_tryout_protected_columns();

-- ============================================================================
-- 5. ROW LEVEL SECURITY (RLS) HELPER & POLICIES
-- ============================================================================

-- Helper function to avoid RLS infinite recursion between tryouts and tryout_shares
create or replace function public.is_tryout_owner(
  p_tryout_id uuid,
  p_user_id uuid
)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1
    from public.tryouts
    where id = p_tryout_id
      and user_id = p_user_id
  );
$$;

grant execute on function public.is_tryout_owner(uuid, uuid) to authenticated, service_role;

-- Enable RLS on all tables
alter table public.profiles enable row level security;
alter table public.tryouts enable row level security;
alter table public.tryout_shares enable row level security;
alter table public.attempts enable row level security;
alter table public.transactions enable row level security;

-- Explicit table privileges (required on newer Supabase/Postgres setups)
grant usage on schema public to anon, authenticated, service_role;

grant all privileges on table
  public.profiles,
  public.tryouts,
  public.tryout_shares,
  public.attempts,
  public.transactions
to service_role;

grant select on table public.profiles to authenticated;
revoke all on table public.tryouts from anon, authenticated;
grant select on table public.tryout_shares to authenticated;
grant select on table public.attempts to authenticated;
grant select on table public.transactions to authenticated;

-- ----------------------------------------------------------------------------
-- Policies: profiles
-- Users can only SELECT their own profile. Credit mutations happen via service_role.
-- Wrap (select auth.uid()) so Postgres caches InitPlan once per statement.
-- ----------------------------------------------------------------------------
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
  on public.profiles
  for select
  to authenticated
  using ((select auth.uid()) = id);

-- ----------------------------------------------------------------------------
-- Policies: tryouts
-- Direct client access (SELECT/INSERT/UPDATE/DELETE) on `tryouts` is disabled
-- so exam participants cannot dump `questions` JSONB (`file_answer`/`ai_answer`)
-- from browser DevTools via PostgREST. All reads/mutations go through server
-- components & verified API routes (`service_role`), with exam answers redacted.
-- ----------------------------------------------------------------------------
drop policy if exists "tryouts_select_owner_or_shared" on public.tryouts;
drop policy if exists "tryouts_insert_own" on public.tryouts;
drop policy if exists "tryouts_update_own" on public.tryouts;
drop policy if exists "tryouts_delete_own" on public.tryouts;

-- ----------------------------------------------------------------------------
-- Policies: tryout_shares
-- Users can SELECT their own share records; tryout owners can SELECT share rows
-- for their own tryouts (e.g., to display X/10 usage). Inserts via service_role.
-- ----------------------------------------------------------------------------
drop policy if exists "tryout_shares_select_self_or_owner" on public.tryout_shares;
create policy "tryout_shares_select_self_or_owner"
  on public.tryout_shares
  for select
  to authenticated
  using (
    (select auth.uid()) = user_id
    or public.is_tryout_owner(tryout_id, (select auth.uid()))
  );

-- ----------------------------------------------------------------------------
-- Policies: attempts
-- Users can SELECT their own attempts. Inserts via /api/tryout/grade (service_role).
-- ----------------------------------------------------------------------------
drop policy if exists "attempts_select_own" on public.attempts;
create policy "attempts_select_own"
  on public.attempts
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

-- ----------------------------------------------------------------------------
-- Policies: transactions
-- Users can SELECT their own transactions. Mutations via server API routes.
-- ----------------------------------------------------------------------------
drop policy if exists "transactions_select_own" on public.transactions;
create policy "transactions_select_own"
  on public.transactions
  for select
  to authenticated
  using ((select auth.uid()) = user_id);
