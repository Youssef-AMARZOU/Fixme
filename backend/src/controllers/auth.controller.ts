import type { Request, Response } from 'express';
import { ApiError } from '../utils/errors';
import * as authService from '../services/auth.service';
import * as profileService from '../services/profile.service';

function requireUser(req: Request) {
  if (!req.user) throw ApiError.unauthorized();
  return req.user;
}

export async function signup(req: Request, res: Response): Promise<void> {
  const result = await authService.signup(req.body as {
    email: string;
    password: string;
    fullName: string;
    role: 'client' | 'technician';
    phone?: string;
    clientLocation?: authService.ClientLocationInput;
    technicianProfile?: authService.TechnicianProfileSignupInput;
    services?: { name: string; deviceTypes?: string; priceFrom?: number; description?: string; active?: boolean }[];
  });
  res.status(201).json({
    userId: result.userId,
    session: result.session,
    // When email confirmation is on, session is null until the
    // user clicks the verification link Supabase emailed them.
    emailVerificationRequired: result.session === null,
    // Technicians only: the profile (pending verification) and
    // services collected at signup were stored in this flow.
    ...(result.technicianProfile ? { technicianProfile: result.technicianProfile } : {}),
  });
}

export async function resendVerification(req: Request, res: Response): Promise<void> {
  const { email } = req.body as { email: string };
  await authService.resendVerification(email);
  res.status(200).json({ message: 'Verification email sent. Please check your inbox and spam folder.' });
}

export async function login(req: Request, res: Response): Promise<void> {
  const { email, phone, password } = req.body as { email?: string; phone?: string; password: string };
  const session = await authService.login({ email, phone }, password);
  res.status(200).json({ session });
}

export async function refresh(req: Request, res: Response): Promise<void> {
  const { refreshToken } = req.body as { refreshToken: string };
  const session = await authService.refreshSession(refreshToken);
  res.status(200).json({ session });
}

export async function logout(req: Request, res: Response): Promise<void> {
  const header = req.headers.authorization ?? '';
  await authService.logout(header.replace('Bearer ', ''));
  res.status(200).json({ message: 'Logged out' });
}

export async function getMe(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const profile = await authService.getMe(user.id);
  res.status(200).json({ profile });
}

export async function completeProfile(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const { fullName, role, phone } = req.body as { fullName: string; role?: 'client' | 'technician'; phone?: string };
  const profile = await authService.ensureProfile(user.id, fullName, role ?? 'client', phone);
  res.status(200).json({ profile });
}

export async function updateMe(req: Request, res: Response): Promise<void> {
  const user = requireUser(req);
  const profile = await profileService.updateProfile(user.id, req.body as {
    fullName?: string; phone?: string | null; avatarUrl?: string | null;
    latitude?: number; longitude?: number; locationText?: string | null; city?: string | null;
  });
  res.status(200).json({ profile });
}
