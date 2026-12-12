import { supabaseAdmin } from '../config/supabase';
import { ApiError, logSupabaseError, safeDbMessage } from '../utils/errors';
import { pageRange, paginatedResponse, type PaginatedResult, type PaginationQuery } from '../utils/pagination';
import { notify } from './notification.service';

/**
 * One review per completed repair (unique on request_id, DB
 * enforced). Only the owning client, only after completion,
 * rating 1–5.
 */
export async function createReview(
  clientId: string,
  requestId: string,
  rating: number,
  comment?: string,
): Promise<Record<string, unknown>> {
  const { data: request, error: reqError } = await supabaseAdmin
    .from('repair_requests')
    .select('id, client_id, status, accepted_offer_id')
    .eq('id', requestId)
    .single();
  if (reqError || !request) throw ApiError.notFound('Repair request not found', 'REQUEST_NOT_FOUND');
  const req = request as { client_id: string; status: string; accepted_offer_id: string | null };
  if (req.client_id !== clientId) throw ApiError.forbidden('Only the owning client can review this repair');
  if (req.status !== 'completed') {
    throw ApiError.unprocessable('Only a completed repair can be reviewed', 'REQUEST_NOT_COMPLETED');
  }
  if (!req.accepted_offer_id) throw ApiError.unprocessable('This request has no accepted offer', 'NO_ACCEPTED_OFFER');
  const { data: offer } = await supabaseAdmin
    .from('offers')
    .select('technician_id')
    .eq('id', req.accepted_offer_id)
    .single();
  if (!offer) throw ApiError.notFound('Accepted offer not found', 'OFFER_NOT_FOUND');
  const technicianId = (offer as { technician_id: string }).technician_id;

  const { data, error } = await supabaseAdmin
    .from('reviews')
    .insert({ request_id: requestId, client_id: clientId, technician_id: technicianId, rating, comment: comment ?? null })
    .select()
    .single();
  if (error) {
    if (error.code === '23505') {
      throw ApiError.conflict('This repair has already been reviewed', 'DUPLICATE_REVIEW');
    }
    throw ApiError.badRequest(safeDbMessage('reviews: Could not create review', error, 'Could not create review'), 'REVIEW_CREATE_FAILED');
  }
  await notify({
    userId: technicianId,
    type: 'review_received',
    title: 'You received a new review',
    body: `Rating: ${rating}/5.`,
    relatedRequestId: requestId,
  });
  return data as Record<string, unknown>;
}

export async function listTechnicianReviews(
  technicianId: string,
  pagination: PaginationQuery,
): Promise<PaginatedResult<Record<string, unknown>> & { ratingAvg: number | null; reviewCount: number }> {
  const { from, to } = pageRange(pagination);
  const { data, error, count } = await supabaseAdmin
    .from('reviews')
    .select('*', { count: 'exact' })
    .eq('technician_id', technicianId)
    .order('created_at', { ascending: false })
    .range(from, to);
  if (error) {
    logSupabaseError('listTechnicianReviews', error);
    throw new ApiError(500, 'REVIEW_LIST_FAILED', 'Could not list reviews');
  }
  const rows = (data ?? []) as Record<string, unknown>[];
  // Average over the returned page is misleading when paginated;
  // compute it over all reviews for this technician.
  const { data: all } = await supabaseAdmin.from('reviews').select('rating').eq('technician_id', technicianId);
  const allNums = ((all ?? []) as { rating: number }[]).map((r) => r.rating);
  const ratingAvg = allNums.length > 0 ? Math.round((allNums.reduce((a, b) => a + b, 0) / allNums.length) * 10) / 10 : null;
  const page = paginatedResponse(rows, count ?? 0, pagination);
  return { ...page, ratingAvg, reviewCount: count ?? 0 };
}

export async function listMyReviews(
  clientId: string,
  pagination: PaginationQuery,
): Promise<PaginatedResult<Record<string, unknown>>> {
  const { from, to } = pageRange(pagination);
  const { data, error, count } = await supabaseAdmin
    .from('reviews')
    .select('*', { count: 'exact' })
    .eq('client_id', clientId)
    .order('created_at', { ascending: false })
    .range(from, to);
  if (error) {
    logSupabaseError('listMyReviews', error);
    throw new ApiError(500, 'REVIEW_LIST_FAILED', 'Could not list reviews');
  }
  return paginatedResponse((data ?? []) as Record<string, unknown>[], count ?? 0, pagination);
}
