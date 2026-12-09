import rateLimit from 'express-rate-limit';

/**
 * Brute-force protection on the public auth endpoints.
 * 30 attempts per 15 minutes per IP — generous enough for
 * legitimate testing with disposable accounts, tight enough
 * to slow credential stuffing. Exceeding it returns 429 with
 * the standard error shape.
 */
export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: { code: 'TOO_MANY_REQUESTS', message: 'Too many attempts. Please wait a few minutes and try again.' } },
});
