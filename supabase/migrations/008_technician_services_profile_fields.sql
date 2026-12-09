-- ============================================================
-- FixMe — Supabase migration 008
-- Technician services + profile fields + request location text
-- ============================================================
-- What this migration does:
--   * services: technician services/specialties screen
--     (frontend Services screen had NO backend equivalent —
--     migration plan §5.2, decision A: keep the screen).
--     One row per service offered by a technician.
--   * technician_profiles: adds bio + specialties columns
--     (frontend ProfileForm sends them; no Supabase column
--     existed before this migration).
--   * repair_requests: adds location_text (free-text address
--     shown in the UI; coordinates stay in the geography
--     location column — both are kept, neither replaces
--     the other).
--
-- Run in the Supabase SQL Editor after 001-007.
-- ============================================================

-- ---------- Technician profile fields ----------

alter table public.technician_profiles
  add column if not exists bio text,
  add column if not exists specialties text;

-- ---------- Request location text ----------

alter table public.repair_requests
  add column if not exists location_text text;

-- ---------- Services ----------

create table if not exists public.services (
  id uuid primary key default gen_random_uuid(),
  technician_id uuid not null references public.profiles (id) on delete cascade,
  name text not null check (char_length(trim(name)) >= 2),
  device_types text,
  price_from numeric(10, 2) not null default 0 check (price_from >= 0),
  description text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger services_set_updated_at
  before update on public.services
  for each row execute function public.set_updated_at();

create index if not exists services_technician_idx
  on public.services (technician_id, created_at desc);
create index if not exists services_technician_active_idx
  on public.services (technician_id, active);

-- ---------- RLS ----------

alter table public.services enable row level security;

-- Owner manages own services (create/read/update/delete).
create policy "services: owner manages own" on public.services
  for all using (technician_id = auth.uid())
  with check (technician_id = auth.uid());

-- Any signed-in user can read the services of an APPROVED
-- technician (technician detail / landing pages). Phone
-- numbers and wallet data are NOT in this table, so there
-- is nothing sensitive to hide here.
create policy "services: approved technicians are public to signed-in users" on public.services
  for select using (
    exists (select 1 from public.technician_profiles tp
      where tp.user_id = services.technician_id
      and tp.verification_status = 'approved')
    and auth.role() = 'authenticated');

create policy "services: admin reads all" on public.services
  for select using (public.is_admin());

-- ============================================================
-- VERIFY after running:
--   select column_name from information_schema.columns
--     where table_schema = 'public'
--     and table_name in ('technician_profiles', 'repair_requests')
--     and column_name in ('bio', 'specialties', 'location_text');
--   select tablename, rowsecurity from pg_tables
--     where schemaname = 'public' and tablename = 'services';
-- ============================================================
