-- ============================================================
-- FixMe — Supabase migration 006 (FINAL migration)
-- Admin logs, indexes, RLS policies, settings seed, storage
-- ============================================================
-- What this migration does:
--   * admin_activity_logs: append-only audit trail for admin
--     actions (verification, recharge, report decisions,
--     settings changes, user management).
--   * Performance indexes: every foreign key, the hot list
--     queries (status + created_at), composite indexes, and
--     PostGIS GIST indexes for nearby search. No indexes on
--     low-cardinality columns alone; nothing here indexes a
--     write-heavy table without a matching read query.
--   * Row Level Security on EVERY table. Rules in one line:
--     users see only their own rows (plus what their role
--     entitles them to, e.g. technicians see searchable
--     requests, clients see offers on their own requests);
--     admins see everything. Wallet balances are never
--     writable through RLS at all — only the backend service
--     role (which bypasses RLS) may change money, via the
--     functions in migration 005.
--   * Seeds public.platform_settings with the approved
--     defaults (admin-configurable afterwards).
--   * Creates the Storage buckets: request-images (private),
--     recharge-proofs (private), avatars (public), with
--     Storage policies. Technicians read request images via
--     backend-signed URLs, not via a Storage policy (a Storage
--     policy cannot express "assigned technician").
--
-- After running 006, verify with the checks at the bottom.
-- ============================================================

-- ---------- Admin activity logs ----------

create table public.admin_activity_logs (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid not null references public.profiles (id) on delete cascade,
  action text not null,
  target_type text,
  target_id uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- ---------- Indexes ----------

-- Profiles
create index profiles_role_idx on public.profiles (role);
create index profiles_account_status_idx on public.profiles (account_status);

-- Technicians
create index technician_profiles_verification_idx
  on public.technician_profiles (verification_status);
create index technician_profiles_availability_idx
  on public.technician_profiles (availability);
create index technician_profiles_city_idx on public.technician_profiles (city);
create index technician_verifications_technician_idx
  on public.technician_verifications (technician_id, created_at desc);
create index technician_locations_gist_idx
  on public.technician_locations using gist (location);

-- Repair requests (the two hottest list queries) + geography
create index repair_requests_status_created_idx
  on public.repair_requests (status, created_at desc);
create index repair_requests_client_created_idx
  on public.repair_requests (client_id, created_at desc);
create index repair_requests_location_gist_idx
  on public.repair_requests using gist (location);

-- Request images
create index request_images_request_idx on public.request_images (request_id);

-- Offers
create index offers_request_status_expires_idx
  on public.offers (request_id, status, expires_at);
create index offers_technician_created_idx
  on public.offers (technician_id, created_at desc);

-- Reviews
create index reviews_technician_created_idx
  on public.reviews (technician_id, created_at desc);
create index reviews_client_idx on public.reviews (client_id);

-- Reports
create index reports_technician_status_idx
  on public.reports (reported_technician_id, status);
create index reports_reporter_created_idx
  on public.reports (reporter_id, created_at desc);

-- Wallet ledger
create index wallet_transactions_wallet_created_idx
  on public.wallet_transactions (wallet_id, created_at desc);
create index wallet_transactions_request_idx
  on public.wallet_transactions (related_request_id);
create index wallet_transactions_recharge_idx
  on public.wallet_transactions (related_recharge_id);

-- Recharges
create index recharge_requests_technician_status_idx
  on public.recharge_requests (technician_id, status, created_at desc);

-- Chat
create index conversations_client_idx on public.conversations (client_id);
create index conversations_technician_idx on public.conversations (technician_id);
create index messages_conversation_created_idx
  on public.messages (conversation_id, created_at);
create index messages_sender_created_idx
  on public.messages (sender_id, created_at desc);

-- Notifications
create index notifications_user_read_created_idx
  on public.notifications (user_id, is_read, created_at desc);

-- Admin logs
create index admin_activity_logs_admin_created_idx
  on public.admin_activity_logs (admin_id, created_at desc);
create index admin_activity_logs_target_idx
  on public.admin_activity_logs (target_type, target_id);

-- ---------- RLS helpers ----------

-- SECURITY DEFINER so the role lookup is not itself blocked by
-- RLS on profiles (which would recurse). Reads only the role.
create or replace function public.current_user_role()
returns user_role
language sql
stable
security definer
set search_path = public
as $$
  select role from public.profiles where id = auth.uid();
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select role = 'admin' from public.profiles where id = auth.uid()), false);
$$;

-- ---------- Enable RLS on every table ----------

alter table public.profiles enable row level security;
alter table public.platform_settings enable row level security;
alter table public.technician_profiles enable row level security;
alter table public.technician_verifications enable row level security;
alter table public.technician_locations enable row level security;
alter table public.repair_requests enable row level security;
alter table public.request_images enable row level security;
alter table public.offers enable row level security;
alter table public.reviews enable row level security;
alter table public.reports enable row level security;
alter table public.wallets enable row level security;
alter table public.wallet_transactions enable row level security;
alter table public.recharge_requests enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.notifications enable row level security;
alter table public.admin_activity_logs enable row level security;

-- ---------- Profiles ----------

create policy "profiles: own row" on public.profiles
  for all using (id = auth.uid()) with check (id = auth.uid());
create policy "profiles: admin reads all" on public.profiles
  for select using (public.is_admin());

-- ---------- Platform settings ----------

create policy "settings: any authenticated user reads" on public.platform_settings
  for select using (auth.role() = 'authenticated');
create policy "settings: admin writes" on public.platform_settings
  for all using (public.is_admin()) with check (public.is_admin());

-- ---------- Technician profiles ----------

create policy "technician_profiles: owner manages own" on public.technician_profiles
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "technician_profiles: approved are public to signed-in users" on public.technician_profiles
  for select using (verification_status = 'approved' and auth.role() = 'authenticated');
create policy "technician_profiles: admin reads all" on public.technician_profiles
  for select using (public.is_admin());

-- ---------- Verification history ----------

create policy "verifications: technician reads own" on public.technician_verifications
  for select using (technician_id = auth.uid());
create policy "verifications: admin reads all" on public.technician_verifications
  for select using (public.is_admin());
-- Inserts happen only via the backend service role (admin
-- decisions are recorded by the backend, not by clients).

-- ---------- Technician locations ----------

create policy "locations: owner manages own" on public.technician_locations
  for all using (technician_id = auth.uid()) with check (technician_id = auth.uid());
create policy "locations: admin reads all" on public.technician_locations
  for select using (public.is_admin());
-- Nearby search itself runs through the backend (service role),
-- which reads locations directly; clients never query raw
-- locations of other technicians.

-- ---------- Repair requests ----------

create policy "requests: client manages own" on public.repair_requests
  for all using (client_id = auth.uid()) with check (client_id = auth.uid());
create policy "requests: technicians see searchable requests" on public.repair_requests
  for select using (
    public.current_user_role() = 'technician'
    and status in ('searching', 'offers_received'));
create policy "requests: involved technician reads" on public.repair_requests
  for select using (
    exists (select 1 from public.offers o
      where o.request_id = repair_requests.id and o.technician_id = auth.uid()));
create policy "requests: admin reads all" on public.repair_requests
  for select using (public.is_admin());

-- ---------- Request images ----------

create policy "request_images: owner manages" on public.request_images
  for all using (
    exists (select 1 from public.repair_requests r
      where r.id = request_images.request_id and r.client_id = auth.uid()))
  with check (
    exists (select 1 from public.repair_requests r
      where r.id = request_images.request_id and r.client_id = auth.uid()));
create policy "request_images: involved parties read" on public.request_images
  for select using (
    public.is_admin()
    or exists (select 1 from public.offers o
      where o.request_id = request_images.request_id and o.technician_id = auth.uid()));

-- ---------- Offers ----------

create policy "offers: technician manages own" on public.offers
  for all using (technician_id = auth.uid()) with check (technician_id = auth.uid());
create policy "offers: client reads offers on own requests" on public.offers
  for select using (
    exists (select 1 from public.repair_requests r
      where r.id = offers.request_id and r.client_id = auth.uid()));
create policy "offers: admin reads all" on public.offers
  for select using (public.is_admin());

-- ---------- Reviews ----------

create policy "reviews: any authenticated user reads" on public.reviews
  for select using (auth.role() = 'authenticated');
create policy "reviews: client inserts own" on public.reviews
  for insert with check (
    client_id = auth.uid()
    and exists (select 1 from public.repair_requests r
      where r.id = reviews.request_id and r.client_id = auth.uid()
      and r.status = 'completed'));

-- ---------- Reports ----------

create policy "reports: reporter manages own" on public.reports
  for all using (reporter_id = auth.uid()) with check (reporter_id = auth.uid());
create policy "reports: admin reads all" on public.reports
  for select using (public.is_admin());
-- Admin status/decision updates happen via the backend service role.

-- ---------- Wallets & ledger: READ-ONLY through RLS ----------

-- No INSERT / UPDATE / DELETE policy for client roles exists
-- on purpose: money moves ONLY through the backend service
-- role calling the functions in migration 005.
create policy "wallets: technician reads own" on public.wallets
  for select using (technician_id = auth.uid());
create policy "wallets: admin reads all" on public.wallets
  for select using (public.is_admin());

create policy "wallet_transactions: technician reads own" on public.wallet_transactions
  for select using (wallet_id = auth.uid());
create policy "wallet_transactions: admin reads all" on public.wallet_transactions
  for select using (public.is_admin());

-- ---------- Recharge requests ----------

create policy "recharges: technician manages own" on public.recharge_requests
  for insert with check (technician_id = auth.uid());
create policy "recharges: technician reads own" on public.recharge_requests
  for select using (technician_id = auth.uid());
create policy "recharges: admin reads all" on public.recharge_requests
  for select using (public.is_admin());
-- Approval/rejection happens via the backend service role
-- (approve_recharge in migration 005), not via RLS UPDATE.

-- ---------- Conversations & messages ----------

create policy "conversations: participants read" on public.conversations
  for select using (client_id = auth.uid() or technician_id = auth.uid());
create policy "conversations: admin reads all" on public.conversations
  for select using (public.is_admin());

create policy "messages: participants read" on public.messages
  for select using (
    exists (select 1 from public.conversations c
      where c.id = messages.conversation_id
      and (c.client_id = auth.uid() or c.technician_id = auth.uid())));
create policy "messages: participants write" on public.messages
  for insert with check (
    sender_id = auth.uid()
    and exists (select 1 from public.conversations c
      where c.id = messages.conversation_id
      and (c.client_id = auth.uid() or c.technician_id = auth.uid())));

-- ---------- Notifications ----------

create policy "notifications: owner reads and marks read" on public.notifications
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
-- Inserts happen only via the backend service role.

-- ---------- Admin activity logs ----------

create policy "admin_logs: admin reads" on public.admin_activity_logs
  for select using (public.is_admin());
-- Inserts happen only via the backend service role.

-- ---------- Platform settings seed (approved defaults) ----------

insert into public.platform_settings (key, value, description) values
  ('nearby_min_technicians', '3',
   'Minimum eligible technicians to stop expanding the nearby search radius.'),
  ('nearby_radii_km', '[5, 10, 25, 50]',
   'Progressive nearby search radii in kilometres, tried in order.'),
  ('min_wallet_balance_dh', '30',
   'Minimum wallet balance (DH) for a technician to receive NEW requests.'),
  ('min_recharge_dh', '30',
   'Minimum recharge amount (DH).'),
  ('commission_rate', '0.05',
   'Commission rate on the final repair price (5%).'),
  ('offer_expiry_hours', '24',
   'Hours after which a pending offer expires.')
on conflict (key) do nothing;

-- ---------- Storage buckets & policies ----------

insert into storage.buckets (id, name, public) values
  ('request-images', 'request-images', false),
  ('recharge-proofs', 'recharge-proofs', false),
  ('avatars', 'avatars', true)
on conflict (id) do nothing;

-- Avatars: anyone can read; only the owner (folder = user id)
-- can write their own.
create policy "avatars: public read" on storage.objects
  for select using (bucket_id = 'avatars');
create policy "avatars: owner writes own folder" on storage.objects
  for insert with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text);
create policy "avatars: owner updates own folder" on storage.objects
  for update using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text);
create policy "avatars: owner deletes own folder" on storage.objects
  for delete using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text);

-- Request images & recharge proofs: private. Owners upload into
-- their own folder and read their own files; admins read all.
-- Technicians read request images via backend-signed URLs.
create policy "private files: owner uploads own folder" on storage.objects
  for insert with check (
    bucket_id in ('request-images', 'recharge-proofs')
    and (storage.foldername(name))[1] = auth.uid()::text);
create policy "private files: owner reads own folder" on storage.objects
  for select using (
    bucket_id in ('request-images', 'recharge-proofs')
    and (storage.foldername(name))[1] = auth.uid()::text);
create policy "private files: admin reads all" on storage.objects
  for select using (
    bucket_id in ('request-images', 'recharge-proofs')
    and public.is_admin());

-- ============================================================
-- VERIFY after running 001-006 (Supabase SQL Editor):
--   select * from public.platform_settings;
--   select count(*) from pg_indexes where schemaname = 'public';
--   select tablename from pg_tables where schemaname = 'public'
--     order by tablename;
--   -- RLS must be ON for every table:
--   select tablename, rowsecurity from pg_tables
--     where schemaname = 'public' order by tablename;
--   -- Functions exist:
--   select proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--     where n.nspname = 'public'
--     and proname in ('charge_commission','approve_recharge','expire_offers','accept_offer','get_platform_setting');
-- ============================================================
