import { bannerEventSchema, cmsActionSchema, cmsDraftSchema, cmsKeySchema, slugSchema } from '@jobsetu/shared';
import { Router } from 'express';
import type { RequestHandler } from 'express';
import { z } from 'zod';
import { requirePermission } from '../middleware/authenticate';
import { createLimiter } from '../middleware/rate-limit';
import { cmsService } from '../services/cms.service';
import { ApiError } from '../utils/api-error';
import { sendSuccess } from '../utils/api-response';
import { hasPermission } from '../utils/permissions';

export const adminCmsRouter = Router();
const requireSocialMediaOwner: RequestHandler = (req, res, next) => {
  if (req.params.key === 'social-media' && res.locals.staff?.roleSlug !== 'super_admin') return next(ApiError.forbidden());
  next();
};
adminCmsRouter.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
adminCmsRouter.get('/overview', requirePermission('article:read'), async (req, res) => {
  sendSuccess(res, await cmsService.overview(hasPermission(req.auth?.perms, 'setting:read')));
});
adminCmsRouter.get('/:key', requirePermission('setting:read'), requireSocialMediaOwner, async (req, res) => {
  sendSuccess(res, await cmsService.get(cmsKeySchema.parse(req.params.key)));
});
adminCmsRouter.put('/:key/draft', requirePermission('setting:configure'), requireSocialMediaOwner, async (req, res) => {
  const { version, draft } = cmsDraftSchema.parse(req.body);
  const staff = res.locals.staff;
  if (!staff) throw ApiError.unauthorized();
  sendSuccess(res, await cmsService.save(cmsKeySchema.parse(req.params.key), version, draft, {
    kind: 'Admin', id: staff.id, email: staff.email,
  }, { requestId: String(req.id) }));
});
adminCmsRouter.post('/:key/actions', requirePermission('setting:configure'), requireSocialMediaOwner, async (req, res) => {
  const staff = res.locals.staff;
  if (!staff) throw ApiError.unauthorized();
  sendSuccess(res, await cmsService.action(cmsKeySchema.parse(req.params.key), cmsActionSchema.parse(req.body), {
    kind: 'Admin', id: staff.id, email: staff.email,
  }, { requestId: String(req.id) }));
});

export const bannerEventsRouter = Router();
bannerEventsRouter.post('/', createLimiter({ limit: 60, windowMs: 60_000, message: 'Too many banner events' }), async (req, res) => {
  const { id, event, path } = bannerEventSchema.parse(req.body);
  if (req.get('sec-gpc') !== '1' && req.get('dnt') !== '1') await cmsService.recordBanner(id, event, path);
  res.sendStatus(204);
});

const slugs = z.string().max(1950).optional().transform((value) => value ? value.split(',') : []).pipe(z.array(slugSchema).max(12));
const selectionQuery = z.object({ jobs: slugs, companies: slugs });
export const publicCmsRouter = Router();
publicCmsRouter.get('/selection', createLimiter({ limit: 60, windowMs: 60_000, message: 'Too many content requests' }), async (req, res) => {
  const { jobs, companies } = selectionQuery.parse(req.query);
  res.set('Cache-Control', 'public, max-age=60');
  sendSuccess(res, await cmsService.selection(jobs, companies));
});
