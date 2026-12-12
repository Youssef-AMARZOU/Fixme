import { z } from 'zod';
import { queryBooleanSchema } from './common';

// "Price from" may be 0 (free diagnosis / quote on request),
// unlike a repair price which must be positive.
const priceFromSchema = z.number().min(0, 'Price cannot be negative').max(1_000_000, 'Amount is too large');

export const createServiceSchema = z.object({
  name: z.string().trim().min(2, 'Service name is required').max(80),
  deviceTypes: z.string().trim().max(120).optional(),
  priceFrom: priceFromSchema.optional().default(0),
  description: z.string().trim().max(400).optional(),
  active: z.boolean().optional().default(true),
});

export const updateServiceSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  deviceTypes: z.string().trim().max(120).nullable().optional(),
  priceFrom: priceFromSchema.optional(),
  description: z.string().trim().max(400).nullable().optional(),
  active: z.boolean().optional(),
}).refine((v) => Object.keys(v).length > 0, { message: 'At least one field must be provided' });

export const serviceListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  active: queryBooleanSchema.optional(),
});
