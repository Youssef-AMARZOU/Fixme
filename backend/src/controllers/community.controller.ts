import type { Request, Response } from 'express';
import { ApiError } from '../utils/errors';
import * as reviewsService from '../services/reviews.service';
import * as reportsService from '../services/reports.service';
import * as chatService from '../services/chat.service';
import * as notificationsService from '../services/notifications.service';
import { assist } from '../services/ai.service';

function requireUser(req: Request) {
  if (!req.user) throw ApiError.unauthorized();
  return req.user;
}

// --- Reviews ---

export async function createReview(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const { rating, comment } = req.body as { rating: number; comment?: string };
  const review = await reviewsService.createReview(user.id, String(req.params.requestId), rating, comment);
  res.status(201).json({ review });
}

export async function listTechnicianReviews(req: Request, res: Response): Promise<void> {
  const q = req.query as { page?: number; limit?: number };
  const result = await reviewsService.listTechnicianReviews(
    String(req.params.technicianId),
    { page: Number(q.page ?? 1), limit: Number(q.limit ?? 20) },
  );
  res.status(200).json(result);
}

export async function listMyReviews(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const q = req.query as { page?: number; limit?: number };
  const result = await reviewsService.listMyReviews(user.id, { page: Number(q.page ?? 1), limit: Number(q.limit ?? 20) });
  res.status(200).json(result);
}

// --- Reports ---

export async function createReport(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const { reportedTechnicianId, reason, description, requestId } = req.body as {
    reportedTechnicianId: string; reason: string; description?: string; requestId?: string;
  };
  const report = await reportsService.createReport(user.id, reportedTechnicianId, reason, description, requestId);
  res.status(201).json({ report });
}

export async function listReports(req: Request, res: Response): Promise<void> {
  const q = req.query as { page?: number; limit?: number; status?: string };
  const result = await reportsService.listReports(
    { page: Number(q.page ?? 1), limit: Number(q.limit ?? 20) },
    q.status,
  );
  res.status(200).json(result);
}

export async function listMyReports(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const q = req.query as { page?: number; limit?: number };
  const result = await reportsService.listMyReports(user.id, { page: Number(q.page ?? 1), limit: Number(q.limit ?? 20) });
  res.status(200).json(result);
}

export async function decideReport(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const { status, adminDecision } = req.body as { status: 'open' | 'under_review' | 'resolved' | 'dismissed'; adminDecision?: string };
  const report = await reportsService.decideReport(String(req.params.id), user.id, status, adminDecision);
  res.status(200).json({ report });
}

// --- Chat ---

export async function getOrCreateConversation(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const conversation = await chatService.getOrCreateConversation(String(req.params.requestId), user.id);
  res.status(200).json({ conversation });
}

export async function listMyConversations(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const q = req.query as { page?: number; limit?: number };
  const result = await chatService.listMyConversations(user.id, { page: Number(q.page ?? 1), limit: Number(q.limit ?? 20) });
  res.status(200).json(result);
}

export async function listMessages(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const q = req.query as { page?: number; limit?: number };
  const result = await chatService.listMessages(
    String(req.params.id),
    user.id,
    { page: Number(q.page ?? 1), limit: Number(q.limit ?? 20) },
  );
  res.status(200).json(result);
}

export async function sendMessage(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const { body } = req.body as { body: string };
  const message = await chatService.sendMessage(String(req.params.id), user.id, body);
  res.status(201).json({ message });
}

export async function markConversationRead(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const result = await chatService.markConversationRead(String(req.params.id), user.id);
  res.status(200).json(result);
}

// --- Notifications ---

export async function listNotifications(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const q = req.query as { page?: number; limit?: number; unreadOnly?: boolean };
  const result = await notificationsService.listNotifications(
    user.id,
    { page: Number(q.page ?? 1), limit: Number(q.limit ?? 20) },
    q.unreadOnly === true,
  );
  res.status(200).json(result);
}

export async function countUnread(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const unread = await notificationsService.countUnread(user.id);
  res.status(200).json({ unread });
}

export async function markNotificationRead(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const notification = await notificationsService.markNotificationRead(String(req.params.id), user.id);
  res.status(200).json({ notification });
}

export async function markAllNotificationsRead(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const result = await notificationsService.markAllNotificationsRead(user.id);
  res.status(200).json(result);
}

// --- AI / Fixpert ---

export async function aiAssist(req: Request, res: Response): Promise<void> {
  const { query, context } = req.body as { query: string; context?: Record<string, unknown> };
  const result = await assist(query, context);
  res.status(200).json(result);
}
