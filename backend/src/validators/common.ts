import { z } from 'zod';

export const uuidParamSchema = z.object({
  id: z.string().uuid('Invalid id'),
});

export const uuidSchema = z.string().uuid('Invalid id');

export const moneySchema = z
  .number()
  .positive('Amount must be greater than 0')
  .max(1_000_000, 'Amount is too large');

/**
 * Boolean from a query string. z.coerce.boolean() is wrong for
 * query params: Boolean("false") === true, so ?flag=false used
 * to mean true. Only true/false/1/0 are accepted.
 */
export const queryBooleanSchema = z.preprocess(
  (v) => {
    if (typeof v === 'boolean') return v;
    if (typeof v === 'string') {
      const s = v.trim().toLowerCase();
      if (s === 'true' || s === '1') return true;
      if (s === 'false' || s === '0') return false;
    }
    return v;
  },
  z.boolean({ error: 'Must be true or false' }),
);

/** http(s) URLs only — rejects javascript:, data: and other schemes. */
export const httpUrlSchema = z
  .string()
  .trim()
  .max(2048)
  .url('Must be a valid URL')
  .refine((v) => /^https?:\/\//i.test(v), { message: 'URL must start with http:// or https://' });

/**
 * Supabase Storage object path inside the caller's own folder.
 * The Storage policies (migration 006) only let a user upload
 * under "<their user id>/…"; the backend signs URLs with the
 * service role, so it must enforce the same rule itself or a
 * user could attach (and then download) someone else's file.
 */
export const storagePathSchema = z
  .string()
  .trim()
  .min(1, 'Storage path is required')
  .max(500)
  .refine((p) => !p.startsWith('/') && !p.split('/').some((seg) => seg === '..' || seg === '.' || seg === ''), {
    message: 'Invalid storage path',
  });

export function isOwnStoragePath(path: string, userId: string): boolean {
  return path.startsWith(`${userId}/`) && !path.split('/').some((seg) => seg === '..' || seg === '.' || seg === '');
}

export const latitudeSchema = z.number().min(-90).max(90);
export const longitudeSchema = z.number().min(-180).max(180);
