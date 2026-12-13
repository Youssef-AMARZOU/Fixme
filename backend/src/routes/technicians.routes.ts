import { Router } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import { requireAuth, requireRole } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { uuidParamSchema } from '../validators/common';
import { paginationQuerySchema } from '../validators/wallet.validators';
import {
  availabilitySchema, locationSchema, nearbyQuerySchema, technicianListQuerySchema,
  technicianProfileSchema, verificationDecisionSchema,
} from '../validators/auth.validators';
import { createServiceSchema, serviceListQuerySchema, updateServiceSchema } from '../validators/services.validators';
import * as techController from '../controllers/technicians.controller';
import * as servicesController from '../controllers/services.controller';

export const techniciansRouter: Router = Router();

// Public reference data for the registration form: device
// categories with their seeded specialties (migration 010).
// No auth required — the form needs it before signup.
techniciansRouter.get('/device-categories', asyncHandler(techController.listDeviceCategories));

// Public listing for the landing page: approved technicians
// only, no phone numbers, no wallet data. No auth required —
// this is the only technician endpoint a visitor may call.
// (Must be registered before '/:id'.)
techniciansRouter.get(
  '/public',
  validate({ query: technicianListQuerySchema }),
  asyncHandler(techController.listPublicTechnicians),
);

// Nearby search: any signed-in user (clients browsing).
techniciansRouter.get(
  '/nearby',
  requireAuth,
  validate({ query: nearbyQuerySchema }),
  asyncHandler(techController.searchNearby),
);

// Public-ish listing of approved technicians (signed-in users).
techniciansRouter.get(
  '/',
  requireAuth,
  validate({ query: technicianListQuerySchema }),
  asyncHandler(techController.listTechnicians),
);

// The caller's own technician profile.
techniciansRouter.get('/me', requireAuth, requireRole('technician'), asyncHandler(techController.getMyProfile));
techniciansRouter.put(
  '/me',
  requireAuth, requireRole('technician'),
  validate({ body: technicianProfileSchema }),
  asyncHandler(techController.upsertMyProfile),
);
techniciansRouter.get('/me/stats', requireAuth, requireRole('technician'), asyncHandler(techController.getMyStats));
techniciansRouter.get('/me/eligibility', requireAuth, requireRole('technician'), asyncHandler(techController.getMyEligibility));
techniciansRouter.put(
  '/me/location',
  requireAuth, requireRole('technician'),
  validate({ body: locationSchema }),
  asyncHandler(techController.updateMyLocation),
);
techniciansRouter.put(
  '/me/availability',
  requireAuth, requireRole('technician'),
  validate({ body: availabilitySchema }),
  asyncHandler(techController.setMyAvailability),
);

// Own services (technician). Ownership is enforced in the service.
techniciansRouter.get(
  '/me/services',
  requireAuth, requireRole('technician'),
  validate({ query: serviceListQuerySchema }),
  asyncHandler(servicesController.listMyServices),
);
techniciansRouter.post(
  '/me/services',
  requireAuth, requireRole('technician'),
  validate({ body: createServiceSchema }),
  asyncHandler(servicesController.createService),
);
techniciansRouter.patch(
  '/me/services/:id',
  requireAuth, requireRole('technician'),
  validate({ params: uuidParamSchema, body: updateServiceSchema }),
  asyncHandler(servicesController.updateService),
);
techniciansRouter.delete(
  '/me/services/:id',
  requireAuth, requireRole('technician'),
  validate({ params: uuidParamSchema }),
  asyncHandler(servicesController.deleteService),
);

// Admin verification queue and decisions.
techniciansRouter.get(
  '/verification/pending',
  requireAuth, requireRole('admin'),
  validate({ query: paginationQuerySchema }),
  asyncHandler(techController.listPendingVerifications),
);
techniciansRouter.get(
  '/:id',
  requireAuth,
  validate({ params: uuidParamSchema }),
  asyncHandler(techController.getTechnician),
);
// Active services of one (approved) technician, for the detail page.
techniciansRouter.get(
  '/:id/services',
  requireAuth,
  validate({ params: uuidParamSchema, query: serviceListQuerySchema }),
  asyncHandler(servicesController.listTechnicianServices),
);
techniciansRouter.get(
  '/:id/verifications',
  requireAuth, requireRole('admin'),
  validate({ params: uuidParamSchema, query: paginationQuerySchema }),
  asyncHandler(techController.getVerificationHistory),
);
techniciansRouter.post(
  '/:id/verify',
  requireAuth, requireRole('admin'),
  validate({ params: uuidParamSchema, body: verificationDecisionSchema }),
  asyncHandler(techController.decideVerification),
);
