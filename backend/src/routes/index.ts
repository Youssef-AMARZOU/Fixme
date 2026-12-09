import { Router } from 'express';
import { healthRouter } from './health.routes';
import { authRouter } from './auth.routes';
import { techniciansRouter } from './technicians.routes';
import { requestsRouter } from './requests.routes';
import { offersRouter } from './offers.routes';
import { walletRouter } from './wallet.routes';
import { adminRouter } from './admin.routes';
import {
  aiRouter, chatRouter, notificationsRouter, reportsRouter, reviewsRouter,
} from './community.routes';

/**
 * API router, mounted at /api/v1 in app.ts. One router per
 * module; each router is thin (auth + validation + controller),
 * business logic lives in services.
 *
 *   /health        — liveness check (public)
 *   /auth          — signup, login, refresh, logout, me, complete-profile, admin user management
 *   /technicians   — profiles, nearby search, location, availability, admin verification
 *   /requests      — repair requests, status workflow, images, offers on a request
 *   /offers        — technician's own offers, withdraw, expiry job
 *   /wallet        — balance, transactions, recharges (technician + admin approve/reject)
 *   /reviews       — reviews & ratings
 *   /reports       — complaints, admin investigation
 *   /chat          — conversations & messages
 *   /notifications — in-app notifications
 *   /admin         — dashboard, settings, debtors, logs
 *   /ai            — Fixpert assistant (RAG proxy skeleton, env-only)
 */
export const apiRouter: Router = Router();

apiRouter.use('/health', healthRouter);
apiRouter.use('/auth', authRouter);
apiRouter.use('/technicians', techniciansRouter);
apiRouter.use('/requests', requestsRouter);
apiRouter.use('/offers', offersRouter);
apiRouter.use('/wallet', walletRouter);
apiRouter.use('/reviews', reviewsRouter);
apiRouter.use('/reports', reportsRouter);
apiRouter.use('/chat', chatRouter);
apiRouter.use('/notifications', notificationsRouter);
apiRouter.use('/admin', adminRouter);
apiRouter.use('/ai', aiRouter);
