/**
 * Phone number validation + normalization (Morocco-first).
 *
 * Canonical stored format: E.164 without spaces, e.g.
 *   06 12 34 56 78  ->  +212612345678
 *   07 12 34 56 78  ->  +212712345678
 *   +212 612 345 678 -> +212612345678
 *   212612345678     -> +212612345678
 *
 * Moroccan mobile numbers are 06/07 + 8 digits. Other
 * international numbers in valid E.164 form (+<country code>
 * + 8-15 digits) are accepted unchanged, so the rule never
 * blocks a legitimate non-Moroccan number — but the product
 * is Morocco-first and the frontend only advertises the
 * Moroccan formats.
 */

/** Digits only, keeping a leading '+' if present. */
export function stripPhone(raw: string): string {
  const trimmed = raw.trim();
  const plus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  return plus ? `+${digits}` : digits;
}

/** True when the value is a Moroccan mobile number (+212 / 06 / 07) or a valid E.164 number. */
export function isValidPhone(raw: string): boolean {
  const v = stripPhone(raw);
  if (/^\+212[67]\d{8}$/.test(v)) return true; // +212 6/7 + 8 digits
  if (/^212[67]\d{8}$/.test(v)) return true; // 212 6/7 + 8 digits
  if (/^0[67]\d{8}$/.test(v)) return true; // 06/07 + 8 digits
  if (/^\+\d{8,15}$/.test(v)) return true; // other valid E.164
  return false;
}

/**
 * Normalizes to canonical form. Moroccan numbers become
 * +2126/7XXXXXXXX; other E.164 numbers are returned as-is.
 * Call only after isValidPhone() has passed.
 */
export function normalizePhone(raw: string): string {
  const v = stripPhone(raw);
  if (v.startsWith('+212')) return v;
  if (v.startsWith('212')) return `+${v}`;
  if (/^0[67]\d{8}$/.test(v)) return `+212${v.slice(1)}`;
  return v;
}

export const PHONE_ERROR_MESSAGE =
  'Enter a valid phone number, e.g. 06 12 34 56 78 or +212 612 345 678';
