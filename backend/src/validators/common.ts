import { z } from 'zod';

export const uuidParamSchema = z.object({
  id: z.string().uuid('Invalid id'),
});

export const uuidSchema = z.string().uuid('Invalid id');

export const moneySchema = z
  .number()
  .positive('Amount must be greater than 0')
  .max(1_000_000, 'Amount is too large');

export const latitudeSchema = z.number().min(-90).max(90);
export const longitudeSchema = z.number().min(-180).max(180);
