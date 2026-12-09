import { z } from 'zod';
import { latitudeSchema, longitudeSchema } from './common';

export const roleSchema = z.enum(['client', 'technician', 'admin']);

export const signupSchema = z.object({
  email: z.string().email('Invalid email'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  fullName: z.string().trim().min(2, 'Full name is required').max(120),
  role: roleSchema,
  phone: z.string().trim().min(6).max(30).optional(),
});

export const loginSchema = z.object({
  email: z.string().email('Invalid email'),
  password: z.string().min(1, 'Password is required'),
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(1, 'Refresh token is required'),
});

export const completeProfileSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required').max(120),
  role: roleSchema.optional(),
  phone: z.string().trim().min(6).max(30).optional(),
});

export const updateProfileSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  phone: z.string().trim().min(6).max(30).nullable().optional(),
  avatarUrl: z.string().url().nullable().optional(),
});

export const setAccountStatusSchema = z.object({
  accountStatus: z.enum(['active', 'suspended', 'banned']),
});

export const profileListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  role: roleSchema.optional(),
  accountStatus: z.enum(['active', 'suspended', 'banned']).optional(),
  search: z.string().trim().max(120).optional(),
});

export const technicianProfileSchema = z.object({
  phone: z.string().trim().min(6, 'Phone is required').max(30),
  address: z.string().trim().max(300).optional(),
  city: z.string().trim().max(120).optional(),
  latitude: latitudeSchema.optional(),
  longitude: longitudeSchema.optional(),
});

export const locationSchema = z.object({
  latitude: latitudeSchema,
  longitude: longitudeSchema,
  accuracyMeters: z.number().positive().optional(),
  isOnline: z.boolean().optional(),
});

export const availabilitySchema = z.object({
  availability: z.enum(['online', 'offline', 'busy']),
});

export const verificationDecisionSchema = z.object({
  decision: z.enum(['approved', 'rejected']),
  reason: z.string().trim().max(1000).optional(),
  visitNotes: z.string().trim().max(2000).optional(),
});

export const nearbyQuerySchema = z.object({
  latitude: z.coerce.number().min(-90).max(90),
  longitude: z.coerce.number().min(-180).max(180),
});

export const technicianListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  verificationStatus: z.enum(['pending', 'approved', 'rejected']).optional(),
  city: z.string().trim().max(120).optional(),
  availability: z.enum(['online', 'offline', 'busy']).optional(),
});
