import { z } from 'zod';
import { moneySchema, queryBooleanSchema, storagePathSchema } from './common';

export const createRechargeSchema = z.object({
  amount: moneySchema,
  paymentMethod: z.enum(['cash', 'bank_transfer']),
  referenceNumber: z.string().trim().max(120).optional(),
  proofStoragePath: storagePathSchema.optional(),
});

export const rechargeListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(['pending', 'approved', 'rejected']).optional(),
});

export const adminCreditWalletSchema = z.object({
  amount: z.number().positive('Amount must be positive').max(100000),
  reason: z.string().trim().max(300).optional(),
  // Client-generated per click; a retry with the same key never credits twice.
  idempotencyKey: z.string().trim().min(8).max(100),
});

export const rejectRechargeSchema = z.object({
  reason: z.string().trim().max(1000).optional(),
});

export const createReviewSchema = z.object({
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().max(2000).optional(),
});

export const createReportSchema = z.object({
  reportedTechnicianId: z.string().uuid('Invalid technician id'),
  reason: z.string().trim().min(3, 'Reason is required').max(300),
  description: z.string().trim().max(2000).optional(),
  requestId: z.string().uuid('Invalid request id').optional(),
});

export const decideReportSchema = z.object({
  status: z.enum(['open', 'under_review', 'resolved', 'dismissed']),
  adminDecision: z.string().trim().max(2000).optional(),
});

export const reportListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(['open', 'under_review', 'resolved', 'dismissed']).optional(),
});

export const sendMessageSchema = z.object({
  body: z.string().trim().min(1, 'Message cannot be empty').max(5000),
});

export const settingsPatchSchema = z.object({
  nearby_min_technicians: z.number().int().min(1).max(10).optional(),
  nearby_radii_km: z.array(z.number().positive()).min(1).max(5).optional(),
  min_wallet_balance_dh: z.number().min(0).max(1000).optional(),
  min_recharge_dh: z.number().min(30).max(10000).optional(),
  commission_rate: z.number().min(0).max(0.2).optional(),
  offer_expiry_hours: z.number().int().min(1).max(168).optional(),
}).refine((v) => Object.keys(v).length > 0, { message: 'At least one setting must be provided' });

export const aiAssistSchema = z.object({
  query: z.string().trim().min(1, 'Query is required').max(2000),
  context: z.record(z.string(), z.unknown()).optional(),
});

export const notificationListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  unreadOnly: queryBooleanSchema.optional(),
});

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
