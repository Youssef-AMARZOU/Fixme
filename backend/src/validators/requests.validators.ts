import { z } from 'zod';
import { latitudeSchema, longitudeSchema, moneySchema, storagePathSchema } from './common';

export const requestStatusSchema = z.enum([
  'pending', 'searching', 'offers_received', 'offer_accepted', 'confirmed',
  'in_progress', 'completed', 'cancelled', 'disputed',
]);

export const createRequestSchema = z
  .object({
  /** Legacy free-text type; deviceCategory is what matching uses. */
  deviceType: z.string().trim().min(1).max(80).optional(),
  deviceCategory: z.string().trim().min(1).max(60).optional(),
  deviceBrand: z.string().trim().max(60).optional(),
  deviceModel: z.string().trim().max(120).optional(),
  problemDescription: z.string().trim().min(10, 'Please describe the problem (at least 10 characters)').max(2000),
  latitude: latitudeSchema.optional(),
  longitude: longitudeSchema.optional(),
  locationText: z.string().trim().max(300).optional(),
  /** Optional price (MAD) the client proposes; omitted = technicians price it. */
  clientPrice: moneySchema.optional(),
})
  .refine((v) => Boolean(v.deviceCategory || v.deviceType), {
    message: 'Choose a device category',
    path: ['deviceCategory'],
  })
  .refine((v) => (v.latitude === undefined) === (v.longitude === undefined), {
    message: 'Latitude and longitude must be provided together',
    path: ['latitude'],
  });

export const declineRequestSchema = z.object({
  reason: z.string().trim().max(300).optional(),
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
  // Mandatory: the client compares price AND duration (business rule).
  estimatedDurationMinutes: z
    .number({ error: 'Estimated repair duration is required' })
    .int()
    .min(5, 'Duration must be at least 5 minutes')
    .max(43200, 'Duration must be 30 days or less'),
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
