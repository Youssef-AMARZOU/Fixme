/**
 * Initialize the FIRST Super Admin — the only way the first
 * admin account is created.
 *
 *   npm run init-admin -- mohamedjoud257@gmail.com
 *
 * How it works (secure, no password is ever set here):
 *   1. Souda signs up NORMALLY as a client with that email
 *      (frontend signup or Supabase Auth), verifies the email
 *      (clicks the Supabase verification link) and chooses
 *      their OWN password. No password is hardcoded, seeded
 *      or known to anyone but the account owner.
 *   2. Souda runs this script on a machine with the backend
 *      .env (service-role key). The script:
 *      - refuses unless the email is exactly the designated
 *        first-admin email below;
 *      - refuses if ANY admin already exists in profiles
 *        (it only ever creates the FIRST admin);
 *      - refuses if no Supabase Auth user exists for that
 *        email, or if that user has not verified their email;
 *      - refuses if the user already has a profiles row with
 *        a non-client role (defense in depth);
 *      - otherwise sets profiles.role = 'admin' for that
 *        user and writes an admin_activity_logs row.
 *   3. From then on, further admins are created ONLY by an
 *      existing admin via PATCH /auth/users/:id/role.
 *      This script can never create a second admin.
 *
 * It never creates an Auth user, never sets a password, and
 * never touches any other account. Run it once; a second run
 * is a no-op that reports "an admin already exists".
 */
import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import { env } from '../config/env';

/** The designated first Super Admin email (approved by souda). */
export const FIRST_ADMIN_EMAIL = 'mohamedjoud257@gmail.com';

async function main(): Promise<void> {
  const email = process.argv[2]?.trim().toLowerCase();
  if (!email) {
    console.error('Usage: npm run init-admin -- <email>');
    console.error(`The designated first-admin email is ${FIRST_ADMIN_EMAIL}.`);
    process.exit(2);
  }
  if (email !== FIRST_ADMIN_EMAIL) {
    console.error(
      `Refused: this script only initializes the designated first admin (${FIRST_ADMIN_EMAIL}).`,
    );
    console.error('Further admins are created by an existing admin via PATCH /auth/users/:id/role.');
    process.exit(2);
  }

  const supabaseAdmin = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // 1. Refuse if any admin already exists.
  const { data: existingAdmins, error: adminError } = await supabaseAdmin
    .from('profiles')
    .select('id')
    .eq('role', 'admin')
    .limit(1);
  if (adminError) throw new Error(`Could not check for existing admins: ${adminError.message}`);
  if (existingAdmins && existingAdmins.length > 0) {
    console.log('An admin already exists. This script only creates the FIRST admin — nothing changed.');
    return;
  }

  // 2. Find the Auth user by email.
  let authUser: { id: string; email_confirmed_at?: string | null } | null = null;
  let page = 1;
  while (!authUser) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(`Could not list Auth users: ${error.message}`);
    authUser = (data.users as { id: string; email?: string; email_confirmed_at?: string | null }[]).find(
      (u) => u.email?.toLowerCase() === email,
    ) ?? null;
    if (data.users.length < 1000 || page > 10) break;
    page += 1;
  }
  if (!authUser) {
    console.error(`No Supabase Auth user found for ${email}.`);
    console.error('Sign up normally with that email first (it sets your own password), verify the email, then re-run this script.');
    process.exit(1);
  }
  if (!authUser.email_confirmed_at) {
    console.error(`The account ${email} has not verified its email yet.`);
    console.error('Click the verification link Supabase emailed, then re-run this script.');
    process.exit(1);
  }

  // 3. The profiles row must exist and be a client (normal signup).
  const { data: profile, error: profileError } = await supabaseAdmin
    .from('profiles')
    .select('id, role')
    .eq('id', authUser.id)
    .single();
  if (profileError || !profile) {
    console.error(`No FixMe profile found for ${email}. Sign up through the app first, then re-run this script.`);
    process.exit(1);
  }
  if ((profile as { role: string }).role !== 'client') {
    console.error(`Refused: the account ${email} already has role '${(profile as { role: string }).role}'.`);
    process.exit(1);
  }

  // 4. Promote — the only write this script ever makes.
  const { error: updateError } = await supabaseAdmin
    .from('profiles')
    .update({ role: 'admin' })
    .eq('id', authUser.id);
  if (updateError) throw new Error(`Could not promote the account: ${updateError.message}`);

  await supabaseAdmin.from('admin_activity_logs').insert({
    admin_id: authUser.id,
    action: 'first_admin_initialized',
    target_type: 'user',
    target_id: authUser.id,
    details: { email },
  });

  console.log(`First Super Admin initialized: ${email} (user ${authUser.id}).`);
  console.log('Sign in with the password you chose at signup. Further admins: PATCH /auth/users/:id/role as this admin.');
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
