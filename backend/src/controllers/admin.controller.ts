import type { Request, Response } from 'express';
import { ApiError } from '../utils/errors';
import * as adminService from '../services/admin.service';
import * as profileService from '../services/profile.service';
import { logAdminAction } from '../services/adminLog.service';

function requireUser(req: Request) {
  if (!req.user) throw ApiError.unauthorized();
  return req.user;
}

export async function getDashboard(req: Request, res: Response): Promise<void> {
  void req;
  const stats = await adminService.getDashboardStats();
  res.status(200).json({ stats });
}

export async function listUsers(req: Request, res: Response): Promise<void> {
  const q = req.query as {
    page?: number; limit?: number; role?: 'client' | 'technician' | 'admin';
    accountStatus?: 'active' | 'suspended' | 'banned'; search?: string;
  };
  const result = await profileService.listProfiles(
    { page: Number(q.page ?? 1), limit: Number(q.limit ?? 20) },
    { role: q.role, accountStatus: q.accountStatus, search: q.search },
  );
  res.status(200).json(result);
}

export async function getUser(req: Request, res: Response): Promise<void> {
  const profile = await profileService.getProfileById(String(req.params.id));
  res.status(200).json({ profile });
}

export async function setUserStatus(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const { accountStatus } = req.body as { accountStatus: 'active' | 'suspended' | 'banned' };
  const profile = await profileService.setAccountStatus(String(req.params.id), accountStatus);
  await logAdminAction(user.id, 'user_status_changed', 'user', String(req.params.id), { account_status: accountStatus });
  res.status(200).json({ profile });
}

export async function getSettings(req: Request, res: Response): Promise<void> {
  void req;
  const settings = await adminService.getAllSettings();
  res.status(200).json({ settings });
}

export async function updateSettings(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const settings = await adminService.updateSettings(user.id, req.body as Record<string, unknown>);
  res.status(200).json({ settings });
}

export async function listDebtors(req: Request, res: Response): Promise<void> {
  const q = req.query as { page?: number; limit?: number };
  const result = await adminService.listDebtors({ page: Number(q.page ?? 1), limit: Number(q.limit ?? 20) });
  res.status(200).json(result);
}

export async function listAdminLogs(req: Request, res: Response): Promise<void> {
  const q = req.query as { page?: number; limit?: number };
  const result = await adminService.listAdminLogs({ page: Number(q.page ?? 1), limit: Number(q.limit ?? 20) });
  res.status(200).json(result);
}
