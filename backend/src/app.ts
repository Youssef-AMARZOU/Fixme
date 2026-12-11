import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { env } from './config/env';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { authRateLimiter } from './middleware/rateLimit';
import { apiRouter } from './routes';

export function createApp(): Express {
  const app = express();

  app.use(helmet());
  // CORS: FRONTEND_URL is a comma-separated allowlist of site
  // origins, or '*' to reflect any origin. The API authenticates
  // with Bearer tokens (no ambient cookies), so reflecting the
  // origin does not weaken auth — it only lets the deployed
  // frontend reach the API from its real domain. Tighten
  // FRONTEND_URL to the production domain once it is known.
  const corsOrigins = env.FRONTEND_URL.split(',').map((o) => o.trim());
  app.use(
    cors({
      origin: corsOrigins.includes('*') ? true : corsOrigins,
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '1mb' }));

  // Brute-force protection on the public auth endpoints
  // (signup / login / refresh) — before the API router.
  app.use('/api/v1/auth/signup', authRateLimiter);
  app.use('/api/v1/auth/login', authRateLimiter);
  app.use('/api/v1/auth/refresh', authRateLimiter);

  app.use('/api/v1', apiRouter);

  app.use(notFoundHandler);
  // Central error handler — must be last.
  app.use(errorHandler);

  return app;
}
