import { supabaseAdmin } from '../config/supabase';
import { ApiError, logSupabaseError, safeDbMessage } from '../utils/errors';
import { pageRange, paginatedResponse, type PaginatedResult, type PaginationQuery } from '../utils/pagination';
import { getSettings } from './settings.service';
import { isEligibleForNewRequests } from './wallet.service';
import { notify } from './notification.service';
import { technicianFeed, technicianPoint } from './requests.service';
import { approximate, distanceKm, parsePoint } from '../utils/geo';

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
  estimatedDurationMinutes: number,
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
    .select('*')
    .eq('id', requestId)
    .single();
  if (reqError || !request) throw ApiError.notFound('Repair request not found', 'REQUEST_NOT_FOUND');
  const reqRow = request as { client_id: string; status: string; client_price?: number | string | null };
  if (!['searching', 'offers_received'].includes(reqRow.status)) {
    throw ApiError.unprocessable(`Cannot offer on a request in status ${reqRow.status}`, 'INVALID_REQUEST_STATUS');
  }
  // The client proposed a price: the technician accepts it or asks more.
  const clientPrice = reqRow.client_price != null ? Number(reqRow.client_price) : null;
  if (clientPrice != null && price < clientPrice) {
    throw ApiError.unprocessable(
      `Your price must be at least the client's price (${clientPrice} DH): accept it or offer more`,
      'OFFER_BELOW_CLIENT_PRICE',
    );
  }
  // Compatibility: only a request matched to this technician
  // (device category, radius, not declined) can receive their offer.
  const feed = await technicianFeed(technicianId);
  if (!feed.has(requestId)) {
    throw ApiError.forbidden(
      'This request does not match your specialization or service area',
      'REQUEST_NOT_COMPATIBLE',
    );
  }
  // One offer per technician per request. A withdrawn offer may be
  // replaced; anything else (pending, accepted, rejected, expired) may not.
  const { data: previous } = await supabaseAdmin
    .from('offers')
    .select('id, status')
    .eq('request_id', requestId)
    .eq('technician_id', technicianId)
    .neq('status', 'withdrawn');
  if (previous && previous.length > 0) {
    throw ApiError.conflict('You already sent an offer for this request', 'DUPLICATE_OFFER');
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
      estimated_duration_minutes: estimatedDurationMinutes,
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

  // Race guard: the client may have accepted another offer or
  // cancelled between our status check and this insert.
  const { data: after } = await supabaseAdmin.from('repair_requests').select('status').eq('id', requestId).single();
  const nowStatus = (after as { status: string } | null)?.status;
  if (nowStatus !== 'searching' && nowStatus !== 'offers_received') {
    await supabaseAdmin.from('offers').update({ status: 'rejected' }).eq('id', (data as OfferRow).id);
    throw ApiError.unprocessable('This request was just closed by the client', 'INVALID_REQUEST_STATUS');
  }
  if (nowStatus === 'searching') {
    await supabaseAdmin.from('repair_requests').update({ status: 'offers_received' }).eq('id', requestId).eq('status', 'searching');
  }
  await notify({
    userId: reqRow.client_id,
    type: 'offer_received',
    title: 'You received a new offer',
    body: `Offer: ${price} DH · ${formatDuration(estimatedDurationMinutes)}.`,
    relatedRequestId: requestId,
    relatedOfferId: (data as OfferRow).id,
  });
  return data as OfferRow;
}

function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 1440) return `${Math.round((minutes / 60) * 10) / 10} h`;
  return `${Math.round((minutes / 1440) * 10) / 10} day(s)`;
}

/**
 * Offers on a request. The client and admins see every offer,
 * enriched with what the client needs to choose: technician
 * name, photo, workshop, rating, review count and distance. A
 * technician only ever sees their OWN offer — never competitors'
 * prices.
 */
export async function listOffersForRequest(
  requestId: string,
  userId: string,
  role: string,
  pagination: PaginationQuery,
): Promise<PaginatedResult<OfferRow>> {
  const { data: request } = await supabaseAdmin
    .from('repair_requests')
    .select('client_id, location')
    .eq('id', requestId)
    .single();
  if (!request) throw ApiError.notFound('Repair request not found', 'REQUEST_NOT_FOUND');
  const reqRow = request as { client_id: string; location: unknown };
  const isOwner = reqRow.client_id === userId;
  if (role !== 'admin' && !isOwner && role !== 'technician') {
    throw ApiError.forbidden('You do not have access to the offers on this request');
  }
  await expireOffers();
  const { from, to } = pageRange(pagination);
  let query = supabaseAdmin.from('offers').select('*', { count: 'exact' }).eq('request_id', requestId);
  if (role === 'technician' && !isOwner) query = query.eq('technician_id', userId);
  const { data, error, count } = await query.order('created_at', { ascending: false }).range(from, to);
  if (error) {
    logSupabaseError('listOffersForRequest', error);
    throw new ApiError(500, 'OFFER_LIST_FAILED', 'Could not list offers');
  }
  const offers = (data ?? []) as OfferRow[];
  const techIds = [...new Set(offers.map((o) => o.technician_id))];
  const technicians = await offerTechnicianCards(techIds);
  const requestPoint = parsePoint(reqRow.location);
  const enriched = await Promise.all(
    offers.map(async (o) => {
      const card = technicians.get(o.technician_id);
      const techPoint = await technicianPoint(o.technician_id);
      // Approximate (~1 km) workshop position for the offers map; never the exact point.
      const approx = approximate(techPoint);
      return {
        ...o,
        technician: card
          ? { ...card, distance_km: distanceKm(requestPoint, techPoint), approx_latitude: approx?.lat ?? null, approx_longitude: approx?.lng ?? null }
          : null,
      };
    }),
  );
  return paginatedResponse(enriched as OfferRow[], count ?? 0, pagination);
}

interface TechnicianCard {
  user_id: string;
  full_name: string | null;
  avatar_url: string | null;
  workshop_name: string | null;
  city: string | null;
  verification_status: string;
  rating_avg: number | null;
  review_count: number;
  completed_jobs: number;
}

async function offerTechnicianCards(ids: string[]): Promise<Map<string, TechnicianCard>> {
  const cards = new Map<string, TechnicianCard>();
  if (ids.length === 0) return cards;
  const { data: profiles } = await supabaseAdmin
    .from('technician_profiles')
    .select('user_id, workshop_name, city, verification_status, profiles!technician_profiles_user_id_fkey(full_name, avatar_url)')
    .in('user_id', ids);
  const { data: reviews } = await supabaseAdmin.from('reviews').select('technician_id, rating').in('technician_id', ids);
  const { data: accepted } = await supabaseAdmin.from('offers').select('id, technician_id').in('technician_id', ids).eq('status', 'accepted');
  const acceptedIds = ((accepted ?? []) as { id: string; technician_id: string }[]);
  const { data: done } = acceptedIds.length
    ? await supabaseAdmin.from('repair_requests').select('accepted_offer_id').eq('status', 'completed').in('accepted_offer_id', acceptedIds.map((a) => a.id))
    : { data: [] };
  const doneSet = new Set(((done ?? []) as { accepted_offer_id: string }[]).map((d) => d.accepted_offer_id));
  for (const p of (profiles ?? []) as unknown as {
    user_id: string; workshop_name: string | null; city: string | null; verification_status: string;
    profiles: { full_name: string | null; avatar_url: string | null } | null;
  }[]) {
    const ratings = ((reviews ?? []) as { technician_id: string; rating: number }[])
      .filter((r) => r.technician_id === p.user_id)
      .map((r) => r.rating);
    cards.set(p.user_id, {
      user_id: p.user_id,
      full_name: p.profiles?.full_name ?? null,
      avatar_url: p.profiles?.avatar_url ?? null,
      workshop_name: p.workshop_name,
      city: p.city,
      verification_status: p.verification_status,
      rating_avg: ratings.length ? Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10 : null,
      review_count: ratings.length,
      completed_jobs: acceptedIds.filter((a) => a.technician_id === p.user_id && doneSet.has(a.id)).length,
    });
  }
  return cards;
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
  // Ownership first, so a foreign client gets a clean 403/404 instead of
  // a 422 carrying the database's message (accept_offer re-checks it).
  const { data: owner } = await supabaseAdmin.from('repair_requests').select('client_id').eq('id', requestId).maybeSingle();
  if (!owner) throw ApiError.notFound('Repair request not found');
  if ((owner as { client_id: string }).client_id !== clientId) {
    throw ApiError.forbidden('Only the client who created this request can accept an offer');
  }
  await expireOffers();
  const { data: competing } = await supabaseAdmin
    .from('offers')
    .select('id, technician_id')
    .eq('request_id', requestId)
    .eq('status', 'pending')
    .neq('id', offerId);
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
    body: 'The client accepted your offer. Confirm the job to let them know you are on it.',
    relatedRequestId: requestId,
    relatedOfferId: offerId,
  });
  // accept_offer() closed every other pending offer in the same
  // transaction; tell those technicians the request is closed.
  for (const o of (competing ?? []) as { id: string; technician_id: string }[]) {
    await notify({
      userId: o.technician_id,
      type: 'offer_closed',
      title: 'The client chose another offer',
      body: 'This request is now closed.',
      relatedRequestId: requestId,
      relatedOfferId: o.id,
    });
  }
  return { result, offer };
}
