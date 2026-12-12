import { supabaseAdmin } from '../config/supabase';
import { ApiError, isUniqueViolation, logSupabaseError, safeDbMessage } from '../utils/errors';
import { normalizePhone } from '../utils/phone';
import { pageRange, paginatedResponse, type PaginatedResult, type PaginationQuery } from '../utils/pagination';

import { isValidLatitude, isValidLongitude } from '../utils/geo';

export interface UpdateProfileInput {
  fullName?: string;
  phone?: string | null;
  avatarUrl?: string | null;
  /** Client location: latitude/longitude are a pair (both or neither). */
  latitude?: number;
  longitude?: number;
  locationText?: string | null;
  city?: string | null;
}

export async function getProfileById(id: string): Promise<Record<string, unknown>> {
  const { data, error } = await supabaseAdmin.from('profiles').select('*').eq('id', id).single();
  if (error || !data) throw ApiError.notFound('Profile not found', 'PROFILE_NOT_FOUND');
  return data as Record<string, unknown>;
}

export async function updateProfile(id: string, input: UpdateProfileInput): Promise<Record<string, unknown>> {
  // Location is a pair: the validator enforces both-or-
  // neither, but the service enforces it again (defense in
  // depth) so no caller can store a half location.
  const hasLat = input.latitude !== undefined;
  const hasLng = input.longitude !== undefined;
  if (hasLat !== hasLng) {
    throw ApiError.badRequest('Latitude and longitude must be provided together', 'VALIDATION_ERROR');
  }
  if (hasLat && (!isValidLatitude(input.latitude as number) || !isValidLongitude(input.longitude as number))) {
    throw ApiError.badRequest('Invalid coordinates', 'VALIDATION_ERROR');
  }
  const patch: Record<string, unknown> = {};
  if (input.fullName !== undefined) patch.full_name = input.fullName;
  if (input.phone !== undefined) patch.phone = input.phone ? normalizePhone(input.phone) : null;
  if (input.avatarUrl !== undefined) patch.avatar_url = input.avatarUrl;
  if (hasLat) {
    patch.location = `SRID=4326;POINT(${input.longitude} ${input.latitude})`;
  }
  if (input.locationText !== undefined) patch.location_text = input.locationText;
  if (input.city !== undefined) patch.city = input.city;
  if (Object.keys(patch).length === 0) return getProfileById(id);

  const { data, error } = await supabaseAdmin
    .from('profiles')
    .update(patch)
    .eq('id', id)
    .select()
    .single();
  if (error || !data) {
    if (isUniqueViolation(error, 'profiles_phone_unique')) throw ApiError.conflict('This phone number is already used by another account', 'PHONE_IN_USE');
    throw ApiError.badRequest(safeDbMessage('profile: Could not update profile', error, 'Could not update profile'), 'PROFILE_UPDATE_FAILED');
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
  // Search matches full name OR phone number (admin needs to
  // find a user by the phone they registered with). The
  // search term is escaped for LIKE wildcards first.
  if (filters.search) {
    // 1) escape LIKE wildcards so the term matches literally;
    // 2) double-quote the value for PostgREST's or() syntax, so a
    //    comma / parenthesis in the term cannot inject or break
    //    filter conditions (quotes and backslashes escaped).
    const likeTerm = filters.search.replace(/[%_\\]/g, (c) => `\\${c}`);
    const quoted = `"%${likeTerm.replace(/["\\]/g, (c) => `\\${c}`)}%"`;
    query = query.or(`full_name.ilike.${quoted},phone.ilike.${quoted}`);
  }
  const { data, error, count } = await query.order('created_at', { ascending: false }).range(from, to);
  if (error) {
    logSupabaseError('listProfiles', error);
    throw new ApiError(500, 'PROFILE_LIST_FAILED', 'Could not list profiles');
  }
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

/**
 * Admin only. Changes a user's role. This is the ONLY way an
 * admin account is created after the first Super Admin
 * (public signup can never set role 'admin'). Used by the
 * first admin to promote further admins / demote a role.
 * The caller may not change their own role (enforced in the
 * controller, which knows the caller id).
 */
export async function setUserRole(
  id: string,
  role: 'client' | 'technician' | 'admin',
): Promise<Record<string, unknown>> {
  const { data, error } = await supabaseAdmin
    .from('profiles')
    .update({ role })
    .eq('id', id)
    .select()
    .single();
  if (error || !data) throw ApiError.notFound('Profile not found', 'PROFILE_NOT_FOUND');
  return data as Record<string, unknown>;
}

/**
 * Admin user detail: the profile row plus the technician
 * profile (phone, location, verification status, bio,
 * specialties) when the user is a technician, the last 5
 * verification decisions, and the wallet summary. This is
 * what the Admin "inspect account" screen shows — one call
 * instead of four.
 */
export async function getUserDetail(id: string): Promise<Record<string, unknown>> {
  const profile = await getProfileById(id);
  const detail: Record<string, unknown> = { profile };

  const { data: techProfile } = await supabaseAdmin
    .from('technician_profiles')
    .select('*')
    .eq('user_id', id)
    .maybeSingle();
  if (techProfile) {
    detail.technicianProfile = techProfile;
    const { data: verifications } = await supabaseAdmin
      .from('technician_verifications')
      .select('*')
      .eq('technician_id', id)
      .order('created_at', { ascending: false })
      .limit(5);
    detail.verifications = verifications ?? [];
    const { data: wallet } = await supabaseAdmin
      .from('wallets')
      .select('balance, commission_debt, updated_at')
      .eq('technician_id', id)
      .maybeSingle();
    detail.wallet = wallet ?? null;
    const { data: services } = await supabaseAdmin
      .from('services')
      .select('id, name, device_types, price_from, description, active, created_at')
      .eq('technician_id', id)
      .order('created_at', { ascending: false });
    detail.services = services ?? [];
    const { data: catRows } = await supabaseAdmin
      .from('technician_device_categories')
      .select('device_categories!inner(slug)')
      .eq('technician_id', id);
    detail.deviceCategories = ((catRows ?? []) as unknown as { device_categories: { slug: string } }[]).map(
      (r) => r.device_categories.slug,
    );
    const { data: specRows } = await supabaseAdmin
      .from('technician_specialties')
      .select('specialties!inner(name)')
      .eq('technician_id', id);
    detail.specialties = ((specRows ?? []) as unknown as { specialties: { name: string } }[]).map((r) => r.specialties.name);
  }
  return detail;
}
