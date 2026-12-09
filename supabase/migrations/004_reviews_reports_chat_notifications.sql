-- ============================================================
-- FixMe — Supabase migration 004
-- Reviews, reports, conversations, messages, notifications
-- ============================================================
-- What this migration does:
--   * reviews: one review per completed repair (unique on
--     request_id), rating 1-5 enforced by check constraint.
--   * reports: client complaints about a technician, with admin
--     investigation status and decision.
--   * conversations / messages: in-app realtime chat, one
--     conversation per repair request.
--   * notifications: in-app notifications for users.
--
-- Email is NOT sent from these tables: Supabase Auth sends
-- verification / password-recovery emails, and the backend
-- sends important status/account emails through the
-- transactional provider configured at setup (see
-- backend/.env.example, EMAIL_* variables).
-- Indexes for these tables are added in migration 006.
-- ============================================================

-- ---------- Reviews ----------

create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null unique references public.repair_requests (id) on delete cascade,
  client_id uuid not null references public.profiles (id) on delete cascade,
  technician_id uuid not null references public.profiles (id) on delete cascade,
  rating integer not null check (rating between 1 and 5),
  comment text,
  created_at timestamptz not null default now()
);

-- ---------- Reports / complaints ----------

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  reported_technician_id uuid not null references public.profiles (id) on delete cascade,
  request_id uuid references public.repair_requests (id) on delete set null,
  reason text not null,
  description text,
  status report_status not null default 'open',
  admin_decision text,
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger reports_set_updated_at
  before update on public.reports
  for each row execute function public.set_updated_at();

-- ---------- Conversations & messages ----------

-- One conversation per repair request, between its client and
-- the technician whose offer was accepted.
create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null unique references public.repair_requests (id) on delete cascade,
  client_id uuid not null references public.profiles (id) on delete cascade,
  technician_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger conversations_set_updated_at
  before update on public.conversations
  for each row execute function public.set_updated_at();

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  sender_id uuid not null references public.profiles (id) on delete cascade,
  body text not null,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

-- ---------- Notifications (in-app) ----------

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  type text not null,
  title text not null,
  body text,
  related_request_id uuid references public.repair_requests (id) on delete set null,
  related_offer_id uuid references public.offers (id) on delete set null,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);
