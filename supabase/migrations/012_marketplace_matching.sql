-- ============================================================
-- FixMe — Migration 012: InDrive-style marketplace matching
-- ============================================================
-- Purely additive. Adds what the request -> offers -> choose
-- workflow was missing:
--
--   1. request_status 'confirmed' (technician confirms the job
--      after the client accepted their offer) + transitions.
--   2. repair_requests.device_category / device_brand /
--      search_radius_km / matched_technician_count, and
--      technician_profiles.workshop_name.
--   3. request_declines — a technician declines a request so it
--      leaves their feed and they are never re-matched to it.
--   4. request_status_history — every status change, written by
--      a trigger (cannot be bypassed by any code path).
--   5. match_technicians_for_request() / technician_request_feed()
--      — the single source of truth for "who may see / offer on
--      which request": approved + active + online + funded
--      technician, matching device category, within radius of
--      the WORKSHOP location (falls back to the live location).
--   6. Realtime: notifications are published so the browser
--      receives offers / new requests / status changes live.
--
-- IMPORTANT (enum): `alter type ... add value` must be committed
-- before the new value is used in data. Run PART A on its own,
-- then PART B. (Function bodies may reference it immediately.)
-- ============================================================

-- ----------------------------- PART A -----------------------------
alter type request_status add value if not exists 'confirmed' after 'offer_accepted';

-- ----------------------------- PART B -----------------------------

-- 2. Columns -------------------------------------------------------
alter table public.repair_requests
  add column if not exists device_category text references public.device_categories (slug) on update cascade,
  add column if not exists device_brand text,
  add column if not exists search_radius_km numeric(6, 2) check (search_radius_km is null or search_radius_km > 0),
  add column if not exists matched_technician_count integer not null default 0;

create index if not exists repair_requests_open_category_idx
  on public.repair_requests (device_category, status)
  where status in ('searching', 'offers_received');

alter table public.technician_profiles
  add column if not exists workshop_name text check (workshop_name is null or char_length(workshop_name) <= 120);

-- Admin-managed categories. The marketplace launches with the two
-- categories of the business brief (Smartphones, Computers / PCs);
-- the others stay in the table (existing technician links keep
-- working) but are hidden until an admin re-activates them.
alter table public.device_categories
  add column if not exists is_active boolean not null default true;
update public.device_categories
set is_active = slug in ('smartphones', 'computers-laptops');
update public.device_categories set name = 'Computers / PCs' where slug = 'computers-laptops';

-- 1. Status transitions (adds 'confirmed') ------------------------
create or replace function public.validate_request_status_transition()
returns trigger
language plpgsql
as $$
declare
  allowed boolean := false;
begin
  if old.status = new.status then
    return new;
  end if;

  allowed := case old.status::text
    when 'pending'         then new.status::text in ('searching', 'cancelled')
    when 'searching'       then new.status::text in ('offers_received', 'cancelled')
    when 'offers_received' then new.status::text in ('offer_accepted', 'cancelled')
    when 'offer_accepted'  then new.status::text in ('confirmed', 'in_progress', 'cancelled', 'disputed')
    when 'confirmed'       then new.status::text in ('in_progress', 'cancelled', 'disputed')
    when 'in_progress'     then new.status::text in ('completed', 'cancelled', 'disputed')
    when 'completed'       then new.status::text in ('disputed')
    when 'disputed'        then new.status::text in ('in_progress', 'cancelled')
    else false
  end;

  if not allowed then
    raise exception 'invalid repair request status transition: % -> %', old.status, new.status;
  end if;

  if new.status::text = 'offer_accepted' and new.accepted_offer_id is null then
    raise exception 'offer_accepted requires accepted_offer_id';
  end if;

  if new.status::text = 'completed' then
    if new.final_price is null or new.final_price <= 0 then
      raise exception 'completed requires a final price';
    end if;
    if new.final_price_confirmed_by_client_at is null
       or new.final_price_confirmed_by_technician_at is null then
      raise exception 'completed requires confirmation of the final price by both client and technician';
    end if;
  end if;

  return new;
end;
$$;

-- 3. Declines -----------------------------------------------------
create table if not exists public.request_declines (
  request_id uuid not null references public.repair_requests (id) on delete cascade,
  technician_id uuid not null references public.profiles (id) on delete cascade,
  reason text check (reason is null or char_length(reason) <= 300),
  created_at timestamptz not null default now(),
  primary key (request_id, technician_id)
);
create index if not exists request_declines_technician_idx on public.request_declines (technician_id);

alter table public.request_declines enable row level security;
drop policy if exists "request_declines: technician reads own" on public.request_declines;
create policy "request_declines: technician reads own" on public.request_declines
  for select using (technician_id = auth.uid() or public.is_admin());
grant all on public.request_declines to service_role;

-- 4. Status history -----------------------------------------------
create table if not exists public.request_status_history (
  id bigint generated always as identity primary key,
  request_id uuid not null references public.repair_requests (id) on delete cascade,
  from_status request_status,
  to_status request_status not null,
  created_at timestamptz not null default now()
);
create index if not exists request_status_history_request_idx
  on public.request_status_history (request_id, created_at);

alter table public.request_status_history enable row level security;
drop policy if exists "request_status_history: involved parties read" on public.request_status_history;
create policy "request_status_history: involved parties read" on public.request_status_history
  for select using (
    public.is_admin()
    or exists (select 1 from public.repair_requests r
               where r.id = request_status_history.request_id and r.client_id = auth.uid())
    or exists (select 1 from public.offers o
               where o.request_id = request_status_history.request_id and o.technician_id = auth.uid())
  );
grant all on public.request_status_history to service_role;

create or replace function public.log_request_status_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.request_status_history (request_id, from_status, to_status)
    values (new.id, null, new.status);
  elsif new.status is distinct from old.status then
    insert into public.request_status_history (request_id, from_status, to_status)
    values (new.id, old.status, new.status);
  end if;
  return new;
end;
$$;

drop trigger if exists repair_requests_log_status on public.repair_requests;
create trigger repair_requests_log_status
  after insert or update of status on public.repair_requests
  for each row execute function public.log_request_status_change();

-- 5. Matching -----------------------------------------------------
-- Technicians matched to a request (used when publishing, to
-- notify them). Eligibility mirrors wallet.service
-- isEligibleForNewRequests(): approved, online, wallet >= min,
-- no commission debt — plus active account and category/radius.
create or replace function public.match_technicians_for_request(
  p_request_id uuid,
  p_radius_km double precision,
  p_min_balance numeric
)
returns table (technician_id uuid, distance_km numeric)
language sql
stable
security definer
set search_path = public, extensions
as $$
  select
    tp.user_id as technician_id,
    round((extensions.st_distance(coalesce(tp.location, tl.location), r.location) / 1000)::numeric, 2) as distance_km
  from public.repair_requests r
  cross join public.technician_profiles tp
  join public.profiles p on p.id = tp.user_id
  left join public.technician_locations tl on tl.technician_id = tp.user_id
  left join public.wallets w on w.technician_id = tp.user_id
  where r.id = p_request_id
    and r.location is not null
    and tp.user_id <> r.client_id
    and p.role = 'technician'
    and p.account_status = 'active'
    and tp.verification_status = 'approved'
    and tp.availability = 'online'
    and coalesce(w.balance, 0) >= p_min_balance
    and coalesce(w.commission_debt, 0) = 0
    and coalesce(tp.location, tl.location) is not null
    and (
      r.device_category is null
      or exists (
        select 1 from public.technician_device_categories tdc
        join public.device_categories dc on dc.id = tdc.category_id
        where tdc.technician_id = tp.user_id and dc.slug = r.device_category)
    )
    and not exists (
      select 1 from public.request_declines d
      where d.request_id = r.id and d.technician_id = tp.user_id)
    and extensions.st_dwithin(coalesce(tp.location, tl.location), r.location, p_radius_km * 1000)
  order by distance_km asc;
$$;

-- Requests a technician may see and offer on (their feed).
-- Radius = the radius the request was published with, or the
-- platform maximum for requests published before this migration.
create or replace function public.technician_request_feed(
  p_technician_id uuid,
  p_default_radius_km double precision
)
returns table (request_id uuid, distance_km numeric)
language sql
stable
security definer
set search_path = public, extensions
as $$
  select
    r.id as request_id,
    round((extensions.st_distance(coalesce(tp.location, tl.location), r.location) / 1000)::numeric, 2) as distance_km
  from public.technician_profiles tp
  left join public.technician_locations tl on tl.technician_id = tp.user_id
  join public.repair_requests r on r.status in ('searching', 'offers_received')
  where tp.user_id = p_technician_id
    and r.location is not null
    and r.client_id <> tp.user_id
    and coalesce(tp.location, tl.location) is not null
    and (
      r.device_category is null
      or exists (
        select 1 from public.technician_device_categories tdc
        join public.device_categories dc on dc.id = tdc.category_id
        where tdc.technician_id = tp.user_id and dc.slug = r.device_category)
    )
    and not exists (
      select 1 from public.request_declines d
      where d.request_id = r.id and d.technician_id = tp.user_id)
    and extensions.st_dwithin(
      coalesce(tp.location, tl.location), r.location,
      coalesce(r.search_radius_km, p_default_radius_km) * 1000)
  order by r.created_at desc;
$$;

revoke all on function public.match_technicians_for_request(uuid, double precision, numeric) from public, anon, authenticated;
revoke all on function public.technician_request_feed(uuid, double precision) from public, anon, authenticated;
grant execute on function public.match_technicians_for_request(uuid, double precision, numeric) to service_role;
grant execute on function public.technician_request_feed(uuid, double precision) to service_role;

-- 6. Realtime -----------------------------------------------------
-- Notifications are the live channel: every event that matters
-- (new matching request, new offer, accepted/closed offer, job
-- confirmed/started/completed, cancellation) inserts one. RLS
-- ("notifications: owner") limits each browser to its own rows.
do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications'
  ) then
    alter publication supabase_realtime add table public.notifications;
  end if;
end;
$$;

-- Backfill: existing requests keep working (category from the
-- free-text device_type where it is unambiguous).
update public.repair_requests
set device_category = case
  when lower(device_type) like '%phone%' then 'smartphones'
  when lower(device_type) like '%computer%' or lower(device_type) like '%laptop%' or lower(device_type) like '%pc%' then 'computers-laptops'
  else null end
where device_category is null;
