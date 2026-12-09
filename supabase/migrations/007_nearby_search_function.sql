-- ============================================================
-- FixMe — Supabase migration 007
-- Nearby-technician search function (PostGIS)
-- ============================================================
-- What this migration does:
--   * Adds public.search_nearby_technicians(lat, lng, radius,
--     min_balance): returns eligible technicians within the
--     radius, ordered by distance. Eligible = verification
--     approved + availability online + location online +
--     wallet balance >= min balance + commission_debt = 0.
--   * Called by the backend (service role) in
--     technicians.service.ts searchNearby(), once per radius in
--     the progressive expansion 5 -> 10 -> 25 -> 50 km.
--
-- NOTE (fixed 2026-12-09): the original file set search_path = public
-- only, which hides the `extensions` schema where Supabase installs
-- PostGIS, so `geography` did not exist inside the function
-- (error 42704). The function now uses search_path = public, extensions
-- and schema-qualified PostGIS calls.
-- NOTE: the backend falls back to a bounding-box + haversine
-- search if this function has not been applied yet, so 007 is
-- optional for a first smoke test but REQUIRED for the
-- production PostGIS path. Run it in the Supabase SQL Editor
-- after 001-006, like the earlier migrations.
-- ============================================================

create or replace function public.search_nearby_technicians(
  p_latitude double precision,
  p_longitude double precision,
  p_radius_meters double precision,
  p_min_balance numeric
)
returns table (
  technician_id uuid,
  full_name text,
  city text,
  availability availability_status,
  distance_km numeric,
  rating_avg numeric,
  review_count bigint
)
language sql
stable
security definer
set search_path = public, extensions
as $$
  select
    tp.user_id as technician_id,
    p.full_name,
    tp.city,
    tp.availability,
    round((extensions.st_distance(tl.location, extensions.st_setsrid(extensions.st_makepoint(p_longitude, p_latitude), 4326)::geography) / 1000)::numeric, 2) as distance_km,
    (select round(avg(r.rating)::numeric, 1) from public.reviews r where r.technician_id = tp.user_id) as rating_avg,
    (select count(*) from public.reviews r where r.technician_id = tp.user_id) as review_count
  from public.technician_locations tl
  join public.technician_profiles tp on tp.user_id = tl.technician_id
  join public.profiles p on p.id = tp.user_id
  left join public.wallets w on w.technician_id = tp.user_id
  where tl.is_online = true
    and tp.verification_status = 'approved'
    and tp.availability = 'online'
    and coalesce(w.balance, 0) >= p_min_balance
    and coalesce(w.commission_debt, 0) = 0
    and extensions.st_dwithin(tl.location, extensions.st_setsrid(extensions.st_makepoint(p_longitude, p_latitude), 4326)::geography, p_radius_meters)
  order by distance_km asc;
$$;

-- Verify after running:
--   select * from public.search_nearby_technicians(33.5731, -7.5898, 5000, 30);
-- (Returns 0 rows on an empty database — that is expected.)
