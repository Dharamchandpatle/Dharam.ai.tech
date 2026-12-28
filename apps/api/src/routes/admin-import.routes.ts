import { Router } from 'express';
import { adminImportController } from '../controllers/admin-import.controller';
import { requirePermission } from '../middleware/authenticate';
import { validate } from '../middleware/validate';
import { objectIdSchema } from '@jobsetu/shared';
import { z } from 'zod';

const idParams = z.object({ id: objectIdSchema });

/**
 * Job acquisition, mounted at /api/v1/admin/import. Three permissions:
 *   import:read     see sources, runs, the review queue, the health dashboard and reports
 *   import:update  create and change sources, run or test them, upload files, run automation
 *   import:approve approve, reject and bulk-decide staged listings (publishing is a separate, audited step)
 */
export const importRouter = Router();

importRouter.get('/sources', requirePermission('import:read'), adminImportController.listSources);
importRouter.post('/sources', requirePermission('import:update'), adminImportController.createSource);
importRouter.get('/sources/:id', requirePermission('import:read'), validate({ params: idParams }), adminImportController.getSource);
importRouter.patch('/sources/:id', requirePermission('import:update'), validate({ params: idParams }), adminImportController.updateSource);
importRouter.post('/sources/:id/test', requirePermission('import:import'), validate({ params: idParams }), adminImportController.testSource);
importRouter.post('/sources/:id/run', requirePermission('import:import'), validate({ params: idParams }), adminImportController.runSource);

importRouter.get('/runs', requirePermission('import:read'), adminImportController.listRuns);
importRouter.post('/runs/:id/retry', requirePermission('import:import'), validate({ params: idParams }), adminImportController.retryRun);
importRouter.get('/runs/:id/errors.csv', requirePermission('import:read'), validate({ params: idParams }), adminImportController.runErrors);

importRouter.get('/staged', requirePermission('import:read'), adminImportController.listStaged);
// Bulk is registered before the :id routes so "bulk" is not read as an id.
importRouter.post('/staged/bulk', (req, res, next) => requirePermission(req.body?.action === 'reject' ? 'import:reject' : 'import:approve')(req, res, next), adminImportController.bulk);
importRouter.post('/staged/:id/retry', requirePermission('import:import'), validate({ params: idParams }), adminImportController.retryRow);
importRouter.post('/staged/:id/approve', requirePermission('import:approve'), validate({ params: idParams }), adminImportController.approve);
importRouter.post('/staged/:id/reject', requirePermission('import:reject'), validate({ params: idParams }), adminImportController.reject);

importRouter.post('/upload/preview', requirePermission('import:import'), adminImportController.uploadPreview);
importRouter.post('/upload/commit', requirePermission('import:import'), adminImportController.uploadCommit);
importRouter.get('/template.csv', requirePermission('import:read'), adminImportController.template);

importRouter.get('/health', requirePermission('import:read'), adminImportController.health);
importRouter.post('/automation/run', requirePermission('import:update'), adminImportController.automation);
importRouter.post('/links/check', requirePermission('import:update'), adminImportController.checkLinks);
// Verification is a staff decision, made by someone allowed to approve imports.
importRouter.post('/jobs/:id/verification', requirePermission('import:approve'), validate({ params: idParams }), adminImportController.setVerification);
