import type { Request, Response } from 'express';
import { ApiError } from '../utils/errors';
import * as adminService from '../services/admin.service';
import * as profileService from '../services/profile.service';
import * as requestsService from '../services/requests.service';
import * as techService from '../services/technicians.service';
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
  const detail = await profileService.getUserDetail(String(req.params.id));
  res.status(200).json(detail);
}

export async function setUserStatus(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  if (String(req.params.id) === user.id) {
    throw ApiError.forbidden('You cannot change your own account status');
  }
  const { accountStatus } = req.body as { accountStatus: 'active' | 'suspended' | 'banned' };
  const profile = await profileService.setAccountStatus(String(req.params.id), accountStatus);
  await logAdminAction(user.id, 'user_status_changed', 'user', String(req.params.id), { account_status: accountStatus });
  res.status(200).json({ profile });
}

export async function setUserRole(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  if (String(req.params.id) === user.id) {
    throw ApiError.forbidden('You cannot change your own role');
  }
  const { role } = req.body as { role: 'client' | 'technician' | 'admin' };
  const before = await profileService.getProfileById(String(req.params.id));
  const profile = await profileService.setUserRole(String(req.params.id), role);
  await logAdminAction(user.id, 'user_role_changed', 'user', String(req.params.id), {
    from_role: (before as Record<string, unknown>).role,
    to_role: role,
  });
  res.status(200).json({ profile });
}

export async function listAllRequests(req: Request, res: Response): Promise<void> {
  const q = req.query as { page?: number; limit?: number; status?: string; clientId?: string; technicianId?: string };
  const result = await requestsService.listAllRequests(
    { page: Number(q.page ?? 1), limit: Number(q.limit ?? 20) },
    { status: q.status, clientId: q.clientId, technicianId: q.technicianId },
  );
  res.status(200).json(result);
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

export async function listDeviceCategories(_req: Request, res: Response): Promise<void> {
  const categories = await techService.listDeviceCategories({ includeInactive: true });
  res.status(200).json({ data: categories });
}

export async function createDeviceCategory(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const category = await techService.createDeviceCategory(user.id, req.body as { slug: string; name: string; sortOrder?: number });
  res.status(201).json({ category });
}

export async function updateDeviceCategory(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const category = await techService.updateDeviceCategory(
    user.id,
    String(req.params.id),
    req.body as { name?: string; sortOrder?: number; isActive?: boolean },
  );
  res.status(200).json({ category });
}
