import { supabaseAdmin } from '../config/supabase';
import { ApiError, logSupabaseError } from '../utils/errors';
import { getSettings, invalidateSettingsCache, type Settings } from './settings.service';
import { logAdminAction } from './adminLog.service';
import { pageRange, paginatedResponse, type PaginatedResult, type PaginationQuery } from '../utils/pagination';

export interface DashboardStats {
  users: { total: number; clients: number; technicians: number; admins: number };
  requests: { total: number; byStatus: Record<string, number> };
  offers: { total: number; pending: number };
  pendingVerifications: number;
  pendingRecharges: number;
  openReports: number;
  wallets: { totalCommissionDebtDh: number; techniciansWithDebt: number };
  reviews: { total: number };
}

const REQUEST_STATUSES = [
  'pending', 'searching', 'offers_received', 'offer_accepted',
  'in_progress', 'completed', 'cancelled', 'disputed',
] as const;

/**
 * Exact row count computed by the database (HEAD request).
 * The previous dashboard downloaded every profile / request
 * row and counted in JS; PostgREST caps a response at 1000
 * rows by default, so every total silently stopped at 1000.
 */
async function countRows(
  table: string,
  filter?: { column: string; value: string | number | boolean; op?: 'eq' | 'gt' },
): Promise<number> {
  let query = supabaseAdmin.from(table).select('*', { count: 'exact', head: true });
  if (filter) {
    query = filter.op === 'gt' ? query.gt(filter.column, filter.value) : query.eq(filter.column, filter.value);
  }
  const { count, error } = await query;
  if (error) {
    logSupabaseError(`countRows(${table})`, error);
    throw new ApiError(500, 'DASHBOARD_FAILED', 'Could not load dashboard stats');
  }
  return count ?? 0;
}

/** Admin dashboard figures. Every number is an exact database-side count. */
export async function getDashboardStats(): Promise<DashboardStats> {
  const [
    totalUsers, clients, technicians, admins,
    totalRequests, statusCounts,
    totalOffers, pendingOffers,
    pendingVerifications, pendingRecharges, openReports,
    techniciansWithDebt, totalReviews,
  ] = await Promise.all([
    countRows('profiles'),
    countRows('profiles', { column: 'role', value: 'client' }),
    countRows('profiles', { column: 'role', value: 'technician' }),
    countRows('profiles', { column: 'role', value: 'admin' }),
    countRows('repair_requests'),
    Promise.all(REQUEST_STATUSES.map((status) => countRows('repair_requests', { column: 'status', value: status }))),
    countRows('offers'),
    countRows('offers', { column: 'status', value: 'pending' }),
    countRows('technician_profiles', { column: 'verification_status', value: 'pending' }),
    countRows('recharge_requests', { column: 'status', value: 'pending' }),
    countRows('reports', { column: 'status', value: 'open' }),
    countRows('wallets', { column: 'commission_debt', value: 0, op: 'gt' }),
    countRows('reviews'),
  ]);

  const byStatus: Record<string, number> = {};
  REQUEST_STATUSES.forEach((status, i) => {
    const n = statusCounts[i] ?? 0;
    if (n > 0) byStatus[status] = n;
  });

  // Debt total: sum over indebted wallets only, paged so the
  // 1000-row response cap cannot truncate the sum.
  let totalCommissionDebtDh = 0;
  const PAGE = 1000;
  for (let from = 0; from < techniciansWithDebt; from += PAGE) {
    const { data, error } = await supabaseAdmin
      .from('wallets')
      .select('commission_debt')
      .gt('commission_debt', 0)
      .order('technician_id', { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) {
      logSupabaseError('getDashboardStats(debt)', error);
      throw new ApiError(500, 'DASHBOARD_FAILED', 'Could not load dashboard stats');
    }
    for (const w of (data ?? []) as { commission_debt: number | string }[]) {
      totalCommissionDebtDh += Number(w.commission_debt);
    }
  }

  return {
    users: { total: totalUsers, clients, technicians, admins },
    requests: { total: totalRequests, byStatus },
    offers: { total: totalOffers, pending: pendingOffers },
    pendingVerifications,
    pendingRecharges,
    openReports,
    wallets: {
      totalCommissionDebtDh: Math.round(totalCommissionDebtDh * 100) / 100,
      techniciansWithDebt,
    },
    reviews: { total: totalReviews },
  };
}

/** Technicians with outstanding commission debt, with the per-repair breakdown (admin view). */
export async function listDebtors(
  pagination: PaginationQuery,
): Promise<PaginatedResult<Record<string, unknown>>> {
  const { from, to } = pageRange(pagination);
  const { data, error, count } = await supabaseAdmin
    .from('wallets')
    .select('*, profiles!wallets_technician_id_fkey(full_name)', { count: 'exact' })
    .gt('commission_debt', 0)
    .order('commission_debt', { ascending: false })
    .range(from, to);
  if (error) {
    logSupabaseError('listDebtors', error);
    throw new ApiError(500, 'DEBTOR_LIST_FAILED', 'Could not list debtors');
  }
  const rows = (data ?? []) as Record<string, unknown>[];
  for (const row of rows) {
    const { data: txs } = await supabaseAdmin
      .from('wallet_transactions')
      .select('id, amount, amount_deducted, balance_after, debt_after, reason, related_request_id, metadata, created_at')
      .eq('wallet_id', String(row.technician_id))
      .eq('type', 'commission')
      .order('created_at', { ascending: false });
    row.commission_transactions = txs ?? [];
  }
  return paginatedResponse(rows, count ?? 0, pagination);
}

export async function listAdminLogs(
  pagination: PaginationQuery,
): Promise<PaginatedResult<Record<string, unknown>>> {
  const { from, to } = pageRange(pagination);
  const { data, error, count } = await supabaseAdmin
    .from('admin_activity_logs')
    .select('*', { count: 'exact' })
    .order('created_at', { ascending: false })
    .range(from, to);
  if (error) {
    logSupabaseError('listAdminLogs', error);
    throw new ApiError(500, 'ADMIN_LOG_LIST_FAILED', 'Could not list admin activity logs');
  }
  return paginatedResponse((data ?? []) as Record<string, unknown>[], count ?? 0, pagination);
}

// ---------------------------------------------------------------------------
// Platform settings (admin write)
// ---------------------------------------------------------------------------

export interface SettingsPatch {
  nearby_min_technicians?: number;
  nearby_radii_km?: number[];
  min_wallet_balance_dh?: number;
  min_recharge_dh?: number;
  commission_rate?: number;
  offer_expiry_hours?: number;
}

/** Validation ranges (approved architecture): min technicians 1–10, radii strictly increasing, commission 0–0.20. */
export function validateSettingsPatch(patch: SettingsPatch): string[] {
  const errors: string[] = [];
  if (patch.nearby_min_technicians !== undefined) {
    if (!Number.isInteger(patch.nearby_min_technicians) || patch.nearby_min_technicians < 1 || patch.nearby_min_technicians > 10) {
      errors.push('nearby_min_technicians must be an integer between 1 and 10');
    }
  }
  if (patch.nearby_radii_km !== undefined) {
    const radii = patch.nearby_radii_km;
    if (!Array.isArray(radii) || radii.length < 1 || radii.length > 5 || radii.some((r) => typeof r !== 'number' || r <= 0)) {
      errors.push('nearby_radii_km must be 1–5 positive numbers');
    } else if (!radii.every((r, i) => i === 0 || r > radii[i - 1])) {
      errors.push('nearby_radii_km must be strictly increasing');
    }
  }
  if (patch.min_wallet_balance_dh !== undefined && (patch.min_wallet_balance_dh < 0 || patch.min_wallet_balance_dh > 1000)) {
    errors.push('min_wallet_balance_dh must be between 0 and 1000');
  }
  if (patch.min_recharge_dh !== undefined && (patch.min_recharge_dh < 30 || patch.min_recharge_dh > 10000)) {
    errors.push('min_recharge_dh must be between 30 and 10000 (hard DB floor is 30 DH)');
  }
  if (patch.commission_rate !== undefined && (patch.commission_rate < 0 || patch.commission_rate > 0.2)) {
    errors.push('commission_rate must be between 0 and 0.20');
  }
  if (patch.offer_expiry_hours !== undefined) {
    if (!Number.isInteger(patch.offer_expiry_hours) || patch.offer_expiry_hours < 1 || patch.offer_expiry_hours > 168) {
      errors.push('offer_expiry_hours must be an integer between 1 and 168');
    }
  }
  return errors;
}

export async function getAllSettings(): Promise<Settings> {
  return getSettings();
}

/** Applies a validated settings patch, logs old/new values, and drops the 60s settings cache. */
export async function updateSettings(adminId: string, patch: SettingsPatch): Promise<Settings> {
  const errors = validateSettingsPatch(patch);
  if (errors.length > 0) throw ApiError.badRequest(errors.join('; '), 'INVALID_SETTINGS');
  const before = await getSettings();
  for (const [key, value] of Object.entries(patch)) {
    const { error } = await supabaseAdmin
      .from('platform_settings')
      .update({ value, updated_by: adminId })
      .eq('key', key);
    if (error) {
      logSupabaseError('updateSettings', error);
      throw new ApiError(500, 'SETTINGS_UPDATE_FAILED', `Could not update setting ${key}`);
    }
  }
  invalidateSettingsCache();
  const after = await getSettings();
  await logAdminAction(adminId, 'settings_updated', 'platform_settings', null, {
    changed: Object.keys(patch),
    before: Object.fromEntries(Object.entries(patch).map(([k]) => [k, (before as unknown as Record<string, unknown>)[k]])),
    after: Object.fromEntries(Object.entries(patch).map(([k]) => [k, (after as unknown as Record<string, unknown>)[k]])),
  });
  return after;
}
