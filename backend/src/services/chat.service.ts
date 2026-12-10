import { supabaseAdmin } from '../config/supabase';
import { ApiError, logSupabaseError } from '../utils/errors';
import { pageRange, paginatedResponse, type PaginatedResult, type PaginationQuery } from '../utils/pagination';
import { notify } from './notification.service';

/**
 * In-app realtime chat. One conversation per repair request,
 * between its client and the technician whose offer was
 * accepted. Messages are delivered in realtime by Supabase
 * Realtime subscriptions on the frontend; this service is the
 * REST side (history, send, read receipts).
 */

async function getConversationRow(id: string): Promise<Record<string, unknown>> {
  const { data, error } = await supabaseAdmin.from('conversations').select('*').eq('id', id).single();
  if (error || !data) throw ApiError.notFound('Conversation not found', 'CONVERSATION_NOT_FOUND');
  return data as Record<string, unknown>;
}

function assertParticipant(conversation: Record<string, unknown>, userId: string): void {
  if (conversation.client_id !== userId && conversation.technician_id !== userId) {
    throw ApiError.forbidden('You are not a participant in this conversation');
  }
}

/** Returns the existing conversation for a request, or creates it (only for its client / accepted technician). */
export async function getOrCreateConversation(
  requestId: string,
  userId: string,
): Promise<Record<string, unknown>> {
  const { data: request, error: reqError } = await supabaseAdmin
    .from('repair_requests')
    .select('id, client_id, accepted_offer_id')
    .eq('id', requestId)
    .single();
  if (reqError || !request) throw ApiError.notFound('Repair request not found', 'REQUEST_NOT_FOUND');
  const req = request as { client_id: string; accepted_offer_id: string | null };
  let technicianId: string | null = null;
  if (req.accepted_offer_id) {
    const { data: offer } = await supabaseAdmin.from('offers').select('technician_id').eq('id', req.accepted_offer_id).single();
    technicianId = offer ? (offer as { technician_id: string }).technician_id : null;
  }
  if (userId !== req.client_id && userId !== technicianId) {
    throw ApiError.forbidden('Only the client and the accepted technician can chat about this repair');
  }
  if (!technicianId) {
    throw ApiError.unprocessable('Chat opens once an offer has been accepted', 'NO_ACCEPTED_OFFER');
  }

  const { data: existing } = await supabaseAdmin
    .from('conversations')
    .select('*')
    .eq('request_id', requestId)
    .single();
  if (existing) return existing as Record<string, unknown>;

  const { data, error } = await supabaseAdmin
    .from('conversations')
    .insert({ request_id: requestId, client_id: req.client_id, technician_id: technicianId })
    .select()
    .single();
  if (error || !data) {
    // Race: another call created it first.
    const { data: retry } = await supabaseAdmin.from('conversations').select('*').eq('request_id', requestId).single();
    if (retry) return retry as Record<string, unknown>;
    throw ApiError.badRequest('Could not create conversation', 'CONVERSATION_CREATE_FAILED');
  }
  return data as Record<string, unknown>;
}

export async function listMyConversations(
  userId: string,
  pagination: PaginationQuery,
): Promise<PaginatedResult<Record<string, unknown>>> {
  const { from, to } = pageRange(pagination);
  const { data, error, count } = await supabaseAdmin
    .from('conversations')
    .select('*', { count: 'exact' })
    .or(`client_id.eq.${userId},technician_id.eq.${userId}`)
    .order('updated_at', { ascending: false })
    .range(from, to);
  if (error) {
    logSupabaseError('listMyConversations', error);
    throw new ApiError(500, 'CONVERSATION_LIST_FAILED', 'Could not list conversations');
  }
  return paginatedResponse((data ?? []) as Record<string, unknown>[], count ?? 0, pagination);
}

export async function listMessages(
  conversationId: string,
  userId: string,
  pagination: PaginationQuery,
): Promise<PaginatedResult<Record<string, unknown>>> {
  const conversation = await getConversationRow(conversationId);
  assertParticipant(conversation, userId);
  const { from, to } = pageRange(pagination);
  const { data, error, count } = await supabaseAdmin
    .from('messages')
    .select('*', { count: 'exact' })
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: true })
    .range(from, to);
  if (error) {
    logSupabaseError('listMessages', error);
    throw new ApiError(500, 'MESSAGE_LIST_FAILED', 'Could not list messages');
  }
  return paginatedResponse((data ?? []) as Record<string, unknown>[], count ?? 0, pagination);
}

export async function sendMessage(
  conversationId: string,
  senderId: string,
  body: string,
): Promise<Record<string, unknown>> {
  const conversation = await getConversationRow(conversationId);
  assertParticipant(conversation, senderId);
  const { data, error } = await supabaseAdmin
    .from('messages')
    .insert({ conversation_id: conversationId, sender_id: senderId, body })
    .select()
    .single();
  if (error || !data) throw ApiError.badRequest('Could not send message', 'MESSAGE_SEND_FAILED');
  await supabaseAdmin.from('conversations').update({ updated_at: new Date().toISOString() }).eq('id', conversationId);
  const otherId = conversation.client_id === senderId ? String(conversation.technician_id) : String(conversation.client_id);
  await notify({
    userId: otherId,
    type: 'message',
    title: 'New message',
    body: body.length > 120 ? `${body.slice(0, 120)}…` : body,
    relatedRequestId: String(conversation.request_id),
  });
  return data as Record<string, unknown>;
}

/** Marks all messages from the other participant as read. */
export async function markConversationRead(conversationId: string, userId: string): Promise<{ updated: number }> {
  const conversation = await getConversationRow(conversationId);
  assertParticipant(conversation, userId);
  const { data, error } = await supabaseAdmin
    .from('messages')
    .update({ read_at: new Date().toISOString() })
    .eq('conversation_id', conversationId)
    .neq('sender_id', userId)
    .is('read_at', null)
    .select('id');
  if (error) {
    logSupabaseError('markConversationRead', error);
    throw new ApiError(500, 'MESSAGE_READ_FAILED', 'Could not mark messages as read');
  }
  return { updated: (data ?? []).length };
}
