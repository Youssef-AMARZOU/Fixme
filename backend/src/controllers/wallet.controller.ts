import type { Request, Response } from 'express';
import { ApiError } from '../utils/errors';
import { adminCreditWallet, getWallet, listTransactions } from '../services/wallet.service';
import * as rechargeService from '../services/recharge.service';

function requireUser(req: Request) {
  if (!req.user) throw ApiError.unauthorized();
  return req.user;
}

export async function getMyWallet(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const wallet = await getWallet(user.id);
  res.status(200).json({ wallet });
}

export async function getTechnicianWallet(req: Request, res: Response): Promise<void> {
  const wallet = await getWallet(String(req.params.id));
  res.status(200).json({ wallet });
}

export async function creditTechnicianWallet(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const body = req.body as { amount: number; reason?: string; idempotencyKey: string };
  const result = await adminCreditWallet(String(req.params.id), user.id, body.amount, body.reason, body.idempotencyKey);
  res.status(200).json(result);
}

export async function listMyTransactions(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const q = req.query as { page?: number; limit?: number };
  const result = await listTransactions(user.id, { page: Number(q.page ?? 1), limit: Number(q.limit ?? 20) });
  res.status(200).json(result);
}

export async function createRecharge(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const recharge = await rechargeService.createRecharge(user.id, req.body as {
    amount: number; paymentMethod: 'cash' | 'bank_transfer'; referenceNumber?: string; proofStoragePath?: string;
  });
  res.status(201).json({ recharge });
}

export async function listMyRecharges(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const q = req.query as { page?: number; limit?: number; status?: string };
  const result = await rechargeService.listMyRecharges(
    user.id,
    { page: Number(q.page ?? 1), limit: Number(q.limit ?? 20) },
    q.status,
  );
  res.status(200).json(result);
}

export async function listAllRecharges(req: Request, res: Response): Promise<void> {
  const q = req.query as { page?: number; limit?: number; status?: string };
  const result = await rechargeService.listAllRecharges(
    { page: Number(q.page ?? 1), limit: Number(q.limit ?? 20) },
    q.status,
  );
  res.status(200).json(result);
}

export async function approveRecharge(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const result = await rechargeService.approveRechargeRequest(String(req.params.id), user.id);
  res.status(200).json(result);
}

export async function rejectRecharge(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const { reason } = req.body as { reason?: string };
  const recharge = await rechargeService.rejectRechargeRequest(String(req.params.id), user.id, reason);
  res.status(200).json({ recharge });
}

export async function getRechargeProof(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const signedUrl = await rechargeService.getRechargeProofUrl(String(req.params.id), user.id, user.role);
  res.status(200).json({ signedUrl });
}
