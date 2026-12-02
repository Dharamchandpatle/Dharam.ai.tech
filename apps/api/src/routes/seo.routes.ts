import { Router } from 'express';
import { seoController } from '../controllers/seo.controller';
import { requirePermission } from '../middleware/authenticate';

/**
 * Public SEO endpoints. The web host forwards /robots.txt and /sitemap.xml here (see docs/SEO.md), so the sitemap and
 * robots rules always describe the live data.
 */
export const publicSeoRouter = Router();
publicSeoRouter.get('/config', seoController.config);
publicSeoRouter.get('/robots.txt', seoController.robots);
publicSeoRouter.get('/sitemap.xml', seoController.sitemapIndex);
publicSeoRouter.get('/sitemaps/:kind', seoController.sitemapFile);
publicSeoRouter.get('/resolve', seoController.resolve);
publicSeoRouter.get('/landing', seoController.landing);

/** Admin view. Changing the switches uses the existing settings screen (setting:configure). */
export const adminSeoRouter = Router();
adminSeoRouter.get('/overview', requirePermission('setting:read'), seoController.overview);
adminSeoRouter.get('/redirects', requirePermission('setting:read'), seoController.redirects);
adminSeoRouter.post('/redirects', requirePermission('setting:configure'), seoController.createRedirect);
adminSeoRouter.delete('/redirects/:id', requirePermission('setting:configure'), seoController.removeRedirect);
