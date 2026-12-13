import type { Request, Response } from 'express';
import { ApiError } from '../utils/errors';
import * as techService from '../services/technicians.service';

function requireUser(req: Request) {
  if (!req.user) throw ApiError.unauthorized();
  return req.user;
}

export async function upsertMyProfile(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const profile = await techService.upsertTechnicianProfile(user.id, req.body as {
    phone: string; address?: string; city?: string; latitude?: number; longitude?: number;
    bio?: string; specialties?: string[] | string; customSpecialties?: string[];
    deviceCategories?: string[]; serviceAreaKm?: number; serviceAreaText?: string;
  });
  res.status(200).json({ profile });
}

/** Public reference data for the registration form: device categories with their seeded specialties. */
export async function listDeviceCategories(_req: Request, res: Response): Promise<void> {
  const categories = await techService.listDeviceCategories();
  res.status(200).json({ data: categories });
}

export async function listPublicTechnicians(req: Request, res: Response): Promise<void> {
  const q = req.query as { page?: number; limit?: number; city?: string };
  const result = await techService.listPublicTechnicians(
    { page: Number(q.page ?? 1), limit: Number(q.limit ?? 20) },
    { city: q.city },
  );
  res.status(200).json(result);
}

export async function getMyProfile(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const profile = await techService.getTechnicianProfile(user.id);
  res.status(200).json({ profile });
}

export async function getTechnician(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const profile = await techService.getTechnicianProfile(String(req.params.id), { id: user.id, role: user.role });
  res.status(200).json({ profile });
}

export async function listTechnicians(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const q = req.query as { page?: number; limit?: number; verificationStatus?: string; city?: string; availability?: string };
  const result = await techService.listTechnicians(
    { page: Number(q.page ?? 1), limit: Number(q.limit ?? 20) },
    { verificationStatus: q.verificationStatus, city: q.city, availability: q.availability },
    { id: user.id, role: user.role },
  );
  res.status(200).json(result);
}

export async function searchNearby(req: Request, res: Response): Promise<void> {
  const q = req.query as { latitude: string; longitude: string };
  const result = await techService.searchNearby(Number(q.latitude), Number(q.longitude));
  res.status(200).json(result);
}

export async function updateMyLocation(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const { latitude, longitude, accuracyMeters, isOnline } = req.body as {
    latitude: number; longitude: number; accuracyMeters?: number; isOnline?: boolean;
  };
  const location = await techService.updateLocation(user.id, latitude, longitude, accuracyMeters, isOnline);
  res.status(200).json({ location });
}

export async function setMyAvailability(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const { availability } = req.body as { availability: 'online' | 'offline' | 'busy' };
  const profile = await techService.setAvailability(user.id, availability);
  res.status(200).json({ profile });
}

export async function getMyStats(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const stats = await techService.getTechnicianStats(user.id);
  res.status(200).json({ stats });
}

export async function getMyEligibility(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const eligibility = await techService.getEligibility(user.id);
  res.status(200).json(eligibility);
}

export async function listPendingVerifications(req: Request, res: Response): Promise<void> {
  const q = req.query as { page?: number; limit?: number };
  const result = await techService.listPendingVerifications({ page: Number(q.page ?? 1), limit: Number(q.limit ?? 20) });
  res.status(200).json(result);
}

export async function decideVerification(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const { decision, reason, visitNotes } = req.body as { decision: 'approved' | 'rejected'; reason?: string; visitNotes?: string };
  const profile = await techService.decideVerification(String(req.params.id), user.id, decision, reason, visitNotes);
  res.status(200).json({ profile });
}

export async function getVerificationHistory(req: Request, res: Response): Promise<void> {
  const q = req.query as { page?: number; limit?: number };
  const result = await techService.getVerificationHistory(
    String(req.params.id),
    { page: Number(q.page ?? 1), limit: Number(q.limit ?? 20) },
  );
  res.status(200).json(result);
}
