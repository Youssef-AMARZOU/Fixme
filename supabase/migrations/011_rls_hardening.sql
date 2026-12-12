-- ============================================================
-- FixMe — Supabase migration 011
-- RLS hardening: fix policy recursion + protect privileged
-- columns from direct client writes
-- ============================================================
-- Run in the Supabase SQL Editor after 001-010.
-- Safe to re-run (idempotent). Changes NO data.
--
-- PART A — RLS infinite recursion (bug in migration 006)
--   "requests: involved technician reads" (on repair_requests)
--   queries offers, and "offers: client reads offers on own
--   requests" (on offers) queries repair_requests. Each policy
--   triggers the other, so Postgres rejects every client-role
--   query that touches either table with
--     ERROR 42P17: infinite recursion detected in policy for
--     relation "repair_requests"
--   This breaks any direct (anon-key) read of requests / offers
--   / request images and Supabase Realtime subscriptions on
--   them. The backend (service_role, bypasses RLS) was not
--   affected, which is why it went unnoticed.
--   Fix: the cross-table checks move into SECURITY DEFINER
--   helper functions, which read the other table without
--   re-entering its policies. Access rules are unchanged.
--
-- PART B — privileged columns
-- WHY
--   Several RLS policies in migration 006 are `FOR ALL` on the
--   caller's own rows (profiles, technician_profiles,
--   repair_requests, offers, reports) and recharge_requests has
--   an INSERT policy with no column restriction. The Supabase
--   anon key is public (it ships in the frontend), so any
--   signed-in user who talks to PostgREST directly — bypassing
--   the FixMe backend — could, for their own rows:
--     * profiles:            set role = 'admin'  (privilege escalation),
--                            un-suspend themselves, fake email_verified
--     * technician_profiles: set verification_status = 'approved'
--                            (skip admin verification)
--     * repair_requests:     insert a request already 'completed' with an
--                            arbitrary final_price and someone else's
--                            accepted_offer_id, then call the backend's
--                            /complete to bill that technician a commission
--     * offers:              offer without being eligible (unverified,
--                            no wallet balance), or self-mark 'accepted'
--     * recharge_requests:   insert a row already 'approved'
--     * reports:             mark their own report 'resolved'
--   approve_recharge() also trusts a p_admin_id argument and,
--   like the other money functions, was executable by anon /
--   authenticated through /rest/v1/rpc.
--
--   Whether this is exploitable today depends on the table
--   GRANTs of this project (migration 009 suggests the default
--   grants were not applied), but RLS must not be the only
--   thing standing between a user and the admin role.
--
-- WHAT
--   1. BEFORE INSERT/UPDATE triggers that, for the client API
--      roles only (anon / authenticated), reject or reset the
--      privileged columns. The backend uses the service_role
--      key and the SQL editor runs as postgres: neither is
--      affected, so every backend flow keeps working unchanged.
--   2. Direct client INSERTs into offers are refused (offers
--      must go through the API, which checks eligibility).
--   3. EXECUTE on the money / offer functions is revoked from
--      PUBLIC, anon and authenticated; service_role keeps it.
-- ============================================================

-- ============================================================
-- PART A — RLS recursion fix
-- ============================================================

-- True when the signed-in user owns the repair request.
create or replace function public.is_request_owner(p_request_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.repair_requests r
    where r.id = p_request_id and r.client_id = auth.uid());
$$;

-- True when the signed-in user owns a COMPLETED repair request.
create or replace function public.is_completed_request_owner(p_request_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.repair_requests r
    where r.id = p_request_id and r.client_id = auth.uid() and r.status = 'completed');
$$;

-- True when the signed-in technician has an offer on the request.
create or replace function public.has_offer_on_request(p_request_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.offers o
    where o.request_id = p_request_id and o.technician_id = auth.uid());
$$;

-- Policies call these for every role that queries the tables,
-- anon included; they only ever answer about auth.uid() (false
-- for an anonymous caller), so granting them leaks nothing.
grant execute on function public.is_request_owner(uuid) to anon, authenticated, service_role;
grant execute on function public.is_completed_request_owner(uuid) to anon, authenticated, service_role;
grant execute on function public.has_offer_on_request(uuid) to anon, authenticated, service_role;

-- Same rules as migration 006, without the cross-table subqueries.
drop policy if exists "requests: involved technician reads" on public.repair_requests;
create policy "requests: involved technician reads" on public.repair_requests
  for select using (public.has_offer_on_request(id));

drop policy if exists "offers: client reads offers on own requests" on public.offers;
create policy "offers: client reads offers on own requests" on public.offers
  for select using (public.is_request_owner(request_id));

drop policy if exists "request_images: owner manages" on public.request_images;
create policy "request_images: owner manages" on public.request_images
  for all using (public.is_request_owner(request_id))
  with check (public.is_request_owner(request_id));

drop policy if exists "request_images: involved parties read" on public.request_images;
create policy "request_images: involved parties read" on public.request_images
  for select using (public.is_admin() or public.has_offer_on_request(request_id));

drop policy if exists "reviews: client inserts own" on public.reviews;
create policy "reviews: client inserts own" on public.reviews
  for insert with check (
    client_id = auth.uid() and public.is_completed_request_owner(request_id));

-- ============================================================
-- PART B — privileged columns
-- ============================================================

-- ---------- Helper ----------

create or replace function public.is_client_api_role()
returns boolean
language sql
stable
as $$
  select current_user in ('anon', 'authenticated');
$$;

-- ---------- profiles ----------

create or replace function public.guard_profiles_privileged_columns()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if not public.is_client_api_role() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.role = 'admin' then
      raise exception 'admin accounts cannot be created from the client'
        using errcode = '42501';
    end if;
    new.account_status := 'active';
    new.email_verified := false;
    return new;
  end if;

  if new.id is distinct from old.id
     or new.role is distinct from old.role
     or new.account_status is distinct from old.account_status
     or new.email_verified is distinct from old.email_verified then
    raise exception 'role, account status and verification flags can only be changed by FixMe'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_guard_privileged_columns on public.profiles;
create trigger profiles_guard_privileged_columns
  before insert or update on public.profiles
  for each row execute function public.guard_profiles_privileged_columns();

-- ---------- technician_profiles ----------

create or replace function public.guard_technician_profiles_privileged_columns()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if not public.is_client_api_role() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.verification_status := 'pending';
    new.verified_at := null;
    new.verified_by := null;
    return new;
  end if;

  if new.user_id is distinct from old.user_id
     or new.verification_status is distinct from old.verification_status
     or new.verified_at is distinct from old.verified_at
     or new.verified_by is distinct from old.verified_by then
    raise exception 'technician verification can only be changed by an admin'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists technician_profiles_guard_privileged_columns on public.technician_profiles;
create trigger technician_profiles_guard_privileged_columns
  before insert or update on public.technician_profiles
  for each row execute function public.guard_technician_profiles_privileged_columns();

-- ---------- repair_requests ----------

create or replace function public.guard_repair_requests_privileged_columns()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if not public.is_client_api_role() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    -- A new request always starts clean, whatever was sent.
    new.status := 'pending';
    new.accepted_offer_id := null;
    new.final_price := null;
    new.final_price_proposed_by := null;
    new.completion_proposed_at := null;
    new.final_price_confirmed_by_client_at := null;
    new.final_price_confirmed_by_technician_at := null;
    return new;
  end if;

  if new.client_id is distinct from old.client_id
     or new.accepted_offer_id is distinct from old.accepted_offer_id
     or new.final_price is distinct from old.final_price
     or new.final_price_proposed_by is distinct from old.final_price_proposed_by
     or new.completion_proposed_at is distinct from old.completion_proposed_at
     or new.final_price_confirmed_by_client_at is distinct from old.final_price_confirmed_by_client_at
     or new.final_price_confirmed_by_technician_at is distinct from old.final_price_confirmed_by_technician_at then
    raise exception 'offer acceptance and completion can only happen through the FixMe API'
      using errcode = '42501';
  end if;

  -- The owner may cancel their own request directly; every
  -- other status change goes through the API.
  if new.status is distinct from old.status and new.status <> 'cancelled' then
    raise exception 'request status can only be changed through the FixMe API'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists repair_requests_guard_privileged_columns on public.repair_requests;
create trigger repair_requests_guard_privileged_columns
  before insert or update on public.repair_requests
  for each row execute function public.guard_repair_requests_privileged_columns();

-- ---------- offers ----------

create or replace function public.guard_offers_privileged_columns()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if not public.is_client_api_role() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    -- The API checks eligibility (verified, online, wallet
    -- balance, no debt) and request status before an offer.
    raise exception 'offers must be submitted through the FixMe API'
      using errcode = '42501';
  end if;

  if new.request_id is distinct from old.request_id
     or new.technician_id is distinct from old.technician_id
     or new.expires_at is distinct from old.expires_at then
    raise exception 'offer request, technician and expiry cannot be changed'
      using errcode = '42501';
  end if;

  if new.status is distinct from old.status
     and not (old.status = 'pending' and new.status = 'withdrawn') then
    raise exception 'offer status can only be changed through the FixMe API'
      using errcode = '42501';
  end if;

  if old.status <> 'pending'
     and (new.price is distinct from old.price
          or new.estimated_duration_minutes is distinct from old.estimated_duration_minutes) then
    raise exception 'only a pending offer can be edited'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists offers_guard_privileged_columns on public.offers;
create trigger offers_guard_privileged_columns
  before insert or update on public.offers
  for each row execute function public.guard_offers_privileged_columns();

-- ---------- recharge_requests ----------

create or replace function public.guard_recharge_requests_privileged_columns()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if not public.is_client_api_role() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.status := 'pending';
    new.reviewed_by := null;
    new.reviewed_at := null;
    new.review_reason := null;
    return new;
  end if;

  -- RLS grants no UPDATE on recharges to clients; refuse anyway.
  raise exception 'recharge requests can only be reviewed by an admin'
    using errcode = '42501';
end;
$$;

drop trigger if exists recharge_requests_guard_privileged_columns on public.recharge_requests;
create trigger recharge_requests_guard_privileged_columns
  before insert or update on public.recharge_requests
  for each row execute function public.guard_recharge_requests_privileged_columns();

-- ---------- reports ----------

create or replace function public.guard_reports_privileged_columns()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if not public.is_client_api_role() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.status := 'open';
    new.admin_decision := null;
    new.decided_by := null;
    new.decided_at := null;
    return new;
  end if;

  if new.reporter_id is distinct from old.reporter_id
     or new.reported_technician_id is distinct from old.reported_technician_id
     or new.status is distinct from old.status
     or new.admin_decision is distinct from old.admin_decision
     or new.decided_by is distinct from old.decided_by
     or new.decided_at is distinct from old.decided_at then
    raise exception 'report decisions can only be made by an admin'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists reports_guard_privileged_columns on public.reports;
create trigger reports_guard_privileged_columns
  before insert or update on public.reports
  for each row execute function public.guard_reports_privileged_columns();

-- ---------- Money / offer functions: backend only ----------
-- The backend calls these with the service_role key. Nobody
-- else may call them through /rest/v1/rpc.

revoke execute on function public.accept_offer(uuid, uuid, uuid) from public, anon, authenticated;
revoke execute on function public.charge_commission(uuid) from public, anon, authenticated;
revoke execute on function public.approve_recharge(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.expire_offers() from public, anon, authenticated;

grant execute on function public.accept_offer(uuid, uuid, uuid) to service_role;
grant execute on function public.charge_commission(uuid) to service_role;
grant execute on function public.approve_recharge(uuid, uuid) to service_role;
grant execute on function public.expire_offers() to service_role;

-- ============================================================
-- VERIFY (run after applying; expected results in comments)
-- ============================================================
-- 0) No more policy recursion — as a signed-in user this now
--    returns rows (or zero rows) instead of ERROR 42P17:
--   begin;
--   set local role authenticated;
--   select count(*) from public.repair_requests;
--   select count(*) from public.offers;
--   rollback;
--
-- 1) Triggers exist (expect 6 rows):
--   select tgname from pg_trigger
--   where tgname like '%guard_privileged_columns';
--
-- 2) Clients can no longer execute the money functions
--    (expect false for every row):
--   select p.proname, has_function_privilege('authenticated', p.oid, 'execute') as authenticated_can_execute
--   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--   where n.nspname = 'public'
--     and p.proname in ('accept_offer', 'charge_commission', 'approve_recharge', 'expire_offers');
--
-- 3) Simulate a signed-in user trying to become admin
--    (expect: ERROR role, account status and verification flags ...):
--   begin;
--   set local role authenticated;
--   update public.profiles set role = 'admin'
--     where id = (select id from public.profiles limit 1);
--   rollback;
--
-- 4) The backend is unaffected: as service_role the same update
--    is allowed (rolled back here):
--   begin;
--   set local role service_role;
--   update public.profiles set role = role
--     where id = (select id from public.profiles limit 1);
--   rollback;
-- ============================================================
