import { z } from 'zod';
import { latitudeSchema, longitudeSchema, moneySchema, storagePathSchema } from './common';

export const requestStatusSchema = z.enum([
  'pending', 'searching', 'offers_received', 'offer_accepted',
  'in_progress', 'completed', 'cancelled', 'disputed',
]);

export const createRequestSchema = z.object({
  deviceType: z.string().trim().min(1, 'Device type is required').max(80),
  deviceModel: z.string().trim().max(120).optional(),
  problemDescription: z.string().trim().min(10, 'Please describe the problem (at least 10 characters)').max(2000),
  latitude: latitudeSchema.optional(),
  longitude: longitudeSchema.optional(),
  locationText: z.string().trim().max(300).optional(),
});

export const updateRequestSchema = z
  .object({
    deviceModel: z.string().trim().max(120).optional(),
    problemDescription: z.string().trim().min(10).max(2000).optional(),
    locationText: z.string().trim().max(300).nullable().optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: 'At least one field must be provided',
  });

export const adminRequestListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: requestStatusSchema.optional(),
  clientId: z.string().uuid('Invalid client id').optional(),
  technicianId: z.string().uuid('Invalid technician id').optional(),
});

export const requestListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: requestStatusSchema.optional(),
});

export const proposeCompletionSchema = z.object({
  finalPrice: moneySchema,
});

export const addImageSchema = z.object({
  storagePath: storagePathSchema,
});

export const createOfferSchema = z.object({
  price: moneySchema,
  estimatedDurationMinutes: z.number().int().positive().max(10080).optional(),
  message: z.string().trim().max(1000).optional(),
});

export const offerListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(['pending', 'accepted', 'rejected', 'withdrawn', 'expired']).optional(),
});

export const acceptOfferSchema = z.object({
  offerId: z.string().uuid('Invalid offer id'),
});
