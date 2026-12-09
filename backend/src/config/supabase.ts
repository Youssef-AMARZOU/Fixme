import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { env } from './env';

/**
 * Two Supabase clients, with strictly separate jobs:
 *
 * - supabaseAnon: used ONLY to verify a user's JWT
 *   (auth.getUser). It has no privileges of its own.
 * - supabaseAdmin: service-role client. Bypasses RLS. Used ONLY
 *   on the backend, for trusted operations: creating profiles
 *   after signup, calling the wallet functions (charge_commission
 *   / approve_recharge), admin reads, and sending notifications.
 *   It must NEVER be imported by, or shipped to, the frontend.
 */
export const supabaseAnon: SupabaseClient = createClient(
  env.SUPABASE_URL,
  env.SUPABASE_ANON_KEY,
);

export const supabaseAdmin: SupabaseClient = createClient(
  env.SUPABASE_URL,
  env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { autoRefreshToken: false, persistSession: false } },
);
