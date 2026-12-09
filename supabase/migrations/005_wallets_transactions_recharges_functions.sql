-- ============================================================
-- FixMe — Supabase migration 005
-- Wallets, transactions, recharges, financial functions
-- ============================================================
-- What this migration does:
--   * wallets: one row per technician. balance NEVER goes
--     below 0 (check constraint). Unpaid commission does NOT
--     make the balance negative: it becomes explicit
--     commission_debt (also >= 0, also check-constrained).
--   * wallet_transactions: APPEND-ONLY ledger. Every money
--     movement is a row with the signed amount, balance_after,
--     debt_after, reason, related request/recharge, and a unique
--     idempotency_key. Balances are NEVER edited directly.
--   * recharge_requests: Cash / Bank Transfer, optional proof
--     screenshot (private Storage) and reference number,
--     minimum 30 DH, approved manually by an admin.
--     Created BEFORE wallet_transactions, which has a foreign
--     key to it (fixed 2026-12-09: the original order failed
--     with 'relation public.recharge_requests does not exist').
--   * Functions (called ONLY by the backend with the service
--     role key; never from the React frontend):
--       get_platform_setting(key, default)
--       charge_commission(request_id)
--       approve_recharge(recharge_id, admin_id)
--       expire_offers()
--       accept_offer(request_id, offer_id, client_id)
--
-- COMMISSION-DEBT RULES (approved architecture, corrected):
--   * Commission = commission_rate (default 5%) x final price,
--     charged exactly once per completed request.
--   * The function deducts what the balance can cover, floors
--     the balance at 0, and records the remainder as
--     commission_debt. The repair is never blocked.
--   * Debt CAN increase: a technician may have several
--     already-accepted repairs that complete while the wallet
--     is below the threshold; each completion adds its own
--     commission to the debt. Debt is bounded only by the
--     already-accepted repairs in progress — new requests stay
--     blocked while ANY debt exists (backend eligibility check:
--     debt = 0 AND balance >= min_wallet_balance_dh).
--   * Recharges settle debt FIRST, then credit the balance.
--   * Every commission is recorded per repair (one transaction
--     row, idempotency key 'commission:<request_id>').
--
-- NOTE: these functions reference public.platform_settings,
-- created in migration 001 and seeded in migration 006.
-- PL/pgSQL bodies are checked at CALL time, so defining them
-- here is safe, but do not call them before 006 has run.
-- ============================================================

-- ---------- Wallets ----------

create table public.wallets (
  technician_id uuid primary key references public.profiles (id) on delete cascade,
  balance numeric(10, 2) not null default 0 check (balance >= 0),
  commission_debt numeric(10, 2) not null default 0 check (commission_debt >= 0),
  -- Optimistic-locking counter, bumped on every wallet change.
  version integer not null default 0,
  updated_at timestamptz not null default now()
);

create trigger wallets_set_updated_at
  before update on public.wallets
  for each row execute function public.set_updated_at();

-- ---------- Recharge requests ----------

create table public.recharge_requests (
  id uuid primary key default gen_random_uuid(),
  technician_id uuid not null references public.profiles (id) on delete cascade,
  -- Approved floor is 30 DH. The backend also enforces the
  -- admin-configurable min_recharge_dh setting (which must be
  -- >= 30); the check below is the hard floor.
  amount numeric(10, 2) not null check (amount >= 30),
  payment_method recharge_payment_method not null,
  reference_number text,
  proof_storage_path text,
  status recharge_status not null default 'pending',
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  review_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger recharge_requests_set_updated_at
  before update on public.recharge_requests
  for each row execute function public.set_updated_at();


-- ---------- Wallet transaction ledger (append-only) ----------

create table public.wallet_transactions (
  id uuid primary key default gen_random_uuid(),
  wallet_id uuid not null references public.wallets (technician_id) on delete cascade,
  type wallet_transaction_type not null,
  -- Signed amount in MAD: negative = money out (commission
  -- actually deducted), positive = money in (recharge received).
  amount numeric(10, 2) not null,
  -- Commission only: cash actually taken from the balance.
  -- NULL for recharges / adjustments.
  amount_deducted numeric(10, 2),
  balance_after numeric(10, 2) not null check (balance_after >= 0),
  debt_after numeric(10, 2) not null default 0 check (debt_after >= 0),
  reason text not null,
  related_request_id uuid references public.repair_requests (id) on delete set null,
  related_recharge_id uuid references public.recharge_requests (id) on delete set null,
  -- Idempotency: 'commission:<request_id>' or
  -- 'recharge:<recharge_id>'. The unique constraint is what
  -- makes duplicate charges / approvals impossible.
  idempotency_key text not null unique,
  metadata jsonb not null default '{}'::jsonb,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

-- ---------- Settings helper ----------

create or replace function public.get_platform_setting(p_key text, p_default jsonb)
returns jsonb
language sql
stable
set search_path = public
as $$
  select coalesce(
    (select value from public.platform_settings where key = p_key),
    p_default
  );
$$;

-- ---------- Charge commission (once per completed request) ----------

create or replace function public.charge_commission(p_request_id uuid)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  v_request public.repair_requests%rowtype;
  v_technician_id uuid;
  v_wallet public.wallets%rowtype;
  v_rate numeric := coalesce(
    (public.get_platform_setting('commission_rate', '0.05'::jsonb))::text::numeric, 0.05);
  v_commission numeric(10, 2);
  v_deducted numeric(10, 2);
  v_debt_added numeric(10, 2);
  v_new_balance numeric(10, 2);
  v_new_debt numeric(10, 2);
  v_key text := 'commission:' || p_request_id::text;
  v_existing_id uuid;
begin
  -- Idempotency first: a second call for the same request is a
  -- no-op that reports the original charge.
  select id into v_existing_id
    from public.wallet_transactions where idempotency_key = v_key;
  if v_existing_id is not null then
    return jsonb_build_object(
      'status', 'already_charged',
      'request_id', p_request_id,
      'transaction_id', v_existing_id);
  end if;

  -- Lock the request row first, then the wallet row: always the
  -- same lock order, so concurrent charges cannot deadlock.
  select * into v_request
    from public.repair_requests where id = p_request_id for update;
  if not found then
    raise exception 'repair request % not found', p_request_id;
  end if;
  if v_request.status <> 'completed' then
    raise exception 'commission can only be charged on a completed request (status=%)', v_request.status;
  end if;
  if v_request.final_price is null or v_request.final_price <= 0 then
    raise exception 'completed request % has no valid final price', p_request_id;
  end if;
  if v_request.accepted_offer_id is null then
    raise exception 'completed request % has no accepted offer', p_request_id;
  end if;

  select technician_id into v_technician_id
    from public.offers where id = v_request.accepted_offer_id;
  if v_technician_id is null then
    raise exception 'accepted offer % not found', v_request.accepted_offer_id;
  end if;

  -- Ensure a wallet row exists (created at verification time in
  -- normal flow; this is a safety net, not the normal path).
  insert into public.wallets (technician_id) values (v_technician_id)
    on conflict (technician_id) do nothing;

  select * into v_wallet
    from public.wallets where technician_id = v_technician_id for update;

  v_commission := round(v_request.final_price * v_rate, 2);
  v_deducted   := least(v_wallet.balance, v_commission);
  v_debt_added := v_commission - v_deducted;
  v_new_balance := v_wallet.balance - v_deducted;
  v_new_debt    := v_wallet.commission_debt + v_debt_added;

  update public.wallets
    set balance = v_new_balance,
        commission_debt = v_new_debt,
        version = version + 1
    where technician_id = v_technician_id;

  insert into public.wallet_transactions (
    wallet_id, type, amount, amount_deducted,
    balance_after, debt_after, reason,
    related_request_id, idempotency_key, metadata
  ) values (
    v_technician_id, 'commission', -v_deducted, v_deducted,
    v_new_balance, v_new_debt,
    'Commission ' || (v_rate * 100)::text || '% on completed repair ' || p_request_id::text,
    p_request_id, v_key,
    jsonb_build_object(
      'commission_amount', v_commission,
      'commission_rate', v_rate,
      'final_price', v_request.final_price,
      'debt_added', v_debt_added
    )
  );

  return jsonb_build_object(
    'status', 'charged',
    'request_id', p_request_id,
    'technician_id', v_technician_id,
    'commission', v_commission,
    'deducted', v_deducted,
    'debt_added', v_debt_added,
    'new_balance', v_new_balance,
    'new_debt', v_new_debt);
end;
$$;

-- ---------- Approve a recharge (debt first, then balance) ----------

create or replace function public.approve_recharge(p_recharge_id uuid, p_admin_id uuid)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  v_recharge public.recharge_requests%rowtype;
  v_wallet public.wallets%rowtype;
  v_min numeric := coalesce(
    (public.get_platform_setting('min_recharge_dh', '30'::jsonb))::text::numeric, 30);
  v_debt_settled numeric(10, 2);
  v_balance_credited numeric(10, 2);
  v_new_balance numeric(10, 2);
  v_new_debt numeric(10, 2);
  v_key text := 'recharge:' || p_recharge_id::text;
  v_existing_id uuid;
  v_is_admin boolean;
begin
  -- Idempotency first: a second approval attempt is a no-op.
  select id into v_existing_id
    from public.wallet_transactions where idempotency_key = v_key;
  if v_existing_id is not null then
    return jsonb_build_object(
      'status', 'already_processed',
      'recharge_id', p_recharge_id,
      'transaction_id', v_existing_id);
  end if;

  select coalesce((select role = 'admin' from public.profiles where id = p_admin_id), false)
    into v_is_admin;
  if not v_is_admin then
    raise exception 'only an admin can approve a recharge';
  end if;

  select * into v_recharge
    from public.recharge_requests where id = p_recharge_id for update;
  if not found then
    raise exception 'recharge request % not found', p_recharge_id;
  end if;
  if v_recharge.status <> 'pending' then
    raise exception 'recharge request % is already %', p_recharge_id, v_recharge.status;
  end if;
  if v_recharge.amount < v_min then
    raise exception 'recharge amount % is below the minimum % DH', v_recharge.amount, v_min;
  end if;

  insert into public.wallets (technician_id) values (v_recharge.technician_id)
    on conflict (technician_id) do nothing;

  select * into v_wallet
    from public.wallets where technician_id = v_recharge.technician_id for update;

  -- Debt is settled FIRST, then the remainder credits the balance.
  v_debt_settled    := least(v_wallet.commission_debt, v_recharge.amount);
  v_balance_credited := v_recharge.amount - v_debt_settled;
  v_new_debt        := v_wallet.commission_debt - v_debt_settled;
  v_new_balance     := v_wallet.balance + v_balance_credited;

  update public.recharge_requests
    set status = 'approved', reviewed_by = p_admin_id, reviewed_at = now()
    where id = p_recharge_id;

  update public.wallets
    set balance = v_new_balance,
        commission_debt = v_new_debt,
        version = version + 1
    where technician_id = v_recharge.technician_id;

  insert into public.wallet_transactions (
    wallet_id, type, amount,
    balance_after, debt_after, reason,
    related_recharge_id, idempotency_key, metadata, created_by
  ) values (
    v_recharge.technician_id, 'recharge', v_recharge.amount,
    v_new_balance, v_new_debt,
    'Recharge approved by admin (' || v_recharge.payment_method::text || ')',
    p_recharge_id, v_key,
    jsonb_build_object(
      'payment_method', v_recharge.payment_method,
      'reference_number', v_recharge.reference_number,
      'debt_settled', v_debt_settled,
      'balance_credited', v_balance_credited
    ),
    p_admin_id
  );

  return jsonb_build_object(
    'status', 'approved',
    'recharge_id', p_recharge_id,
    'technician_id', v_recharge.technician_id,
    'amount', v_recharge.amount,
    'debt_settled', v_debt_settled,
    'balance_credited', v_balance_credited,
    'new_balance', v_new_balance,
    'new_debt', v_new_debt);
end;
$$;

-- ---------- Expire offers (called by the backend job / on read) ----------

create or replace function public.expire_offers()
returns integer
language plpgsql
set search_path = public
as $$
declare
  v_count integer;
begin
  update public.offers
    set status = 'expired', updated_at = now()
    where status = 'pending' and expires_at < now();
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- ---------- Accept one offer, reject all others (atomic) ----------

-- Called by the backend when a client accepts an offer. Runs
-- in a single transaction: the chosen offer becomes 'accepted',
-- every other pending offer on the request becomes 'rejected',
-- and the request moves to 'offer_accepted'. If any step fails,
-- nothing changes.
create or replace function public.accept_offer(
  p_request_id uuid, p_offer_id uuid, p_client_id uuid
)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  v_request public.repair_requests%rowtype;
  v_offer public.offers%rowtype;
  v_rejected integer;
begin
  select * into v_request
    from public.repair_requests where id = p_request_id for update;
  if not found then
    raise exception 'repair request % not found', p_request_id;
  end if;
  if v_request.client_id <> p_client_id then
    raise exception 'only the owning client can accept an offer for this request';
  end if;
  if v_request.status <> 'offers_received' then
    raise exception 'offers can only be accepted while the request is offers_received (status=%)', v_request.status;
  end if;

  select * into v_offer
    from public.offers where id = p_offer_id for update;
  if not found or v_offer.request_id <> p_request_id then
    raise exception 'offer % does not belong to request %', p_offer_id, p_request_id;
  end if;
  if v_offer.status = 'expired' or v_offer.expires_at < now() then
    update public.offers set status = 'expired', updated_at = now() where id = p_offer_id;
    raise exception 'offer % has expired', p_offer_id;
  end if;
  if v_offer.status <> 'pending' then
    raise exception 'offer % is % and cannot be accepted', p_offer_id, v_offer.status;
  end if;

  update public.offers
    set status = 'accepted', updated_at = now() where id = p_offer_id;

  update public.offers
    set status = 'rejected', updated_at = now()
    where request_id = p_request_id and status = 'pending' and id <> p_offer_id;
  get diagnostics v_rejected = row_count;

  update public.repair_requests
    set status = 'offer_accepted', accepted_offer_id = p_offer_id
    where id = p_request_id;

  return jsonb_build_object(
    'status', 'accepted',
    'request_id', p_request_id,
    'offer_id', p_offer_id,
    'technician_id', v_offer.technician_id,
    'other_offers_rejected', v_rejected);
end;
$$;
