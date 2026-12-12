import type { NextFunction, Request, Response } from 'express';
import { ZodError, type ZodType } from 'zod';
import { ApiError, type ApiErrorDetail } from '../utils/errors';

/** Turns Zod issues into user-facing { field, message } pairs. */
export function zodIssuesToDetails(error: ZodError, prefix: string): ApiErrorDetail[] {
  return error.issues.map((issue) => ({
    field: [prefix, ...issue.path.map(String)].filter(Boolean).join('.'),
    message: issue.message,
  }));
}

/**
 * Validates req.body / req.query / req.params against Zod
 * schemas and replaces them with the parsed (typed) values.
 * Invalid input is rejected with a 400 before any service
 * code runs. The response carries the per-field messages
 * written in the validators (e.g. "Phone number is required")
 * under error.details, so forms can show what to fix.
 */
export function validate(schemas: { body?: ZodType; query?: ZodType; params?: ZodType }) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    try {
      if (schemas.body) req.body = schemas.body.parse(req.body);
      if (schemas.query) req.query = schemas.query.parse(req.query) as Request['query'];
      if (schemas.params) req.params = schemas.params.parse(req.params) as Request['params'];
      next();
    } catch (err) {
      if (err instanceof ZodError) {
        const details = zodIssuesToDetails(err, '');
        const first = details[0]?.message;
        next(ApiError.badRequest(first ?? 'Invalid request data', 'VALIDATION_ERROR', details));
        return;
      }
      next(err);
    }
  };
}
