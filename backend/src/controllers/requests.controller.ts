import type { Request, Response } from 'express';
import { ApiError } from '../utils/errors';
import * as requestsService from '../services/requests.service';
import * as offersService from '../services/offers.service';

function requireUser(req: Request) {
  if (!req.user) throw ApiError.unauthorized();
  return req.user;
}

export async function createRequest(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const created = await requestsService.createRequest(user.id, req.body as requestsService.CreateRequestInput);
  res.status(201).json({ request: requestsService.presentRequest(created, true) });
}

export async function listAssignedRequests(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const q = req.query as { page?: number; limit?: number; status?: string };
  const result = await requestsService.listAssignedRequests(
    user.id,
    { page: Number(q.page ?? 1), limit: Number(q.limit ?? 20) },
    q.status,
  );
  res.status(200).json(result);
}

export async function getRequest(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const request = await requestsService.getRequest(String(req.params.id), user.id, user.role);
  res.status(200).json({ request });
}

export async function listMyRequests(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const q = req.query as { page?: number; limit?: number; status?: string };
  const result = await requestsService.listMyRequests(
    user.id,
    { page: Number(q.page ?? 1), limit: Number(q.limit ?? 20) },
    q.status,
  );
  res.status(200).json(result);
}

export async function listSearchableRequests(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const q = req.query as { page?: number; limit?: number };
  const result = await requestsService.listSearchableRequests(
    user.id,
    { page: Number(q.page ?? 1), limit: Number(q.limit ?? 20) },
  );
  res.status(200).json(result);
}

export async function updateRequest(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const request = await requestsService.updateRequest(String(req.params.id), user.id, req.body as {
    deviceModel?: string; problemDescription?: string; locationText?: string | null;
  });
  res.status(200).json({ request });
}

export async function publishRequest(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  // { request, matchedTechnicians, searchRadiusKm } — the client
  // is told honestly when no technician is available yet.
  const result = await requestsService.publishRequest(String(req.params.id), user.id);
  res.status(200).json(result);
}

export async function declineRequest(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const result = await requestsService.declineRequest(String(req.params.id), user.id, (req.body as { reason?: string })?.reason);
  res.status(200).json(result);
}

export async function confirmJob(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const request = await requestsService.confirmJob(String(req.params.id), user.id);
  res.status(200).json({ request });
}

export async function cancelRequest(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const request = await requestsService.cancelRequest(String(req.params.id), user.id, user.role);
  res.status(200).json({ request });
}

export async function deleteRequest(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  await requestsService.deleteRequest(String(req.params.id), user.id, user.role);
  res.status(200).json({ deleted: true });
}

export async function startRepair(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const request = await requestsService.startRepair(String(req.params.id), user.id);
  res.status(200).json({ request });
}

export async function proposeCompletion(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const { finalPrice } = req.body as { finalPrice: number };
  const request = await requestsService.proposeCompletion(String(req.params.id), user.id, finalPrice);
  res.status(200).json({ request });
}

export async function confirmCompletion(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const result = await requestsService.confirmCompletion(String(req.params.id), user.id);
  res.status(200).json(result);
}

export async function completeRequest(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  // Only the owning client or the accepted technician may trigger the final completion.
  const result = await requestsService.completeRequest(String(req.params.id), undefined, {
    userId: user.id,
    role: user.role,
  });
  res.status(200).json(result);
}

export async function disputeRequest(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const request = await requestsService.disputeRequest(String(req.params.id), user.id, user.role);
  res.status(200).json({ request });
}

export async function resolveDispute(req: Request, res: Response): Promise<void> {
  const request = await requestsService.resolveDispute(String(req.params.id));
  res.status(200).json({ request });
}

export async function addImage(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const { storagePath } = req.body as { storagePath: string };
  const image = await requestsService.addRequestImage(String(req.params.id), user.id, storagePath);
  res.status(201).json({ image });
}

export async function listImages(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const result = await requestsService.listRequestImages(String(req.params.id), user.id, user.role);
  res.status(200).json(result);
}

// --- Offers on a request ---

export async function createOffer(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const offer = await offersService.createOffer(
    user.id,
    String(req.params.id),
    (req.body as { price: number }).price,
    (req.body as { estimatedDurationMinutes: number }).estimatedDurationMinutes,
    (req.body as { message?: string }).message,
  );
  res.status(201).json({ offer });
}

export async function listOffers(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const q = req.query as { page?: number; limit?: number };
  const result = await offersService.listOffersForRequest(
    String(req.params.id),
    user.id,
    user.role,
    { page: Number(q.page ?? 1), limit: Number(q.limit ?? 20) },
  );
  res.status(200).json(result);
}

export async function acceptOffer(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const { offerId } = req.body as { offerId: string };
  const result = await offersService.acceptOffer(String(req.params.id), offerId, user.id);
  res.status(200).json(result);
}
