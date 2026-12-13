import { supabaseAdmin } from '../config/supabase';
import { ApiError, logSupabaseError, safeDbMessage } from '../utils/errors';
import { normalizePhone } from '../utils/phone';
import { getSettings } from './settings.service';
import { getWallet, isEligibleForNewRequests } from './wallet.service';
import { notify } from './notification.service';
import { logAdminAction } from './adminLog.service';
// Circular with requests.service; both only call each other at runtime.
import { technicianFeed } from './requests.service';
import { approximate, expandRadii, isValidLatitude, isValidLongitude, parsePoint } from '../utils/geo';
import { pageRange, paginatedResponse, type PaginatedResult, type PaginationQuery } from '../utils/pagination';

export interface TechnicianProfileInput {
  phone: string;
  address?: string;
  city?: string;
  latitude?: number;
  longitude?: number;
  bio?: string;
  /** Structured specialties (migration 010). A legacy string is accepted and treated as one item. */
  specialties?: string[] | string;
  customSpecialties?: string[];
  deviceCategories?: string[];
  serviceAreaKm?: number;
  serviceAreaText?: string;
  workshopName?: string;
}

export interface NearbyTechnician {
  technicianId: string;
  fullName: string | null;
  city: string | null;
  availability: string;
  distanceKm: number;
  ratingAvg: number | null;
  reviewCount: number;
}

export interface DeviceCategoryWithSpecialties {
  id: string;
  slug: string;
  name: string;
  sortOrder: number;
  specialties: { id: string; name: string }[];
}

const PUBLIC_TECHNICIAN_SELECT =
  'user_id, phone, address, city, location, availability, verification_status, verified_at, created_at, bio, specialties, workshop_name, custom_specialties, service_area_km, service_area_text, profiles!technician_profiles_user_id_fkey(full_name, avatar_url)';

// Public listing (landing page): NO phone number — a visitor
// must not be able to harvest technicians' phone numbers.
const PUBLIC_LISTING_SELECT =
  'user_id, address, city, availability, verification_status, verified_at, created_at, bio, specialties, workshop_name, custom_specialties, service_area_km, service_area_text, profiles!technician_profiles_user_id_fkey(full_name, avatar_url)';

/** Escapes LIKE wildcards so a search term matches literally. */
function escapeLike(term: string): string {
  return term.replace(/[%_\\]/g, (c) => `\\${c}`);
}

/** Normalizes the specialties input to a trimmed, deduped string array. */
function normalizeSpecialtyNames(input: string[] | string | undefined): string[] {
  if (input === undefined) return [];
  const list = Array.isArray(input) ? input : [input];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of list) {
    const name = String(raw).trim();
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push(name);
  }
  return out;
}

/**
 * Reference data for the registration form: the six device
 * categories (migration 010) with their seeded specialties.
 * Public — no auth needed, no personal data.
 */
export async function listDeviceCategories(
  options: { includeInactive?: boolean } = {},
): Promise<(DeviceCategoryWithSpecialties & { isActive: boolean })[]> {
  let catQuery = supabaseAdmin
    .from('device_categories')
    .select('id, slug, name, sort_order, is_active')
    .order('sort_order', { ascending: true });
  if (!options.includeInactive) catQuery = catQuery.eq('is_active', true);
  const { data: categories, error: catError } = await catQuery;
  if (catError) {
    logSupabaseError('listDeviceCategories', catError);
    throw new ApiError(500, 'CATEGORY_LIST_FAILED', 'Could not list device categories');
  }
  const { data: specialties, error: specError } = await supabaseAdmin
    .from('specialties')
    .select('id, name, category_id')
    .order('name', { ascending: true });
  if (specError) {
    logSupabaseError('listDeviceCategories', specError);
    throw new ApiError(500, 'CATEGORY_LIST_FAILED', 'Could not list specialties');
  }
  const byCategory = new Map<string, { id: string; name: string }[]>();
  for (const row of (specialties ?? []) as { id: string; name: string; category_id: string }[]) {
    const list = byCategory.get(row.category_id) ?? [];
    list.push({ id: row.id, name: row.name });
    byCategory.set(row.category_id, list);
  }
  return ((categories ?? []) as { id: string; slug: string; name: string; sort_order: number; is_active: boolean }[]).map((c) => ({
    id: c.id,
    slug: c.slug,
    name: c.name,
    sortOrder: c.sort_order,
    isActive: c.is_active,
    specialties: byCategory.get(c.id) ?? [],
  }));
}

/** Throws unless every slug is an existing, active category. */
export async function assertActiveCategories(slugs: string[]): Promise<void> {
  if (slugs.length === 0) return;
  const { data } = await supabaseAdmin.from('device_categories').select('slug').in('slug', slugs).eq('is_active', true);
  const known = new Set(((data ?? []) as { slug: string }[]).map((c) => c.slug));
  const unknown = slugs.filter((s) => !known.has(s));
  if (unknown.length > 0) {
    throw ApiError.badRequest(`Unknown or unavailable device category: ${unknown.join(', ')}`, 'INVALID_DEVICE_CATEGORY');
  }
}

/** Admin: create a device category. */
export async function createDeviceCategory(adminId: string, input: { slug: string; name: string; sortOrder?: number }): Promise<Record<string, unknown>> {
  const { data, error } = await supabaseAdmin
    .from('device_categories')
    .insert({ slug: input.slug, name: input.name, sort_order: input.sortOrder ?? 100, is_active: true })
    .select()
    .single();
  if (error || !data) {
    if (error?.code === '23505') throw ApiError.conflict('A category with this slug already exists', 'CATEGORY_EXISTS');
    throw ApiError.badRequest(safeDbMessage('admin: Could not create category', error, 'Could not create category'), 'CATEGORY_CREATE_FAILED');
  }
  await logAdminAction(adminId, 'device_category_created', 'device_category', (data as { id: string }).id, { slug: input.slug, name: input.name });
  return data as Record<string, unknown>;
}

/** Admin: rename / reorder / (de)activate a device category. */
export async function updateDeviceCategory(
  adminId: string,
  id: string,
  patch: { name?: string; sortOrder?: number; isActive?: boolean },
): Promise<Record<string, unknown>> {
  const updates: Record<string, unknown> = {};
  if (patch.name !== undefined) updates.name = patch.name;
  if (patch.sortOrder !== undefined) updates.sort_order = patch.sortOrder;
  if (patch.isActive !== undefined) updates.is_active = patch.isActive;
  const { data, error } = await supabaseAdmin.from('device_categories').update(updates).eq('id', id).select().single();
  if (error || !data) throw ApiError.notFound('Category not found', 'CATEGORY_NOT_FOUND');
  await logAdminAction(adminId, 'device_category_updated', 'device_category', id, updates);
  return data as Record<string, unknown>;
}

/** Technician dashboard overview (all counts are real rows). */
export async function getTechnicianStats(technicianId: string): Promise<Record<string, unknown>> {
  const count = async (q: PromiseLike<{ count: number | null }>) => (await q).count ?? 0;
  const [received, pendingOffers, submittedOffers, acceptedOffers] = await Promise.all([
    count(supabaseAdmin.from('notifications').select('id', { count: 'exact', head: true }).eq('user_id', technicianId).eq('type', 'new_request')),
    count(supabaseAdmin.from('offers').select('id', { count: 'exact', head: true }).eq('technician_id', technicianId).eq('status', 'pending')),
    count(supabaseAdmin.from('offers').select('id', { count: 'exact', head: true }).eq('technician_id', technicianId).neq('status', 'withdrawn')),
    supabaseAdmin.from('offers').select('id').eq('technician_id', technicianId).eq('status', 'accepted'),
  ]);
  const acceptedIds = (((acceptedOffers as { data: { id: string }[] | null }).data) ?? []).map((o) => o.id);
  const { data: jobs } = acceptedIds.length
    ? await supabaseAdmin.from('repair_requests').select('status').in('accepted_offer_id', acceptedIds)
    : { data: [] };
  const statuses = ((jobs ?? []) as { status: string }[]).map((j) => j.status);
  const { data: reviews } = await supabaseAdmin.from('reviews').select('rating').eq('technician_id', technicianId);
  const ratings = ((reviews ?? []) as { rating: number }[]).map((r) => r.rating);
  let openMatching = 0;
  try {
    openMatching = (await technicianFeed(technicianId)).size;
  } catch {
    openMatching = 0;
  }
  return {
    requestsReceived: received,
    openMatchingRequests: openMatching,
    offersSubmitted: submittedOffers,
    offersPending: pendingOffers,
    jobsAccepted: acceptedIds.length,
    jobsActive: statuses.filter((s) => ['offer_accepted', 'confirmed', 'in_progress'].includes(s)).length,
    repairsCompleted: statuses.filter((s) => s === 'completed').length,
    ratingAvg: ratings.length ? Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10 : null,
    reviewCount: ratings.length,
  };
}

/** Replaces the technician's device-category selection (empty array clears it). Returns how many were stored. */
export async function setTechnicianCategories(technicianId: string, slugs: string[]): Promise<number> {
  await assertActiveCategories(slugs);
  const { data: categories, error } = await supabaseAdmin
    .from('device_categories')
    .select('id, slug')
    .in('slug', slugs);
  if (error) {
    logSupabaseError('setTechnicianCategories', error);
    throw new ApiError(500, 'TECHNICIAN_PROFILE_FAILED', safeDbMessage('technicians: Could not save device categories', error, 'Could not save device categories'));
  }
  const { error: deleteError } = await supabaseAdmin
    .from('technician_device_categories')
    .delete()
    .eq('technician_id', technicianId);
  if (deleteError) {
    logSupabaseError('setTechnicianCategories', deleteError);
    throw new ApiError(500, 'TECHNICIAN_PROFILE_FAILED', safeDbMessage('technicians: Could not save device categories', deleteError, 'Could not save device categories'));
  }
  const rows = ((categories ?? []) as { id: string }[]).map((c) => ({
    technician_id: technicianId,
    category_id: c.id,
  }));
  if (rows.length > 0) {
    const { error: insertError } = await supabaseAdmin.from('technician_device_categories').insert(rows);
    if (insertError) {
      logSupabaseError('setTechnicianCategories', insertError);
      throw new ApiError(500, 'TECHNICIAN_PROFILE_FAILED', safeDbMessage('technicians: Could not save device categories', insertError, 'Could not save device categories'));
    }
  }
  return rows.length;
}

/**
 * Replaces the technician's structured specialties.
 * Names matching a seeded specialty (within the technician's
 * chosen categories, or any category when none are chosen)
 * are stored in technician_specialties; names that match
 * nothing are stored in technician_profiles.custom_specialties
 * instead of failing the signup — a technician must never
 * lose their registration because they typed a specialty we
 * did not seed. Explicit customSpecialties are merged in.
 * Returns { stored, custom } counts.
 */
export async function setTechnicianSpecialties(
  technicianId: string,
  names: string[],
  categorySlugs?: string[],
  customNames?: string[],
): Promise<{ stored: number; custom: number }> {
  const normalized = normalizeSpecialtyNames(names);
  const custom = normalizeSpecialtyNames(customNames);

  // Resolve names against the seeded specialties. When the
  // technician chose categories, only those categories count
  // (a "Screen Replacement" for smartphones and one for
  // computers are different rows); otherwise any category.
  const { data: allSpecialties, error } = await supabaseAdmin
    .from('specialties')
    .select('id, name, device_categories!inner(slug)');
  if (error) {
    logSupabaseError('setTechnicianSpecialties', error);
    throw new ApiError(500, 'TECHNICIAN_PROFILE_FAILED', safeDbMessage('technicians: Could not save specialties', error, 'Could not save specialties'));
  }
  const byName = new Map<string, { id: string; slug: string }[]>();
  for (const row of ((allSpecialties ?? []) as unknown as {
    id: string;
    name: string;
    device_categories: { slug: string };
  }[])) {
    const list = byName.get(row.name.toLowerCase()) ?? [];
    list.push({ id: row.id, slug: row.device_categories.slug });
    byName.set(row.name.toLowerCase(), list);
  }
  const matchedIds: string[] = [];
  const unmatched: string[] = [];
  for (const name of normalized) {
    const candidates = (byName.get(name.toLowerCase()) ?? []).filter(
      (c) => !categorySlugs || categorySlugs.length === 0 || categorySlugs.includes(c.slug),
    );
    if (candidates.length > 0) matchedIds.push(candidates[0].id);
    else unmatched.push(name);
  }

  const { error: deleteError } = await supabaseAdmin
    .from('technician_specialties')
    .delete()
    .eq('technician_id', technicianId);
  if (deleteError) {
    logSupabaseError('setTechnicianSpecialties', deleteError);
    throw new ApiError(500, 'TECHNICIAN_PROFILE_FAILED', safeDbMessage('technicians: Could not save specialties', deleteError, 'Could not save specialties'));
  }
  if (matchedIds.length > 0) {
    const { error: insertError } = await supabaseAdmin
      .from('technician_specialties')
      .insert(matchedIds.map((specialty_id) => ({ technician_id: technicianId, specialty_id })));
    if (insertError) {
      logSupabaseError('setTechnicianSpecialties', insertError);
      throw new ApiError(500, 'TECHNICIAN_PROFILE_FAILED', safeDbMessage('technicians: Could not save specialties', insertError, 'Could not save specialties'));
    }
  }

  // Custom specialties = explicit customs + names that matched
  // no seeded specialty. Merged with the ones already stored
  // (a re-submit keeps earlier customs it did not re-send).
  const { data: current } = await supabaseAdmin
    .from('technician_profiles')
    .select('custom_specialties')
    .eq('user_id', technicianId)
    .maybeSingle();
  const existingCustom = ((current as { custom_specialties?: string[] } | null)?.custom_specialties ?? []) as string[];
  const mergedCustom = normalizeSpecialtyNames([...existingCustom, ...custom, ...unmatched]);
  const { error: customError } = await supabaseAdmin
    .from('technician_profiles')
    .update({ custom_specialties: mergedCustom })
    .eq('user_id', technicianId);
  if (customError) {
    logSupabaseError('setTechnicianSpecialties', customError);
    throw new ApiError(500, 'TECHNICIAN_PROFILE_FAILED', safeDbMessage('technicians: Could not save custom specialties', customError, 'Could not save custom specialties'));
  }
  return { stored: matchedIds.length, custom: mergedCustom.length };
}

/** The technician's selected categories + structured specialties (for detail/profile screens). */
export async function getTechnicianTaxonomy(
  technicianId: string,
): Promise<{ deviceCategories: string[]; specialties: string[]; customSpecialties: string[] }> {
  const { data: catRows } = await supabaseAdmin
    .from('technician_device_categories')
    .select('device_categories!inner(slug)')
    .eq('technician_id', technicianId);
  const { data: specRows } = await supabaseAdmin
    .from('technician_specialties')
    .select('specialties!inner(name)')
    .eq('technician_id', technicianId);
  const { data: profile } = await supabaseAdmin
    .from('technician_profiles')
    .select('custom_specialties')
    .eq('user_id', technicianId)
    .maybeSingle();
  return {
    deviceCategories: ((catRows ?? []) as unknown as { device_categories: { slug: string } }[]).map(
      (r) => r.device_categories.slug,
    ),
    specialties: ((specRows ?? []) as unknown as { specialties: { name: string } }[]).map((r) => r.specialties.name),
    customSpecialties: ((profile as { custom_specialties?: string[] } | null)?.custom_specialties ?? []) as string[],
  };
}

/**
 * Creates or updates the caller's technician profile. A new
 * technician starts verification_status 'pending' and cannot
 * receive requests until an admin approves them. Phone and
 * location are required at registration (approved architecture).
 */
export async function upsertTechnicianProfile(
  userId: string,
  input: TechnicianProfileInput,
): Promise<Record<string, unknown>> {
  if (input.latitude !== undefined && !isValidLatitude(input.latitude)) {
    throw ApiError.badRequest('Invalid latitude', 'VALIDATION_ERROR');
  }
  if (input.longitude !== undefined && !isValidLongitude(input.longitude)) {
    throw ApiError.badRequest('Invalid longitude', 'VALIDATION_ERROR');
  }
  const location =
    input.latitude !== undefined && input.longitude !== undefined
      ? `SRID=4326;POINT(${input.longitude} ${input.latitude})`
      : undefined;

  // A REJECTED technician who re-submits their profile gets a
  // second chance: the status returns to 'pending' so an admin
  // can re-review them (a new row is appended to
  // technician_verifications on the next decision). An
  // APPROVED technician editing their profile stays approved —
  // profile edits do not re-trigger verification.
  const { data: existing } = await supabaseAdmin
    .from('technician_profiles')
    .select('verification_status, workshop_name')
    .eq('user_id', userId)
    .maybeSingle();
  const previous = existing as { verification_status?: string; workshop_name?: string | null } | null;
  const wasRejected = previous?.verification_status === 'rejected';
  const wasApproved = previous?.verification_status === 'approved';

  // The legacy `specialties` text column is kept as a
  // comma-joined copy for backward compatibility (older
  // readers); the structured joins are the source of truth.
  const specialtyNames = normalizeSpecialtyNames(input.specialties);

  const { data, error } = await supabaseAdmin
    .from('technician_profiles')
    .upsert(
      {
        user_id: userId,
        phone: normalizePhone(input.phone),
        // Only fields the caller sent are written: a partial edit
        // (or the minimal signup) must not wipe stored values.
        ...(input.address !== undefined ? { address: input.address || null } : {}),
        ...(input.city !== undefined ? { city: input.city || null } : {}),
        ...(input.bio !== undefined ? { bio: input.bio || null } : {}),
        ...(input.workshopName !== undefined ? { workshop_name: input.workshopName || null } : {}),
        ...(input.specialties !== undefined
          ? { specialties: specialtyNames.length > 0 ? specialtyNames.join(', ') : null }
          : {}),
        ...(input.serviceAreaKm !== undefined ? { service_area_km: input.serviceAreaKm } : {}),
        ...(input.serviceAreaText !== undefined ? { service_area_text: input.serviceAreaText } : {}),
        ...(location ? { location } : {}),
        ...(wasRejected
          ? { verification_status: 'pending', verified_at: null, verified_by: null }
          : {}),
      },
      { onConflict: 'user_id' },
    )
    .select()
    .single();
  if (error || !data) {
    throw ApiError.badRequest(safeDbMessage('technicians: Could not save technician profile', error, 'Could not save technician profile'), 'TECHNICIAN_PROFILE_FAILED');
  }

  if (input.latitude !== undefined && input.longitude !== undefined) {
    await supabaseAdmin.from('technician_locations').upsert({
      technician_id: userId,
      location,
      is_online: false,
    });
  }

  // Structured taxonomy (migration 010). Only touched when
  // the caller actually sent the field — an edit that omits
  // deviceCategories must not wipe the stored selection.
  if (input.deviceCategories !== undefined) {
    await setTechnicianCategories(userId, input.deviceCategories);
  }
  if (input.specialties !== undefined || input.customSpecialties !== undefined) {
    await setTechnicianSpecialties(
      userId,
      specialtyNames,
      input.deviceCategories,
      input.customSpecialties,
    );
  }

  // Important changes by an already-approved technician (where
  // they work, what they repair, the business name clients see)
  // are flagged to admins for review. Approval is not revoked
  // automatically — the admin can suspend if something is wrong.
  if (wasApproved) {
    const changed: string[] = [];
    if (location) changed.push('workshop location');
    if (input.deviceCategories !== undefined) changed.push('device specialization');
    if (input.workshopName !== undefined && (input.workshopName || null) !== (previous?.workshop_name ?? null)) {
      changed.push('workshop name');
    }
    if (changed.length > 0) await notifyAdmins('technician_profile_changed', 'Technician profile changed', `Updated: ${changed.join(', ')}.`);
  }
  return data as Record<string, unknown>;
}

/** Best-effort notification to every admin (profile reviews, new applicants). */
export async function notifyAdmins(type: string, title: string, body?: string): Promise<void> {
  const { data } = await supabaseAdmin.from('profiles').select('id').eq('role', 'admin');
  for (const admin of (data ?? []) as { id: string }[]) {
    await notify({ userId: admin.id, type, title, body });
  }
}

/** Who is asking — used to hide unapproved technicians from non-admins. */
export interface TechnicianViewer {
  id: string;
  role: string;
}

/**
 * A technician profile. Non-admin viewers may only see APPROVED
 * technicians (or their own profile) — the same rule as the RLS
 * policy "technician_profiles: approved are public to signed-in
 * users". Pending / rejected technicians (and their phone,
 * address and exact location) are visible to admins only.
 * Calls without a viewer are trusted internal calls.
 */
export async function getTechnicianProfile(
  userId: string,
  viewer?: TechnicianViewer,
): Promise<Record<string, unknown>> {
  const { data, error } = await supabaseAdmin
    .from('technician_profiles')
    .select(PUBLIC_TECHNICIAN_SELECT)
    .eq('user_id', userId)
    .single();
  if (error || !data) throw ApiError.notFound('Technician profile not found', 'TECHNICIAN_NOT_FOUND');
  if (
    viewer &&
    viewer.role !== 'admin' &&
    viewer.id !== userId &&
    (data as { verification_status?: string }).verification_status !== 'approved'
  ) {
    // 404, not 403: do not reveal that an unapproved technician exists.
    throw ApiError.notFound('Technician profile not found', 'TECHNICIAN_NOT_FOUND');
  }
  const taxonomy = await getTechnicianTaxonomy(userId);
  const exact = parsePoint((data as Record<string, unknown>).location);
  // Exact workshop point only for the technician and admins.
  const point = !viewer || viewer.role === 'admin' || viewer.id === userId ? exact : approximate(exact);
  const { location: _loc, ...rest } = data as Record<string, unknown>;
  const stats = (await reviewStats([userId])).get(userId);
  const { data: latest } = await supabaseAdmin
    .from('technician_verifications')
    .select('id, technician_id, admin_id, decision, reason, visit_notes, created_at')
    .eq('technician_id', userId)
    .order('created_at', { ascending: false })
    .limit(1);
  return withClientAliases({
    ...rest,
    latitude: point?.lat ?? null,
    longitude: point?.lng ?? null,
    ...taxonomy,
    ratingAvg: stats?.avg ?? null,
    reviewCount: stats?.count ?? 0,
    // Only the technician themself and admins see the admin note.
    latestVerification: !viewer || viewer.role === 'admin' || viewer.id === userId ? (latest?.[0] ?? null) : null,
    profileComplete: Boolean(exact) && Boolean((rest as { city?: string | null }).city) && taxonomy.deviceCategories.length > 0,
  });
}

/**
 * The web client reads a few fields under their historical
 * names; expose both so neither side has to change in lockstep.
 */
function withClientAliases(row: Record<string, unknown>): Record<string, unknown> {
  const specialties = Array.isArray(row.specialties) ? (row.specialties as string[]) : [];
  const custom = Array.isArray(row.customSpecialties) ? (row.customSpecialties as string[]) : [];
  return {
    ...row,
    service_area: row.service_area_text ?? null,
    service_radius_km: row.service_area_km ?? null,
    device_categories: row.deviceCategories ?? row.device_categories ?? [],
    specialties_list: [...specialties, ...custom],
    // keep the legacy comma-joined text under `specialties` for old readers
    specialties: typeof row.specialties_text === 'string' ? row.specialties_text : [...specialties, ...custom].join(', ') || null,
  };
}

/** Device-category slugs for many technicians in one query. */
async function categoriesFor(technicianIds: string[]): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>();
  if (technicianIds.length === 0) return map;
  const { data } = await supabaseAdmin
    .from('technician_device_categories')
    .select('technician_id, device_categories!inner(slug)')
    .in('technician_id', technicianIds);
  for (const r of (data ?? []) as unknown as { technician_id: string; device_categories: { slug: string } }[]) {
    map.set(r.technician_id, [...(map.get(r.technician_id) ?? []), r.device_categories.slug]);
  }
  return map;
}

export async function listTechnicians(
  pagination: PaginationQuery,
  filters: { verificationStatus?: string; city?: string; availability?: string },
  viewer?: TechnicianViewer,
): Promise<PaginatedResult<Record<string, unknown>>> {
  const { from, to } = pageRange(pagination);
  // Non-admins only ever list approved technicians, whatever
  // verificationStatus they ask for (a client must not be able
  // to enumerate pending/rejected applicants and their phones).
  const verificationStatus =
    viewer && viewer.role !== 'admin' ? 'approved' : filters.verificationStatus;
  let query = supabaseAdmin.from('technician_profiles').select(PUBLIC_TECHNICIAN_SELECT, { count: 'exact' });
  if (verificationStatus) query = query.eq('verification_status', verificationStatus);
  if (filters.city) query = query.ilike('city', `%${escapeLike(filters.city)}%`);
  if (filters.availability) query = query.eq('availability', filters.availability);
  const { data, error, count } = await query.order('created_at', { ascending: false }).range(from, to);
  if (error) {
    logSupabaseError('listTechnicians', error);
    throw new ApiError(500, 'TECHNICIAN_LIST_FAILED', 'Could not list technicians');
  }
  const list = (data ?? []) as Record<string, unknown>[];
  const ids = list.map((r) => String(r.user_id));
  const [cats, ratings] = await Promise.all([categoriesFor(ids), reviewStats(ids)]);
  const rows = list.map((row) => {
    const exact = parsePoint(row.location);
    const point = !viewer || viewer.role === 'admin' || viewer.id === row.user_id ? exact : approximate(exact);
    const { location: _loc, specialties: specialtiesText, ...rest } = row;
    const id = String(row.user_id);
    return withClientAliases({
      ...rest,
      specialties_text: specialtiesText,
      specialties: typeof specialtiesText === 'string' && specialtiesText ? specialtiesText.split(',').map((x) => x.trim()) : [],
      latitude: point?.lat ?? null,
      longitude: point?.lng ?? null,
      deviceCategories: cats.get(id) ?? [],
      ratingAvg: ratings.get(id)?.avg ?? null,
      reviewCount: ratings.get(id)?.count ?? 0,
    });
  });
  return paginatedResponse(rows, count ?? 0, pagination);
}

/** Lists technicians awaiting admin verification (pending first). */
export async function listPendingVerifications(
  pagination: PaginationQuery,
): Promise<PaginatedResult<Record<string, unknown>>> {
  return listTechnicians(pagination, { verificationStatus: 'pending' });
}

/**
 * Public listing for the landing page: approved technicians
 * only, no phone numbers, no wallet data, no precise location
 * (city only). No authentication required — this is the only
 * technician endpoint a visitor may call.
 */
export async function listPublicTechnicians(
  pagination: PaginationQuery,
  filters: { city?: string },
): Promise<PaginatedResult<Record<string, unknown>>> {
  const { from, to } = pageRange(pagination);
  let query = supabaseAdmin
    .from('technician_profiles')
    .select(PUBLIC_LISTING_SELECT, { count: 'exact' })
    .eq('verification_status', 'approved');
  if (filters.city) query = query.ilike('city', `%${escapeLike(filters.city)}%`);
  const { data, error, count } = await query.order('created_at', { ascending: false }).range(from, to);
  if (error) {
    logSupabaseError('listPublicTechnicians', error);
    throw new ApiError(500, 'TECHNICIAN_LIST_FAILED', 'Could not list technicians');
  }
  return paginatedResponse((data ?? []) as Record<string, unknown>[], count ?? 0, pagination);
}

export async function getVerificationHistory(
  technicianId: string,
  pagination: PaginationQuery,
): Promise<PaginatedResult<Record<string, unknown>>> {
  const { from, to } = pageRange(pagination);
  const { data, error, count } = await supabaseAdmin
    .from('technician_verifications')
    .select('*', { count: 'exact' })
    .eq('technician_id', technicianId)
    .order('created_at', { ascending: false })
    .range(from, to);
  if (error) {
    logSupabaseError('getVerificationHistory', error);
    throw new ApiError(500, 'VERIFICATION_HISTORY_FAILED', 'Could not load verification history');
  }
  return paginatedResponse((data ?? []) as Record<string, unknown>[], count ?? 0, pagination);
}

/**
 * Admin verification decision. Only an admin may approve or
 * reject (enforced by requireRole('admin') on the route).
 * The decision is recorded append-only in
 * technician_verifications, the profile is updated, and on
 * approval a wallet row is created so the technician can
 * receive recharges and pay commission.
 */
export async function decideVerification(
  technicianId: string,
  adminId: string,
  decision: 'approved' | 'rejected',
  reason?: string,
  visitNotes?: string,
): Promise<Record<string, unknown>> {
  const { data: profile, error: profileError } = await supabaseAdmin
    .from('technician_profiles')
    .select('user_id, verification_status')
    .eq('user_id', technicianId)
    .single();
  if (profileError || !profile) throw ApiError.notFound('Technician profile not found', 'TECHNICIAN_NOT_FOUND');

  // Status-transition guard: only a technician currently
  // 'pending' can be approved or rejected. Deciding twice on
  // the same technician (or re-approving an already approved
  // one) used to append a second verification row and flip
  // verified_at/verified_by again — now it is a 409.
  const currentStatus = (profile as { verification_status: string }).verification_status;
  if (currentStatus !== 'pending') {
    throw ApiError.conflict(
      `Technician is already ${currentStatus} and cannot be ${decision}`,
      'INVALID_VERIFICATION_STATE',
    );
  }

  const { error: insertError } = await supabaseAdmin.from('technician_verifications').insert({
    technician_id: technicianId,
    admin_id: adminId,
    decision,
    reason: reason ?? null,
    visit_notes: visitNotes ?? null,
  });
  if (insertError) {
    logSupabaseError('decideVerification', insertError);
    throw new ApiError(500, 'VERIFICATION_FAILED', safeDbMessage('technicians: Could not record verification', insertError, 'Could not record verification'));
  }

  const patch: Record<string, unknown> = {
    verification_status: decision,
    verified_at: decision === 'approved' ? new Date().toISOString() : null,
    verified_by: decision === 'approved' ? adminId : null,
  };
  const { data, error } = await supabaseAdmin
    .from('technician_profiles')
    .update(patch)
    .eq('user_id', technicianId)
    .select()
    .single();
  if (error || !data) {
    if (error) logSupabaseError('decideVerification', error);
    throw new ApiError(500, 'VERIFICATION_FAILED', 'Could not update technician profile');
  }

  if (decision === 'approved') {
    await supabaseAdmin.from('wallets').upsert({ technician_id: technicianId }, { onConflict: 'technician_id' });
  }

  await logAdminAction(adminId, `technician_verification_${decision}`, 'technician', technicianId, {
    reason: reason ?? null,
    visit_notes: visitNotes ?? null,
  });
  await notify({
    userId: technicianId,
    type: 'verification',
    title: decision === 'approved' ? 'Your technician account is verified' : 'Your verification was not approved',
    body: reason ?? undefined,
  });
  return data as Record<string, unknown>;
}

/** Technician heartbeat: current location + online flag. Upserts the single current-location row. */
export async function updateLocation(
  technicianId: string,
  latitude: number,
  longitude: number,
  accuracyMeters?: number,
  isOnline?: boolean,
): Promise<Record<string, unknown>> {
  if (!isValidLatitude(latitude) || !isValidLongitude(longitude)) {
    throw ApiError.badRequest('Invalid coordinates', 'VALIDATION_ERROR');
  }
  const location = `SRID=4326;POINT(${longitude} ${latitude})`;
  const { data, error } = await supabaseAdmin
    .from('technician_locations')
    .upsert(
      { technician_id: technicianId, location, accuracy_meters: accuracyMeters ?? null, is_online: isOnline ?? true },
      { onConflict: 'technician_id' },
    )
    .select()
    .single();
  if (error || !data) {
    throw ApiError.badRequest(safeDbMessage('technicians: Could not update location', error, 'Could not update location'), 'LOCATION_FAILED');
  }
  return data as Record<string, unknown>;
}

/** Sets availability (online / offline / busy) on the technician profile. */
export async function setAvailability(
  technicianId: string,
  availability: 'online' | 'offline' | 'busy',
): Promise<Record<string, unknown>> {
  const { data, error } = await supabaseAdmin
    .from('technician_profiles')
    .update({ availability })
    .eq('user_id', technicianId)
    .select()
    .single();
  if (error || !data) throw ApiError.notFound('Technician profile not found', 'TECHNICIAN_NOT_FOUND');
  if (availability !== 'online') {
    await supabaseAdmin.from('technician_locations').update({ is_online: false }).eq('technician_id', technicianId);
  }
  return data as Record<string, unknown>;
}

export async function getEligibility(technicianId: string): Promise<{ eligible: boolean; reasons: string[]; wallet: { balance: number; commission_debt: number } }> {
  const result = await isEligibleForNewRequests(technicianId);
  const wallet = await getWallet(technicianId);
  return { eligible: result.eligible, reasons: result.reasons, wallet: { balance: Number(wallet.balance), commission_debt: Number(wallet.commission_debt) } };
}

// ---------------------------------------------------------------------------
// Nearby search
// ---------------------------------------------------------------------------

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const r = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * r * Math.asin(Math.sqrt(a));
}

interface CandidateRow {
  technician_id: string;
  location: { coordinates: [number, number] } | string;
  technician_profiles?: { verification_status: string; availability: string; city: string | null } | null;
  profiles?: { full_name: string | null } | null;
}

async function reviewStats(technicianIds: string[]): Promise<Map<string, { avg: number | null; count: number }>> {
  const stats = new Map<string, { avg: number | null; count: number }>();
  if (technicianIds.length === 0) return stats;
  const { data } = await supabaseAdmin
    .from('reviews')
    .select('technician_id, rating')
    .in('technician_id', technicianIds);
  const grouped = new Map<string, number[]>();
  for (const row of (data ?? []) as { technician_id: string; rating: number }[]) {
    const list = grouped.get(row.technician_id) ?? [];
    list.push(row.rating);
    grouped.set(row.technician_id, list);
  }
  for (const [id, ratings] of grouped) {
    stats.set(id, { avg: ratings.reduce((a, b) => a + b, 0) / ratings.length, count: ratings.length });
  }
  return stats;
}

/**
 * Nearby search (approved architecture): progressive radii
 * 5 → 10 → 25 → 50 km from platform_settings, stopping at the
 * first radius returning at least nearby_min_technicians
 * (default 3) ELIGIBLE technicians. Eligible = verified +
 * online/available + wallet balance >= min + commission_debt = 0.
 *
 * Primary path: the PostGIS function
 * search_nearby_technicians() (migration 007), which runs
 * ST_DWithin / ST_Distance in the database. Fallback: if that
 * function has not been applied yet, candidates are fetched
 * inside a bounding box and the exact distance is computed
 * here (haversine). Either way the eligibility filters and
 * the radius-expansion rule are identical.
 */
export async function searchNearby(
  latitude: number,
  longitude: number,
): Promise<{ radiusKm: number; minTechnicians: number; technicians: NearbyTechnician[] }> {
  if (!isValidLatitude(latitude) || !isValidLongitude(longitude)) {
    throw ApiError.badRequest('Invalid coordinates', 'VALIDATION_ERROR');
  }
  const settings = await getSettings();
  const radii = expandRadii(settings.nearby_radii_km);
  const minTechnicians = settings.nearby_min_technicians;

  // --- Primary path: PostGIS function (migration 007) ---
  for (const radiusKm of radii) {
    const { data, error } = await supabaseAdmin.rpc('search_nearby_technicians', {
      p_latitude: latitude,
      p_longitude: longitude,
      p_radius_meters: radiusKm * 1000,
      p_min_balance: settings.min_wallet_balance_dh,
    });
    if (!error) {
      const technicians = ((data ?? []) as Record<string, unknown>[]).map((row) => ({
        technicianId: String(row.technician_id),
        fullName: (row.full_name as string | null) ?? null,
        city: (row.city as string | null) ?? null,
        availability: String(row.availability),
        distanceKm: Number(row.distance_km),
        ratingAvg: row.rating_avg === null ? null : Number(row.rating_avg),
        reviewCount: Number(row.review_count ?? 0),
      }));
      if (technicians.length >= minTechnicians || radiusKm === radii[radii.length - 1]) {
        return { radiusKm, minTechnicians, technicians };
      }
      continue;
    }
    if (!/does not exist|42883|PGRST202/i.test(`${error.code ?? ''} ${error.message}`)) {
      logSupabaseError('searchNearby', error);
      throw new ApiError(500, 'NEARBY_SEARCH_FAILED', safeDbMessage('technicians: Nearby search failed', error, 'Nearby search failed'));
    }
    // Function missing (migration 007 not applied yet): fall through to the fallback below.
    break;
  }

  // --- Fallback path (migration 007 not applied): bounding box + haversine ---
  const { data: candidates, error: candError } = await supabaseAdmin
    .from('technician_locations')
    .select(
      'technician_id, location, technician_profiles!inner(verification_status, availability, city), profiles!technician_locations_technician_id_fkey(full_name)',
    )
    .eq('is_online', true);
  if (candError) {
    logSupabaseError('searchNearby', candError);
    throw new ApiError(500, 'NEARBY_SEARCH_FAILED', safeDbMessage('technicians: Nearby search failed', candError, 'Nearby search failed'));
  }

  const eligible: { tech: NearbyTechnician; distanceKm: number }[] = [];
  for (const row of (candidates ?? []) as unknown as CandidateRow[]) {
    const prof = row.technician_profiles;
    if (!prof || prof.verification_status !== 'approved' || prof.availability !== 'online') continue;
    const point = parsePoint(row.location);
    if (!point) continue;
    const distanceKm = haversineKm(latitude, longitude, point.lat, point.lng);
    const wallet = await getWallet(row.technician_id);
    if (Number(wallet.commission_debt) > 0 || Number(wallet.balance) < settings.min_wallet_balance_dh) continue;
    eligible.push({
      tech: {
        technicianId: row.technician_id,
        fullName: row.profiles?.full_name ?? null,
        city: prof.city,
        availability: prof.availability,
        distanceKm: Math.round(distanceKm * 100) / 100,
        ratingAvg: null,
        reviewCount: 0,
      },
      distanceKm,
    });
  }
  const stats = await reviewStats(eligible.map((e) => e.tech.technicianId));
  for (const e of eligible) {
    const s = stats.get(e.tech.technicianId);
    if (s) {
      e.tech.ratingAvg = s.avg === null ? null : Math.round(s.avg * 10) / 10;
      e.tech.reviewCount = s.count;
    }
  }
  for (const radiusKm of radii) {
    const within = eligible
      .filter((e) => e.distanceKm <= radiusKm)
      .sort((a, b) => a.distanceKm - b.distanceKm)
      .map((e) => e.tech);
    if (within.length >= minTechnicians || radiusKm === radii[radii.length - 1]) {
      return { radiusKm, minTechnicians, technicians: within };
    }
  }
  return { radiusKm: radii[radii.length - 1] ?? 50, minTechnicians, technicians: [] };
}
