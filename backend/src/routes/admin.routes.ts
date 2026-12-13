import { Router } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import { requireAuth, requireRole } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { settingsPatchSchema, paginationQuerySchema } from '../validators/wallet.validators';
import { adminRequestListQuerySchema } from '../validators/requests.validators';
import { createDeviceCategorySchema, updateDeviceCategorySchema } from '../validators/auth.validators';
import { uuidParamSchema } from '../validators/common';
import * as adminController from '../controllers/admin.controller';
import * as reportsController from '../controllers/community.controller';

export const adminRouter: Router = Router();

// Every /admin route requires an admin role.
adminRouter.use(requireAuth, requireRole('admin'));

adminRouter.get('/dashboard', asyncHandler(adminController.getDashboard));
// Admin list of ALL repair requests (status / client /
// technician filters). Previously there was no admin list
// endpoint at all.
adminRouter.get(
  '/requests',
  validate({ query: adminRequestListQuerySchema }),
  asyncHandler(adminController.listAllRequests),
);
adminRouter.get('/device-categories', asyncHandler(adminController.listDeviceCategories));
adminRouter.post(
  '/device-categories',
  validate({ body: createDeviceCategorySchema }),
  asyncHandler(adminController.createDeviceCategory),
);
adminRouter.patch(
  '/device-categories/:id',
  validate({ params: uuidParamSchema, body: updateDeviceCategorySchema }),
  asyncHandler(adminController.updateDeviceCategory),
);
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
