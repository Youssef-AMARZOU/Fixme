import { Router } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import { requireAuth, requireRole } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { uuidParamSchema } from '../validators/common';
import {
  adminCreditWalletSchema, createRechargeSchema, rechargeListQuerySchema, rejectRechargeSchema,
  paginationQuerySchema,
} from '../validators/wallet.validators';
import * as walletController from '../controllers/wallet.controller';

export const walletRouter: Router = Router();

walletRouter.use(requireAuth);

// Technician's own wallet.
walletRouter.get('/me', requireRole('technician'), asyncHandler(walletController.getMyWallet));
walletRouter.get(
  '/me/transactions',
  requireRole('technician'),
  validate({ query: paginationQuerySchema }),
  asyncHandler(walletController.listMyTransactions),
);
walletRouter.post(
  '/me/recharges',
  requireRole('technician'),
  validate({ body: createRechargeSchema }),
  asyncHandler(walletController.createRecharge),
);
walletRouter.get(
  '/me/recharges',
  requireRole('technician'),
  validate({ query: rechargeListQuerySchema }),
  asyncHandler(walletController.listMyRecharges),
);

// Admin: any technician's wallet, all recharges, approve / reject.
walletRouter.get(
  '/technicians/:id',
  requireRole('admin'),
  validate({ params: uuidParamSchema }),
  asyncHandler(walletController.getTechnicianWallet),
);
walletRouter.post(
  '/technicians/:id/credit',
  requireRole('admin'),
  validate({ params: uuidParamSchema, body: adminCreditWalletSchema }),
  asyncHandler(walletController.creditTechnicianWallet),
);
walletRouter.get(
  '/recharges',
  requireRole('admin'),
  validate({ query: rechargeListQuerySchema }),
  asyncHandler(walletController.listAllRecharges),
);
walletRouter.post(
  '/recharges/:id/approve',
  requireRole('admin'),
  validate({ params: uuidParamSchema }),
  asyncHandler(walletController.approveRecharge),
);
walletRouter.post(
  '/recharges/:id/reject',
  requireRole('admin'),
  validate({ params: uuidParamSchema, body: rejectRechargeSchema }),
  asyncHandler(walletController.rejectRecharge),
);
walletRouter.get(
  '/recharges/:id/proof',
  validate({ params: uuidParamSchema }),
  asyncHandler(walletController.getRechargeProof),
);
