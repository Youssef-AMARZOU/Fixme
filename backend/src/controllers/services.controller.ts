import type { Request, Response } from 'express';
import { ApiError } from '../utils/errors';
import * as servicesService from '../services/services.service';

function requireUser(req: Request) {
  if (!req.user) throw ApiError.unauthorized();
  return req.user;
}

export async function listMyServices(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  // `active` is already a boolean here (queryBooleanSchema in the validator).
  const q = req.query as { page?: number; limit?: number; active?: boolean };
  const result = await servicesService.listMyServices(
    user.id,
    { page: Number(q.page ?? 1), limit: Number(q.limit ?? 20) },
    q.active,
  );
  res.status(200).json(result);
}

export async function createService(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const service = await servicesService.createService(user.id, req.body as {
    name: string; deviceTypes?: string; priceFrom?: number; description?: string; active?: boolean;
  });
  res.status(201).json({ service });
}

export async function updateService(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const service = await servicesService.updateService(user.id, String(req.params.id), req.body as {
    name?: string; deviceTypes?: string | null; priceFrom?: number; description?: string | null; active?: boolean;
  });
  res.status(200).json({ service });
}

export async function deleteService(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  await servicesService.deleteService(user.id, String(req.params.id));
  res.status(200).json({ message: 'Service deleted' });
}

export async function listTechnicianServices(req: Request, res: Response): Promise<void> {
  const q = req.query as { page?: number; limit?: number };
  const result = await servicesService.listTechnicianServices(
    String(req.params.id),
    { page: Number(q.page ?? 1), limit: Number(q.limit ?? 20) },
  );
  res.status(200).json(result);
}
