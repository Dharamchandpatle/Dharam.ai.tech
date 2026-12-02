import { companyCreateSchema } from '@jobsetu/shared';
import { Router } from 'express';
import { companyController as c, idParamsSchema } from '../controllers/company.controller';
import { requireAuth, requirePermission } from '../middleware/authenticate';
import { validate } from '../middleware/validate';

/**
 * Company administration. Staff only (`Admin` accounts). Read needs `company:read`, editing details needs
 * `company:update`, and creating, deleting and verifying need `company:manage`.
 */
export const adminCompaniesRouter = Router();
adminCompaniesRouter.use(requireAuth('Admin'));

adminCompaniesRouter.get('/', requirePermission('company:read'), c.adminList);
adminCompaniesRouter.get('/duplicates', requirePermission('company:read'), c.adminDuplicates);
adminCompaniesRouter.post('/', requirePermission('company:manage'), validate({ body: companyCreateSchema }), c.adminCreate);
adminCompaniesRouter.get('/:id', requirePermission('company:read'), validate({ params: idParamsSchema }), c.adminGet);
adminCompaniesRouter.patch(
  '/:id',
  requirePermission('company:update'),
  validate({ params: idParamsSchema }),
  c.adminUpdate,
);
adminCompaniesRouter.delete('/:id', requirePermission('company:manage'), validate({ params: idParamsSchema }), c.adminDelete);
adminCompaniesRouter.post('/:id/restore', requirePermission('company:manage'), validate({ params: idParamsSchema }), c.adminRestore);
