import { Router } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import { requireAuth, requireRole } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { settingsPatchSchema, paginationQuerySchema } from '../validators/wallet.validators';
import * as adminController from '../controllers/admin.controller';
import * as reportsController from '../controllers/community.controller';

export const adminRouter: Router = Router();

// Every /admin route requires an admin role.
adminRouter.use(requireAuth, requireRole('admin'));

adminRouter.get('/dashboard', asyncHandler(adminController.getDashboard));
adminRouter.get('/settings', asyncHandler(adminController.getSettings));
adminRouter.patch('/settings', validate({ body: settingsPatchSchema }), asyncHandler(adminController.updateSettings));
adminRouter.get(
  '/debtors',
  validate({ query: paginationQuerySchema }),
  asyncHandler(adminController.listDebtors),
);
adminRouter.get(
  '/logs',
  validate({ query: paginationQuerySchema }),
  asyncHandler(adminController.listAdminLogs),
);
// Reports are listed/decided from the admin side too (same handlers as /reports).
adminRouter.get('/reports', validate({ query: paginationQuerySchema }), asyncHandler(reportsController.listReports));
