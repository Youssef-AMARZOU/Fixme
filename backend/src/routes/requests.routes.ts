import { Router } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import { requireAuth, requireRole } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { uuidParamSchema } from '../validators/common';
import {
  acceptOfferSchema, addImageSchema, adminRequestListQuerySchema, createOfferSchema, createRequestSchema, declineRequestSchema,
  offerListQuerySchema, proposeCompletionSchema, requestListQuerySchema, updateRequestSchema,
} from '../validators/requests.validators';
import * as requestsController from '../controllers/requests.controller';

export const requestsRouter: Router = Router();

requestsRouter.use(requireAuth);

// Client's own requests.
requestsRouter.get(
  '/mine',
  requireRole('client'),
  validate({ query: requestListQuerySchema }),
  asyncHandler(requestsController.listMyRequests),
);

// Requests a technician may offer on (eligibility enforced in the service).
requestsRouter.get(
  '/searchable',
  requireRole('technician'),
  validate({ query: requestListQuerySchema }),
  asyncHandler(requestsController.listSearchableRequests),
);

// The technician's own repairs (accepted offers). Must be
// registered before '/:id'.
requestsRouter.get(
  '/assigned',
  requireRole('technician'),
  validate({ query: requestListQuerySchema }),
  asyncHandler(requestsController.listAssignedRequests),
);

requestsRouter.post(
  '/',
  requireRole('client'),
  validate({ body: createRequestSchema }),
  asyncHandler(requestsController.createRequest),
);

requestsRouter.get('/:id', validate({ params: uuidParamSchema }), asyncHandler(requestsController.getRequest));
requestsRouter.patch(
  '/:id',
  requireRole('client'),
  validate({ params: uuidParamSchema, body: updateRequestSchema }),
  asyncHandler(requestsController.updateRequest),
);
requestsRouter.post(
  '/:id/publish',
  requireRole('client'),
  validate({ params: uuidParamSchema }),
  asyncHandler(requestsController.publishRequest),
);
requestsRouter.post(
  '/:id/decline',
  requireRole('technician'),
  validate({ params: uuidParamSchema, body: declineRequestSchema }),
  asyncHandler(requestsController.declineRequest),
);
requestsRouter.post(
  '/:id/confirm',
  requireRole('technician'),
  validate({ params: uuidParamSchema }),
  asyncHandler(requestsController.confirmJob),
);
requestsRouter.delete('/:id', validate({ params: uuidParamSchema }), asyncHandler(requestsController.deleteRequest));
requestsRouter.post('/:id/cancel', validate({ params: uuidParamSchema }), asyncHandler(requestsController.cancelRequest));
requestsRouter.post(
  '/:id/start',
  requireRole('technician'),
  validate({ params: uuidParamSchema }),
  asyncHandler(requestsController.startRepair),
);
// Two-party completion: technician proposes, client confirms, then complete charges the commission once.
requestsRouter.post(
  '/:id/propose-completion',
  requireRole('technician'),
  validate({ params: uuidParamSchema, body: proposeCompletionSchema }),
  asyncHandler(requestsController.proposeCompletion),
);
requestsRouter.post(
  '/:id/confirm-completion',
  requireRole('client'),
  validate({ params: uuidParamSchema }),
  asyncHandler(requestsController.confirmCompletion),
);
requestsRouter.post('/:id/complete', validate({ params: uuidParamSchema }), asyncHandler(requestsController.completeRequest));
requestsRouter.post('/:id/dispute', validate({ params: uuidParamSchema }), asyncHandler(requestsController.disputeRequest));
requestsRouter.post(
  '/:id/resolve-dispute',
  requireRole('admin'),
  validate({ params: uuidParamSchema }),
  asyncHandler(requestsController.resolveDispute),
);

// Images (metadata; files live in the private 'request-images' bucket).
requestsRouter.post(
  '/:id/images',
  requireRole('client'),
  validate({ params: uuidParamSchema, body: addImageSchema }),
  asyncHandler(requestsController.addImage),
);
requestsRouter.get('/:id/images', validate({ params: uuidParamSchema }), asyncHandler(requestsController.listImages));

// Offers on a request.
requestsRouter.post(
  '/:id/offers',
  requireRole('technician'),
  validate({ params: uuidParamSchema, body: createOfferSchema }),
  asyncHandler(requestsController.createOffer),
);
requestsRouter.get(
  '/:id/offers',
  validate({ params: uuidParamSchema, query: offerListQuerySchema }),
  asyncHandler(requestsController.listOffers),
);
requestsRouter.post(
  '/:id/offers/accept',
  requireRole('client'),
  validate({ params: uuidParamSchema, body: acceptOfferSchema }),
  asyncHandler(requestsController.acceptOffer),
);
