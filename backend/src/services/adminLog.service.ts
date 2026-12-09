import { supabaseAdmin } from '../config/supabase';

/**
 * Append-only admin audit trail (admin_activity_logs, migration
 * 006). Every admin decision (verification, recharge, report,
 * settings change, user management) is recorded here with the
 * admin, the target and the details. Best-effort: logging must
 * never fail the admin action itself.
 */
export async function logAdminAction(
  adminId: string,
  action: string,
  targetType: string | null,
  targetId: string | null,
  details: Record<string, unknown> = {},
): Promise<void> {
  try {
    const { error } = await supabaseAdmin.from('admin_activity_logs').insert({
      admin_id: adminId,
      action,
      target_type: targetType,
      target_id: targetId,
      details,
    });
    if (error) console.error('Admin log insert failed (non-fatal):', error.message);
  } catch (err) {
    console.error('Admin log failed (non-fatal):', err);
  }
}
