import { supabaseAdmin } from '../config/supabase';

export interface CreateNotificationInput {
  userId: string;
  type: string;
  title: string;
  body?: string;
  relatedRequestId?: string;
  relatedOfferId?: string;
}

/**
 * In-app notifications. Best-effort by design: a failed
 * notification insert must never fail the business operation
 * that triggered it, so callers wrap this in try/catch or use
 * notify() which swallows errors after logging them.
 */
export async function createNotification(input: CreateNotificationInput): Promise<void> {
  const { error } = await supabaseAdmin.from('notifications').insert({
    user_id: input.userId,
    type: input.type,
    title: input.title,
    body: input.body ?? null,
    related_request_id: input.relatedRequestId ?? null,
    related_offer_id: input.relatedOfferId ?? null,
  });
  if (error) throw new Error(`Notification insert failed: ${error.message}`);
}

export async function notify(input: CreateNotificationInput): Promise<void> {
  try {
    await createNotification(input);
  } catch (err) {
    console.error('Notification failed (non-fatal):', err);
  }
}
