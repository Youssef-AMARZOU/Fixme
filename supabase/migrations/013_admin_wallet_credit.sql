-- ============================================================
-- 013 — Admin credits a technician's wallet directly
-- ============================================================
-- The admin is the one who gives technicians wallet credit
-- (cash received at the office, bank transfer checked outside
-- the app, promotional credit...). This does not need a
-- technician-submitted recharge request.
--
-- Same money rules as approve_recharge():
--   * outstanding commission debt is settled FIRST, the rest is
--     credited to the balance;
--   * one wallet_transactions row (type 'adjustment') with an
--     idempotency key, so a double click / retry with the same
--     key never credits twice;
--   * the wallet row is locked (FOR UPDATE) during the change.
-- Callable by the backend (service_role) only.
-- ============================================================

create or replace function public.admin_credit_wallet(
  p_technician_id uuid,
  p_admin_id uuid,
  p_amount numeric,
  p_reason text,
  p_idempotency_key text
)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  v_wallet public.wallets%rowtype;
  v_key text := 'admin_credit:' || p_idempotency_key;
  v_existing_id uuid;
  v_debt_settled numeric(10, 2);
  v_balance_credited numeric(10, 2);
  v_new_balance numeric(10, 2);
  v_new_debt numeric(10, 2);
  v_tx_id uuid;
begin
  select id into v_existing_id
    from public.wallet_transactions where idempotency_key = v_key;
  if v_existing_id is not null then
    return jsonb_build_object('status', 'already_processed', 'transaction_id', v_existing_id);
  end if;

  if not coalesce((select role = 'admin' from public.profiles where id = p_admin_id), false) then
    raise exception 'only an admin can credit a wallet';
  end if;
  if not exists (
    select 1 from public.profiles where id = p_technician_id and role = 'technician'
  ) then
    raise exception 'user % is not a technician', p_technician_id;
  end if;
  if p_amount is null or p_amount <= 0 or p_amount > 100000 then
    raise exception 'amount must be between 0 and 100000 DH';
  end if;

  insert into public.wallets (technician_id) values (p_technician_id)
    on conflict (technician_id) do nothing;
  select * into v_wallet
    from public.wallets where technician_id = p_technician_id for update;

  v_debt_settled     := least(v_wallet.commission_debt, p_amount);
  v_balance_credited := p_amount - v_debt_settled;
  v_new_debt         := v_wallet.commission_debt - v_debt_settled;
  v_new_balance      := v_wallet.balance + v_balance_credited;

  update public.wallets
    set balance = v_new_balance,
        commission_debt = v_new_debt,
        version = version + 1
    where technician_id = p_technician_id;

  insert into public.wallet_transactions (
    wallet_id, type, amount, balance_after, debt_after, reason,
    idempotency_key, metadata, created_by
  ) values (
    p_technician_id, 'adjustment', p_amount, v_new_balance, v_new_debt,
    coalesce(nullif(trim(p_reason), ''), 'Wallet credit by admin'),
    v_key,
    jsonb_build_object('source', 'admin_credit', 'debt_settled', v_debt_settled, 'balance_credited', v_balance_credited),
    p_admin_id
  ) returning id into v_tx_id;

  return jsonb_build_object(
    'status', 'credited',
    'transaction_id', v_tx_id,
    'amount', p_amount,
    'debt_settled', v_debt_settled,
    'balance_credited', v_balance_credited,
    'balance', v_new_balance,
    'commission_debt', v_new_debt);
end;
$$;

revoke execute on function public.admin_credit_wallet(uuid, uuid, numeric, text, text) from public, anon, authenticated;
grant execute on function public.admin_credit_wallet(uuid, uuid, numeric, text, text) to service_role;
