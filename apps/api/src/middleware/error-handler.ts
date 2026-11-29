import type { ErrorRequestHandler, RequestHandler } from 'express';
import mongoose from 'mongoose';
import { ZodError } from 'zod';
import { ERROR_CODES, type ApiFailure } from '@jobsetu/shared';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { ApiError } from '../utils/api-error';

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(new ApiError(404, ERROR_CODES.NOT_FOUND, `Route ${req.method} ${req.path} not found`));
};

/** Normalises every thrown error into an `ApiError`. */
function toApiError(err: unknown): ApiError {
  if (err instanceof ApiError) return err;

  if (err instanceof ZodError) {
    return ApiError.validation(
      err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    );
  }
  if (err instanceof mongoose.Error.ValidationError) {
    return ApiError.validation(
      Object.values(err.errors).map((e) => ({ path: e.path, message: e.message })),
    );
  }
  if (err instanceof mongoose.Error.CastError) {
    return ApiError.badRequest(`Invalid value for "${err.path}"`);
  }
  if (typeof err === 'object' && err !== null) {
    const e = err as { code?: number; keyValue?: Record<string, unknown>; type?: string; status?: number };
    if (e.code === 11000) {
      const field = Object.keys(e.keyValue ?? {})[0] ?? 'field';
      return ApiError.conflict(`A record with this ${field} already exists`);
    }
    // body-parser errors
    if (e.type === 'entity.parse.failed') return ApiError.badRequest('Malformed JSON body');
    if (e.type === 'entity.too.large') {
      return new ApiError(413, ERROR_CODES.PAYLOAD_TOO_LARGE, 'Request body too large');
    }
  }
  return new ApiError(500, ERROR_CODES.INTERNAL_ERROR, 'Something went wrong');
}

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  const apiError = toApiError(err);

  if (apiError.statusCode >= 500) {
    logger.error({ err, requestId: req.id, path: req.path }, 'Unhandled error');
  }

  // 4xx messages are safe to show. 5xx details are only revealed outside production.
  let message = apiError.message;
  if (!apiError.expose && !env.isProduction && err instanceof Error) message = err.message;

  const body: ApiFailure = {
    success: false,
    error: {
      code: apiError.code,
      message,
      ...(apiError.details?.length && { details: apiError.details }),
    },
    requestId: res.locals.requestId ?? req.id,
  };

  if (res.headersSent) return;
  res.status(apiError.statusCode).json(body);
};
