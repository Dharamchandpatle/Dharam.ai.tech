import type { Response } from 'express';
import type { ApiSuccess, PaginatedMeta, PaginationMeta } from '@jobsetu/shared';

export function sendSuccess<T>(res: Response, data: T, statusCode = 200): Response {
  const body: ApiSuccess<T> = { success: true, data, requestId: res.locals.requestId };
  return res.status(statusCode).json(body);
}

/** Paginated list envelope. `extra` adds sibling meta fields such as facet counts. */
export function sendPaginated<T, X extends object = object>(res: Response, data: T[], pagination: PaginationMeta, extra?: X): Response {
  const body: ApiSuccess<T[], PaginatedMeta & X> = {
    success: true,
    data,
    meta: { pagination, ...(extra as X) },
    requestId: res.locals.requestId,
  };
  return res.status(200).json(body);
}
