import { supabaseAdmin } from '../config/supabase';
import { ApiError, logSupabaseError, safeDbMessage } from '../utils/errors';
import { pageRange, paginatedResponse, type PaginatedResult, type PaginationQuery } from '../utils/pagination';
import { getSettings } from './settings.service';
import { approveRecharge, getWallet, listTransactions } from './wallet.service';
import { notify } from './notification.service';
import { logAdminAction } from './adminLog.service';
import { isOwnStoragePath } from '../validators/common';

export interface CreateRechargeInput {
  amount: number;
  paymentMethod: 'cash' | 'bank_transfer';
  referenceNumber?: string;
  proofStoragePath?: string;
}

/**
 * Technician requests a wallet recharge. Payment happens
 * OUTSIDE the platform (Cash or Bank Transfer); the technician
 * may attach an optional payment screenshot (private Storage
 * path) or reference number. An admin verifies receipt
 * manually and approves. Minimum amount comes from
 * platform_settings.min_recharge_dh (hard DB floor is 30 DH).
 */
export async function createRecharge(
  technicianId: string,
  input: CreateRechargeInput,
): Promise<Record<string, unknown>> {
  if (input.proofStoragePath !== undefined && !isOwnStoragePath(input.proofStoragePath, technicianId)) {
    throw ApiError.forbidden('Payment proof must be uploaded to your own storage folder', 'INVALID_STORAGE_PATH');
  }
  const settings = await getSettings();
  if (input.amount < settings.min_recharge_dh) {
    throw ApiError.badRequest(
      `Minimum recharge is ${settings.min_recharge_dh} DH`,
      'RECHARGE_BELOW_MINIMUM',
    );
  }
  const { data, error } = await supabaseAdmin
    .from('recharge_requests')
    .insert({
      technician_id: technicianId,
      amount: input.amount,
      payment_method: input.paymentMethod,
      reference_number: input.referenceNumber ?? null,
      proof_storage_path: input.proofStoragePath ?? null,
      status: 'pending',
    })
    .select()
    .single();
  if (error || !data) {
    throw ApiError.badRequest(safeDbMessage('recharge: Could not create recharge request', error, 'Could not create recharge request'), 'RECHARGE_CREATE_FAILED');
  }
  return data as Record<string, unknown>;
}

export async function listMyRecharges(
  technicianId: string,
  pagination: PaginationQuery,
  status?: string,
): Promise<PaginatedResult<Record<string, unknown>>> {
  const { from, to } = pageRange(pagination);
  let query = supabaseAdmin.from('recharge_requests').select('*', { count: 'exact' }).eq('technician_id', technicianId);
  if (status) query = query.eq('status', status);
  const { data, error, count } = await query.order('created_at', { ascending: false }).range(from, to);
  if (error) {
    logSupabaseError('listMyRecharges', error);
    throw new ApiError(500, 'RECHARGE_LIST_FAILED', 'Could not list recharge requests');
  }
  return paginatedResponse((data ?? []) as Record<string, unknown>[], count ?? 0, pagination);
}

export async function listAllRecharges(
  pagination: PaginationQuery,
  status?: string,
): Promise<PaginatedResult<Record<string, unknown>>> {
  const { from, to } = pageRange(pagination);
  let query = supabaseAdmin.from('recharge_requests').select('*', { count: 'exact' });
  if (status) query = query.eq('status', status);
  const { data, error, count } = await query.order('created_at', { ascending: false }).range(from, to);
  if (error) {
    logSupabaseError('listAllRecharges', error);
    throw new ApiError(500, 'RECHARGE_LIST_FAILED', 'Could not list recharge requests');
  }
  return paginatedResponse((data ?? []) as Record<string, unknown>[], count ?? 0, pagination);
}

export async function getRecharge(id: string): Promise<Record<string, unknown>> {
  const { data, error } = await supabaseAdmin.from('recharge_requests').select('*').eq('id', id).single();
  if (error || !data) throw ApiError.notFound('Recharge request not found', 'RECHARGE_NOT_FOUND');
  return data as Record<string, unknown>;
}

/** Admin approves a recharge after manually verifying receipt. Delegates to approve_recharge() (debt first, then balance). */
export async function approveRechargeRequest(
  rechargeId: string,
  adminId: string,
): Promise<Record<string, unknown>> {
  const recharge = await getRecharge(rechargeId);
  if (recharge.status !== 'pending') {
    throw ApiError.unprocessable(`Recharge request is already ${String(recharge.status)}`, 'RECHARGE_NOT_PENDING');
  }
  const result = await approveRecharge(rechargeId, adminId);
  await logAdminAction(adminId, 'recharge_approved', 'recharge', rechargeId, {
    amount: recharge.amount,
    technician_id: recharge.technician_id,
  });
  await notify({
    userId: String(recharge.technician_id),
    type: 'recharge_approved',
    title: 'Your recharge was approved',
    body: `${recharge.amount} DH was credited to your wallet.`,
    relatedRequestId: undefined,
  });
  return result;
}

/** Admin rejects a recharge (payment not received / proof invalid). Credits nothing. */
export async function rejectRechargeRequest(
  rechargeId: string,
  adminId: string,
  reason?: string,
): Promise<Record<string, unknown>> {
  const recharge = await getRecharge(rechargeId);
  if (recharge.status !== 'pending') {
    throw ApiError.unprocessable(`Recharge request is already ${String(recharge.status)}`, 'RECHARGE_NOT_PENDING');
  }
  const { data, error } = await supabaseAdmin
    .from('recharge_requests')
    .update({ status: 'rejected', reviewed_by: adminId, reviewed_at: new Date().toISOString(), review_reason: reason ?? null })
    .eq('id', rechargeId)
    .select()
    .single();
  if (error || !data) throw ApiError.badRequest('Could not reject recharge request', 'RECHARGE_REJECT_FAILED');
  await logAdminAction(adminId, 'recharge_rejected', 'recharge', rechargeId, {
    amount: recharge.amount,
    technician_id: recharge.technician_id,
    reason: reason ?? null,
  });
  await notify({
    userId: String(recharge.technician_id),
    type: 'recharge_rejected',
    title: 'Your recharge was rejected',
    body: reason ?? 'The admin could not verify the payment.',
  });
  return data as Record<string, unknown>;
}

/** Signed URL for a recharge proof file (private bucket), admin or owning technician only. */
export async function getRechargeProofUrl(rechargeId: string, userId: string, role: string): Promise<string> {
  const recharge = await getRecharge(rechargeId);
  if (role !== 'admin' && String(recharge.technician_id) !== userId) {
    throw ApiError.forbidden('You do not have access to this proof');
  }
  if (!recharge.proof_storage_path) throw ApiError.notFound('No proof attached to this recharge', 'NO_PROOF');
  // Defense in depth (rows can be inserted through RLS too):
  // only sign a proof inside the owning technician's folder.
  if (!isOwnStoragePath(String(recharge.proof_storage_path), String(recharge.technician_id))) {
    throw ApiError.forbidden('This proof file is not in the technician\'s storage folder', 'INVALID_STORAGE_PATH');
  }
  const { data, error } = await supabaseAdmin.storage
    .from('recharge-proofs')
    .createSignedUrl(String(recharge.proof_storage_path), 3600);
  if (error || !data?.signedUrl) throw ApiError.notFound('Could not generate a signed URL for this proof', 'PROOF_URL_FAILED');
  return data.signedUrl;
}

export { getWallet, listTransactions };
