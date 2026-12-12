import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { env } from './config/env';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { authRateLimiter } from './middleware/rateLimit';
import { apiRouter } from './routes';

export function createApp(): Express {
  const app = express();

  // Real client IP behind Render's proxy (see TRUST_PROXY_HOPS
  // in config/env.ts) — required for per-IP rate limiting.
  const proxyHops = env.TRUST_PROXY_HOPS ?? (env.NODE_ENV === 'production' ? 1 : 0);
  if (proxyHops > 0) app.set('trust proxy', proxyHops);
  app.disable('x-powered-by');

  app.use(helmet());
  // CORS: FRONTEND_URL is a comma-separated allowlist of site
  // origins, or '*' to reflect any origin. A localhost-only value
  // is the unconfigured placeholder (no production domain set
  // yet), so it also reflects any origin — otherwise the deployed
  // frontend can never reach the API until the env var is fixed
  // by hand. The API authenticates with Bearer tokens (no ambient
  // cookies), so reflecting the origin does not weaken auth.
  // Tighten FRONTEND_URL to the production domain once it is
  // known; a real domain value restores the strict allowlist.
  const corsOrigins = env.FRONTEND_URL.split(',').map((o) => o.trim());
  const isLocalhostOrigin = (origin: string): boolean =>
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  const reflectAnyOrigin =
    corsOrigins.includes('*') ||
    (corsOrigins.length > 0 && corsOrigins.every(isLocalhostOrigin));
  app.use(
    cors({
      origin: reflectAnyOrigin ? true : corsOrigins,
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '1mb' }));

  // Brute-force protection on the public auth endpoints
  // (signup / login / refresh) — before the API router.
  app.use('/api/v1/auth/signup', authRateLimiter);
  app.use('/api/v1/auth/login', authRateLimiter);
  app.use('/api/v1/auth/refresh', authRateLimiter);
  app.use('/api/v1/auth/resend-verification', authRateLimiter);

  app.use('/api/v1', apiRouter);

  app.use(notFoundHandler);
  // Central error handler — must be last.
  app.use(errorHandler);

  return app;
}
