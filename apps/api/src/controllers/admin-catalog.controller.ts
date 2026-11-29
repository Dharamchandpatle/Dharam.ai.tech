import { catalogAdminQuerySchema, categoryAdminSchema, locationAdminSchema, settingKeySchema, settingUpdateSchema, skillAdminSchema } from '@jobsetu/shared';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { validatedParams } from '../middleware/validate';
import { adminCatalogService } from '../services/admin-catalog.service';
import { adminSettingsService } from '../services/admin-settings.service';
import { ApiError } from '../utils/api-error';
import { sendPaginated, sendSuccess } from '../utils/api-response';
import { objectIdSchema } from '@jobsetu/shared';

const ctx = (req: Request, res: Response) => ({ ip: req.ip ?? null, userAgent: req.get('user-agent') ?? null, requestId: res.locals.requestId ?? null });
const idParams = z.object({ id: objectIdSchema });

function staffOf(res: Response) {
  const staff = res.locals.staff;
  if (!staff) throw ApiError.unauthorized();
  return { id: staff.id, email: staff.email, roleSlug: staff.roleSlug, perms: staff.perms };
}

type Entity = 'category' | 'skill' | 'location';
const nonEmpty = (v: Record<string, unknown>) => Object.keys(v).length > 0;
const CREATE: Record<Entity, z.ZodTypeAny> = { category: categoryAdminSchema, skill: skillAdminSchema, location: locationAdminSchema };
const UPDATE: Record<Entity, z.ZodTypeAny> = {
  category: categoryAdminSchema.partial().refine(nonEmpty, 'Nothing to update'),
  skill: skillAdminSchema.partial().refine(nonEmpty, 'Nothing to update'),
  location: locationAdminSchema.partial().refine(nonEmpty, 'Nothing to update'),
};

/** One handler set per catalog entity. The route file decides which permission guards each handler. */
export function catalogHandlers(entity: Entity) {
  return {
    async list(req: Request, res: Response) {
      // Parsed here so the schema always applies, whatever the route declares.
      const query = catalogAdminQuerySchema.parse(req.query);
      const { items, pagination } = await adminCatalogService.list(entity, query);
      res.setHeader('Cache-Control', 'no-store');
      sendPaginated(res, items, pagination);
    },
    async get(_req: Request, res: Response) {
      const { id } = validatedParams(res, idParams);
      sendSuccess(res, await adminCatalogService.get(entity, id, true));
    },
    async create(req: Request, res: Response) {
      const input = CREATE[entity].parse(req.body ?? {});
      sendSuccess(res, await adminCatalogService.create(entity, input as never, staffOf(res), ctx(req, res)), 201);
    },
    async update(req: Request, res: Response) {
      const { id } = validatedParams(res, idParams);
      const input = UPDATE[entity].parse(req.body ?? {});
      sendSuccess(res, await adminCatalogService.update(entity, id, input as never, staffOf(res), ctx(req, res)));
    },
    async remove(req: Request, res: Response) {
      const { id } = validatedParams(res, idParams);
      await adminCatalogService.softDelete(entity, id, staffOf(res), ctx(req, res));
      res.status(204).end();
    },
    async restore(req: Request, res: Response) {
      const { id } = validatedParams(res, idParams);
      sendSuccess(res, await adminCatalogService.restore(entity, id, staffOf(res), ctx(req, res)));
    },
    async purge(req: Request, res: Response) {
      const { id } = validatedParams(res, idParams);
      await adminCatalogService.purge(entity, id, staffOf(res), ctx(req, res));
      res.status(204).end();
    },
  };
}

export const adminSettingsController = {
  async list(_req: Request, res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, await adminSettingsService.list());
  },
  async update(req: Request, res: Response) {
    const key = settingKeySchema.parse({ key: req.params.key }).key;
    const input = settingUpdateSchema.parse(req.body ?? {});
    sendSuccess(res, await adminSettingsService.update(key, input, staffOf(res), ctx(req, res)));
  },
};

export const publicSettingsController = {
  async values(_req: Request, res: Response) {
    res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=120');
    sendSuccess(res, await adminSettingsService.publicValues());
  },
};
