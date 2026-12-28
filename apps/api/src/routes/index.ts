import { Router } from 'express';
import { catalogController } from '../controllers/catalog.controller';
import { searchController } from '../controllers/search.controller';
import { healthController } from '../controllers/health.controller';
import { jobController } from '../controllers/job.controller';
import { createLimiter, searchRateLimiter, sensitiveRateLimiter } from '../middleware/rate-limit';
import { validate } from '../middleware/validate';
import { publicMaintenanceGate } from '../middleware/maintenance';
import { companyDirectoryQuerySchema, jobDetailQuerySchema, tokenSchema, websitePageOpenSchema, type WebsiteArea } from '@jobsetu/shared';
import { companyController } from '../controllers/company.controller';
import { adminRouter } from './admin.routes';
import { publicArticleRouter } from './article.routes';
import { employerRouter } from './employer.routes';
import { publicNotificationRouter } from './notification.routes';
import { publicSeoRouter } from './seo.routes';
import { publicSettingsController } from '../controllers/admin-catalog.controller';
import { optionalAuth } from '../middleware/authenticate';
import { authRouter } from './auth.routes';
import { meRouter } from './me.routes';
import { mediaController } from '../controllers/media.controller';
import { bannerEventsRouter, publicCmsRouter } from './cms.routes';
import { adminAnalyticsService } from '../services/admin-analytics.service';
import {
  jobListQuerySchema,
  searchSuggestionQuerySchema,
  similarJobsQuerySchema,
  slugParamsSchema,
} from '../validators/catalog.validators';

/** Probe routes mounted at the root (outside rate limiting) for Render health checks. */
export const healthRouter = Router();
healthRouter.get('/health', healthController.live);
healthRouter.get('/health/ready', healthController.ready);

/** Versioned public API: `/api/v1/*`. */
export const apiV1Router = Router();

apiV1Router.get('/health', healthController.ready);
apiV1Router.get('/media/:id', mediaController.read);
apiV1Router.use('/analytics/banner', bannerEventsRouter);
apiV1Router.use('/cms', publicMaintenanceGate, publicCmsRouter);
apiV1Router.post('/analytics/page-open',
  createLimiter({ limit: 60, windowMs: 60_000, message: 'Too many analytics events' }),
  validate({ body: websitePageOpenSchema }),
  async (req, res) => {
    if (req.get('sec-gpc') !== '1' && req.get('dnt') !== '1') {
      await adminAnalyticsService.recordPageOpen((req.body as { area: WebsiteArea }).area);
    }
    res.sendStatus(204);
  },
);
apiV1Router.use(['/jobs', '/companies', '/articles', '/categories', '/skills', '/locations', '/meta/stats', '/search', '/seo/document', '/seo/landing', '/seo/sitemap.xml', '/seo/sitemaps'], publicMaintenanceGate);

// Authentication (job seekers, employers, staff)
apiV1Router.use('/auth', authRouter);

// Private job-seeker workspace (auth required inside)
apiV1Router.use('/me', meRouter);

// Email links: one-click unsubscribe and click tracking (signed tokens, no session).
apiV1Router.use('/notifications', publicNotificationRouter);

// Crawler and search endpoints: sitemaps, robots rules, slug resolution and landing pages.
apiV1Router.use('/seo', publicSeoRouter);

// Staff console (Admin accounts only). Access is checked on every request inside the router.
apiV1Router.use('/admin', adminRouter);

// One-click unsubscribe from alert emails (token-authenticated, no login)
apiV1Router.post('/alerts/unsubscribe', sensitiveRateLimiter, validate({ body: tokenSchema }), catalogController.unsubscribeAlert);

// Keyword suggestions for the job search box. Public and cacheable.
apiV1Router.get('/search/suggestions', searchRateLimiter, validate({ query: searchSuggestionQuerySchema }), searchController.suggestions);

// Jobs — fully public, no registration required.
apiV1Router.get('/jobs', searchRateLimiter, validate({ query: jobListQuerySchema }), jobController.list);
// optionalAuth: signed-in job seekers get the view added to their "recently viewed" history.
apiV1Router.get(
  '/jobs/:slug',
  optionalAuth,
  validate({ params: slugParamsSchema, query: jobDetailQuerySchema }),
  jobController.getBySlug,
);
apiV1Router.get('/jobs/:slug/related', validate({ params: slugParamsSchema }), jobController.related);
apiV1Router.post('/jobs/:slug/events', sensitiveRateLimiter, validate({ params: slugParamsSchema }), jobController.recordEvent);
apiV1Router.get(
  '/jobs/:slug/similar',
  validate({ params: slugParamsSchema, query: similarJobsQuerySchema }),
  jobController.similar,
);
apiV1Router.post(
  ['/jobs/:slug/report', '/companies/:slug/report', '/articles/:slug/report'],
  optionalAuth,
  sensitiveRateLimiter,
  validate({ params: slugParamsSchema }),
  jobController.report,
);
apiV1Router.post(
  '/jobs/:slug/apply',
  sensitiveRateLimiter,
  validate({ params: slugParamsSchema }),
  jobController.apply,
);
apiV1Router.get(
  '/jobs/:slug/apply/redirect',
  sensitiveRateLimiter,
  validate({ params: slugParamsSchema, query: jobDetailQuerySchema }),
  jobController.applyRedirect,
);

// Catalog
apiV1Router.use('/articles', publicArticleRouter);

// Employer portal (Employer accounts only; every route is company-scoped)
apiV1Router.use('/employer', employerRouter);
apiV1Router.get('/site-settings', publicSettingsController.values);
apiV1Router.get('/categories', catalogController.categories);
apiV1Router.get('/locations', catalogController.locations);
apiV1Router.get('/skills', catalogController.skills);
apiV1Router.get('/companies', validate({ query: companyDirectoryQuerySchema }), companyController.directory);
apiV1Router.get(
  '/companies/:slug',
  validate({ params: slugParamsSchema }),
  companyController.detail,
);
apiV1Router.get('/meta/stats', catalogController.stats);
