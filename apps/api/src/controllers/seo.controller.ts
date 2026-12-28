import { listPageSettings, savePageSettings } from '../services/seo/page-settings';
import { SeoPage } from '../models/seo-page.model';
import { brandingCmsSchema, paginationQuerySchema, seoPageSchema, seoPathSchema } from '@jobsetu/shared';
import { CmsEntry } from '../models';
import { SITEMAP_CHUNK_SIZE, objectIdSchema, seoLandingQuerySchema, seoRedirectCreateSchema, seoRedirectListSchema, seoResolveQuerySchema, sitemapParamsSchema, sitemapQuerySchema } from '@jobsetu/shared';
import type { Request, Response } from 'express';
import { env } from '../config/env';
import { landingPage } from '../services/seo/landing';
import { seoOverview } from '../services/seo/overview';
import { robotsTxt } from '../services/seo/robots';
import { redirectManagement, resolveSlug } from '../services/seo/redirects';
import { recordAudit } from '../services/audit.service';
import { clearSitemapCache, pageOf, refreshSitemaps, sitemapEntries, sitemapIndexXml, sitemapUrlsetXml } from '../services/seo/sitemap';
import { seoSettings } from '../services/seo/settings';
import { ApiError } from '../utils/api-error';
import { sendPaginated, sendSuccess } from '../utils/api-response';

/** Keep crawler caches short so admin refresh and published changes become visible promptly. */
const CRAWL_CACHE = 'public, max-age=60';

export const seoController = {
  /** Public SEO switches the web app reads to decide robots meta tags. */
  async config(_req: Request, res: Response) {
    res.setHeader('Cache-Control', 'public, max-age=300');
    sendSuccess(res, await seoSettings());
  },

  async robots(_req: Request, res: Response) {
    const settings = await seoSettings();
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', CRAWL_CACHE);
    const cms = await CmsEntry.findOne({ key: 'branding' }).select('live').lean();
    res.send(robotsTxt(env.WEB_APP_URL, settings.indexingEnabled, brandingCmsSchema.safeParse(cms?.live).data?.disallowPaths));
  },

  async sitemapIndex(_req: Request, res: Response) {
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', CRAWL_CACHE);
    res.send(await sitemapIndexXml(env.WEB_APP_URL));
  },

  /** One file of a sitemap kind. Asking for a page beyond the last one is a 404, as search engines expect. */
  async sitemapFile(req: Request, res: Response) {
    const { kind } = sitemapParamsSchema.parse(req.params);
    const { page } = sitemapQuerySchema.parse(req.query);
    const entries = await sitemapEntries(kind);
    const pages = Math.max(1, Math.ceil(entries.length / SITEMAP_CHUNK_SIZE));
    if (page > pages) throw ApiError.notFound('Sitemap page');
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', CRAWL_CACHE);
    res.send(sitemapUrlsetXml(env.WEB_APP_URL, pageOf(entries, page)));
  },

  /** Decides what an old or removed address should do: serve, redirect, gone (410), or not found. */
  async resolve(req: Request, res: Response) {
    const { type, slug } = seoResolveQuerySchema.parse(req.query);
    res.setHeader('Cache-Control', 'public, max-age=60');
    const result = await resolveSlug(type, slug);
    if (result.status === 'gone') {
      res.status(410);
      return sendSuccess(res, { status: 'gone' }, 410);
    }
    if (result.status === 'not_found') throw ApiError.notFound(type);
    return sendSuccess(res, result);
  },

  async landing(req: Request, res: Response) {
    const query = seoLandingQuerySchema.parse(req.query);
    res.setHeader('Cache-Control', 'public, max-age=300');
    sendSuccess(res, await landingPage(query));
  },

  async overview(_req: Request, res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, await seoOverview());
  },

  async refreshSitemaps(req: Request, res: Response) {
    const sitemaps = await refreshSitemaps();
    const generatedAt = new Date().toISOString();
    await recordAudit({ actor: { kind: 'Admin', id: req.auth!.sub }, action: 'seo.sitemap_refresh', resource: { type: 'Sitemap' }, changes: { after: { generatedAt, totalUrls: sitemaps.reduce((n, row) => n + row.urls, 0) } } });
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, { generatedAt, totalUrls: sitemaps.reduce((n, row) => n + row.urls, 0), sitemaps });
  },

  async pages(req: Request, res: Response) {
    const { page, limit } = paginationQuerySchema.parse(req.query);
    const result = await listPageSettings(page, limit);
    res.setHeader('Cache-Control', 'no-store');
    sendPaginated(res, result.items, result.pagination);
  },

  async savePage(req: Request, res: Response) {
    const input = seoPageSchema.parse(req.body);
    await savePageSettings(input);
    await recordAudit({ actor: { kind: 'Admin', id: req.auth!.sub }, action: 'seo.page_update', resource: { type: 'SeoPage' }, changes: { after: input } });
    sendSuccess(res, input);
  },

  async removePage(req: Request, res: Response) {
    const path = seoPathSchema.parse(req.query.path);
    const row = await SeoPage.findByIdAndDelete(path).lean();
    if (!row) throw ApiError.notFound('Page settings');
    await recordAudit({ actor: { kind: 'Admin', id: req.auth!.sub }, action: 'seo.page_remove', resource: { type: 'SeoPage' }, changes: { before: { path } } });
    clearSitemapCache();
    res.status(204).end();
  },

  async redirects(req: Request, res: Response) {
    const query = seoRedirectListSchema.parse(req.query);
    const result = await redirectManagement.list(query.page, query.limit, query.entityType);
    res.setHeader('Cache-Control', 'no-store');
    sendPaginated(res, result.items, result.pagination);
  },

  async createRedirect(req: Request, res: Response) {
    const input = seoRedirectCreateSchema.parse(req.body);
    const row = await redirectManagement.create(input);
    await recordAudit({ actor: { kind: 'Admin', id: req.auth!.sub }, action: 'seo.redirect_create', resource: { type: 'SlugRedirect', id: row._id }, changes: { after: input } });
    sendSuccess(res, { id: String(row._id), ...input }, 201);
  },

  async removeRedirect(req: Request, res: Response) {
    const id = objectIdSchema.parse(req.params.id);
    const row = await redirectManagement.remove(id);
    await recordAudit({ actor: { kind: 'Admin', id: req.auth!.sub }, action: 'seo.redirect_remove', resource: { type: 'SlugRedirect', id }, changes: { before: { entityType: row.entityType, fromSlug: row.fromSlug, toSlug: row.toSlug } } });
    res.status(204).end();
  },
};
