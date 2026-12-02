import { booleanQuery, companyCreateSchema, companyDirectoryQuerySchema, companyUpdateSchema, objectIdSchema, slugSchema } from '@jobsetu/shared';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { validatedParams, validatedQuery } from '../middleware/validate';
import { companyService } from '../services/company.service';
import { ApiError } from '../utils/api-error';
import { sendPaginated, sendSuccess } from '../utils/api-response';

export const idParamsSchema = z.object({ id: objectIdSchema });
export const slugParams = z.object({ slug: slugSchema });
const companyAdminQuery = z.object({ q: z.string().max(80).optional(), page: z.coerce.number().int().min(1).max(100_000).default(1), limit: z.coerce.number().int().min(1).max(50).default(20), verified: booleanQuery, featured: booleanQuery, archived: booleanQuery });

const canVerify = (perms: string[] = []) => perms.includes('company:manage') || perms.includes('*:manage');

/** Audit context shared by every admin write: who, from where, under which request id. */
function auditContext(req: Request, res: Response) {
  return {
    actor: { kind: 'Admin' as const, id: req.auth!.sub },
    context: { ip: req.ip ?? null, userAgent: req.get('user-agent') ?? null, requestId: res.locals.requestId ?? null },
  };
}

export const companyController = {
  /** Public directory. Facet counts describe the results the filters produce. */
  async directory(_req: Request, res: Response) {
    const query = validatedQuery(res, companyDirectoryQuerySchema);
    const { items, pagination, facets } = await companyService.directory(query);
    res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=120');
    sendPaginated(res, items, pagination, { facets });
  },

  async detail(_req: Request, res: Response) {
    const { slug } = validatedParams(res, slugParams);
    res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=120');
    sendSuccess(res, await companyService.detail(slug));
  },

  // ---------- admin ----------

  async adminList(req: Request, res: Response) {
    const { q, page, limit, verified, featured, archived } = companyAdminQuery.parse(req.query);
    const { items, pagination } = await companyService.adminList(q, page, limit, verified, featured, archived);
    sendPaginated(res, items, pagination);
  },

  async adminGet(_req: Request, res: Response) {
    const { id } = validatedParams(res, idParamsSchema);
    sendSuccess(res, await companyService.adminGet(id));
  },

  async adminCreate(req: Request, res: Response) {
    const body = companyCreateSchema.parse(req.body);
    const ctx = auditContext(req, res);
    sendSuccess(res, await companyService.create(body, ctx.actor, ctx.context), 201);
  },

  async adminUpdate(req: Request, res: Response) {
    const { id } = validatedParams(res, idParamsSchema);
    const body = companyUpdateSchema.parse(req.body);
    // Verification is a trust decision. Editors can change details; only company managers can change verification.
    if ((body.isVerified !== undefined || body.isFeatured !== undefined) && !canVerify(req.auth?.perms)) {
      throw ApiError.forbidden('Only company managers can change verification or featured placement.');
    }
    const ctx = auditContext(req, res);
    sendSuccess(res, await companyService.update(id, body, ctx.actor, ctx.context));
  },

  async adminDelete(req: Request, res: Response) {
    const { id } = validatedParams(res, idParamsSchema);
    const ctx = auditContext(req, res);
    await companyService.remove(id, ctx.actor, ctx.context);
    res.status(204).end();
  },
  async adminRestore(req: Request, res: Response) {
    const { id } = validatedParams(res, idParamsSchema);
    const { actor, context } = auditContext(req, res);
    sendSuccess(res, await companyService.restore(id, actor, context));
  },

  async adminDuplicates(req: Request, res: Response) {
    const name = typeof req.query.name === 'string' ? req.query.name.slice(0, 120) : '';
    const website = typeof req.query.website === 'string' ? req.query.website.slice(0, 500) : null;
    if (name.trim().length < 2) throw ApiError.badRequest('Give a company name of at least two characters to check.');
    sendSuccess(res, await companyService.findDuplicates({ name, website }));
  },
};
