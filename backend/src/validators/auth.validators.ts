import { z } from 'zod';
import { httpUrlSchema, latitudeSchema, longitudeSchema } from './common';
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

/** The six device categories seeded by migration 010. */
export const DEVICE_CATEGORY_SLUGS = [
  'smartphones',
  'tablets',
  'computers-laptops',
  'gaming-consoles',
  'smartwatches',
  'other-electronics',
] as const;
export type DeviceCategorySlug = (typeof DEVICE_CATEGORY_SLUGS)[number];

export const deviceCategorySlugSchema = z.enum(DEVICE_CATEGORY_SLUGS);

export const deviceCategoriesSchema = z
  .array(deviceCategorySlugSchema)
  .max(6, 'At most 6 device categories')
  .optional();

/**
 * Specialties are an ARRAY of strings (max 20, each max 100
 * chars). Backward compatible: a legacy free-text string is
 * accepted as a single-item array, so older clients sending
 * `specialties: "Screen Replacement"` keep working.
 */
export const specialtiesArraySchema = z
  .preprocess(
    (v) => (typeof v === 'string' ? [v] : v),
    z
      .array(z.string().trim().min(1).max(100))
      .max(20, 'At most 20 specialties')
      .refine((arr) => new Set(arr.map((s) => s.toLowerCase())).size === arr.length, {
        message: 'Specialties must not contain duplicates',
      }),
  )
  .optional();

export const customSpecialtiesSchema = z
  .array(z.string().trim().min(1).max(100))
  .max(20, 'At most 20 custom specialties')
  .optional();

/**
 * A location is always a lat/lng PAIR (both or neither).
 * Latitude/longitude alone are meaningless and are rejected
 * here, not silently stored half-way.
 */
const locationPairRefine = (v: { latitude?: number; longitude?: number }, ctx: z.RefinementCtx) => {
  const hasLat = v.latitude !== undefined;
  const hasLng = v.longitude !== undefined;
  if (hasLat !== hasLng) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['latitude'],
      message: 'Latitude and longitude must be provided together',
    });
  }
};

/** Client location collected at registration (optional). */
export const clientLocationSchema = z
  .object({
    latitude: latitudeSchema.optional(),
    longitude: longitudeSchema.optional(),
    locationText: z.string().trim().max(300).optional(),
    city: z.string().trim().max(120).optional(),
  })
  .superRefine(locationPairRefine);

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
 *
 * City is REQUIRED for technicians (service area needs a
 * base city). Specialties are a structured ARRAY now
 * (migration 010) — a legacy free-text string is still
 * accepted and treated as a single-item array.
 */
export const signupTechnicianProfileSchema = z.object({
  phone: optionalPhoneSchema,
  address: z.string().trim().max(300).optional(),
  city: z.string().trim().min(1, 'City is required for technicians').max(120),
  latitude: latitudeSchema.optional(),
  longitude: longitudeSchema.optional(),
  bio: z.string().trim().max(600).optional(),
  specialties: specialtiesArraySchema,
  customSpecialties: customSpecialtiesSchema,
  deviceCategories: deviceCategoriesSchema,
  serviceAreaKm: z.number().min(0, 'Service area must be 0 or more').max(500).optional(),
  serviceAreaText: z.string().trim().max(200).optional(),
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
    clientLocation: clientLocationSchema.optional(),
    technicianProfile: signupTechnicianProfileSchema.optional(),
    services: signupServicesSchema,
  })
  .superRefine((v, ctx) => {
    if (v.role === 'client') {
      // Phone is REQUIRED for clients (audit fix): a client
      // without a phone cannot be contacted about a repair.
      if (!v.phone) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['phone'],
          message: 'Phone number is required',
        });
      }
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
    if (v.clientLocation !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['clientLocation'],
        message: 'clientLocation is only allowed for clients — technicians use technicianProfile coordinates',
      });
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

export const resendVerificationSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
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

export const updateProfileSchema = z
  .object({
    fullName: z.string().trim().min(2).max(120).optional(),
    phone: nullablePhoneSchema,
    avatarUrl: httpUrlSchema.nullable().optional(),
    // Client location: coordinates are a pair (both or
    // neither), stored on profiles.location / location_text /
    // city so the client can be matched to nearby technicians.
    latitude: latitudeSchema.optional(),
    longitude: longitudeSchema.optional(),
    locationText: z.string().trim().max(300).optional(),
    city: z.string().trim().max(120).optional(),
  })
  .superRefine(locationPairRefine);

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

export const technicianProfileSchema = z
  .object({
    phone: phoneSchema,
    address: z.string().trim().max(300).optional(),
    city: z.string().trim().max(120).optional(),
    latitude: latitudeSchema.optional(),
    longitude: longitudeSchema.optional(),
    bio: z.string().trim().max(600).optional(),
    specialties: specialtiesArraySchema,
    customSpecialties: customSpecialtiesSchema,
    deviceCategories: deviceCategoriesSchema,
    serviceAreaKm: z.number().min(0, 'Service area must be 0 or more').max(500).optional(),
    serviceAreaText: z.string().trim().max(200).optional(),
  })
  .superRefine(locationPairRefine);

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
