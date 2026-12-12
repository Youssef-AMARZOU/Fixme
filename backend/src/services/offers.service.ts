import { supabaseAdmin } from '../config/supabase';
import { ApiError, logSupabaseError, safeDbMessage } from '../utils/errors';
import { pageRange, paginatedResponse, type PaginatedResult, type PaginationQuery } from '../utils/pagination';
import { getSettings } from './settings.service';
import { isEligibleForNewRequests } from './wallet.service';
import { notify } from './notification.service';

type OfferRow = Record<string, unknown> & {
  id: string;
  request_id: string;
  technician_id: string;
  status: string;
  expires_at: string;
};

async function getOfferRow(id: string): Promise<OfferRow> {
  const { data, error } = await supabaseAdmin.from('offers').select('*').eq('id', id).single();
  if (error || !data) throw ApiError.notFound('Offer not found', 'OFFER_NOT_FOUND');
  return data as OfferRow;
}

/** Marks every pending offer past its expiry as 'expired'. Runs before offer reads and on accept. */
export async function expireOffers(): Promise<number> {
  const { data, error } = await supabaseAdmin.rpc('expire_offers');
  if (error) {
    logSupabaseError('expireOffers', error);
    throw new ApiError(500, 'OFFER_EXPIRY_FAILED', safeDbMessage('offers: Could not expire offers', error, 'Could not expire offers'));
  }
  return (data as number) ?? 0;
}

/**
 * Technician submits an offer. Only on requests in
 * 'searching' or 'offers_received', and only if the technician
 * is eligible for NEW requests. The first offer moves the
 * request to 'offers_received'. Expiry = now +
 * offer_expiry_hours (default 24h) from platform_settings.
 * The unique partial index enforces one pending offer per
 * technician per request (DB error 23505 -> 409 here).
 */
export async function createOffer(
  technicianId: string,
  requestId: string,
  price: number,
  estimatedDurationMinutes?: number,
  message?: string,
): Promise<OfferRow> {
  const eligibility = await isEligibleForNewRequests(technicianId);
  if (!eligibility.eligible) {
    throw ApiError.forbidden(
      `You are not eligible to offer on new requests: ${eligibility.reasons.join('; ')}`,
      'NOT_ELIGIBLE_FOR_NEW_REQUESTS',
    );
  }
  const { data: request, error: reqError } = await supabaseAdmin
    .from('repair_requests')
    .select('id, client_id, status')
    .eq('id', requestId)
    .single();
  if (reqError || !request) throw ApiError.notFound('Repair request not found', 'REQUEST_NOT_FOUND');
  const reqRow = request as { client_id: string; status: string };
  if (!['searching', 'offers_received'].includes(reqRow.status)) {
    throw ApiError.unprocessable(`Cannot offer on a request in status ${reqRow.status}`, 'INVALID_REQUEST_STATUS');
  }

  await expireOffers();
  const settings = await getSettings();
  const expiresAt = new Date(Date.now() + settings.offer_expiry_hours * 60 * 60 * 1000).toISOString();

  const { data, error } = await supabaseAdmin
    .from('offers')
    .insert({
      request_id: requestId,
      technician_id: technicianId,
      price,
      estimated_duration_minutes: estimatedDurationMinutes ?? null,
      message: message ?? null,
      expires_at: expiresAt,
    })
    .select()
    .single();
  if (error) {
    if (error.code === '23505') {
      throw ApiError.conflict('You already have a pending offer on this request', 'DUPLICATE_PENDING_OFFER');
    }
    throw ApiError.badRequest(safeDbMessage('offers: Could not create offer', error, 'Could not create offer'), 'OFFER_CREATE_FAILED');
  }

  if (reqRow.status === 'searching') {
    await supabaseAdmin.from('repair_requests').update({ status: 'offers_received' }).eq('id', requestId);
  }
  await notify({
    userId: reqRow.client_id,
    type: 'offer_received',
    title: 'You received a new offer',
    body: `Offer: ${price} DH.`,
    relatedRequestId: requestId,
    relatedOfferId: (data as OfferRow).id,
  });
  return data as OfferRow;
}

export async function listOffersForRequest(
  requestId: string,
  userId: string,
  role: string,
  pagination: PaginationQuery,
): Promise<PaginatedResult<OfferRow>> {
  const { data: request } = await supabaseAdmin
    .from('repair_requests')
    .select('client_id')
    .eq('id', requestId)
    .single();
  if (!request) throw ApiError.notFound('Repair request not found', 'REQUEST_NOT_FOUND');
  const isOwner = (request as { client_id: string }).client_id === userId;
  if (role !== 'admin' && !isOwner && role !== 'technician') {
    throw ApiError.forbidden('You do not have access to the offers on this request');
  }
  await expireOffers();
  const { from, to } = pageRange(pagination);
  let query = supabaseAdmin.from('offers').select('*', { count: 'exact' }).eq('request_id', requestId);
  // A technician sees only their own offer; the client and admins see all.
  if (role === 'technician' && !isOwner) query = query.eq('technician_id', userId);
  const { data, error, count } = await query.order('created_at', { ascending: false }).range(from, to);
  if (error) {
    logSupabaseError('listOffersForRequest', error);
    throw new ApiError(500, 'OFFER_LIST_FAILED', 'Could not list offers');
  }
  return paginatedResponse((data ?? []) as OfferRow[], count ?? 0, pagination);
}

export async function listMyOffers(
  technicianId: string,
  pagination: PaginationQuery,
  status?: string,
): Promise<PaginatedResult<OfferRow>> {
  await expireOffers();
  const { from, to } = pageRange(pagination);
  let query = supabaseAdmin.from('offers').select('*', { count: 'exact' }).eq('technician_id', technicianId);
  if (status) query = query.eq('status', status);
  const { data, error, count } = await query.order('created_at', { ascending: false }).range(from, to);
  if (error) {
    logSupabaseError('listMyOffers', error);
    throw new ApiError(500, 'OFFER_LIST_FAILED', 'Could not list offers');
  }
  return paginatedResponse((data ?? []) as OfferRow[], count ?? 0, pagination);
}

/** Technician withdraws their own pending offer. */
export async function withdrawOffer(offerId: string, technicianId: string): Promise<OfferRow> {
  const offer = await getOfferRow(offerId);
  if (offer.technician_id !== technicianId) throw ApiError.forbidden('Only the technician who made this offer can withdraw it');
  if (offer.status !== 'pending') {
    throw ApiError.unprocessable(`Cannot withdraw an offer in status ${offer.status}`, 'INVALID_OFFER_STATUS');
  }
  const { data, error } = await supabaseAdmin
    .from('offers')
    .update({ status: 'withdrawn' })
    .eq('id', offerId)
    .select()
    .single();
  if (error || !data) throw ApiError.badRequest('Could not withdraw offer', 'OFFER_WITHDRAW_FAILED');
  return data as OfferRow;
}

/**
 * Client accepts one offer. Delegates to the accept_offer()
 * Postgres function (migration 005): in a single transaction
 * the chosen offer becomes 'accepted', every other pending
 * offer on the request becomes 'rejected', and the request
 * moves to 'offer_accepted'. Also creates the conversation
 * row for the client and the accepted technician.
 */
export async function acceptOffer(
  requestId: string,
  offerId: string,
  clientId: string,
): Promise<{ result: Record<string, unknown>; offer: OfferRow }> {
  await expireOffers();
  const { data, error } = await supabaseAdmin.rpc('accept_offer', {
    p_request_id: requestId,
    p_offer_id: offerId,
    p_client_id: clientId,
  });
  if (error) {
    throw ApiError.unprocessable(`Could not accept offer: ${error.message}`, 'OFFER_ACCEPT_FAILED');
  }
  const result = data as Record<string, unknown>;
  const offer = await getOfferRow(offerId);

  const { error: convError } = await supabaseAdmin.from('conversations').upsert(
    { request_id: requestId, client_id: clientId, technician_id: offer.technician_id },
    { onConflict: 'request_id' },
  );
  if (convError) console.error('Conversation creation failed (non-fatal):', convError.message);

  await notify({
    userId: offer.technician_id,
    type: 'offer_accepted',
    title: 'Your offer was accepted',
    body: 'The client accepted your offer. You can start the repair.',
    relatedRequestId: requestId,
    relatedOfferId: offerId,
  });
  return { result, offer };
}
