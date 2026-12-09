import { z } from 'zod';
import { latitudeSchema, longitudeSchema } from './common';
import { isValidPhone, normalizePhone, PHONE_ERROR_MESSAGE } from '../utils/phone';
import { createServiceSchema } from './services.validators';

export const roleSchema = z.enum(['client', 'technician', 'admin']);

/**
 * Roles a PUBLIC signup may request. 'admin' is deliberately
 * NOT in this enum: public registration cannot create admin
 * accounts (see auth.service signup() for the server-side
 * enforcement — the validator alone is not the security
 * boundary). Admins are created only via the first-admin
 * script / an existing admin promoting a user.
 */
export const signupRoleSchema = z.enum(['client', 'technician']);

/**
 * Phone field: validated (Moroccan +212/06/07 or valid E.164)
 * and normalized to canonical +212XXXXXXXXX form by the
 * transform. The validate() middleware replaces req.body with
 * the parsed value, so services receive the normalized number.
 */
export const phoneSchema = z
  .string()
  .trim()
  .refine((v) => isValidPhone(v), { message: PHONE_ERROR_MESSAGE })
  .transform((v) => normalizePhone(v));

export const optionalPhoneSchema = phoneSchema.optional();

export const nullablePhoneSchema = z
  .union([phoneSchema, z.null()])
  .optional();

/**
 * Technician profile as collected by the registration form.
 * Phone may live here or in the top-level `phone` field (the
 * form sends it top-level); at least one of the two is
 * required for technicians (enforced in signupSchema below).
 * GPS coordinates are required for technicians at
 * registration — this is the existing registration rule, not
 * a new one: the frontend blocks technician signup without
 * captured GPS (`errGpsRequired`) and the technician-profile
 * service documents "Phone and location are required at
 * registration (approved architecture)". Location-less
 * technicians cannot be found by nearby search, so a
 * technician account without coordinates would be useless
 * until the profile is completed anyway.
 */
export const signupTechnicianProfileSchema = z.object({
  phone: optionalPhoneSchema,
  address: z.string().trim().max(300).optional(),
  city: z.string().trim().max(120).optional(),
  latitude: latitudeSchema.optional(),
  longitude: longitudeSchema.optional(),
  bio: z.string().trim().max(600).optional(),
  specialties: z.string().trim().max(200).optional(),
});

/**
 * Services as collected by the registration form (same shape
 * as POST /technicians/me/services; the form sends plain
 * names, which the frontend maps to { name } objects).
 * At most 10, matching the form's own cap.
 */
export const signupServicesSchema = z
  .array(createServiceSchema)
  .max(10, 'At most 10 services can be added at signup')
  .optional();

export const signupSchema = z
  .object({
    email: z.string().email('Invalid email'),
    password: z.string().min(8, 'Password must be at least 8 characters'),
    fullName: z.string().trim().min(2, 'Full name is required').max(120),
    role: signupRoleSchema,
    phone: optionalPhoneSchema,
    technicianProfile: signupTechnicianProfileSchema.optional(),
    services: signupServicesSchema,
  })
  .superRefine((v, ctx) => {
    if (v.role === 'client') {
      // Clients have no technician profile or services; sending
      // them is a client error, not silently ignored data.
      if (v.technicianProfile !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['technicianProfile'],
          message: 'technicianProfile is only allowed for technicians',
        });
      }
      if (v.services !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['services'],
          message: 'services are only allowed for technicians',
        });
      }
      return;
    }
    // role === 'technician'
    if (v.technicianProfile === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['technicianProfile'],
        message: 'Technician profile is required (phone and GPS location)',
      });
      return;
    }
    if (!v.phone && !v.technicianProfile.phone) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['phone'],
        message: 'Phone number is required for technicians',
      });
    }
    if (v.technicianProfile.latitude === undefined || v.technicianProfile.longitude === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['technicianProfile'],
        message: 'GPS coordinates are required for technicians — please capture your location',
      });
    }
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
  role: signupRoleSchema.optional(),
  phone: optionalPhoneSchema,
});

export const updateProfileSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  phone: nullablePhoneSchema,
  avatarUrl: z.string().url().nullable().optional(),
});

export const setUserRoleSchema = z.object({
  role: roleSchema,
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
  phone: phoneSchema,
  address: z.string().trim().max(300).optional(),
  city: z.string().trim().max(120).optional(),
  latitude: latitudeSchema.optional(),
  longitude: longitudeSchema.optional(),
  bio: z.string().trim().max(600).optional(),
  specialties: z.string().trim().max(200).optional(),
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
