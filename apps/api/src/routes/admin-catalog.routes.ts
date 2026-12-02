import { Router } from 'express';
import { adminSettingsController, catalogHandlers } from '../controllers/admin-catalog.controller';
import { requirePermission } from '../middleware/authenticate';
import { validate } from '../middleware/validate';
import { z } from 'zod';
import { objectIdSchema } from '@jobsetu/shared';

const idParams = z.object({ id: objectIdSchema });

/**
 * CRUD for one catalog entity. Read needs `<resource>:read`, create needs `:create`, edit and restore need `:update`,
 * soft delete needs `:delete`. Permanent removal is limited to the super admin role (`*:manage`).
 */
export function catalogRouter(entity: 'category' | 'skill' | 'location', resource: 'category' | 'skill' | 'location'): Router {
  const h = catalogHandlers(entity);
  const r = Router();
  r.get('/', requirePermission(`${resource}:read`), h.list);
  r.get('/export.csv', requirePermission(`${resource}:export`), h.exportCsv);
  r.post('/import', requirePermission(`${resource}:create`), h.importCsv);
  r.post('/', requirePermission(`${resource}:create`), h.create);
  r.get('/:id', requirePermission(`${resource}:read`), validate({ params: idParams }), h.get);
  r.patch('/:id', requirePermission(`${resource}:update`), validate({ params: idParams }), h.update);
  r.delete('/:id', requirePermission(`${resource}:delete`), validate({ params: idParams }), h.remove);
  r.post('/:id/restore', requirePermission(`${resource}:update`), validate({ params: idParams }), h.restore);
  r.delete('/:id/purge', requirePermission('*:manage'), validate({ params: idParams }), h.purge);
  return r;
}

/** Runtime settings. Reading needs `setting:read`. Changing a value needs `setting:configure`, held by the super admin. */
export const adminSettingsRouter = Router();
adminSettingsRouter.get('/', requirePermission('setting:read'), adminSettingsController.list);
adminSettingsRouter.patch('/:key', requirePermission('setting:configure'), adminSettingsController.update);
