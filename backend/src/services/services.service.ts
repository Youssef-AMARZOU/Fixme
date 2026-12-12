import { supabaseAdmin } from '../config/supabase';
import { ApiError, logSupabaseError, safeDbMessage } from '../utils/errors';
import { pageRange, paginatedResponse, type PaginatedResult, type PaginationQuery } from '../utils/pagination';

export interface ServiceInput {
  name: string;
  deviceTypes?: string;
  priceFrom?: number;
  description?: string;
  active?: boolean;
}

export interface ServicePatch {
  name?: string;
  deviceTypes?: string | null;
  priceFrom?: number;
  description?: string | null;
  active?: boolean;
}

type ServiceRow = Record<string, unknown> & { id: string; technician_id: string };

async function getServiceRow(id: string): Promise<ServiceRow> {
  const { data, error } = await supabaseAdmin.from('services').select('*').eq('id', id).single();
  if (error || !data) throw ApiError.notFound('Service not found', 'SERVICE_NOT_FOUND');
  return data as ServiceRow;
}

/** Own services (technician). Ownership is checked on every write. */
export async function listMyServices(
  technicianId: string,
  pagination: PaginationQuery,
  active?: boolean,
): Promise<PaginatedResult<Record<string, unknown>>> {
  const { from, to } = pageRange(pagination);
  let query = supabaseAdmin
    .from('services')
    .select('*', { count: 'exact' })
    .eq('technician_id', technicianId);
  if (active !== undefined) query = query.eq('active', active);
  const { data, error, count } = await query.order('created_at', { ascending: false }).range(from, to);
  if (error) {
    logSupabaseError('listMyServices', error);
    throw new ApiError(500, 'SERVICE_LIST_FAILED', 'Could not list services');
  }
  return paginatedResponse((data ?? []) as Record<string, unknown>[], count ?? 0, pagination);
}

/**
 * Creates a service. IDEMPOTENT BY NAME (trim + case-insensitive):
 * if this technician already has a service with the same name,
 * the existing row is returned instead of creating a duplicate.
 *
 * Why: the frontend's first-login draft submission re-sends the
 * services collected at signup, and a signup retry must never
 * produce duplicate rows. Returning the existing row keeps
 * POST /technicians/me/services safe to call twice with the
 * same payload — the response shape and 201 status are
 * unchanged, so existing callers are unaffected.
 */
export async function createService(
  technicianId: string,
  input: ServiceInput,
): Promise<Record<string, unknown>> {
  const normalizedName = input.name.trim().toLowerCase();
  const { data: existing } = await supabaseAdmin
    .from('services')
    .select('*')
    .eq('technician_id', technicianId);
  const duplicate = ((existing ?? []) as Record<string, unknown>[]).find(
    (row) => String(row.name ?? '').trim().toLowerCase() === normalizedName,
  );
  if (duplicate) return duplicate;

  const { data, error } = await supabaseAdmin
    .from('services')
    .insert({
      technician_id: technicianId,
      name: input.name,
      device_types: input.deviceTypes ?? null,
      price_from: input.priceFrom ?? 0,
      description: input.description ?? null,
      active: input.active ?? true,
    })
    .select()
    .single();
  if (error || !data) throw ApiError.badRequest(safeDbMessage('services: Could not create service', error, 'Could not create service'), 'SERVICE_CREATE_FAILED');
  return data as Record<string, unknown>;
}

export async function updateService(
  technicianId: string,
  serviceId: string,
  patch: ServicePatch,
): Promise<Record<string, unknown>> {
  const row = await getServiceRow(serviceId);
  if (row.technician_id !== technicianId) {
    throw ApiError.forbidden('You can only edit your own services');
  }
  const updates: Record<string, unknown> = {};
  if (patch.name !== undefined) updates.name = patch.name;
  if (patch.deviceTypes !== undefined) updates.device_types = patch.deviceTypes;
  if (patch.priceFrom !== undefined) updates.price_from = patch.priceFrom;
  if (patch.description !== undefined) updates.description = patch.description;
  if (patch.active !== undefined) updates.active = patch.active;
  const { data, error } = await supabaseAdmin
    .from('services')
    .update(updates)
    .eq('id', serviceId)
    .select()
    .single();
  if (error || !data) throw ApiError.badRequest(safeDbMessage('services: Could not update service', error, 'Could not update service'), 'SERVICE_UPDATE_FAILED');
  return data as Record<string, unknown>;
}

export async function deleteService(technicianId: string, serviceId: string): Promise<void> {
  const row = await getServiceRow(serviceId);
  if (row.technician_id !== technicianId) {
    throw ApiError.forbidden('You can only delete your own services');
  }
  const { error } = await supabaseAdmin.from('services').delete().eq('id', serviceId);
  if (error) {
    logSupabaseError('deleteService', error);
    throw new ApiError(500, 'SERVICE_DELETE_FAILED', 'Could not delete service');
  }
}

/** Services of one technician (detail page). Only active services of approved technicians are shown to other users. */
export async function listTechnicianServices(
  technicianId: string,
  pagination: PaginationQuery,
): Promise<PaginatedResult<Record<string, unknown>>> {
  const { data: profile } = await supabaseAdmin
    .from('technician_profiles')
    .select('verification_status')
    .eq('user_id', technicianId)
    .maybeSingle();
  if (!profile || (profile as { verification_status: string }).verification_status !== 'approved') {
    throw ApiError.notFound('Technician not found', 'TECHNICIAN_NOT_FOUND');
  }
  const { from, to } = pageRange(pagination);
  const { data, error, count } = await supabaseAdmin
    .from('services')
    .select('*', { count: 'exact' })
    .eq('technician_id', technicianId)
    .eq('active', true)
    .order('created_at', { ascending: false })
    .range(from, to);
  if (error) {
    logSupabaseError('listTechnicianServices', error);
    throw new ApiError(500, 'SERVICE_LIST_FAILED', 'Could not list services');
  }
  return paginatedResponse((data ?? []) as Record<string, unknown>[], count ?? 0, pagination);
}
