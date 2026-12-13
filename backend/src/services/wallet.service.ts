import { supabaseAdmin } from '../config/supabase';
import { ApiError, logSupabaseError } from '../utils/errors';
import { getSettings } from './settings.service';
import { logAdminAction } from './adminLog.service';
import { notify } from './notification.service';
import { pageRange, paginatedResponse, type PaginatedResult, type PaginationQuery } from '../utils/pagination';

export interface Wallet {
  technician_id: string;
  balance: number;
  commission_debt: number;
  version: number;
  updated_at: string;
}

export interface WalletTransaction {
  id: string;
  wallet_id: string;
  type: 'recharge' | 'commission' | 'adjustment';
  amount: number;
  amount_deducted: number | null;
  balance_after: number;
  debt_after: number;
  reason: string;
  related_request_id: string | null;
  related_recharge_id: string | null;
  idempotency_key: string;
  metadata: Record<string, unknown>;
  created_at: string;
}

/**
 * Wallet & commission service.
 *
 * HARD RULES (approved architecture):
 * - Wallet balances are NEVER modified directly, and NEVER
 *   from the frontend. All money moves through the Postgres
 *   functions in migration 005, called here with the
 *   service-role client, inside a transaction with row locking
 *   (SELECT ... FOR UPDATE) and idempotency keys.
 * - Balance never goes below 0. Unpaid commission becomes
 *   explicit commission_debt (which CAN grow: several
 *   already-accepted repairs may complete while the wallet is
 *   low, each adding its own commission).
 * - A technician receives NEW requests only if debt = 0 AND
 *   balance >= min_wallet_balance_dh (default 30 DH).
 *   Already-accepted repairs always continue.
 * - Recharges settle debt FIRST, then credit the balance.
 */
export async function getWallet(technicianId: string): Promise<Wallet> {
  const { data, error } = await supabaseAdmin
    .from('wallets')
    .select('*')
    .eq('technician_id', technicianId)
    .single();

  if (error || !data) {
    // A verified technician always has a wallet row (created at
    // verification); a missing row means "empty wallet".
    return {
      technician_id: technicianId,
      balance: 0,
      commission_debt: 0,
      version: 0,
      updated_at: new Date().toISOString(),
    };
  }
  return data as Wallet;
}

export async function listTransactions(
  technicianId: string,
  pagination: PaginationQuery,
): Promise<PaginatedResult<WalletTransaction>> {
  const { from, to } = pageRange(pagination);
  const { data, error, count } = await supabaseAdmin
    .from('wallet_transactions')
    .select('*', { count: 'exact' })
    .eq('wallet_id', technicianId)
    .order('created_at', { ascending: false })
    .range(from, to);

  if (error) {
    logSupabaseError('listTransactions', error);
    throw new ApiError(500, 'WALLET_READ_FAILED', 'Could not load wallet transactions');
  }
  return paginatedResponse((data ?? []) as WalletTransaction[], count ?? 0, pagination);
}

/**
 * Charges the 5% commission for a completed repair, exactly
 * once. Delegates to the charge_commission() Postgres function
 * (migration 005): row locking, idempotency key
 * 'commission:<request_id>', balance floored at 0, remainder
 * recorded as commission_debt. Call this only AFTER the
 * request status is 'completed' (final price confirmed by
 * both client and technician).
 */
export async function chargeCommission(requestId: string): Promise<Record<string, unknown>> {
  const { data, error } = await supabaseAdmin.rpc('charge_commission', {
    p_request_id: requestId,
  });
  if (error) {
    throw new ApiError(422, 'COMMISSION_FAILED', error.message);
  }
  return data as Record<string, unknown>;
}

/**
 * Approves a recharge request (admin only — enforced by the
 * route's requireRole('admin')). Delegates to the
 * approve_recharge() Postgres function: idempotency key
 * 'recharge:<recharge_id>', debt settled first, remainder
 * credited to the balance. A second approval is a no-op.
 */
export async function approveRecharge(
  rechargeId: string,
  adminId: string,
): Promise<Record<string, unknown>> {
  const { data, error } = await supabaseAdmin.rpc('approve_recharge', {
    p_recharge_id: rechargeId,
    p_admin_id: adminId,
  });
  if (error) {
    throw new ApiError(422, 'RECHARGE_APPROVAL_FAILED', error.message);
  }
  return data as Record<string, unknown>;
}

/**
 * Admin credits a technician's wallet directly (cash at the
 * office, transfer verified outside the app...). Delegates to
 * admin_credit_wallet() (migration 013): debt settled first,
 * then the balance; the idempotency key makes retries safe.
 */
export async function adminCreditWallet(
  technicianId: string,
  adminId: string,
  amount: number,
  reason: string | undefined,
  idempotencyKey: string,
): Promise<Record<string, unknown>> {
  const { data, error } = await supabaseAdmin.rpc('admin_credit_wallet', {
    p_technician_id: technicianId,
    p_admin_id: adminId,
    p_amount: amount,
    p_reason: reason ?? '',
    p_idempotency_key: idempotencyKey,
  });
  if (error) {
    logSupabaseError('adminCreditWallet', error);
    if (/could not find the function/i.test(error.message)) {
      throw new ApiError(503, 'MIGRATION_MISSING', 'Wallet credit is not set up in the database yet (apply migration 013).');
    }
    throw new ApiError(422, 'WALLET_CREDIT_FAILED', error.message);
  }
  const result = data as Record<string, unknown>;
  if (result.status === 'credited') {
    await logAdminAction(adminId, 'wallet_credited', 'technician', technicianId, { amount, reason: reason ?? null });
    await notify({
      userId: technicianId,
      type: 'wallet_credited',
      title: `Your wallet was credited ${amount} DH`,
      body: reason ? reason : 'An administrator added credit to your wallet.',
    });
  }
  return result;
}

/**
 * Eligibility for NEW repair requests only. Already-accepted
 * repairs are unaffected by the result of this check.
 */
export async function isEligibleForNewRequests(technicianId: string): Promise<{
  eligible: boolean;
  reasons: string[];
}> {
  const settings = await getSettings();
  const reasons: string[] = [];

  const { data: profile } = await supabaseAdmin
    .from('technician_profiles')
    .select('verification_status, availability')
    .eq('user_id', technicianId)
    .single();

  if (!profile || profile.verification_status !== 'approved') {
    reasons.push('Technician is not verified by an admin');
  }
  if (!profile || profile.availability !== 'online') {
    reasons.push('Technician is not online and available');
  }

  const wallet = await getWallet(technicianId);
  if (wallet.commission_debt > 0) {
    reasons.push(`Outstanding commission debt: ${wallet.commission_debt} DH — settle via recharge`);
  }
  if (wallet.balance < settings.min_wallet_balance_dh) {
    reasons.push(
      `Wallet balance ${wallet.balance} DH is below the minimum ${settings.min_wallet_balance_dh} DH`,
    );
  }

  return { eligible: reasons.length === 0, reasons };
}
