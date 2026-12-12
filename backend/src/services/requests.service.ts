import { supabaseAdmin } from '../config/supabase';
import { ApiError, logSupabaseError, safeDbMessage } from '../utils/errors';
import { pageRange, paginatedResponse, type PaginatedResult, type PaginationQuery } from '../utils/pagination';
import { chargeCommission, isEligibleForNewRequests } from './wallet.service';
import { notify } from './notification.service';
import { isValidLatitude, isValidLongitude } from '../utils/geo';
import { isOwnStoragePath } from '../validators/common';

export type RequestStatus =
  | 'pending' | 'searching' | 'offers_received' | 'offer_accepted'
  | 'in_progress' | 'completed' | 'cancelled' | 'disputed';

/**
 * Status machine (backend mirror of the DB trigger in
 * migration 003 — the trigger is the final guard, this map
 * produces the user-facing error before the DB rejects it):
 *   pending -> searching, cancelled
 *   searching -> offers_received, cancelled
 *   offers_received -> offer_accepted, cancelled
 *   offer_accepted -> in_progress, cancelled, disputed
 *   in_progress -> completed, cancelled, disputed
 *   completed -> disputed
 *   disputed -> in_progress, cancelled
 *   cancelled -> (terminal)
 * Same-status updates are allowed by the trigger.
 */
const ALLOWED_TRANSITIONS: Record<RequestStatus, RequestStatus[]> = {
  pending: ['searching', 'cancelled'],
  searching: ['offers_received', 'cancelled'],
  offers_received: ['offer_accepted', 'cancelled'],
  offer_accepted: ['in_progress', 'cancelled', 'disputed'],
  in_progress: ['completed', 'cancelled', 'disputed'],
  completed: ['disputed'],
  disputed: ['in_progress', 'cancelled'],
  cancelled: [],
};

export interface CreateRequestInput {
  deviceType: string;
  deviceModel?: string;
  problemDescription: string;
  latitude?: number;
  longitude?: number;
  locationText?: string;
}

type RequestRow = Record<string, unknown> & {
  id: string;
  client_id: string;
  status: RequestStatus;
  accepted_offer_id: string | null;
  final_price: number | null;
  final_price_confirmed_by_client_at: string | null;
  final_price_confirmed_by_technician_at: string | null;
};

async function getRequestRow(id: string): Promise<RequestRow> {
  const { data, error } = await supabaseAdmin.from('repair_requests').select('*').eq('id', id).single();
  if (error || !data) throw ApiError.notFound('Repair request not found', 'REQUEST_NOT_FOUND');
  return data as RequestRow;
}

async function transition(id: string, to: RequestStatus, extra: Record<string, unknown> = {}): Promise<RequestRow> {
  const current = await getRequestRow(id);
  if (current.status !== to && !ALLOWED_TRANSITIONS[current.status].includes(to)) {
    throw ApiError.unprocessable(
      `Cannot move a request from ${current.status} to ${to}`,
      'INVALID_STATUS_TRANSITION',
    );
  }
  const { data, error } = await supabaseAdmin
    .from('repair_requests')
    .update({ status: to, ...extra })
    .eq('id', id)
    .select()
    .single();
  if (error || !data) {
    throw ApiError.unprocessable(`Status change failed: ${error?.message ?? 'unknown error'}`, 'STATUS_CHANGE_FAILED');
  }
  return data as RequestRow;
}

/** A caller may read a request if they own it, are its accepted technician, or are an admin. */
export async function assertCanReadRequest(requestId: string, userId: string, role: string): Promise<RequestRow> {
  const row = await getRequestRow(requestId);
  if (role === 'admin' || row.client_id === userId) return row;
  if (row.accepted_offer_id) {
    const { data: offer } = await supabaseAdmin
      .from('offers')
      .select('technician_id')
      .eq('id', row.accepted_offer_id)
      .single();
    if (offer && (offer as { technician_id: string }).technician_id === userId) return row;
  }
  const { data: ownOffer } = await supabaseAdmin
    .from('offers')
    .select('id')
    .eq('request_id', requestId)
    .eq('technician_id', userId)
    .limit(1);
  if (ownOffer && ownOffer.length > 0) return row;
  throw ApiError.forbidden('You do not have access to this repair request');
}

export async function createRequest(clientId: string, input: CreateRequestInput): Promise<RequestRow> {
  if (input.latitude !== undefined && !isValidLatitude(input.latitude)) {
    throw ApiError.badRequest('Invalid latitude', 'VALIDATION_ERROR');
  }
  if (input.longitude !== undefined && !isValidLongitude(input.longitude)) {
    throw ApiError.badRequest('Invalid longitude', 'VALIDATION_ERROR');
  }
  const location =
    input.latitude !== undefined && input.longitude !== undefined
      ? `SRID=4326;POINT(${input.longitude} ${input.latitude})`
      : null;
  const { data, error } = await supabaseAdmin
    .from('repair_requests')
    .insert({
      client_id: clientId,
      device_type: input.deviceType,
      device_model: input.deviceModel ?? null,
      problem_description: input.problemDescription,
      location,
      location_text: input.locationText ?? null,
      status: 'pending',
    })
    .select()
    .single();
  if (error || !data) {
    throw ApiError.badRequest(safeDbMessage('requests: Could not create repair request', error, 'Could not create repair request'), 'REQUEST_CREATE_FAILED');
  }
  return data as RequestRow;
}

export async function getRequest(id: string, userId: string, role: string): Promise<RequestRow> {
  return assertCanReadRequest(id, userId, role);
}

export async function listMyRequests(
  clientId: string,
  pagination: PaginationQuery,
  status?: string,
): Promise<PaginatedResult<RequestRow>> {
  const { from, to } = pageRange(pagination);
  let query = supabaseAdmin.from('repair_requests').select('*', { count: 'exact' }).eq('client_id', clientId);
  if (status) query = query.eq('status', status);
  const { data, error, count } = await query.order('created_at', { ascending: false }).range(from, to);
  if (error) {
    logSupabaseError('listMyRequests', error);
    throw new ApiError(500, 'REQUEST_LIST_FAILED', 'Could not list repair requests');
  }
  return paginatedResponse((data ?? []) as RequestRow[], count ?? 0, pagination);
}

/**
 * Requests a technician may see and offer on: status
 * 'searching' or 'offers_received'. Only technicians eligible
 * for NEW requests (verified + online + wallet >= min + no
 * debt) may list them — an ineligible technician gets a 403
 * with the reasons, so they know what to fix (recharge, go
 * online, get verified).
 */
export async function listSearchableRequests(
  technicianId: string,
  pagination: PaginationQuery,
): Promise<PaginatedResult<RequestRow>> {
  const eligibility = await isEligibleForNewRequests(technicianId);
  if (!eligibility.eligible) {
    throw ApiError.forbidden(
      `You are not eligible for new requests: ${eligibility.reasons.join('; ')}`,
      'NOT_ELIGIBLE_FOR_NEW_REQUESTS',
    );
  }
  const { from, to } = pageRange(pagination);
  const { data, error, count } = await supabaseAdmin
    .from('repair_requests')
    .select('*', { count: 'exact' })
    .in('status', ['searching', 'offers_received'])
    .order('created_at', { ascending: false })
    .range(from, to);
  if (error) {
    logSupabaseError('listSearchableRequests', error);
    throw new ApiError(500, 'REQUEST_LIST_FAILED', 'Could not list repair requests');
  }
  return paginatedResponse((data ?? []) as RequestRow[], count ?? 0, pagination);
}

/**
 * Admin list of ALL requests (filters: status, client, or the
 * technician assigned via the accepted offer). Used by the
 * Admin Requests screen — previously there was no admin list
 * endpoint at all (migration plan §5.6).
 */
export async function listAllRequests(
  pagination: PaginationQuery,
  filters: { status?: string; clientId?: string; technicianId?: string },
): Promise<PaginatedResult<RequestRow>> {
  const { from, to } = pageRange(pagination);
  let query = supabaseAdmin.from('repair_requests').select('*', { count: 'exact' });
  if (filters.status) query = query.eq('status', filters.status);
  if (filters.clientId) query = query.eq('client_id', filters.clientId);
  if (filters.technicianId) {
    const { data: offers } = await supabaseAdmin
      .from('offers')
      .select('id')
      .eq('technician_id', filters.technicianId)
      .eq('status', 'accepted');
    const ids = ((offers ?? []) as { id: string }[]).map((o) => o.id);
    if (ids.length === 0) return paginatedResponse([], 0, pagination);
    query = query.in('accepted_offer_id', ids);
  }
  const { data, error, count } = await query.order('created_at', { ascending: false }).range(from, to);
  if (error) {
    logSupabaseError('listAllRequests', error);
    throw new ApiError(500, 'REQUEST_LIST_FAILED', 'Could not list repair requests');
  }
  return paginatedResponse((data ?? []) as RequestRow[], count ?? 0, pagination);
}

/**
 * Technician's own repairs: requests where the caller is the
 * accepted technician. Used by the Repairs screen — previously
 * the frontend had to derive this from GET /offers/mine + N
 * GET /requests/:id calls (migration plan §5.6).
 */
export async function listAssignedRequests(
  technicianId: string,
  pagination: PaginationQuery,
  status?: string,
): Promise<PaginatedResult<RequestRow>> {
  const { data: offers } = await supabaseAdmin
    .from('offers')
    .select('id')
    .eq('technician_id', technicianId)
    .eq('status', 'accepted');
  const ids = ((offers ?? []) as { id: string }[]).map((o) => o.id);
  if (ids.length === 0) return paginatedResponse([], 0, pagination);
  const { from, to } = pageRange(pagination);
  let query = supabaseAdmin
    .from('repair_requests')
    .select('*', { count: 'exact' })
    .in('accepted_offer_id', ids);
  if (status) query = query.eq('status', status);
  const { data, error, count } = await query.order('created_at', { ascending: false }).range(from, to);
  if (error) {
    logSupabaseError('listAssignedRequests', error);
    throw new ApiError(500, 'REQUEST_LIST_FAILED', 'Could not list repair requests');
  }
  return paginatedResponse((data ?? []) as RequestRow[], count ?? 0, pagination);
}

export async function updateRequest(
  id: string,
  clientId: string,
  patch: { deviceModel?: string; problemDescription?: string; locationText?: string | null },
): Promise<RequestRow> {
  const row = await getRequestRow(id);
  if (row.client_id !== clientId) throw ApiError.forbidden('Only the owning client can edit this request');
  if (!['pending', 'searching'].includes(row.status)) {
    throw ApiError.unprocessable(`Cannot edit a request in status ${row.status}`, 'INVALID_STATUS_TRANSITION');
  }
  const updates: Record<string, unknown> = {};
  if (patch.deviceModel !== undefined) updates.device_model = patch.deviceModel;
  if (patch.problemDescription !== undefined) updates.problem_description = patch.problemDescription;
  if (patch.locationText !== undefined) updates.location_text = patch.locationText;
  const { data, error } = await supabaseAdmin
    .from('repair_requests')
    .update(updates)
    .eq('id', id)
    .select()
    .single();
  if (error || !data) throw ApiError.badRequest('Could not update request', 'REQUEST_UPDATE_FAILED');
  return data as RequestRow;
}

/** pending -> searching: the request becomes visible to eligible technicians. */
export async function publishRequest(id: string, clientId: string): Promise<RequestRow> {
  const row = await getRequestRow(id);
  if (row.client_id !== clientId) throw ApiError.forbidden('Only the owning client can publish this request');
  const updated = await transition(id, 'searching');
  await notifyEligibleTechnicians(id);
  return updated;
}

async function notifyEligibleTechnicians(_requestId: string): Promise<void> {
  // Deliberately light: realtime new-request delivery happens
  // through Supabase Realtime channels on the frontend (see
  // SETUP-STATUS.md). In-app notifications for new requests
  // are created when a technician opens the searchable list;
  // broadcasting to every technician here would spam users
  // outside the search radius. No-op by design.
}

export async function cancelRequest(id: string, userId: string, role: string): Promise<RequestRow> {
  const row = await getRequestRow(id);
  if (role !== 'admin' && row.client_id !== userId) {
    throw ApiError.forbidden('Only the owning client or an admin can cancel this request');
  }
  const updated = await transition(id, 'cancelled');
  if (row.accepted_offer_id) {
    const { data: offer } = await supabaseAdmin.from('offers').select('technician_id').eq('id', row.accepted_offer_id).single();
    if (offer) {
      await notify({
        userId: (offer as { technician_id: string }).technician_id,
        type: 'request_cancelled',
        title: 'A repair request was cancelled',
        relatedRequestId: id,
      });
    }
  }
  return updated;
}

/** offer_accepted -> in_progress: only the accepted technician, after the client accepted their offer. */
export async function startRepair(id: string, technicianId: string): Promise<RequestRow> {
  const row = await getRequestRow(id);
  if (!row.accepted_offer_id) throw ApiError.unprocessable('No offer has been accepted for this request', 'NO_ACCEPTED_OFFER');
  const { data: offer } = await supabaseAdmin.from('offers').select('technician_id').eq('id', row.accepted_offer_id).single();
  if (!offer || (offer as { technician_id: string }).technician_id !== technicianId) {
    throw ApiError.forbidden('Only the technician whose offer was accepted can start this repair');
  }
  const updated = await transition(id, 'in_progress');
  await notify({ userId: row.client_id, type: 'repair_started', title: 'Your repair has started', relatedRequestId: id });
  return updated;
}

/**
 * Two-party completion, step 1 — technician proposes the
 * final price. Records the price, who proposed it, when, and
 * the technician's own confirmation of it. The request stays
 * in_progress until the client confirms.
 */
export async function proposeCompletion(id: string, technicianId: string, finalPrice: number): Promise<RequestRow> {
  const row = await getRequestRow(id);
  if (row.status !== 'in_progress') {
    throw ApiError.unprocessable(`Cannot propose completion while the request is ${row.status}`, 'INVALID_STATUS_TRANSITION');
  }
  if (!row.accepted_offer_id) throw ApiError.unprocessable('No offer has been accepted for this request', 'NO_ACCEPTED_OFFER');
  const { data: offer } = await supabaseAdmin.from('offers').select('technician_id').eq('id', row.accepted_offer_id).single();
  if (!offer || (offer as { technician_id: string }).technician_id !== technicianId) {
    throw ApiError.forbidden('Only the technician doing this repair can propose the final price');
  }
  const { data, error } = await supabaseAdmin
    .from('repair_requests')
    .update({
      final_price: finalPrice,
      final_price_proposed_by: technicianId,
      completion_proposed_at: new Date().toISOString(),
      final_price_confirmed_by_technician_at: new Date().toISOString(),
    })
    .eq('id', id)
    .select()
    .single();
  if (error || !data) throw ApiError.badRequest('Could not propose completion', 'COMPLETION_PROPOSAL_FAILED');
  await notify({
    userId: row.client_id,
    type: 'completion_proposed',
    title: 'The technician proposed a final price',
    body: `Final price: ${finalPrice} DH. Please review and confirm it.`,
    relatedRequestId: id,
  });
  return data as RequestRow;
}

/**
 * Two-party completion, step 2 — client confirms the final
 * price. If the technician already confirmed (step 1), the
 * request is completed and the commission is charged exactly
 * once via charge_commission() (idempotency
 * 'commission:<request_id>'). If the commission call fails
 * after the status moved to completed, the error is surfaced
 * and POST /requests/:id/complete retries the charge safely
 * (the DB function is idempotent).
 */
export async function confirmCompletion(id: string, clientId: string): Promise<{ request: RequestRow; commission: Record<string, unknown> | null }> {
  const row = await getRequestRow(id);
  if (row.client_id !== clientId) throw ApiError.forbidden('Only the owning client can confirm the final price');
  if (row.status !== 'in_progress') {
    throw ApiError.unprocessable(`Cannot confirm completion while the request is ${row.status}`, 'INVALID_STATUS_TRANSITION');
  }
  if (row.final_price === null) {
    throw ApiError.unprocessable('The technician has not proposed a final price yet', 'NO_FINAL_PRICE');
  }
  if (!row.final_price_confirmed_by_technician_at) {
    throw ApiError.unprocessable('The technician has not confirmed the final price yet', 'TECHNICIAN_NOT_CONFIRMED');
  }
  const { data, error } = await supabaseAdmin
    .from('repair_requests')
    .update({ final_price_confirmed_by_client_at: new Date().toISOString() })
    .eq('id', id)
    .select()
    .single();
  if (error || !data) throw ApiError.badRequest('Could not confirm completion', 'COMPLETION_CONFIRM_FAILED');
  const updated = data as RequestRow;
  return completeRequest(id, updated);
}

/** Final step: in_progress -> completed, then charge the 5% commission once. Callable by client or accepted technician. */
export async function completeRequest(
  id: string,
  preloaded?: RequestRow,
  caller?: { userId: string; role: string },
): Promise<{ request: RequestRow; commission: Record<string, unknown> | null }> {
  const row = preloaded ?? (await getRequestRow(id));
  if (caller && caller.role !== 'admin') {
    // Only the owning client or the accepted technician may
    // trigger the final completion (and its commission charge).
    if (row.client_id !== caller.userId) {
      const { data: offer } = row.accepted_offer_id
        ? await supabaseAdmin.from('offers').select('technician_id').eq('id', row.accepted_offer_id).single()
        : { data: null };
      if (!offer || (offer as { technician_id: string }).technician_id !== caller.userId) {
        throw ApiError.forbidden('Only the owning client or the accepted technician can complete this repair');
      }
    }
  }
  if (row.status === 'completed') {
    // Already completed (e.g. confirm raced, or a retry): the
    // commission function is idempotent, so re-calling it is safe.
    const commission = await chargeCommission(id);
    return { request: row, commission };
  }
  if (row.status !== 'in_progress') {
    throw ApiError.unprocessable(`Cannot complete a request in status ${row.status}`, 'INVALID_STATUS_TRANSITION');
  }
  if (row.final_price === null || !row.final_price_confirmed_by_client_at || !row.final_price_confirmed_by_technician_at) {
    throw ApiError.unprocessable(
      'Completion requires a final price confirmed by both the client and the technician',
      'COMPLETION_NOT_CONFIRMED',
    );
  }
  const completed = await transition(id, 'completed');
  let commission: Record<string, unknown> | null = null;
  try {
    commission = await chargeCommission(id);
  } catch (err) {
    // Status is completed but commission failed: do NOT roll
    // the status back (the repair really is done). Surface
    // the failure so the caller retries POST /complete.
    throw ApiError.unprocessable(
      `Repair marked completed, but charging the commission failed: ${err instanceof Error ? err.message : 'unknown error'}. Retry completing the request.`,
      'COMMISSION_FAILED',
    );
  }
  const { data: offer } = completed.accepted_offer_id
    ? await supabaseAdmin.from('offers').select('technician_id').eq('id', completed.accepted_offer_id).single()
    : { data: null };
  if (offer) {
    await notify({
      userId: (offer as { technician_id: string }).technician_id,
      type: 'repair_completed',
      title: 'Repair completed',
      body: `Final price ${completed.final_price} DH confirmed. Commission charged.`,
      relatedRequestId: id,
    });
  }
  await notify({ userId: completed.client_id, type: 'repair_completed', title: 'Your repair is completed', relatedRequestId: id });
  return { request: completed, commission };
}

/** Client or accepted technician disputes a request (in_progress / completed / offer_accepted). No commission is charged on dispute. */
export async function disputeRequest(id: string, userId: string, role: string): Promise<RequestRow> {
  const row = await getRequestRow(id);
  if (role !== 'admin' && row.client_id !== userId) {
    const { data: offer } = row.accepted_offer_id
      ? await supabaseAdmin.from('offers').select('technician_id').eq('id', row.accepted_offer_id).single()
      : { data: null };
    if (!offer || (offer as { technician_id: string }).technician_id !== userId) {
      throw ApiError.forbidden('Only the client, the accepted technician or an admin can dispute this request');
    }
  }
  return transition(id, 'disputed');
}

/** disputed -> in_progress: admin sends the repair back to work. */
export async function resolveDispute(id: string): Promise<RequestRow> {
  return transition(id, 'in_progress');
}

// --- Request images (metadata only; files live in the private 'request-images' bucket) ---

export async function addRequestImage(
  requestId: string,
  clientId: string,
  storagePath: string,
): Promise<Record<string, unknown>> {
  const row = await getRequestRow(requestId);
  if (row.client_id !== clientId) throw ApiError.forbidden('Only the owning client can add images to this request');
  // The file must live in the client's own Storage folder
  // ("<client id>/…", the rule the Storage policies enforce on
  // upload). Otherwise a client could register another user's
  // object path here and receive a signed URL for it below.
  if (!isOwnStoragePath(storagePath, clientId)) {
    throw ApiError.forbidden('Images must be uploaded to your own storage folder', 'INVALID_STORAGE_PATH');
  }
  const { data, error } = await supabaseAdmin
    .from('request_images')
    .insert({ request_id: requestId, storage_path: storagePath })
    .select()
    .single();
  if (error || !data) throw ApiError.badRequest('Could not add image', 'IMAGE_ADD_FAILED');
  return data as Record<string, unknown>;
}

export async function listRequestImages(
  requestId: string,
  userId: string,
  role: string,
): Promise<{ images: Record<string, unknown>[] }> {
  const request = await assertCanReadRequest(requestId, userId, role);
  const { data, error } = await supabaseAdmin
    .from('request_images')
    .select('*')
    .eq('request_id', requestId)
    .order('created_at', { ascending: true });
  if (error) {
    logSupabaseError('listRequestImages', error);
    throw new ApiError(500, 'IMAGE_LIST_FAILED', 'Could not list images');
  }
  const images: Record<string, unknown>[] = [];
  for (const img of (data ?? []) as Record<string, unknown>[]) {
    // Defense in depth: rows can also be inserted through RLS
    // (request_images: owner manages), bypassing the check in
    // addRequestImage. Only sign objects inside the request
    // owner's folder; never mint a URL for anyone else's file.
    const path = String(img.storage_path);
    if (!isOwnStoragePath(path, request.client_id)) {
      images.push({ ...img, signed_url: null });
      continue;
    }
    const { data: signed } = await supabaseAdmin.storage
      .from('request-images')
      .createSignedUrl(path, 3600);
    images.push({ ...img, signed_url: signed?.signedUrl ?? null });
  }
  return { images };
}
