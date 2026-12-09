-- ============================================================
-- FixMe — Supabase migration 002
-- Technician profiles, locations, verification history
-- ============================================================
-- What this migration does:
--   * technician_profiles: one row per technician, with phone,
--     address, PostGIS geography location, availability and
--     verification status. New technicians are 'pending' and
--     cannot receive requests until an admin approves them.
--   * technician_verifications: append-only history of every
--     admin verification decision (including in-person visit
--     notes). Decisions are never overwritten.
--   * technician_locations: ONE current row per technician
--     (upserted on each location heartbeat), with a PostGIS
--     geography point used by the nearby-technician search.
--
-- Indexes for these tables are added in migration 006.
-- ============================================================

-- ---------- Technician profiles ----------

create table public.technician_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles (id) on delete cascade,
  phone text not null,
  address text,
  city text,
  location geography (Point, 4326),
  availability availability_status not null default 'offline',
  verification_status verification_status not null default 'pending',
  verified_at timestamptz,
  verified_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger technician_profiles_set_updated_at
  before update on public.technician_profiles
  for each row execute function public.set_updated_at();

-- ---------- Verification history (append-only) ----------

create table public.technician_verifications (
  id uuid primary key default gen_random_uuid(),
  technician_id uuid not null references public.profiles (id) on delete cascade,
  admin_id uuid not null references public.profiles (id) on delete cascade,
  decision verification_decision not null,
  reason text,
  visit_notes text,
  created_at timestamptz not null default now()
);

-- ---------- Current technician location ----------

-- Deliberately one row per technician (primary key = the
-- technician), NOT a growing log. The backend upserts this row
-- on each heartbeat / location update. Historical positions are
-- not stored: they are not needed for nearby search and would
-- bloat the table.
create table public.technician_locations (
  technician_id uuid primary key references public.profiles (id) on delete cascade,
  location geography (Point, 4326) not null,
  accuracy_meters numeric(8, 2),
  is_online boolean not null default false,
  updated_at timestamptz not null default now()
);

create trigger technician_locations_set_updated_at
  before update on public.technician_locations
  for each row execute function public.set_updated_at();
