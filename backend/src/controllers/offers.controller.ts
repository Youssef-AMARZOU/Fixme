import type { Request, Response } from 'express';
import { ApiError } from '../utils/errors';
import * as offersService from '../services/offers.service';

function requireUser(req: Request) {
  if (!req.user) throw ApiError.unauthorized();
  return req.user;
}

export async function listMyOffers(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const q = req.query as { page?: number; limit?: number; status?: string };
  const result = await offersService.listMyOffers(
    user.id,
    { page: Number(q.page ?? 1), limit: Number(q.limit ?? 20) },
    q.status,
  );
  res.status(200).json(result);
}

export async function withdrawOffer(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const offer = await offersService.withdrawOffer(String(req.params.id), user.id);
  res.status(200).json({ offer });
}

export async function expireOffers(req: Request, res: Response): Promise<void> {
  void req;
  const expired = await offersService.expireOffers();
  res.status(200).json({ expired });
}
