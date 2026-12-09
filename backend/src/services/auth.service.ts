import { supabaseAdmin, supabaseAnon } from '../config/supabase';
import { ApiError } from '../utils/errors';
import { normalizePhone } from '../utils/phone';
import type { UserRole } from '../middleware/auth';
import { upsertTechnicianProfile } from './technicians.service';
import { createService, type ServiceInput } from './services.service';

/** Roles public signup may create. 'admin' is never creatable here. */
export const PUBLIC_SIGNUP_ROLES = ['client', 'technician'] as const;

export interface AuthSession {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  tokenType: string;
  user: { id: string; email: string | undefined; emailVerified: boolean };
}

export interface TechnicianProfileSignupInput {
  phone?: string;
  address?: string;
  city?: string;
  latitude?: number;
  longitude?: number;
  bio?: string;
  specialties?: string;
}

export interface SignupInput {
  email: string;
  password: string;
  fullName: string;
  role: UserRole;
  phone?: string;
  /**
   * Technician-only. Collected by the registration form and
   * persisted in this same signup flow (technician_profiles +
   * technician_locations rows, verification_status 'pending').
   * Rejected for role 'client' by the validator.
   */
  technicianProfile?: TechnicianProfileSignupInput;
  /** Technician-only service list (max 10), persisted via createService (idempotent by name). */
  services?: ServiceInput[];
}

export interface SignupResult {
  session: AuthSession | null;
  userId: string;
  /**
   * Technician-only. Present when the technician profile was
   * stored during signup; servicesStored is how many services
   * from the signup payload are now present for the technician.
   */
  technicianProfile?: { stored: boolean; verificationStatus: 'pending'; servicesStored: number };
}

/**
 * Deletes a Supabase Auth user, best effort. The foreign-key
 * cascades do the rest of the rollback for a failed signup:
 * profiles → auth.users, and technician_profiles /
 * technician_locations / services → profiles are all
 * ON DELETE CASCADE, so deleting the Auth user removes the
 * profile row and every technician row created in this flow.
 * No half-registered technician can survive a failed signup.
 */
async function deleteAuthUserBestEffort(userId: string): Promise<void> {
  try {
    await supabaseAdmin.auth.admin.deleteUser(userId);
  } catch (cleanupError) {
    console.error('Signup cleanup failed (orphan Auth user may remain):', cleanupError);
  }
}

/**
 * Auth runs on Supabase Auth — the backend never stores or
 * hashes passwords. Signup uses the anon client so Supabase
 * sends the verification email (per the project Auth settings)
 * and enforces email confirmation; the backend then creates
 * the matching profiles row with the service-role client.
 *
 * There is NO webhook endpoint here by design: profile creation
 * happens in signup() below and in ensureProfile() (used when
 * a user signed up directly through Supabase Auth, e.g. from
 * the frontend). A webhook that created profiles from an
 * unauthenticated HTTP call would be a privilege-escalation
 * hole; do not add one without a verified Supabase signature.
 */
export async function signup(input: SignupInput): Promise<SignupResult> {
  // Defense in depth: the Zod validator already rejects
  // role:"admin", but the service enforces it again so no
  // caller (and no future route) can ever create an admin
  // through public signup. Admins are created only by the
  // first-admin script or by an existing admin promoting a
  // user (PATCH /auth/users/:id/role).
  if (!PUBLIC_SIGNUP_ROLES.includes(input.role as (typeof PUBLIC_SIGNUP_ROLES)[number])) {
    throw ApiError.badRequest('Admin accounts cannot be created through public signup', 'ADMIN_SIGNUP_FORBIDDEN');
  }
  // Defense in depth: the validator rejects technicianProfile/
  // services for clients, but the service enforces it again so
  // no caller can smuggle technician rows onto a client account.
  if (input.role === 'client' && (input.technicianProfile !== undefined || input.services !== undefined)) {
    throw ApiError.badRequest('technicianProfile and services are only allowed for technicians', 'VALIDATION_ERROR');
  }
  const phone = input.phone ? normalizePhone(input.phone) : null;

  const { data, error } = await supabaseAnon.auth.signUp({
    email: input.email,
    password: input.password,
  });
  if (error || !data.user) {
    throw ApiError.badRequest(error?.message ?? 'Signup failed', 'SIGNUP_FAILED');
  }

  const userId = data.user.id;
  try {
    const { error: profileError } = await supabaseAdmin.from('profiles').insert({
      id: userId,
      role: input.role,
      full_name: input.fullName,
      phone,
      email_verified: Boolean(data.user.email_confirmed_at),
    });
    if (profileError) {
      throw ApiError.badRequest(`Account created but profile failed: ${profileError.message}`, 'PROFILE_CREATE_FAILED');
    }

    if (input.role === 'technician') {
      // Technician profile + location + services are persisted
      // HERE, in the signup flow — not left to a local draft on
      // the frontend. The frontend previously saved them as a
      // draft to submit on first login because signup returned
      // no session and unverified users cannot call
      // PUT /technicians/me; that draft could be lost and the
      // registration stayed incomplete. The profile row starts
      // verification_status 'pending' and availability
      // 'offline' (database defaults, migration 002), so the
      // technician still cannot receive requests until an
      // admin approves them — signup persistence changes
      // nothing about the approval gate.
      const techPhone = input.technicianProfile?.phone
        ? normalizePhone(input.technicianProfile.phone)
        : phone;
      if (!techPhone) {
        throw ApiError.badRequest('Phone number is required for technicians', 'VALIDATION_ERROR');
      }
      const tech = input.technicianProfile ?? {};
      await upsertTechnicianProfile(userId, {
        phone: techPhone,
        address: tech.address,
        city: tech.city,
        latitude: tech.latitude,
        longitude: tech.longitude,
        bio: tech.bio,
        specialties: tech.specialties,
      });
      // Services are created idempotently by name
      // (services.service.createService), so a repeated signup
      // payload or the frontend's first-login draft submission
      // can never create duplicate service rows.
      let servicesStored = 0;
      for (const service of input.services ?? []) {
        await createService(userId, service);
        servicesStored += 1;
      }
      return {
        session: toSession(data.session, data.user),
        userId,
        technicianProfile: { stored: true, verificationStatus: 'pending', servicesStored },
      };
    }

    return { session: toSession(data.session, data.user), userId };
  } catch (err) {
    // Do NOT leave a half-created account: delete the Auth
    // user (best effort) and the FK cascades remove the
    // profile row plus any technician profile / location /
    // service rows created in this flow, so the caller can
    // fix the input and retry with the same email instead of
    // hitting "user already exists" or leaving a technician
    // who is half-registered.
    await deleteAuthUserBestEffort(userId);
    if (err instanceof ApiError) throw err;
    throw ApiError.badRequest('Signup failed', 'SIGNUP_FAILED');
  }
}

export async function login(email: string, password: string): Promise<AuthSession> {
  const { data, error } = await supabaseAnon.auth.signInWithPassword({ email, password });
  if (error || !data.session || !data.user) {
    throw ApiError.unauthorized(error?.message ?? 'Invalid email or password', 'LOGIN_FAILED');
  }
  return toSession(data.session, data.user) as AuthSession;
}

export async function refreshSession(refreshToken: string): Promise<AuthSession> {
  const { data, error } = await supabaseAnon.auth.refreshSession({ refresh_token: refreshToken });
  if (error || !data.session || !data.user) {
    throw ApiError.unauthorized(error?.message ?? 'Invalid refresh token', 'REFRESH_FAILED');
  }
  return toSession(data.session, data.user) as AuthSession;
}

export async function logout(accessToken: string): Promise<void> {
  await supabaseAnon.auth.signOut();
  void accessToken;
}

/**
 * Creates the profiles row for a user who signed up directly
 * through Supabase Auth (not through POST /auth/signup).
 * Idempotent: returns the existing profile when one is present.
 * The role defaults to 'client'; a technician role is only set
 * here when the caller explicitly passes it AND no profile
 * exists yet — roles are never changed by this endpoint.
 * 'admin' is never accepted here either: a caller passing it
 * is silently clamped to 'client' (defense in depth — the
 * validator already rejects it).
 */
export async function ensureProfile(
  userId: string,
  fullName: string,
  role: UserRole = 'client',
  phone?: string,
): Promise<Record<string, unknown>> {
  const safeRole: UserRole = role === 'admin' ? 'client' : role;
  const { data: existing } = await supabaseAdmin
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .single();
  if (existing) return existing as Record<string, unknown>;

  const { data, error } = await supabaseAdmin
    .from('profiles')
    .insert({ id: userId, role: safeRole, full_name: fullName, phone: phone ? normalizePhone(phone) : null })
    .select()
    .single();
  if (error || !data) {
    throw ApiError.badRequest(`Could not create profile: ${error?.message ?? 'unknown error'}`, 'PROFILE_CREATE_FAILED');
  }
  return data as Record<string, unknown>;
}

/** Syncs email_verified from Supabase Auth onto the profile. Returns the profile row. */
export async function getMe(userId: string): Promise<Record<string, unknown>> {
  const { data: authUser } = await supabaseAdmin.auth.admin.getUserById(userId);
  const emailVerified = Boolean(authUser?.user?.email_confirmed_at);

  const { data: profile, error } = await supabaseAdmin
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .single();
  if (error || !profile) throw ApiError.notFound('Profile not found', 'PROFILE_NOT_FOUND');

  if ((profile as Record<string, unknown>).email_verified !== emailVerified) {
    await supabaseAdmin.from('profiles').update({ email_verified: emailVerified }).eq('id', userId);
    (profile as Record<string, unknown>).email_verified = emailVerified;
  }
  return profile as Record<string, unknown>;
}

function toSession(
  session: { access_token: string; refresh_token: string; expires_in?: number; token_type: string } | null,
  user: { id: string; email?: string; email_confirmed_at?: string },
): AuthSession | null {
  if (!session) return null;
  return {
    accessToken: session.access_token,
    refreshToken: session.refresh_token,
    expiresIn: session.expires_in ?? 3600,
    tokenType: session.token_type,
    user: { id: user.id, email: user.email, emailVerified: Boolean(user.email_confirmed_at) },
  };
}
