import type { NextFunction, Request, Response } from 'express';
import { supabaseAdmin, supabaseAnon } from '../config/supabase';
import { ApiError } from '../utils/errors';

export type UserRole = 'client' | 'technician' | 'admin';

export interface AuthUser {
  id: string;
  email: string | undefined;
  role: UserRole;
  accountStatus: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

function parseBearerToken(req: Request): string {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    throw ApiError.unauthorized('Missing or malformed Authorization header');
  }
  return header.slice('Bearer '.length).trim();
}

/**
 * Verifies the Supabase JWT with the anon client, then loads
 * the caller's profile (role + account status) with the service
 * client. Never trusts a role sent by the frontend.
 */
export async function requireAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const token = parseBearerToken(req);
    const { data, error } = await supabaseAnon.auth.getUser(token);
    if (error || !data.user) {
      throw ApiError.unauthorized('Invalid or expired token');
    }

    const { data: profile, error: profileError } = await supabaseAdmin
      .from('profiles')
      .select('id, role, account_status')
      .eq('id', data.user.id)
      .single();

    if (profileError || !profile) {
      throw ApiError.unauthorized('No FixMe profile for this account');
    }
    if (profile.account_status !== 'active') {
      throw ApiError.forbidden(`Account is ${profile.account_status}`, 'ACCOUNT_NOT_ACTIVE');
    }

    req.user = {
      id: data.user.id,
      email: data.user.email,
      role: profile.role as UserRole,
      accountStatus: profile.account_status as string,
    };
    next();
  } catch (err) {
    next(err);
  }
}

/** Requires one of the given roles (after requireAuth). */
export function requireRole(...roles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(ApiError.unauthorized());
      return;
    }
    if (!roles.includes(req.user.role)) {
      next(ApiError.forbidden(`Requires role: ${roles.join(' or ')}`));
      return;
    }
    next();
  };
}
