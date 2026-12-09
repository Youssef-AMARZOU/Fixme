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
import * as techController from '../controllers/technicians.controller';

export const techniciansRouter: Router = Router();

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
