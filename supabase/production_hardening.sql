-- ============================================================================
-- JadiKuis Production Hardening Migration (Idempotent)
-- Jalankan di Supabase SQL Editor untuk:
-- 1) Menutup akses langsung client ke `public.tryouts` (mencegah bypass kuota
--    share & mencegah peserta mengintip kunci jawaban `questions` lewat DevTools)
-- 2) Menambahkan trigger defense-in-depth pada kolom sensitif `tryouts`
-- 3) Menambahkan fungsi RPC atomik `claim_tryout_share` (anti race-condition)
-- 4) Mengamankan trigger `handle_new_user` dari farming 2 kuota gratis lewat
--    +alias, variasi titik Gmail, dan domain temp-mail.
-- ============================================================================

-- 1. Kunci akses langsung client ke `public.tryouts` (semua akses lewat Server/API)
revoke all on table public.tryouts from anon, authenticated;

drop policy if exists "tryouts_select_owner_or_shared" on public.tryouts;
drop policy if exists "tryouts_insert_own" on public.tryouts;
drop policy if exists "tryouts_update_own" on public.tryouts;
drop policy if exists "tryouts_delete_own" on public.tryouts;

-- 2. Trigger defense-in-depth untuk memblokir perubahan kolom sensitif non-service_role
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

-- 3. Atomic RPC `claim_tryout_share` dengan row-level lock (FOR UPDATE)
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

revoke all on function public.claim_tryout_share(uuid, uuid) from public, anon, authenticated;
grant execute on function public.claim_tryout_share(uuid, uuid) to service_role;

-- 4. Anti-farming kuota gratis (+alias, Gmail dot-variants, & temp-mail domains)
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
