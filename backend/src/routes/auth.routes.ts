import { Router } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import { requireAuth, requireRole } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { uuidParamSchema } from '../validators/common';
import {
  completeProfileSchema, loginSchema, refreshSchema, resendVerificationSchema, setAccountStatusSchema,
  setUserRoleSchema, signupSchema, updateProfileSchema, profileListQuerySchema,
} from '../validators/auth.validators';
import * as authController from '../controllers/auth.controller';
import * as adminController from '../controllers/admin.controller';

export const authRouter: Router = Router();

// Public: Supabase Auth signup / login. Signup creates the
// profiles row; email verification is handled by Supabase Auth.
// Signup accepts ONLY role client|technician — an admin can
// never be created through this route (validator + service
// both enforce it). Password recovery is Supabase Auth email
// only; this backend has NO reset-code endpoint by design.
authRouter.post('/signup', validate({ body: signupSchema }), asyncHandler(authController.signup));
authRouter.post('/resend-verification', validate({ body: resendVerificationSchema }), asyncHandler(authController.resendVerification));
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
authRouter.delete(
  '/users/:id',
  requireAuth, requireRole('admin'),
  validate({ params: uuidParamSchema }),
  asyncHandler(adminController.deleteUser),
);
authRouter.patch(
  '/users/:id/status',
  requireAuth, requireRole('admin'),
  validate({ params: uuidParamSchema, body: setAccountStatusSchema }),
  asyncHandler(adminController.setUserStatus),
);
// Role change is the ONLY way an admin account is created
// after the first Super Admin (public signup can never set
// role 'admin'). An admin cannot change their own role.
authRouter.patch(
  '/users/:id/role',
  requireAuth, requireRole('admin'),
  validate({ params: uuidParamSchema, body: setUserRoleSchema }),
  asyncHandler(adminController.setUserRole),
);
