import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../utils/asyncHandler';
import { requireAuth, requireRole } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { uuidParamSchema } from '../validators/common';
import {
  aiAssistSchema, createReportSchema, createReviewSchema, decideReportSchema,
  notificationListQuerySchema, paginationQuerySchema, reportListQuerySchema, sendMessageSchema,
} from '../validators/wallet.validators';
import * as communityController from '../controllers/community.controller';

export const reviewsRouter: Router = Router();
export const reportsRouter: Router = Router();
export const chatRouter: Router = Router();
export const notificationsRouter: Router = Router();
export const aiRouter: Router = Router();

// --- Reviews ---
reviewsRouter.use(requireAuth);
reviewsRouter.get(
  '/technicians/:technicianId',
  validate({ params: zParam('technicianId'), query: paginationQuerySchema }),
  asyncHandler(communityController.listTechnicianReviews),
);
reviewsRouter.get('/mine', validate({ query: paginationQuerySchema }), asyncHandler(communityController.listMyReviews));
reviewsRouter.post(
  '/requests/:requestId',
  requireRole('client'),
  validate({ params: zParam('requestId'), body: createReviewSchema }),
  asyncHandler(communityController.createReview),
);

// --- Reports ---
reportsRouter.use(requireAuth);
reportsRouter.post('/', validate({ body: createReportSchema }), asyncHandler(communityController.createReport));
reportsRouter.get('/mine', validate({ query: paginationQuerySchema }), asyncHandler(communityController.listMyReports));
reportsRouter.get(
  '/',
  requireRole('admin'),
  validate({ query: reportListQuerySchema }),
  asyncHandler(communityController.listReports),
);
reportsRouter.post(
  '/:id/decide',
  requireRole('admin'),
  validate({ params: uuidParamSchema, body: decideReportSchema }),
  asyncHandler(communityController.decideReport),
);

// --- Chat ---
chatRouter.use(requireAuth);
chatRouter.get('/', validate({ query: paginationQuerySchema }), asyncHandler(communityController.listMyConversations));
chatRouter.post(
  '/requests/:requestId',
  validate({ params: zParam('requestId') }),
  asyncHandler(communityController.getOrCreateConversation),
);
chatRouter.get(
  '/:id/messages',
  validate({ params: uuidParamSchema, query: paginationQuerySchema }),
  asyncHandler(communityController.listMessages),
);
chatRouter.post(
  '/:id/messages',
  validate({ params: uuidParamSchema, body: sendMessageSchema }),
  asyncHandler(communityController.sendMessage),
);
chatRouter.post(
  '/:id/read',
  validate({ params: uuidParamSchema }),
  asyncHandler(communityController.markConversationRead),
);

// --- Notifications ---
notificationsRouter.use(requireAuth);
notificationsRouter.get(
  '/',
  validate({ query: notificationListQuerySchema }),
  asyncHandler(communityController.listNotifications),
);
notificationsRouter.get('/unread-count', asyncHandler(communityController.countUnread));
notificationsRouter.post(
  '/:id/read',
  validate({ params: uuidParamSchema }),
  asyncHandler(communityController.markNotificationRead),
);
notificationsRouter.post('/read-all', asyncHandler(communityController.markAllNotificationsRead));

// --- AI / Fixpert (RAG proxy skeleton — env-only, no invented endpoints) ---
aiRouter.use(requireAuth);
aiRouter.post('/assist', validate({ body: aiAssistSchema }), asyncHandler(communityController.aiAssist));

function zParam(name: string) {
  return z.object({ [name]: z.string().uuid(`Invalid ${name}`) });
}
