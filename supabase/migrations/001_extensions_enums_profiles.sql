-- ============================================================
-- FixMe — Supabase migration 001
-- Extensions, enums, profiles, platform settings (structure)
-- ============================================================
-- What this migration does:
--   * Enables PostGIS (geography / nearby search) and pgcrypto
--     (gen_random_uuid()).
--   * Creates the enums used across the whole schema.
--   * Creates public.profiles (one row per Supabase Auth user,
--     role client / technician / admin — NO Commercial role).
--   * Creates public.platform_settings (key/value store). The
--     SEED ROWS are inserted in migration 006; the table is
--     created here so the functions in migration 005 can
--     reference it.
--   * Creates the shared set_updated_at() trigger function.
--
-- Run in the Supabase SQL Editor, in order 001 -> 006.
-- Currency everywhere: MAD (DH), numeric(10,2).
-- ============================================================

create extension if not exists postgis;
create extension if not exists pgcrypto;

-- ---------- Enums ----------

create type user_role as enum ('client', 'technician', 'admin');

create type account_status as enum ('active', 'suspended', 'banned');

create type availability_status as enum ('online', 'offline', 'busy');

create type verification_status as enum ('pending', 'approved', 'rejected');

create type verification_decision as enum ('approved', 'rejected');

create type request_status as enum (
  'pending', 'searching', 'offers_received', 'offer_accepted',
  'in_progress', 'completed', 'cancelled', 'disputed'
);

create type offer_status as enum (
  'pending', 'accepted', 'rejected', 'withdrawn', 'expired'
);

create type report_status as enum (
  'open', 'under_review', 'resolved', 'dismissed'
);

create type wallet_transaction_type as enum (
  'recharge', 'commission', 'adjustment'
);

create type recharge_status as enum ('pending', 'approved', 'rejected');

create type recharge_payment_method as enum ('cash', 'bank_transfer');

-- ---------- Shared trigger function ----------

-- Keeps updated_at current on every UPDATE. Applied to each
-- table that carries an updated_at column (see its migration).
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------- Profiles ----------

-- One row per auth.users row. Created by the backend after
-- Supabase Auth signup (service role), never directly by the
-- client for another user (see RLS in migration 006).
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role user_role not null default 'client',
  full_name text not null,
  phone text,
  avatar_url text,
  account_status account_status not null default 'active',
  email_verified boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- NULL phones are allowed many times (Postgres treats NULLs
  -- in a unique constraint as distinct); a non-NULL phone may
  -- belong to only one profile.
  constraint profiles_phone_unique unique (phone)
);

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- ---------- Platform settings (structure; seeded in 006) ----------

-- Admin-configurable settings. The backend reads these at
-- request time (short cache); changing a value needs no
-- redeploy. Only admins may write (RLS, migration 006) and
-- every change is logged in admin_activity_logs.
-- Keys seeded in 006:
--   nearby_min_technicians (3), nearby_radii_km ([5,10,25,50]),
--   min_wallet_balance_dh (30), min_recharge_dh (30),
--   commission_rate (0.05), offer_expiry_hours (24).
create table public.platform_settings (
  key text primary key,
  value jsonb not null,
  description text,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);

create trigger platform_settings_set_updated_at
  before update on public.platform_settings
  for each row execute function public.set_updated_at();
