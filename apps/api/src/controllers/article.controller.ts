import { articleCreateSchema, articleIdParams, articleListQuerySchema, articleRevisionParams, articleSlugParams, articleUpdateSchema, CONTENT_STATUSES } from '@jobsetu/shared';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { validatedParams, validatedQuery } from '../middleware/validate';
import { articleService } from '../services/article.service';
import { ApiError } from '../utils/api-error';
import { sendPaginated, sendSuccess } from '../utils/api-response';
import { Article, DiscoveryEvent } from '../models';

const adminListQuery = articleListQuerySchema.extend({ status: z.enum([...CONTENT_STATUSES, 'scheduled']).optional() });

const ctx = (req: Request, res: Response) => ({ ip: req.ip ?? null, userAgent: req.get('user-agent') ?? null, requestId: res.locals.requestId ?? null });

function staffOf(res: Response) {
  const staff = res.locals.staff;
  if (!staff) throw ApiError.unauthorized();
  return { id: staff.id, email: staff.email, perms: staff.perms };
}

export const articleController = {
  // Public
  async list(_req: Request, res: Response) {
    const { items, pagination } = await articleService.listPublic(validatedQuery(res, articleListQuerySchema));
    res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=120');
    sendPaginated(res, items, pagination);
  },

  async detail(_req: Request, res: Response) {
    const { slug } = validatedParams(res, articleSlugParams);
    res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=120');
    sendSuccess(res, await articleService.getPublic(slug));
  },

  async recordOpen(_req: Request, res: Response) {
    const { slug } = validatedParams(res, articleSlugParams);
    const article = await Article.exists({ slug, status: 'published', publishedAt: { $lte: new Date() } });
    if (!article) throw ApiError.notFound('Article');
    await DiscoveryEvent.create({ kind: 'article_open', target: article._id });
    res.status(204).end();
  },

  // Staff
  async adminList(req: Request, res: Response) {
    // Parsed here so the schema always applies, whatever the route declares.
    const { items, pagination } = await articleService.listAdmin(adminListQuery.parse(req.query));
    res.setHeader('Cache-Control', 'no-store');
    sendPaginated(res, items, pagination);
  },

  async adminGet(_req: Request, res: Response) {
    const { id } = validatedParams(res, articleIdParams);
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, await articleService.getAdmin(id));
  },

  async adminCreate(req: Request, res: Response) {
    const body = articleCreateSchema.parse(req.body ?? {});
    sendSuccess(res, await articleService.create(body, staffOf(res), ctx(req, res)), 201);
  },

  async adminUpdate(req: Request, res: Response) {
    const { id } = validatedParams(res, articleIdParams);
    const body = articleUpdateSchema.parse(req.body ?? {});
    sendSuccess(res, await articleService.update(id, body, staffOf(res), ctx(req, res)));
  },

  async adminRestoreRevision(req: Request, res: Response) {
    const { id, revision } = validatedParams(res, articleRevisionParams);
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, await articleService.restoreRevision(id, revision, staffOf(res), ctx(req, res)));
  },
  async adminDelete(req: Request, res: Response) {
    const { id } = validatedParams(res, articleIdParams);
    const staff = staffOf(res);
    await articleService.remove(id, staff, ctx(req, res));
    res.status(204).end();
  },
};
