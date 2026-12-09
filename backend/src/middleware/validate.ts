import type { NextFunction, Request, Response } from 'express';
import type { ZodTypeAny } from 'zod';
import { ApiError } from '../utils/errors';

/**
 * Validates req.body / req.query / req.params against Zod
 * schemas and replaces them with the parsed (typed) values.
 * Invalid input is rejected with a 400 before any service
 * code runs.
 */
export function validate(schemas: { body?: ZodTypeAny; query?: ZodTypeAny; params?: ZodTypeAny }) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    try {
      if (schemas.body) req.body = schemas.body.parse(req.body);
      if (schemas.query) req.query = schemas.query.parse(req.query);
      if (schemas.params) req.params = schemas.params.parse(req.params);
      next();
    } catch (err) {
      next(ApiError.badRequest('Invalid request data', 'VALIDATION_ERROR'));
    }
  };
}
