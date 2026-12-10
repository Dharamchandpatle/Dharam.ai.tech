import { catalogAdminQuerySchema, categoryAdminSchema, locationAdminSchema, settingKeySchema, settingUpdateSchema, skillAdminSchema } from '@jobsetu/shared';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { validatedParams } from '../middleware/validate';
import { adminCatalogService } from '../services/admin-catalog.service';
import { adminSettingsService } from '../services/admin-settings.service';
import { cmsService } from '../services/cms.service';
import { ApiError } from '../utils/api-error';
import { sendPaginated, sendSuccess } from '../utils/api-response';
import { objectIdSchema } from '@jobsetu/shared';
import { toCsv } from '../utils/csv';
import { parseCsvText } from '../services/import/csv';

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
  category: categoryAdminSchema.partial().extend({
    order: categoryAdminSchema.shape.order.removeDefault().optional(),
    isActive: z.boolean().optional(),
  }).refine(nonEmpty, 'Nothing to update'),
  skill: skillAdminSchema.partial().extend({
    aliases: skillAdminSchema.shape.aliases.removeDefault().optional(),
    isActive: z.boolean().optional(),
  }).refine(nonEmpty, 'Nothing to update'),
  location: locationAdminSchema.partial().extend({
    country: locationAdminSchema.shape.country.removeDefault().optional(),
    type: locationAdminSchema.shape.type.removeDefault().optional(),
    isPopular: z.boolean().optional(),
    order: locationAdminSchema.shape.order.removeDefault().optional(),
  }).refine(nonEmpty, 'Nothing to update'),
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
    async exportCsv(req: Request, res: Response) {
      const query = catalogAdminQuerySchema.parse(req.query);
      const { items, pagination } = await adminCatalogService.list(entity, { ...query, page: 1, limit: 500 });
      res.set({
        'Cache-Control': 'no-store', 'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${entity}-catalog.csv"`,
        'X-Export-Truncated': String(pagination.hasNextPage),
      });
      res.send(toCsv(['name', 'slug', 'type', 'usage', 'archived'],
        items.map((row) => [row.name, row.slug, 'type' in row ? row.type : '', row.usage, row.isDeleted])));
    },
    async importCsv(req: Request, res: Response) {
      const { csv } = z.object({ csv: z.string().max(40_000) }).parse(req.body);
      const parsed = parseCsvText(csv);
      if (!parsed.headers.includes('name')) throw ApiError.badRequest('Include a name column in the CSV.');
      if (parsed.malformed.length) throw ApiError.badRequest('Fix the malformed CSV rows before importing.',
        parsed.malformed.slice(0, 10).map((row) => ({ path: `line ${row.line}`, message: row.message })));
      if (parsed.rows.length === 0 || parsed.rows.length > 100) throw ApiError.badRequest('Import between 1 and 100 records at a time.');
      const staff = staffOf(res);
      const context = ctx(req, res);
      const failures: { record: number; message: string }[] = [];
      let created = 0;
      for (const [index, row] of parsed.rows.entries()) {
        const order = row.order?.trim() ? Number(row.order) : undefined;
        const input = entity === 'category' ? { name: row.name, description: row.description || null, order }
          : entity === 'skill' ? { name: row.name, aliases: (row.aliases ?? '').split('|').map((alias) => alias.trim()).filter(Boolean) }
          : { name: row.name, order, state: row.state || null, country: row.country || undefined, type: row.type || undefined };
        const validated = CREATE[entity].safeParse(input);
        if (!validated.success) {
          failures.push({ record: index + 1, message: validated.error.issues[0]?.message ?? 'Invalid record.' });
          continue;
        }
        try {
          await adminCatalogService.create(entity, validated.data as never, staff, context);
          created++;
        } catch (err) {
          failures.push({ record: index + 1, message: err instanceof ApiError && err.expose ? err.message : 'The record could not be created.' });
        }
      }
      sendSuccess(res, { created, failures });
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
    res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
    const [settings, cms] = await Promise.all([adminSettingsService.publicValues(), cmsService.publicValues()]);
    sendSuccess(res, { ...settings, ...cms });
  },
};
