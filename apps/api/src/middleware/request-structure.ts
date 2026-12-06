import type { RequestHandler } from 'express';
import { ApiError } from '../utils/api-error';
import { ERROR_CODES } from '@jobsetu/shared';
import { hasBoundedStructure } from '../utils/bounded-structure';

/** Bound collection validation work before any controller passes untrusted input to Zod. */
export const limitRequestStructure: RequestHandler = (req, _res, next) => {
  if (!hasBoundedStructure(req.body, req.query)) {
    return next(new ApiError(413, ERROR_CODES.BAD_REQUEST, 'Request structure is too large'));
  }
  next();
};
