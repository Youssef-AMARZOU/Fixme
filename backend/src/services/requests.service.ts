import { supabaseAdmin } from '../config/supabase';
import { ApiError, logSupabaseError, safeDbMessage } from '../utils/errors';
import { pageRange, paginatedResponse, type PaginatedResult, type PaginationQuery } from '../utils/pagination';
import { chargeCommission, isEligibleForNewRequests } from './wallet.service';
import { notify } from './notification.service';
import { approximate, distanceKm, expandRadii, isValidLatitude, isValidLongitude, parsePoint, type LatLng } from '../utils/geo';
import { getSettings } from './settings.service';
import { assertActiveCategories } from './technicians.service';
import { isOwnStoragePath } from '../validators/common';

export type RequestStatus =
  | 'pending' | 'searching' | 'offers_received' | 'offer_accepted' | 'confirmed'
  | 'in_progress' | 'completed' | 'cancelled' | 'disputed';

/**
 * Status machine (backend mirror of the DB trigger in
 * migration 003 — the trigger is the final guard, this map
 * produces the user-facing error before the DB rejects it):
 *   pending -> searching, cancelled
 *   searching -> offers_received, cancelled
 *   offers_received -> offer_accepted, cancelled
 *   offer_accepted -> confirmed, in_progress, cancelled, disputed
 *   confirmed -> in_progress, cancelled, disputed   (migration 012)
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
  offer_accepted: ['confirmed', 'in_progress', 'cancelled', 'disputed'],
  confirmed: ['in_progress', 'cancelled', 'disputed'],
  in_progress: ['completed', 'cancelled', 'disputed'],
  completed: ['disputed'],
  disputed: ['in_progress', 'cancelled'],
  cancelled: [],
};

export interface CreateRequestInput {
  deviceType?: string;
  /** device_categories.slug — drives technician matching. */
  deviceCategory?: string;
  deviceBrand?: string;
  deviceModel?: string;
  problemDescription: string;
  latitude?: number;
  longitude?: number;
  locationText?: string;
  /** Optional price (MAD) proposed by the client; offers must be >= it. */
  clientPrice?: number;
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
/**
 * Who is looking at a request decides what they may see:
 *   owner / admin  — everything, exact location;
 *   assigned       — the accepted technician: exact location;
 *   offered        — a technician with an offer on it;
 *   prospect       — a technician matched to it (in their feed)
 *                    who has not offered yet.
 * Offered/prospect technicians get an APPROXIMATE location only.
 */
export type RequestAccess = 'owner' | 'admin' | 'assigned' | 'offered' | 'prospect';

/** Request ids in the technician's matching feed, with distance (migration 012). */
export async function technicianFeed(technicianId: string): Promise<Map<string, number | null>> {
  const settings = await getSettings();
  const radii = expandRadii(settings.nearby_radii_km);
  const { data, error } = await supabaseAdmin.rpc('technician_request_feed', {
    p_technician_id: technicianId,
    p_default_radius_km: radii[radii.length - 1],
  });
  if (error) {
    logSupabaseError('technician_request_feed', error);
    throw new ApiError(500, 'REQUEST_FEED_FAILED', 'Could not load matching requests');
  }
  return new Map(
    ((data ?? []) as { request_id: string; distance_km: number | null }[]).map((r) => [
      r.request_id,
      r.distance_km == null ? null : Number(r.distance_km),
    ]),
  );
}

export async function resolveRequestAccess(
  requestId: string,
  userId: string,
  role: string,
): Promise<{ row: RequestRow; access: RequestAccess }> {
  const row = await getRequestRow(requestId);
  if (role === 'admin') return { row, access: 'admin' };
  if (row.client_id === userId) return { row, access: 'owner' };
  if (role !== 'technician') throw ApiError.forbidden('You do not have access to this repair request');
  if (row.accepted_offer_id) {
    const { data: offer } = await supabaseAdmin
      .from('offers')
      .select('technician_id')
      .eq('id', row.accepted_offer_id)
      .single();
    if (offer && (offer as { technician_id: string }).technician_id === userId) return { row, access: 'assigned' };
  }
  const { data: ownOffer } = await supabaseAdmin
    .from('offers')
    .select('id')
    .eq('request_id', requestId)
    .eq('technician_id', userId)
    .limit(1);
  if (ownOffer && ownOffer.length > 0) return { row, access: 'offered' };
  if (['searching', 'offers_received'].includes(row.status)) {
    // Same gate as the feed listing (listSearchableRequests): only an
    // ELIGIBLE technician (approved, online, funded, no debt) may open a
    // matched request. Without it, any unapproved technician account
    // could read nearby clients' requests by id.
    const eligibility = await isEligibleForNewRequests(userId);
    if (eligibility.eligible) {
      const feed = await technicianFeed(userId);
      if (feed.has(requestId)) return { row, access: 'prospect' };
    }
  }
  throw ApiError.forbidden('You do not have access to this repair request');
}

export async function assertCanReadRequest(requestId: string, userId: string, role: string): Promise<RequestRow> {
  return (await resolveRequestAccess(requestId, userId, role)).row;
}

/** Workshop point of a technician (falls back to their live location). */
export async function technicianPoint(technicianId: string): Promise<LatLng | null> {
  const { data } = await supabaseAdmin.from('technician_profiles').select('location').eq('user_id', technicianId).maybeSingle();
  const workshop = parsePoint((data as { location?: unknown } | null)?.location);
  if (workshop) return workshop;
  const { data: live } = await supabaseAdmin.from('technician_locations').select('location').eq('technician_id', technicianId).maybeSingle();
  return parsePoint((live as { location?: unknown } | null)?.location);
}

/**
 * API shape of a request. The raw PostGIS column is never
 * returned; exact coordinates only for parties entitled to them.
 */
export function presentRequest(
  row: RequestRow,
  exact: boolean,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  const { location: rawLocation, ...rest } = row;
  const point = parsePoint(rawLocation);
  const shown = exact ? point : approximate(point);
  return {
    ...rest,
    latitude: shown?.lat ?? null,
    longitude: shown?.lng ?? null,
    location_is_approximate: !exact && Boolean(point),
    ...extra,
  };
}

export async function createRequest(clientId: string, input: CreateRequestInput): Promise<RequestRow> {
  if (input.latitude !== undefined && !isValidLatitude(input.latitude)) {
    throw ApiError.badRequest('Invalid latitude', 'VALIDATION_ERROR');
  }
  if (input.longitude !== undefined && !isValidLongitude(input.longitude)) {
    throw ApiError.badRequest('Invalid longitude', 'VALIDATION_ERROR');
  }
  if (input.deviceCategory) await assertActiveCategories([input.deviceCategory]);
  const location =
    input.latitude !== undefined && input.longitude !== undefined
      ? `SRID=4326;POINT(${input.longitude} ${input.latitude})`
      : null;
  const { data, error } = await supabaseAdmin
    .from('repair_requests')
    .insert({
      client_id: clientId,
      device_type: input.deviceType ?? input.deviceCategory ?? 'Device',
      device_category: input.deviceCategory ?? null,
      device_brand: input.deviceBrand ?? null,
      device_model: input.deviceModel ?? null,
      problem_description: input.problemDescription,
      location,
      location_text: input.locationText ?? null,
      // Only sent when set, so requests without a price keep working
      // even before migration 014 adds the column.
      ...(input.clientPrice !== undefined ? { client_price: input.clientPrice } : {}),
      status: 'pending',
    })
    .select()
    .single();
  if (error || !data) {
    throw ApiError.badRequest(safeDbMessage('requests: Could not create repair request', error, 'Could not create repair request'), 'REQUEST_CREATE_FAILED');
  }
  return data as RequestRow;
}

export async function getRequest(id: string, userId: string, role: string): Promise<Record<string, unknown>> {
  const { row, access } = await resolveRequestAccess(id, userId, role);
  const exact = access === 'owner' || access === 'admin' || access === 'assigned';
  const extra: Record<string, unknown> = { viewer_access: access };
  if (role === 'technician') {
    extra.distance_km = distanceKm(parsePoint(row.location), await technicianPoint(userId));
  }
  return presentRequest(row, exact, extra);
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
  const rows = (data ?? []) as RequestRow[];
  const offerCounts = await countOffers(rows.map((r) => r.id));
  return paginatedResponse(
    rows.map((r) => presentRequest(r, true, { offer_count: offerCounts.get(r.id) ?? 0 })) as RequestRow[],
    count ?? 0,
    pagination,
  );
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
  // Only requests MATCHED to this technician: same device
  // category, within the request's radius of their workshop,
  // not declined (technician_request_feed, migration 012).
  const feed = await technicianFeed(technicianId);
  const ids = [...feed.keys()];
  if (ids.length === 0) return paginatedResponse([], 0, pagination);
  const { from, to } = pageRange(pagination);
  const { data, error, count } = await supabaseAdmin
    .from('repair_requests')
    .select('*', { count: 'exact' })
    .in('id', ids)
    .order('created_at', { ascending: false })
    .range(from, to);
  if (error) {
    logSupabaseError('listSearchableRequests', error);
    throw new ApiError(500, 'REQUEST_LIST_FAILED', 'Could not list repair requests');
  }
  const rows = (data ?? []) as RequestRow[];
  const { data: myOffers } = await supabaseAdmin
    .from('offers')
    .select('request_id, status, price')
    .eq('technician_id', technicianId)
    .in('request_id', rows.map((r) => r.id));
  const mine = new Map(((myOffers ?? []) as { request_id: string; status: string; price: number }[])
    .filter((o) => o.status !== 'withdrawn')
    .map((o) => [o.request_id, o]));
  const images = await countImages(rows.map((r) => r.id));
  return paginatedResponse(
    rows.map((r) => presentRequest(r, false, {
      distance_km: feed.get(r.id) ?? null,
      my_offer_status: mine.get(r.id)?.status ?? null,
      my_offer_price: mine.get(r.id)?.price ?? null,
      image_count: images.get(r.id) ?? 0,
    })) as RequestRow[],
    count ?? 0,
    pagination,
  );
}

async function countOffers(requestIds: string[]): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (requestIds.length === 0) return counts;
  const { data } = await supabaseAdmin
    .from('offers')
    .select('request_id')
    .in('request_id', requestIds)
    .in('status', ['pending', 'accepted']);
  for (const o of (data ?? []) as { request_id: string }[]) counts.set(o.request_id, (counts.get(o.request_id) ?? 0) + 1);
  return counts;
}

async function countImages(requestIds: string[]): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (requestIds.length === 0) return counts;
  const { data } = await supabaseAdmin.from('request_images').select('request_id').in('request_id', requestIds);
  for (const i of (data ?? []) as { request_id: string }[]) counts.set(i.request_id, (counts.get(i.request_id) ?? 0) + 1);
  return counts;
}

/** Technician declines a matched request: it leaves their feed for good. */
export async function declineRequest(id: string, technicianId: string, reason?: string): Promise<{ declined: true }> {
  const { access } = await resolveRequestAccess(id, technicianId, 'technician');
  if (access === 'assigned') {
    throw ApiError.unprocessable('You cannot decline a job you were selected for', 'CANNOT_DECLINE_ASSIGNED');
  }
  const { data: pending } = await supabaseAdmin
    .from('offers')
    .select('id')
    .eq('request_id', id)
    .eq('technician_id', technicianId)
    .eq('status', 'pending');
  if (pending && pending.length > 0) {
    throw ApiError.unprocessable('Withdraw your pending offer before declining this request', 'OFFER_PENDING');
  }
  const { error } = await supabaseAdmin
    .from('request_declines')
    .upsert({ request_id: id, technician_id: technicianId, reason: reason ?? null }, { onConflict: 'request_id,technician_id' });
  if (error) {
    throw ApiError.badRequest(safeDbMessage('requests: Could not decline', error, 'Could not decline request'), 'DECLINE_FAILED');
  }
  return { declined: true };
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
  const rows = (data ?? []) as RequestRow[];
  const offerCounts = await countOffers(rows.map((r) => r.id));
  return paginatedResponse(
    rows.map((r) => presentRequest(r, true, { offer_count: offerCounts.get(r.id) ?? 0 })) as RequestRow[],
    count ?? 0,
    pagination,
  );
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
  return paginatedResponse(
    ((data ?? []) as RequestRow[]).map((r) => presentRequest(r, true)) as RequestRow[],
    count ?? 0,
    pagination,
  );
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

/**
 * pending -> searching. Finds matching technicians with the
 * admin's progressive radii (e.g. 5 -> 10 -> 25 -> 50 km): stops
 * at the first radius with at least nearby_min_technicians,
 * otherwise keeps the largest radius. The radius is stored on
 * the request (it bounds every technician's feed) and each
 * matched technician is notified. Zero matches is reported to
 * the client honestly — the request stays open and technicians
 * who come online within the radius will still see it.
 */
export async function publishRequest(
  id: string,
  clientId: string,
): Promise<{ request: Record<string, unknown>; matchedTechnicians: number; searchRadiusKm: number }> {
  const row = await getRequestRow(id);
  if (row.client_id !== clientId) throw ApiError.forbidden('Only the owning client can publish this request');
  if (!row.location) {
    throw ApiError.unprocessable(
      'Choose your location (GPS or on the map) before sending the request',
      'LOCATION_REQUIRED',
    );
  }
  const settings = await getSettings();
  const radii = expandRadii(settings.nearby_radii_km);
  let matches: { technician_id: string; distance_km: number }[] = [];
  let radiusKm = radii[radii.length - 1];
  for (const radius of radii) {
    const { data, error } = await supabaseAdmin.rpc('match_technicians_for_request', {
      p_request_id: id,
      p_radius_km: radius,
      p_min_balance: settings.min_wallet_balance_dh,
    });
    if (error) {
      logSupabaseError('match_technicians_for_request', error);
      throw new ApiError(500, 'MATCHING_FAILED', 'Could not search for technicians');
    }
    matches = (data ?? []) as { technician_id: string; distance_km: number }[];
    radiusKm = radius;
    if (matches.length >= settings.nearby_min_technicians) break;
  }

  await transition(id, 'searching', {
    search_radius_km: radiusKm,
    matched_technician_count: matches.length,
  });
  const category = (row.device_category as string | null) ?? (row.device_type as string);
  const device = [row.device_brand, row.device_model].filter(Boolean).join(' ') || category;
  for (const m of matches) {
    await notify({
      userId: m.technician_id,
      type: 'new_request',
      title: 'New repair request near you',
      body: `${device} — ${Number(m.distance_km).toFixed(1)} km from your workshop.`,
      relatedRequestId: id,
    });
  }
  const updated = await getRequestRow(id);
  return { request: presentRequest(updated, true), matchedTechnicians: matches.length, searchRadiusKm: radiusKm };
}

/** Client (or admin) cancels. Every technician involved is told; pending offers are closed. */
export async function cancelRequest(id: string, userId: string, role: string): Promise<Record<string, unknown>> {
  const row = await getRequestRow(id);
  if (role !== 'admin' && row.client_id !== userId) {
    throw ApiError.forbidden('Only the owning client or an admin can cancel this request');
  }
  // Once the repair has started only an admin (dispute handling) may cancel.
  if (role !== 'admin' && ['in_progress', 'completed', 'disputed'].includes(row.status)) {
    throw ApiError.unprocessable(
      `A request that is ${row.status.replace('_', ' ')} cannot be cancelled — open a dispute instead`,
      'CANNOT_CANCEL',
    );
  }
  const { data: involved } = await supabaseAdmin
    .from('offers')
    .select('id, technician_id, status')
    .eq('request_id', id)
    .in('status', ['pending', 'accepted']);
  const updated = await transition(id, 'cancelled');
  await supabaseAdmin.from('offers').update({ status: 'rejected' }).eq('request_id', id).eq('status', 'pending');
  for (const o of (involved ?? []) as { id: string; technician_id: string; status: string }[]) {
    await notify({
      userId: o.technician_id,
      type: 'request_cancelled',
      title: o.status === 'accepted' ? 'A job you were selected for was cancelled' : 'A request you offered on was cancelled',
      relatedRequestId: id,
      relatedOfferId: o.id,
    });
  }
  return presentRequest(updated, true);
}

/** Statuses a client may delete in: nothing has been agreed with a technician yet. */
export const CLIENT_DELETABLE_STATUSES = ['pending', 'searching', 'offers_received', 'cancelled'] as const;
/** Statuses where a technician is committed to the job (blocks deleting either account). */
export const ACTIVE_JOB_STATUSES = ['offer_accepted', 'confirmed', 'in_progress', 'disputed'] as const;

/** Removes the request's photos from Storage (best effort: rows cascade anyway). */
async function removeRequestPhotos(requestIds: string[]): Promise<void> {
  if (!requestIds.length) return;
  const { data } = await supabaseAdmin.from('request_images').select('storage_path').in('request_id', requestIds);
  const paths = ((data ?? []) as { storage_path: string }[]).map((r) => r.storage_path).filter(Boolean);
  if (!paths.length) return;
  const { error } = await supabaseAdmin.storage.from('request-images').remove(paths);
  if (error) logSupabaseError('removeRequestPhotos', error);
}

/**
 * Permanently deletes a request. The owning client may delete it
 * while no technician is committed (pending, searching,
 * offers_received, or once cancelled); an admin may delete any
 * request. Offers, images, chat and history cascade; wallet
 * transactions keep their amounts (related_request_id -> null).
 */
export async function deleteRequest(id: string, userId: string, role: string): Promise<void> {
  const row = await getRequestRow(id);
  if (role !== 'admin' && row.client_id !== userId) {
    throw ApiError.forbidden('Only the client who created this request can delete it');
  }
  if (role !== 'admin' && !(CLIENT_DELETABLE_STATUSES as readonly string[]).includes(row.status)) {
    throw ApiError.unprocessable(
      row.status === 'completed'
        ? 'A completed repair is kept in your history and cannot be deleted'
        : 'A technician is already working on this request: cancel it first, then delete it',
      'CANNOT_DELETE',
    );
  }
  const { data: pending } = await supabaseAdmin
    .from('offers').select('id, technician_id').eq('request_id', id).eq('status', 'pending');
  await removeRequestPhotos([id]);
  const { error } = await supabaseAdmin.from('repair_requests').delete().eq('id', id);
  if (error) {
    throw ApiError.badRequest(safeDbMessage('requests: Could not delete request', error, 'Could not delete request'), 'REQUEST_DELETE_FAILED');
  }
  for (const o of (pending ?? []) as { id: string; technician_id: string }[]) {
    await notify({
      userId: o.technician_id,
      type: 'request_cancelled',
      title: 'A request you offered on was removed by the client',
    });
  }
}

/** Deletes every photo of a client's requests (used before deleting the account). */
export async function removeAllPhotosOfClient(clientId: string): Promise<void> {
  const { data } = await supabaseAdmin.from('repair_requests').select('id').eq('client_id', clientId);
  await removeRequestPhotos(((data ?? []) as { id: string }[]).map((r) => r.id));
}

async function assertAcceptedTechnician(row: RequestRow, technicianId: string, action: string): Promise<void> {
  if (!row.accepted_offer_id) throw ApiError.unprocessable('No offer has been accepted for this request', 'NO_ACCEPTED_OFFER');
  const { data: offer } = await supabaseAdmin.from('offers').select('technician_id').eq('id', row.accepted_offer_id).single();
  if (!offer || (offer as { technician_id: string }).technician_id !== technicianId) {
    throw ApiError.forbidden(`Only the technician whose offer was accepted can ${action}`);
  }
}

/** offer_accepted -> confirmed: the selected technician confirms the job. */
export async function confirmJob(id: string, technicianId: string): Promise<Record<string, unknown>> {
  const row = await getRequestRow(id);
  await assertAcceptedTechnician(row, technicianId, 'confirm this job');
  const updated = await transition(id, 'confirmed');
  await notify({
    userId: row.client_id,
    type: 'job_confirmed',
    title: 'Your technician confirmed the job',
    relatedRequestId: id,
  });
  return presentRequest(updated, true);
}

/** confirmed (or offer_accepted) -> in_progress: only the accepted technician. */
export async function startRepair(id: string, technicianId: string): Promise<RequestRow> {
  const row = await getRequestRow(id);
  await assertAcceptedTechnician(row, technicianId, 'start this repair');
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
