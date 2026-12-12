import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { env } from './env';

/**
 * Supabase clients, with strictly separate jobs:
 *
 * - supabaseAnon: used ONLY to verify a user's JWT
 *   (auth.getUser(token)). It never signs anyone in, so it
 *   never holds a session.
 * - createAuthClient(): a fresh, throw-away anon client for ONE
 *   sign-up / sign-in / refresh call. supabase-js keeps the
 *   session of the last sign-in inside the client object, so a
 *   single shared client on a multi-user server would hold
 *   whichever user signed in last (and auto-refresh it, and let
 *   a signOut() on it revoke that other user's session). One
 *   client per call keeps every user's session isolated.
 * - supabaseAdmin: service-role client. Bypasses RLS. Used ONLY
 *   on the backend, for trusted operations: creating profiles
 *   after signup, calling the wallet functions (charge_commission
 *   / approve_recharge), admin reads, revoking sessions on
 *   logout, and sending notifications. It must NEVER be imported
 *   by, or shipped to, the frontend.
 */
const serverAuthOptions = {
  auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
} as const;

export const supabaseAnon: SupabaseClient = createClient(
  env.SUPABASE_URL,
  env.SUPABASE_ANON_KEY,
  serverAuthOptions,
);

export function createAuthClient(): SupabaseClient {
  return createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, serverAuthOptions);
}

export const supabaseAdmin: SupabaseClient = createClient(
  env.SUPABASE_URL,
  env.SUPABASE_SERVICE_ROLE_KEY,
  serverAuthOptions,
);
