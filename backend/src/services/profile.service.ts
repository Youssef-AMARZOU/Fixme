import { supabaseAdmin } from '../config/supabase';
import { ApiError } from '../utils/errors';
import { pageRange, paginatedResponse, type PaginatedResult, type PaginationQuery } from '../utils/pagination';

export interface UpdateProfileInput {
  fullName?: string;
  phone?: string | null;
  avatarUrl?: string | null;
}

export async function getProfileById(id: string): Promise<Record<string, unknown>> {
  const { data, error } = await supabaseAdmin.from('profiles').select('*').eq('id', id).single();
  if (error || !data) throw ApiError.notFound('Profile not found', 'PROFILE_NOT_FOUND');
  return data as Record<string, unknown>;
}

export async function updateProfile(id: string, input: UpdateProfileInput): Promise<Record<string, unknown>> {
  const patch: Record<string, unknown> = {};
  if (input.fullName !== undefined) patch.full_name = input.fullName;
  if (input.phone !== undefined) patch.phone = input.phone;
  if (input.avatarUrl !== undefined) patch.avatar_url = input.avatarUrl;
  if (Object.keys(patch).length === 0) return getProfileById(id);

  const { data, error } = await supabaseAdmin
    .from('profiles')
    .update(patch)
    .eq('id', id)
    .select()
    .single();
  if (error || !data) {
    throw ApiError.badRequest(`Could not update profile: ${error?.message ?? 'unknown error'}`, 'PROFILE_UPDATE_FAILED');
  }
  return data as Record<string, unknown>;
}

export async function listProfiles(
  pagination: PaginationQuery,
  filters: { role?: string; accountStatus?: string; search?: string },
): Promise<PaginatedResult<Record<string, unknown>>> {
  const { from, to } = pageRange(pagination);
  let query = supabaseAdmin.from('profiles').select('*', { count: 'exact' });
  if (filters.role) query = query.eq('role', filters.role);
  if (filters.accountStatus) query = query.eq('account_status', filters.accountStatus);
  if (filters.search) query = query.ilike('full_name', `%${filters.search}%`);
  const { data, error, count } = await query.order('created_at', { ascending: false }).range(from, to);
  if (error) throw new ApiError(500, 'PROFILE_LIST_FAILED', 'Could not list profiles');
  return paginatedResponse((data ?? []) as Record<string, unknown>[], count ?? 0, pagination);
}

/** Admin only. Suspends / bans / reactivates an account. */
export async function setAccountStatus(
  id: string,
  accountStatus: 'active' | 'suspended' | 'banned',
): Promise<Record<string, unknown>> {
  const { data, error } = await supabaseAdmin
    .from('profiles')
    .update({ account_status: accountStatus })
    .eq('id', id)
    .select()
    .single();
  if (error || !data) throw ApiError.notFound('Profile not found', 'PROFILE_NOT_FOUND');
  return data as Record<string, unknown>;
}
