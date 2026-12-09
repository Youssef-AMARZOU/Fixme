-- ============================================================
-- FixMe — Supabase migration 003
-- Repair requests, request images, offers
-- ============================================================
-- What this migration does:
--   * repair_requests: the core entity. Status is an enum;
--     transitions are enforced by a database trigger
--     (validate_request_status_transition) IN ADDITION to the
--     backend state machine, so no code path can move a request
--     illegally (e.g. completed -> pending).
--   * Two-party completion: a request may become 'completed'
--     only when final_price is set AND both the client and the
--     technician have confirmed it (final_price_confirmed_by_*).
--     The commission is then charged exactly once by the
--     charge_commission() function in migration 005.
--   * request_images: image metadata only; the files live in
--     the private 'request-images' Supabase Storage bucket.
--   * offers: price + estimated duration, 24h expiry by default
--     (from platform_settings.offer_expiry_hours), and a unique
--     partial index so a technician can have only ONE pending
--     offer per request.
--
-- Indexes for these tables are added in migration 006.
-- ============================================================

-- ---------- Repair requests ----------

create table public.repair_requests (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles (id) on delete cascade,
  device_type text not null,
  device_model text,
  problem_description text not null,
  location geography (Point, 4326),
  status request_status not null default 'pending',
  -- Final price (MAD). Set by the technician when proposing
  -- completion; must be confirmed by BOTH parties before the
  -- request can become 'completed'.
  final_price numeric(10, 2) check (final_price is null or final_price > 0),
  final_price_proposed_by uuid references public.profiles (id) on delete set null,
  completion_proposed_at timestamptz,
  final_price_confirmed_by_client_at timestamptz,
  final_price_confirmed_by_technician_at timestamptz,
  accepted_offer_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- Status transition guard ----------

-- Allowed transitions (approved workflow):
--   pending         -> searching, cancelled
--   searching       -> offers_received, cancelled
--   offers_received -> offer_accepted, cancelled
--   offer_accepted  -> in_progress, cancelled, disputed
--   in_progress     -> completed, cancelled, disputed
--   completed       -> disputed            (terminal otherwise)
--   disputed        -> in_progress, cancelled
--   cancelled       -> (terminal)
-- Same-status updates (e.g. editing a description) are allowed.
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

  allowed := case old.status
    when 'pending'         then new.status in ('searching', 'cancelled')
    when 'searching'       then new.status in ('offers_received', 'cancelled')
    when 'offers_received' then new.status in ('offer_accepted', 'cancelled')
    when 'offer_accepted'  then new.status in ('in_progress', 'cancelled', 'disputed')
    when 'in_progress'     then new.status in ('completed', 'cancelled', 'disputed')
    when 'completed'       then new.status in ('disputed')
    when 'disputed'        then new.status in ('in_progress', 'cancelled')
    when 'cancelled'       then false
    else false
  end;

  if not allowed then
    raise exception 'invalid repair request status transition: % -> %', old.status, new.status;
  end if;

  if new.status = 'offer_accepted' and new.accepted_offer_id is null then
    raise exception 'offer_accepted requires accepted_offer_id';
  end if;

  if new.status = 'completed' then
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

create trigger repair_requests_validate_status
  before update of status on public.repair_requests
  for each row execute function public.validate_request_status_transition();

create trigger repair_requests_set_updated_at
  before update on public.repair_requests
  for each row execute function public.set_updated_at();

-- ---------- Request images ----------

create table public.request_images (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.repair_requests (id) on delete cascade,
  storage_path text not null,
  created_at timestamptz not null default now()
);

-- ---------- Offers ----------

create table public.offers (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.repair_requests (id) on delete cascade,
  technician_id uuid not null references public.profiles (id) on delete cascade,
  price numeric(10, 2) not null check (price > 0),
  estimated_duration_minutes integer check (estimated_duration_minutes is null or estimated_duration_minutes > 0),
  message text,
  status offer_status not null default 'pending',
  -- Offers expire 24 hours after creation (offer_expiry_hours
  -- setting). Expired offers are marked by expire_offers()
  -- in migration 005 (backend job / checked on read).
  expires_at timestamptz not null default (now() + interval '24 hours'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger offers_set_updated_at
  before update on public.offers
  for each row execute function public.set_updated_at();

-- One ACTIVE (pending) offer per technician per request.
-- A technician may re-offer only after their previous offer was
-- accepted, rejected, withdrawn or expired.
create unique index offers_one_pending_per_technician_per_request
  on public.offers (request_id, technician_id)
  where status = 'pending';

-- repair_requests.accepted_offer_id points at offers, which
-- points back at repair_requests, so the FK is added after both
-- tables exist.
alter table public.repair_requests
  add constraint repair_requests_accepted_offer_fk
  foreign key (accepted_offer_id) references public.offers (id) on delete set null;
