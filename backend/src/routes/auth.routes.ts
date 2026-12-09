import { Router } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import { requireAuth, requireRole } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { uuidParamSchema } from '../validators/common';
import {
  completeProfileSchema, loginSchema, refreshSchema, setAccountStatusSchema,
  signupSchema, updateProfileSchema, profileListQuerySchema,
} from '../validators/auth.validators';
import * as authController from '../controllers/auth.controller';
import * as adminController from '../controllers/admin.controller';

export const authRouter: Router = Router();

// Public: Supabase Auth signup / login. Signup creates the
// profiles row; email verification is handled by Supabase Auth.
authRouter.post('/signup', validate({ body: signupSchema }), asyncHandler(authController.signup));
authRouter.post('/login', validate({ body: loginSchema }), asyncHandler(authController.login));
authRouter.post('/refresh', validate({ body: refreshSchema }), asyncHandler(authController.refresh));
authRouter.post('/logout', asyncHandler(authController.logout));

// Authenticated user.
authRouter.get('/me', requireAuth, asyncHandler(authController.getMe));
authRouter.post('/complete-profile', requireAuth, validate({ body: completeProfileSchema }), asyncHandler(authController.completeProfile));
authRouter.patch('/me', requireAuth, validate({ body: updateProfileSchema }), asyncHandler(authController.updateMe));

// Admin user management (kept under /auth/users for the
// profile routes; the dashboard lives under /admin).
authRouter.get(
  '/users',
  requireAuth, requireRole('admin'),
  validate({ query: profileListQuerySchema }),
  asyncHandler(adminController.listUsers),
);
authRouter.get(
  '/users/:id',
  requireAuth, requireRole('admin'),
  validate({ params: uuidParamSchema }),
  asyncHandler(adminController.getUser),
);
authRouter.patch(
  '/users/:id/status',
  requireAuth, requireRole('admin'),
  validate({ params: uuidParamSchema, body: setAccountStatusSchema }),
  asyncHandler(adminController.setUserStatus),
);
