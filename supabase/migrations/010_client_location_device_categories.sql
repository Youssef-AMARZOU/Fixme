-- ============================================================
-- FixMe — Supabase migration 010
-- Client location + device categories + structured specialties
-- ============================================================
-- What this migration does:
--   * profiles: adds location (PostGIS geography Point),
--     location_text (free-text address) and city, so a client
--     registration can store a REAL location (coordinates from
--     geolocation or a manual map pick), not just a city name.
--     The coordinates are what nearby search uses later.
--   * technician_profiles: adds service_area_km (numeric,
--     >= 0), service_area_text and custom_specialties
--     (text[]). The legacy `specialties` text column is KEPT
--     (backward compatible): the backend keeps writing a
--     comma-joined copy there while the structured joins
--     below become the source of truth.
--   * device_categories: seeded reference table with the six
--     categories from the product brief (smartphones, tablets,
--     computers-laptops, gaming-consoles, smartwatches,
--     other-electronics). Public read: the registration form
--     needs them before the user is signed in.
--   * technician_device_categories: join table (technician x
--     category). RLS mirrors the services policies (008).
--   * specialties: seeded reference table — the per-category
--     specialty lists from the brief. Public read, same reason
--     as device_categories. Smartwatches / Other Electronics
--     have no seeded specialties; custom_specialties covers
--     them.
--   * technician_specialties: join table (technician x
--     specialty). RLS mirrors the services policies (008).
--   * services: a unique index on (technician_id,
--     lower(trim(name))) closes the duplicate-service race
--     the application-level idempotency check in
--     services.service.createService cannot fully close
--     (two concurrent inserts could both pass the SELECT).
--     Exact duplicates are removed first (earliest row kept).
--   * Grants service_role full access to the new tables
--     (migration 009 pattern — 009's default privileges only
--     cover objects created by the role that ran it, so the
--     new tables get an explicit grant here too).
--
-- Run in the Supabase SQL Editor after 001-009.
-- Does NOT delete any existing user data. The dedupe step
-- below only removes exact duplicate service rows (same
-- technician, same name ignoring case/whitespace), keeping
-- the earliest one.
-- ============================================================

-- ---------- Client location on profiles ----------

alter table public.profiles
  add column if not exists location geography (Point, 4326),
  add column if not exists location_text text,
  add column if not exists city text;

create index if not exists profiles_location_gist_idx
  on public.profiles using gist (location);

-- ---------- Technician service area / custom specialties ----------

alter table public.technician_profiles
  add column if not exists service_area_km numeric(10, 2) check (service_area_km >= 0),
  add column if not exists service_area_text text,
  add column if not exists custom_specialties text[] not null default '{}';

-- ---------- Device categories (reference data) ----------

create table if not exists public.device_categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  sort_order int not null
);

insert into public.device_categories (slug, name, sort_order) values
  ('smartphones', 'Smartphones', 1),
  ('tablets', 'Tablets', 2),
  ('computers-laptops', 'Computers & Laptops', 3),
  ('gaming-consoles', 'Gaming Consoles', 4),
  ('smartwatches', 'Smartwatches', 5),
  ('other-electronics', 'Other Electronics', 6)
on conflict (slug) do nothing;

-- ---------- Technician <-> device category join ----------

create table if not exists public.technician_device_categories (
  technician_id uuid not null references public.profiles (id) on delete cascade,
  category_id uuid not null references public.device_categories (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (technician_id, category_id)
);

-- ---------- Specialties (reference data, per category) ----------

create table if not exists public.specialties (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.device_categories (id) on delete cascade,
  name text not null
);

-- Expression unique index (a UNIQUE constraint cannot contain
-- lower(name) inline — that is a syntax error in Postgres).
create unique index if not exists specialties_category_name_unique_idx
  on public.specialties (category_id, lower(name));

insert into public.specialties (category_id, name)
select dc.id, s.name
from public.device_categories dc
join (values
  ('smartphones', 'Screen Replacement'),
  ('smartphones', 'Battery Replacement'),
  ('smartphones', 'Charging Port Repair'),
  ('smartphones', 'Camera Repair'),
  ('smartphones', 'Motherboard Repair'),
  ('smartphones', 'Software Problems'),
  ('tablets', 'Screen Repair'),
  ('tablets', 'Battery Replacement'),
  ('tablets', 'Charging Port Repair'),
  ('tablets', 'Software Repair'),
  ('computers-laptops', 'Hardware Repair'),
  ('computers-laptops', 'Screen Replacement'),
  ('computers-laptops', 'Keyboard Replacement'),
  ('computers-laptops', 'RAM & SSD Upgrade'),
  ('computers-laptops', 'Motherboard Repair'),
  ('computers-laptops', 'Windows Installation'),
  ('computers-laptops', 'Software Troubleshooting'),
  ('gaming-consoles', 'HDMI Port Repair'),
  ('gaming-consoles', 'Overheating Problems'),
  ('gaming-consoles', 'Controller Repair'),
  ('gaming-consoles', 'Hardware Repair')
) as s (slug, name) on s.slug = dc.slug
on conflict (category_id, lower(name)) do nothing;

-- ---------- Technician <-> specialty join ----------

create table if not exists public.technician_specialties (
  technician_id uuid not null references public.profiles (id) on delete cascade,
  specialty_id uuid not null references public.specialties (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (technician_id, specialty_id)
);

-- ---------- Services: close the duplicate-name race ----------

-- Remove exact duplicates first (same technician, same name
-- ignoring case/whitespace), keeping the earliest row, so the
-- unique index below can be created on existing data.
delete from public.services s
using public.services s2
where s.technician_id = s2.technician_id
  and lower(trim(s.name)) = lower(trim(s2.name))
  and s.created_at > s2.created_at;

create unique index if not exists services_technician_name_unique_idx
  on public.services (technician_id, lower(trim(name)));

-- ---------- RLS ----------

alter table public.device_categories enable row level security;
alter table public.specialties enable row level security;
alter table public.technician_device_categories enable row level security;
alter table public.technician_specialties enable row level security;

-- Reference data is public: the registration form reads it
-- before the user is signed in, and it contains no personal
-- data at all.
drop policy if exists "device_categories: public read" on public.device_categories;
create policy "device_categories: public read" on public.device_categories
  for select using (true);
drop policy if exists "specialties: public read" on public.specialties;
create policy "specialties: public read" on public.specialties
  for select using (true);

-- Owner manages own category/specialty selections.
drop policy if exists "technician_device_categories: owner manages own" on public.technician_device_categories;
create policy "technician_device_categories: owner manages own" on public.technician_device_categories
  for all using (technician_id = auth.uid())
  with check (technician_id = auth.uid());
drop policy if exists "technician_specialties: owner manages own" on public.technician_specialties;
create policy "technician_specialties: owner manages own" on public.technician_specialties
  for all using (technician_id = auth.uid())
  with check (technician_id = auth.uid());

-- Any signed-in user can read the selections of an APPROVED
-- technician (technician detail / landing pages) — mirrors
-- the services policy in migration 008.
drop policy if exists "technician_device_categories: approved technicians are public to signed-in users" on public.technician_device_categories;
create policy "technician_device_categories: approved technicians are public to signed-in users"
  on public.technician_device_categories
  for select using (
    exists (select 1 from public.technician_profiles tp
      where tp.user_id = technician_device_categories.technician_id
      and tp.verification_status = 'approved')
    and auth.role() = 'authenticated');
drop policy if exists "technician_specialties: approved technicians are public to signed-in users" on public.technician_specialties;
create policy "technician_specialties: approved technicians are public to signed-in users"
  on public.technician_specialties
  for select using (
    exists (select 1 from public.technician_profiles tp
      where tp.user_id = technician_specialties.technician_id
      and tp.verification_status = 'approved')
    and auth.role() = 'authenticated');

drop policy if exists "technician_device_categories: admin reads all" on public.technician_device_categories;
create policy "technician_device_categories: admin reads all" on public.technician_device_categories
  for select using (public.is_admin());
drop policy if exists "technician_specialties: admin reads all" on public.technician_specialties;
create policy "technician_specialties: admin reads all" on public.technician_specialties
  for select using (public.is_admin());

-- ---------- Service-role grants (migration 009 pattern) ----------

grant all on public.device_categories to service_role;
grant all on public.specialties to service_role;
grant all on public.technician_device_categories to service_role;
grant all on public.technician_specialties to service_role;

-- ============================================================
-- VERIFY after running:
--   select column_name from information_schema.columns
--     where table_schema = 'public' and table_name = 'profiles'
--     and column_name in ('location', 'location_text', 'city');
--   select column_name from information_schema.columns
--     where table_schema = 'public' and table_name = 'technician_profiles'
--     and column_name in ('service_area_km', 'service_area_text', 'custom_specialties');
--   select slug from public.device_categories order by sort_order;
--   select count(*) from public.specialties;  -- expect 21
--   select tablename, rowsecurity from pg_tables
--     where schemaname = 'public'
--     and tablename in ('device_categories', 'specialties',
--       'technician_device_categories', 'technician_specialties');
--   select indexname from pg_indexes
--     where schemaname = 'public'
--     and indexname = 'services_technician_name_unique_idx';
-- ============================================================
