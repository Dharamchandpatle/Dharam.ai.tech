import type { NextFunction, Request, Response } from 'express';
import type { ZodTypeAny, z } from 'zod';

interface Schemas {
  params?: ZodTypeAny;
  query?: ZodTypeAny;
  body?: ZodTypeAny;
}

/**
 * Validates request parts with Zod. Express 5 makes `req.query` read-only, so parsed
 * query/params land on `res.locals`; the parsed body replaces `req.body`.
 * ZodErrors propagate to the central error handler (→ 422 VALIDATION_ERROR).
 */
export function validate(schemas: Schemas) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (schemas.params) res.locals.params = schemas.params.parse(req.params);
    if (schemas.query) res.locals.query = schemas.query.parse(req.query);
    if (schemas.body) req.body = schemas.body.parse(req.body);
    next();
  };
}

export const validatedQuery = <S extends ZodTypeAny>(res: Response, _schema: S) =>
  res.locals.query as z.output<S>;

export const validatedParams = <S extends ZodTypeAny>(res: Response, _schema: S) =>
  res.locals.params as z.output<S>;
