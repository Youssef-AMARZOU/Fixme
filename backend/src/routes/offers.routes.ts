import { Router } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import { requireAuth, requireRole } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { uuidParamSchema } from '../validators/common';
import { offerListQuerySchema } from '../validators/requests.validators';
import * as offersController from '../controllers/offers.controller';

export const offersRouter: Router = Router();

offersRouter.use(requireAuth);

offersRouter.get(
  '/mine',
  requireRole('technician'),
  validate({ query: offerListQuerySchema }),
  asyncHandler(offersController.listMyOffers),
);
offersRouter.post(
  '/:id/withdraw',
  requireRole('technician'),
  validate({ params: uuidParamSchema }),
  asyncHandler(offersController.withdrawOffer),
);
// Marks expired offers (24h). Also runs automatically before offer reads / on accept.
offersRouter.post('/expire', requireRole('admin'), asyncHandler(offersController.expireOffers));
