import { supabaseAdmin } from '../config/supabase';

/**
 * Admin-configurable platform settings (table
 * public.platform_settings, seeded in migration 006).
 * Read at request time with a short in-memory cache (60s), so
 * an admin change takes effect without a redeploy.
 *
 * Defaults match the approved architecture; the database value
 * wins whenever a row exists.
 */
export interface Settings {
  nearby_min_technicians: number;
  nearby_radii_km: number[];
  min_wallet_balance_dh: number;
  min_recharge_dh: number;
  commission_rate: number;
  offer_expiry_hours: number;
}

export const DEFAULT_SETTINGS: Settings = {
  nearby_min_technicians: 3,
  nearby_radii_km: [5, 10, 25, 50],
  min_wallet_balance_dh: 30,
  min_recharge_dh: 30,
  commission_rate: 0.05,
  offer_expiry_hours: 24,
};

let cached: { at: number; settings: Settings } | null = null;
const CACHE_TTL_MS = 60_000;

export async function getSettings(): Promise<Settings> {
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return cached.settings;
  }

  const { data, error } = await supabaseAdmin.from('platform_settings').select('key, value');
  if (error) {
    // Database unreachable / table missing: fall back to the
    // approved defaults rather than failing every request.
    return { ...DEFAULT_SETTINGS };
  }

  const settings: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const row of data ?? []) {
    settings[row.key as string] = row.value;
  }

  const parsed = {
    nearby_min_technicians: Number(settings.nearby_min_technicians) || 3,
    nearby_radii_km: Array.isArray(settings.nearby_radii_km)
      ? (settings.nearby_radii_km as number[])
      : [5, 10, 25, 50],
    min_wallet_balance_dh: Number(settings.min_wallet_balance_dh) || 30,
    min_recharge_dh: Number(settings.min_recharge_dh) || 30,
    commission_rate: Number(settings.commission_rate) || 0.05,
    offer_expiry_hours: Number(settings.offer_expiry_hours) || 24,
  } satisfies Settings;

  cached = { at: Date.now(), settings: parsed };
  return parsed;
}

export async function getSetting<K extends keyof Settings>(key: K): Promise<Settings[K]> {
  const settings = await getSettings();
  return settings[key];
}

/** Called after an admin updates a setting, to drop the cache. */
export function invalidateSettingsCache(): void {
  cached = null;
}
