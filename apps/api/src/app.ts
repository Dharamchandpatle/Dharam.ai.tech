import compression from 'compression';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { env } from './config/env';
import { corsOptions } from './config/security';
import { errorHandler, notFoundHandler } from './middleware/error-handler';
import { verifyOrigin } from './middleware/csrf';
import { apiRateLimiter } from './middleware/rate-limit';
import { limitRequestStructure } from './middleware/request-structure';
import { httpLogger, requestId } from './middleware/request-context';
import { apiV1Router, healthRouter } from './routes';

export function createApp(): Express {
  const app = express();

  app.disable('x-powered-by');
  // Behind Render/Vercel proxies, trust N hops so req.ip and rate limiting see the real client.
  app.set('trust proxy', env.TRUST_PROXY);
  app.set('query parser', 'extended');

  app.use(requestId);
  app.use(httpLogger);
  app.use(
    helmet({
      // JSON API: no HTML is served, so lock CSP down completely.
      contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
      crossOriginResourcePolicy: { policy: 'same-site' },
    }),
  );
  app.use(cors(corsOptions));
  app.use(compression());
  const standardJson = express.json({ limit: '100kb' });
  app.use((req, res, next) => {
    // AI source bodies are parsed only after checking staff access, with their own limits.
    if (req.method === 'POST' && /^\/api\/v1\/admin\/ai\/(?:(?:jobs|companies)\/extract|imports\/sessions(?:\/(?:upload|images|pdf))?)\/?$/i.test(req.path)) return next();
    if (['POST', 'PATCH'].includes(req.method) && /^\/api\/v1\/admin\/ai\/imports\/sessions\/[a-f\d]{24}\/items\/\d+\/(?:review|save)\/?$/i.test(req.path)) return next();
    return standardJson(req, res, next);
  });
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));
  app.use(cookieParser());

  app.use(healthRouter);
  app.use('/api/v1', apiRateLimiter, verifyOrigin, limitRequestStructure, apiV1Router);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
