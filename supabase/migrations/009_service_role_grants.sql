-- ============================================================
-- FixMe — Supabase migration 009
-- Service-role table grants
-- ============================================================
-- Why this migration exists:
--   The deployed backend (Render, 2026-12-10) reached the real
--   Supabase project but every query failed with:
--     42501 permission denied for table technician_profiles
--     hint: GRANT SELECT ON public.technician_profiles
--           TO service_role
--   RLS is enabled on every table and service_role bypasses RLS,
--   but a role still needs a table-level GRANT before it can
--   touch a table at all. The tables created by migrations
--   001-008 did not carry a GRANT to service_role, so the
--   backend's service-role client was denied at the table level.
--
--   This grants service_role full access to every current table,
--   sequence and function in public, plus default privileges so
--   future tables created in public are covered too. It does NOT
--   change any RLS policy: anon/authenticated access is still
--   governed by the policies in 006/008.
--
-- Run in the Supabase SQL Editor after 001-008.
-- ============================================================

-- Current objects
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant all on all functions in schema public to service_role;

-- Future objects created in public (by postgres / the migration
-- role) are covered automatically.
alter default privileges in schema public
  grant all on tables to service_role;
alter default privileges in schema public
  grant all on sequences to service_role;
alter default privileges in schema public
  grant all on functions to service_role;

-- ============================================================
-- VERIFY after running:
--   select table_name, privilege_type
--     from information_schema.role_table_grants
--     where grantee = 'service_role'
--       and table_schema = 'public'
--       and table_name = 'technician_profiles';
--   -- should list SELECT, INSERT, UPDATE, DELETE (and more)
-- ============================================================
