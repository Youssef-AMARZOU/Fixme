import { createAuthClient, supabaseAdmin } from '../config/supabase';
import { env } from '../config/env';
import { ApiError, isUniqueViolation, safeDbMessage } from '../utils/errors';
import { normalizePhone } from '../utils/phone';
import type { UserRole } from '../middleware/auth';
import { getTechnicianTaxonomy, notifyAdmins, upsertTechnicianProfile } from './technicians.service';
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
  specialties?: string[] | string;
  customSpecialties?: string[];
  deviceCategories?: string[];
  serviceAreaKm?: number;
  serviceAreaText?: string;
  workshopName?: string;
}

export interface ClientLocationInput {
  latitude?: number;
  longitude?: number;
  locationText?: string;
  city?: string;
}

export interface SignupInput {
  email: string;
  password: string;
  fullName: string;
  role: UserRole;
  phone?: string;
  /** Client-only. Real coordinates (geolocation or manual map pick) + optional address/city. */
  clientLocation?: ClientLocationInput;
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
  technicianProfile?: {
    stored: boolean;
    verificationStatus: 'pending';
    servicesStored: number;
    deviceCategoriesStored: number;
    specialtiesStored: number;
  };
}

/**
 * Pre-existing account decision (exported for unit tests).
 * An account pre-existed this signup call when a profiles
 * row already exists for the userId, OR the Auth user was
 * created before this call started (Supabase returns the
 * existing user on a re-signup instead of erroring, so
 * created_at is the giveaway). The 5s skew allowance covers
 * clock differences between the app server and Supabase.
 */
export function isPreExistingAccount(
  profileRow: unknown,
  authUserCreatedAt: string | undefined,
  callStartedAtMs: number,
  identities?: unknown[] | null,
): boolean {
  if (profileRow) return true;
  // With email confirmation on, Supabase answers a signUp for an email that
  // is ALREADY registered with an obfuscated user: a random id that is not in
  // auth.users and an EMPTY identities array (anti-enumeration). Inserting a
  // profile for that fake id fails on the foreign key, which surfaced as
  // "Account created but profile failed". Treat it as an existing account.
  if (Array.isArray(identities) && identities.length === 0) return true;
  if (!authUserCreatedAt) return false;
  const createdAt = Date.parse(authUserCreatedAt);
  return Number.isFinite(createdAt) && createdAt < callStartedAtMs - 5000;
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

  const callStartedAt = Date.now();
  const { data, error } = await createAuthClient().auth.signUp({
    email: input.email,
    password: input.password,
    options: {
      // Verification emails redirect here after Supabase confirms
      // the token. FRONTEND_URL is the deployed site in production
      // (set it in Render env); localhost is only the local-dev
      // default. The Supabase dashboard Site URL must match, or
      // Supabase falls back to its own Site URL setting. When
      // FRONTEND_URL is '*' (CORS reflect-any), no redirect is
      // sent and Supabase uses its Site URL.
      ...(env.FRONTEND_URL.split(',')[0].trim().startsWith('http')
        ? {
            emailRedirectTo: `${env.FRONTEND_URL.split(',')[0].trim().replace(/\/$/, '')}/#/verified`,
          }
        : {}),
    },
  });
  if (error || !data.user) {
    throw ApiError.badRequest(error?.message ?? 'Signup failed', 'SIGNUP_FAILED');
  }

  const userId = data.user.id;

  // --- Pre-existing account guard (HIGH bug fix) ---
  // Supabase signUp does NOT error when the email already
  // exists (it returns the existing user, to avoid account
  // enumeration). The old code then ran the profile insert,
  // which failed on the duplicate, and the catch block
  // DELETED the Auth user — i.e. re-signing up with someone
  // else's email destroyed their real account. Never again:
  // if a profiles row already exists for this userId, or the
  // Auth user predates this call, the account pre-existed and
  // NOTHING is deleted. The caller gets a generic 409 telling
  // them to check their inbox or use password recovery.
  const { data: preExistingProfile } = await supabaseAdmin
    .from('profiles')
    .select('id')
    .eq('id', userId)
    .maybeSingle();
  if (isPreExistingAccount(preExistingProfile, data.user.created_at, callStartedAt, data.user.identities)) {
    throw ApiError.conflict(
      'An account with this email already exists. Check your inbox for the verification email or use password recovery.',
      'ACCOUNT_EXISTS',
    );
  }

  try {
    // Client location (migration 010): real coordinates from
    // geolocation or a manual map pick, stored as PostGIS
    // geography so nearby search can use them later.
    const loc = input.clientLocation;
    const clientLocation =
      loc?.latitude !== undefined && loc?.longitude !== undefined
        ? `SRID=4326;POINT(${loc.longitude} ${loc.latitude})`
        : undefined;
    const { error: profileError } = await supabaseAdmin.from('profiles').insert({
      id: userId,
      role: input.role,
      full_name: input.fullName,
      phone,
      email_verified: Boolean(data.user.email_confirmed_at),
      ...(clientLocation ? { location: clientLocation } : {}),
      ...(loc?.locationText !== undefined ? { location_text: loc.locationText } : {}),
      ...(loc?.city !== undefined ? { city: loc.city } : {}),
    });
    if (profileError) {
      if (isUniqueViolation(profileError, 'profiles_phone_unique')) throw ApiError.conflict('This phone number is already used by another account', 'PHONE_IN_USE');
      throw ApiError.badRequest(safeDbMessage('auth: Account created but profile failed', profileError, 'Account created but profile failed'), 'PROFILE_CREATE_FAILED');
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
        customSpecialties: tech.customSpecialties,
        deviceCategories: tech.deviceCategories,
        serviceAreaKm: tech.serviceAreaKm,
        serviceAreaText: tech.serviceAreaText,
        workshopName: tech.workshopName,
      });
      await notifyAdmins('technician_applied', 'New technician awaiting approval', `${input.fullName} registered as a technician.`);
      // Services are created idempotently by name
      // (services.service.createService), so a repeated signup
      // payload or the frontend's first-login draft submission
      // can never create duplicate service rows.
      let servicesStored = 0;
      for (const service of input.services ?? []) {
        await createService(userId, service);
        servicesStored += 1;
      }
      const taxonomy = await getTechnicianTaxonomy(userId);
      return {
        session: toSession(data.session, data.user),
        userId,
        technicianProfile: {
          stored: true,
          verificationStatus: 'pending',
          servicesStored,
          deviceCategoriesStored: taxonomy.deviceCategories.length,
          specialtiesStored: taxonomy.specialties.length,
        },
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
    //
    // This is safe ONLY because the pre-existing guard above
    // already returned 409 for accounts that existed before
    // this call — by the time we reach this catch, the Auth
    // user was created by THIS signup, so deleting it cannot
    // destroy someone else's account.
    await deleteAuthUserBestEffort(userId);
    if (err instanceof ApiError) throw err;
    throw ApiError.badRequest('Signup failed', 'SIGNUP_FAILED');
  }
}

/** Re-sends the Supabase signup confirmation email. */
export async function resendVerification(email: string): Promise<void> {
  const base = env.FRONTEND_URL.split(',')[0].trim();
  const { error } = await createAuthClient().auth.resend({
    type: 'signup',
    email,
    ...(base.startsWith('http')
      ? { options: { emailRedirectTo: `${base.replace(/\/$/, '')}/#/verified` } }
      : {}),
  });
  if (error) {
    throw ApiError.badRequest(error.message || 'Could not resend verification email', 'RESEND_FAILED');
  }
}

/**
 * Password login with an email address or the (unique) phone
 * number stored on the profile. A phone is resolved to the
 * account's email server-side; an unknown phone gets the same
 * generic error as a wrong password (no account enumeration).
 */
export async function login(identifier: { email?: string; phone?: string }, password: string): Promise<AuthSession> {
  let email = identifier.email;
  if (!email && identifier.phone) {
    const { data: profile } = await supabaseAdmin
      .from('profiles')
      .select('id')
      .eq('phone', normalizePhone(identifier.phone))
      .maybeSingle();
    if (profile) {
      const { data: authUser } = await supabaseAdmin.auth.admin.getUserById((profile as { id: string }).id);
      email = authUser?.user?.email ?? undefined;
    }
    if (!email) throw ApiError.unauthorized('Invalid phone number or password', 'LOGIN_FAILED');
  }
  const { data, error } = await createAuthClient().auth.signInWithPassword({ email: email!, password });
  if (error || !data.session || !data.user) {
    const msg = error?.message ?? 'Invalid email or password';
    if (/email not confirmed/i.test(msg) || error?.code === 'email_not_confirmed') {
      throw ApiError.forbidden(
        'Please verify your email address before signing in. Check your inbox or request a new verification link.',
        'EMAIL_NOT_VERIFIED',
      );
    }
    throw ApiError.unauthorized(identifier.phone ? 'Invalid phone number or password' : msg, 'LOGIN_FAILED');
  }
  return toSession(data.session, data.user) as AuthSession;
}

export async function refreshSession(refreshToken: string): Promise<AuthSession> {
  const { data, error } = await createAuthClient().auth.refreshSession({ refresh_token: refreshToken });
  if (error || !data.session || !data.user) {
    throw ApiError.unauthorized(error?.message ?? 'Invalid refresh token', 'REFRESH_FAILED');
  }
  return toSession(data.session, data.user) as AuthSession;
}

/**
 * Revokes the CALLER's session (the refresh tokens behind the
 * access token they sent). The access token itself stays
 * cryptographically valid until it expires (Supabase JWTs are
 * stateless), but it can no longer be refreshed.
 *
 * The previous implementation called signOut() on the shared
 * server client, which never revoked the caller's token and
 * could revoke whichever user had signed in last on that
 * server instance. An empty/invalid token is a no-op: logging
 * out must never fail on the client side.
 */
export async function logout(accessToken: string): Promise<void> {
  const token = accessToken.trim();
  if (!token) return;
  const { error } = await supabaseAdmin.auth.admin.signOut(token, 'local');
  if (error) {
    // Expired / already-revoked tokens land here; nothing left to revoke.
    console.warn('[FixMe] logout: session revoke skipped:', error.message);
  }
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
  if (existing) {
    await ensureTechnicianRow(userId, (existing as Record<string, unknown>).role as UserRole, phone);
    return existing as Record<string, unknown>;
  }

  const { data, error } = await supabaseAdmin
    .from('profiles')
    .insert({ id: userId, role: safeRole, full_name: fullName, phone: phone ? normalizePhone(phone) : null })
    .select()
    .single();
  if (error || !data) {
    if (isUniqueViolation(error, 'profiles_phone_unique')) throw ApiError.conflict('This phone number is already used by another account', 'PHONE_IN_USE');
    throw ApiError.badRequest(safeDbMessage('auth: Could not create profile', error, 'Could not create profile'), 'PROFILE_CREATE_FAILED');
  }
  await ensureTechnicianRow(userId, safeRole, phone);
  return data as Record<string, unknown>;
}

/**
 * Complete-profile fix: when the resulting role is
 * technician, a technician_profiles row (pending, offline)
 * must exist — otherwise the account is role-only and can
 * never be verified, listed, or receive requests, and admin
 * has nothing to approve. The row is created only when a
 * phone is available (technician_profiles.phone is NOT NULL);
 * without one there is nothing valid to store, and the row
 * is created later by PUT /technicians/me instead.
 */
async function ensureTechnicianRow(userId: string, role: UserRole, phone?: string): Promise<void> {
  if (role !== 'technician') return;
  const { data: existingTech } = await supabaseAdmin
    .from('technician_profiles')
    .select('user_id')
    .eq('user_id', userId)
    .maybeSingle();
  if (existingTech) return;
  const techPhone = phone ? normalizePhone(phone) : null;
  if (!techPhone) return;
  const { error } = await supabaseAdmin.from('technician_profiles').insert({
    user_id: userId,
    phone: techPhone,
  });
  if (error) {
    // The profile already exists; a missing technician row is
    // recoverable later via PUT /technicians/me, so log and
    // continue instead of failing complete-profile.
    console.error('ensureProfile: could not create technician row:', error.message);
  }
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
