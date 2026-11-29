import crypto from 'node:crypto';
import type { RequestHandler } from 'express';
import { pinoHttp } from 'pino-http';
import { logger } from '../config/logger';

const INCOMING_ID = /^[A-Za-z0-9._-]{8,128}$/;

/** Accepts a well-formed upstream `X-Request-Id` (e.g. from Render's proxy) or mints one. */
export const requestId: RequestHandler = (req, res, next) => {
  const incoming = req.get('x-request-id');
  const id = incoming && INCOMING_ID.test(incoming) ? incoming : crypto.randomUUID();
  req.id = id;
  res.locals.requestId = id;
  res.setHeader('X-Request-Id', id);
  next();
};

export const httpLogger = pinoHttp({
  logger,
  genReqId: (req) => (req as { id?: string }).id ?? crypto.randomUUID(),
  customLogLevel: (_req, res, err) => {
    if (err || res.statusCode >= 500) return 'error';
    if (res.statusCode >= 400) return 'warn';
    return 'info';
  },
  autoLogging: { ignore: (req) => req.url === '/health' },
  serializers: {
    // Path only: query strings can carry OAuth codes, search text and tokens, and must not reach the log store.
    req: (req) => ({ id: req.id, method: req.method, url: String(req.url ?? '').split('?')[0] }),
    res: (res) => ({ statusCode: res.statusCode }),
  },
});
