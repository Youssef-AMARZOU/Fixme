import { supabaseAdmin } from '../config/supabase';
import { ApiError, logSupabaseError } from '../utils/errors';
import { pageRange, paginatedResponse, type PaginatedResult, type PaginationQuery } from '../utils/pagination';

export async function listNotifications(
  userId: string,
  pagination: PaginationQuery,
  unreadOnly?: boolean,
): Promise<PaginatedResult<Record<string, unknown>>> {
  const { from, to } = pageRange(pagination);
  let query = supabaseAdmin.from('notifications').select('*', { count: 'exact' }).eq('user_id', userId);
  if (unreadOnly) query = query.eq('is_read', false);
  const { data, error, count } = await query.order('created_at', { ascending: false }).range(from, to);
  if (error) {
    logSupabaseError('listNotifications', error);
    throw new ApiError(500, 'NOTIFICATION_LIST_FAILED', 'Could not list notifications');
  }
  return paginatedResponse((data ?? []) as Record<string, unknown>[], count ?? 0, pagination);
}

export async function countUnread(userId: string): Promise<number> {
  const { count, error } = await supabaseAdmin
    .from('notifications')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq('is_read', false);
  if (error) {
    logSupabaseError('countUnread', error);
    throw new ApiError(500, 'NOTIFICATION_COUNT_FAILED', 'Could not count unread notifications');
  }
  return count ?? 0;
}

export async function markNotificationRead(id: string, userId: string): Promise<Record<string, unknown>> {
  const { data, error } = await supabaseAdmin
    .from('notifications')
    .update({ is_read: true })
    .eq('id', id)
    .eq('user_id', userId)
    .select()
    .single();
  if (error || !data) throw ApiError.notFound('Notification not found', 'NOTIFICATION_NOT_FOUND');
  return data as Record<string, unknown>;
}

export async function markAllNotificationsRead(userId: string): Promise<{ updated: number }> {
  const { data, error } = await supabaseAdmin
    .from('notifications')
    .update({ is_read: true })
    .eq('user_id', userId)
    .eq('is_read', false)
    .select('id');
  if (error) {
    logSupabaseError('markAllNotificationsRead', error);
    throw new ApiError(500, 'NOTIFICATION_READ_FAILED', 'Could not mark notifications as read');
  }
  return { updated: (data ?? []).length };
}
