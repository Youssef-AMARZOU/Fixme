import { supabaseAdmin } from '../config/supabase';
import { ApiError, logSupabaseError, safeDbMessage } from '../utils/errors';
import { pageRange, paginatedResponse, type PaginatedResult, type PaginationQuery } from '../utils/pagination';
import { notify } from './notification.service';
import { logAdminAction } from './adminLog.service';

export type ReportStatus = 'open' | 'under_review' | 'resolved' | 'dismissed';

/** Client reports a technician (misconduct / problem). Optionally linked to a repair request. */
export async function createReport(
  reporterId: string,
  reportedTechnicianId: string,
  reason: string,
  description?: string,
  requestId?: string,
): Promise<Record<string, unknown>> {
  if (reporterId === reportedTechnicianId) {
    throw ApiError.badRequest('You cannot report yourself', 'INVALID_REPORT');
  }
  const { data: tech } = await supabaseAdmin
    .from('profiles')
    .select('id, role')
    .eq('id', reportedTechnicianId)
    .single();
  if (!tech || (tech as { role: string }).role !== 'technician') {
    throw ApiError.notFound('Reported technician not found', 'TECHNICIAN_NOT_FOUND');
  }
  const { data, error } = await supabaseAdmin
    .from('reports')
    .insert({
      reporter_id: reporterId,
      reported_technician_id: reportedTechnicianId,
      request_id: requestId ?? null,
      reason,
      description: description ?? null,
      status: 'open',
    })
    .select()
    .single();
  if (error || !data) {
    throw ApiError.badRequest(safeDbMessage('reports: Could not create report', error, 'Could not create report'), 'REPORT_CREATE_FAILED');
  }
  return data as Record<string, unknown>;
}

export async function listReports(
  pagination: PaginationQuery,
  status?: string,
): Promise<PaginatedResult<Record<string, unknown>>> {
  const { from, to } = pageRange(pagination);
  let query = supabaseAdmin.from('reports').select('*', { count: 'exact' });
  if (status) query = query.eq('status', status);
  const { data, error, count } = await query.order('created_at', { ascending: false }).range(from, to);
  if (error) {
    logSupabaseError('listReports', error);
    throw new ApiError(500, 'REPORT_LIST_FAILED', 'Could not list reports');
  }
  return paginatedResponse((data ?? []) as Record<string, unknown>[], count ?? 0, pagination);
}

export async function listMyReports(
  reporterId: string,
  pagination: PaginationQuery,
): Promise<PaginatedResult<Record<string, unknown>>> {
  const { from, to } = pageRange(pagination);
  const { data, error, count } = await supabaseAdmin
    .from('reports')
    .select('*', { count: 'exact' })
    .eq('reporter_id', reporterId)
    .order('created_at', { ascending: false })
    .range(from, to);
  if (error) {
    logSupabaseError('listMyReports', error);
    throw new ApiError(500, 'REPORT_LIST_FAILED', 'Could not list reports');
  }
  return paginatedResponse((data ?? []) as Record<string, unknown>[], count ?? 0, pagination);
}

export async function getReport(id: string): Promise<Record<string, unknown>> {
  const { data, error } = await supabaseAdmin.from('reports').select('*').eq('id', id).single();
  if (error || !data) throw ApiError.notFound('Report not found', 'REPORT_NOT_FOUND');
  return data as Record<string, unknown>;
}

/** Admin investigates / decides a report. The decision and the deciding admin are recorded. */
export async function decideReport(
  id: string,
  adminId: string,
  status: ReportStatus,
  adminDecision?: string,
): Promise<Record<string, unknown>> {
  const report = await getReport(id);
  const { data, error } = await supabaseAdmin
    .from('reports')
    .update({ status, admin_decision: adminDecision ?? null, decided_by: adminId, decided_at: new Date().toISOString() })
    .eq('id', id)
    .select()
    .single();
  if (error || !data) throw ApiError.badRequest('Could not decide report', 'REPORT_DECIDE_FAILED');
  await logAdminAction(adminId, `report_${status}`, 'report', id, {
    reported_technician_id: report.reported_technician_id,
    decision: adminDecision ?? null,
  });
  await notify({
    userId: String(report.reporter_id),
    type: 'report_decided',
    title: `Your report was ${status.replace('_', ' ')}`,
    body: adminDecision ?? undefined,
    relatedRequestId: report.request_id ? String(report.request_id) : undefined,
  });
  return data as Record<string, unknown>;
}
