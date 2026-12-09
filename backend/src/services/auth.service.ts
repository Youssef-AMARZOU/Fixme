import { supabaseAdmin, supabaseAnon } from '../config/supabase';
import { ApiError } from '../utils/errors';
import type { UserRole } from '../middleware/auth';

export interface AuthSession {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  tokenType: string;
  user: { id: string; email: string | undefined; emailVerified: boolean };
}

export interface SignupInput {
  email: string;
  password: string;
  fullName: string;
  role: UserRole;
  phone?: string;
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
export async function signup(input: SignupInput): Promise<{ session: AuthSession | null; userId: string }> {
  const { data, error } = await supabaseAnon.auth.signUp({
    email: input.email,
    password: input.password,
  });
  if (error || !data.user) {
    throw ApiError.badRequest(error?.message ?? 'Signup failed', 'SIGNUP_FAILED');
  }

  const userId = data.user.id;
  const { error: profileError } = await supabaseAdmin.from('profiles').insert({
    id: userId,
    role: input.role,
    full_name: input.fullName,
    phone: input.phone ?? null,
    email_verified: Boolean(data.user.email_confirmed_at),
  });
  if (profileError) {
    // Auth user exists but profile insert failed (e.g. phone
    // already taken): surface it so the caller can fix the
    // input instead of leaving a half-created account.
    throw ApiError.badRequest(`Account created but profile failed: ${profileError.message}`, 'PROFILE_CREATE_FAILED');
  }

  if (input.role === 'technician') {
    // Technician profile row is created by the technician
    // completing their profile (phone + location required);
    // it is NOT auto-created here, so a technician cannot
    // receive requests before supplying location details.
  }

  return { session: toSession(data.session, data.user), userId };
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
 */
export async function ensureProfile(
  userId: string,
  fullName: string,
  role: UserRole = 'client',
  phone?: string,
): Promise<Record<string, unknown>> {
  const { data: existing } = await supabaseAdmin
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .single();
  if (existing) return existing as Record<string, unknown>;

  const { data, error } = await supabaseAdmin
    .from('profiles')
    .insert({ id: userId, role, full_name: fullName, phone: phone ?? null })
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
