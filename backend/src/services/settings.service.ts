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

/** Finite number (a stored jsonb number or numeric string), else the fallback. 0 is a valid value. */
export function numberOr(value: unknown, fallback: number): number {
  if (value === null || value === undefined || value === '') return fallback;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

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

  // `Number(x) || default` treated a legitimate 0 as "missing":
  // an admin setting min_wallet_balance_dh or commission_rate to
  // 0 (both allowed by the validator) silently got 30 / 0.05
  // here, while charge_commission() in the database used the
  // real 0. Only fall back when the value is not a finite number.
  const parsed = {
    nearby_min_technicians: numberOr(settings.nearby_min_technicians, DEFAULT_SETTINGS.nearby_min_technicians),
    nearby_radii_km: Array.isArray(settings.nearby_radii_km)
      ? (settings.nearby_radii_km as unknown[]).map(Number).filter((r) => Number.isFinite(r) && r > 0)
      : [...DEFAULT_SETTINGS.nearby_radii_km],
    min_wallet_balance_dh: numberOr(settings.min_wallet_balance_dh, DEFAULT_SETTINGS.min_wallet_balance_dh),
    min_recharge_dh: numberOr(settings.min_recharge_dh, DEFAULT_SETTINGS.min_recharge_dh),
    commission_rate: numberOr(settings.commission_rate, DEFAULT_SETTINGS.commission_rate),
    offer_expiry_hours: numberOr(settings.offer_expiry_hours, DEFAULT_SETTINGS.offer_expiry_hours),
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
