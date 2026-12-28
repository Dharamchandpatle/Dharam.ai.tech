import type { Request, Response } from 'express';
import { validatedParams, validatedQuery } from '../middleware/validate';
import { applyClickSchema, jobDetailQuerySchema, jobEventSchema, jobReportSchema } from '@jobsetu/shared';
import { jobService } from '../services/job.service';
import { DiscoveryEvent, Skill } from '../models';
import { logger } from '../config/logger';
import { sendPaginated, sendSuccess } from '../utils/api-response';
import {
  jobListQuerySchema,
  similarJobsQuerySchema,
  slugParamsSchema,
} from '../validators/catalog.validators';
import { slugify } from '../utils/strings';

export const jobController = {
  async list(_req: Request, res: Response) {
    const query = validatedQuery(res, jobListQuerySchema);
    const { items, pagination, facets } = await jobService.list(query);
    if (query.page === 1 && (query.skill?.length || query.q)) {
      try {
        const selected = new Set(query.skill ?? []);
        const term = query.q?.trim().toLowerCase() ?? '';
        const slugs = [...selected, ...(term ? [slugify(term)] : [])];
        const skills = await Skill.find({ slug: { $in: slugs }, isActive: true }).select('slug name').lean();
        const matched = skills.filter((skill) => selected.has(skill.slug) || skill.name.toLowerCase() === term);
        if (matched.length) await DiscoveryEvent.insertMany(matched.map((skill) => ({ kind: 'skill_search', target: skill._id })));
      } catch {
        logger.warn('Skill filter analytics could not be recorded');
      }
    }
    res.setHeader('Cache-Control', 'public, no-cache');
    sendPaginated(res, items, pagination, { facets });
  },

  async getBySlug(req: Request, res: Response) {
    const { slug } = validatedParams(res, slugParamsSchema);
    const { src } = validatedQuery(res, jobDetailQuerySchema);
    const viewer = req.auth?.kind === 'User' ? req.auth.sub : undefined;
    res.setHeader('Cache-Control', 'private, no-store');
    sendSuccess(res, await jobService.getBySlug(slug, viewer, src ?? 'direct'));
  },

  async related(_req: Request, res: Response) {
    const { slug } = validatedParams(res, slugParamsSchema);
    res.setHeader('Cache-Control', 'public, max-age=60');
    sendSuccess(res, await jobService.related(slug));
  },

  /** Share and copy-link actions. Shown as counts, never as applications. */
  async recordEvent(req: Request, res: Response) {
    const { slug } = validatedParams(res, slugParamsSchema);
    const parsed = jobEventSchema.parse(req.body ?? {});
    await jobService.recordShare(slug, parsed.type, parsed.source);
    sendSuccess(res, { recorded: true }, 202);
  },

  /** Public report on a listing. Accepted for any visible listing, signed in or not. */
  async report(req: Request, res: Response) {
    const { slug } = validatedParams(res, slugParamsSchema);
    const input = jobReportSchema.parse(req.body ?? {});
    const viewer = req.auth?.kind === 'User' ? req.auth.sub : undefined;
    const section = req.path.split('/')[1];
    await jobService.report(slug, input, viewer, section === 'companies' ? 'Company' : section === 'articles' ? 'Article' : 'Job');
    sendSuccess(res, { reported: true }, 201);
  },

  async similar(_req: Request, res: Response) {
    const { slug } = validatedParams(res, slugParamsSchema);
    const { limit } = validatedQuery(res, similarJobsQuerySchema);
    res.setHeader('Cache-Control', 'public, max-age=60');
    sendSuccess(res, await jobService.similar(slug, limit));
  },

  /** Outbound apply click. The response gives the employer destination; nothing here confirms an application. */
  async apply(req: Request, res: Response) {
    const { slug } = validatedParams(res, slugParamsSchema);
    const body = applyClickSchema.safeParse(req.body ?? {});
    const source = body.success ? body.data.source : 'direct';
    sendSuccess(res, await jobService.registerApplyClick(slug, source));
  },

  async applyRedirect(_req: Request, res: Response) {
    const { slug } = validatedParams(res, slugParamsSchema);
    const { src } = validatedQuery(res, jobDetailQuerySchema);
    const destination = await jobService.externalApplyDestination(slug, src ?? 'direct');
    res.setHeader('Cache-Control', 'no-store');
    res.redirect(302, destination);
  },
};
