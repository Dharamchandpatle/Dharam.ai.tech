import type { RequestHandler } from 'express';
import { ApiError } from '../utils/api-error';
import { ERROR_CODES } from '@jobsetu/shared';

const MAX_ARRAY_ITEMS = 1_000;
const MAX_NODES = 10_000;
const MAX_DEPTH = 20;

/** Bound collection validation work before any controller passes untrusted input to Zod. */
export const limitRequestStructure: RequestHandler = (req, _res, next) => {
  const stack: { value: unknown; depth: number }[] = [{ value: req.body, depth: 0 }, { value: req.query, depth: 0 }];
  let nodes = 0;
  while (stack.length) {
    const { value, depth } = stack.pop()!;
    if (++nodes > MAX_NODES || depth > MAX_DEPTH || (Array.isArray(value) && value.length > MAX_ARRAY_ITEMS)) {
      return next(new ApiError(413, ERROR_CODES.BAD_REQUEST, 'Request structure is too large'));
    }
    if (value && typeof value === 'object' && !Buffer.isBuffer(value)) {
      for (const child of Object.values(value)) stack.push({ value: child, depth: depth + 1 });
    }
  }
  next();
};
