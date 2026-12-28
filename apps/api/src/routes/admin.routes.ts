import { raw, Router, type RequestHandler } from 'express';
import {
  adminAnalyticsQuerySchema,
  adminAuditQuerySchema,
  adminEmployerListQuerySchema,
  adminJobListQuerySchema,
  adminReportListQuerySchema,
  adminSubmissionListQuerySchema,
  adminUserListQuerySchema,
  MEDIA_MAX_BYTES,
  MEDIA_TYPES,
} from '@jobsetu/shared';
import { env } from '../config/env';
import mongoose from 'mongoose';
import { getDatabaseMode } from '../config/database';
import { SchedulerRun } from '../models';
import { isSchedulerRunning } from '../jobs/scheduler';
import { adminController, adminEmailLogController, idParams } from '../controllers/admin.controller';
import { requireAuth, requirePermission, requireStaff } from '../middleware/authenticate';
import { validate, validatedQuery } from '../middleware/validate';
import { adminCompaniesRouter } from './admin-companies.routes';
import { adminArticleRouter } from './article.routes';
import { adminSettingsRouter, catalogRouter } from './admin-catalog.routes';
import { adminVerificationController } from '../controllers/admin-verification.controller';
import { adminImportController } from '../controllers/admin-import.controller';
import { importRouter } from './admin-import.routes';
import { adminNotificationRouter } from './notification.routes';
import { adminSeoRouter } from './seo.routes';
import { healthService } from '../services/health.service';
import { sendSuccess } from '../utils/api-response';
import { adminOperationsController } from '../controllers/admin-operations.controller';
import { mediaController } from '../controllers/media.controller';
import { adminAnalyticsService } from '../services/admin-analytics.service';
import { backupInventory, verifyBackupArchive } from '../services/backup-inventory.service';
import { createLimiter } from '../middleware/rate-limit';
import { hasPermission } from '../utils/permissions';
import { ApiError } from '../utils/api-error';
import { adminCmsRouter } from './cms.routes';
import { adminAiRouter } from './admin-ai.routes';

/**
 * Staff console API, mounted at `/api/v1/admin`. Every route runs three checks in order: a valid Admin session, an
 * active staff account (read from the database on each request), and the permission for the route. Handlers that
 * depend on the request, such as the job status actions, check the specific permission again. The web console hides
 * controls the user cannot use, but these checks are what protect the data.
 */
export const adminRouter = Router();
adminRouter.use(requireAuth('Admin'), requireStaff);

const mediaWritePermissions = ['article:create', 'article:update', 'company:update', 'company:manage', 'setting:configure'];
const allowAny = (...permissions: string[]): RequestHandler => (req, _res, next) =>
  permissions.some((permission) => hasPermission(req.auth?.perms, permission)) ? next() : next(ApiError.forbidden());
adminRouter.get('/media', allowAny('article:read', ...mediaWritePermissions), mediaController.list);
adminRouter.post('/media', allowAny(...mediaWritePermissions),
  createLimiter({ limit: 30, windowMs: 15 * 60_000, message: 'Too many media uploads' }),
  raw({ type: [...MEDIA_TYPES], limit: MEDIA_MAX_BYTES, inflate: false }), mediaController.upload);
adminRouter.patch('/media/:id', requirePermission('setting:configure'), mediaController.metadata);
adminRouter.get('/media/:id/references', requirePermission('setting:configure'), mediaController.references);
adminRouter.put('/media/:id', requirePermission('setting:configure'),
  createLimiter({ limit: 30, windowMs: 15 * 60_000, message: 'Too many media replacements' }),
  raw({ type: [...MEDIA_TYPES], limit: MEDIA_MAX_BYTES, inflate: false }), mediaController.replace);
adminRouter.delete('/media/:id', requirePermission('setting:configure'), mediaController.retire);

adminRouter.use('/companies', adminCompaniesRouter);
adminRouter.use('/articles', adminArticleRouter);
adminRouter.use('/cms', adminCmsRouter);
adminRouter.use('/ai', adminAiRouter);
adminRouter.use('/categories', catalogRouter('category', 'category'));
adminRouter.use('/skills', catalogRouter('skill', 'skill'));
adminRouter.use('/locations', catalogRouter('location', 'location'));

// Job acquisition: sources, runs, the review queue, uploads and the health dashboard.
adminRouter.use('/import', importRouter);

// Announcements, delivery analytics, failures and retries.
adminRouter.use('/', adminNotificationRouter);

// SEO readiness overview.
adminRouter.use('/seo', adminSeoRouter);
// Manual job creation. Duplicate checks run before the job is saved.
adminRouter.post('/jobs', requirePermission('job:create'), adminImportController.createJob);
adminRouter.use('/settings', adminSettingsRouter);

// Company identity checks requested by employers
adminRouter.get('/company-verifications', requirePermission('company:read'), adminVerificationController.list);
adminRouter.post('/company-verifications/:id/decision', requirePermission('company:manage'), adminVerificationController.decide);

// The caller's own permissions. Any active staff member may read these.
adminRouter.get('/me', adminController.me);

// Jobs. The CSV export is registered before `/jobs/:id` so "export.csv" is not read as an id.
adminRouter.get('/jobs', requirePermission('job:read'), validate({ query: adminJobListQuerySchema }), adminController.listJobs);
adminRouter.get(
  '/jobs/export.csv',
  requirePermission('job:read'),
  validate({ query: adminJobListQuerySchema }),
  adminController.exportJobs,
);
adminRouter.post('/jobs/bulk', adminController.bulkJobs);
adminRouter.get('/jobs/:id', requirePermission('job:read'), validate({ params: idParams }), adminController.getJob);
adminRouter.patch('/jobs/:id', requirePermission('job:update'), validate({ params: idParams }), adminController.updateJob);
adminRouter.post('/jobs/:id/status', validate({ params: idParams }), adminController.jobStatus);
adminRouter.post('/jobs/:id/feature', requirePermission('job:update'), validate({ params: idParams }), adminController.featureJob);
adminRouter.post('/jobs/:id/verification', requirePermission('job:publish'), validate({ params: idParams }), adminImportController.setVerification);
adminRouter.post('/jobs/:id/duplicate', requirePermission('job:create'), validate({ params: idParams }), adminController.duplicateJob);
adminRouter.get('/jobs/:id/history', requirePermission('job:read'), validate({ params: idParams }), adminController.jobHistory);

// Approval queue
adminRouter.get(
  '/submissions',
  requirePermission('submission:read'),
  validate({ query: adminSubmissionListQuerySchema }),
  adminController.listSubmissions,
);
adminRouter.get('/submissions/:id', requirePermission('submission:read'), validate({ params: idParams }), adminController.getSubmission);
adminRouter.post(
  '/submissions/:id/decision',
  requirePermission('submission:read'),
  requirePermission('submission:approve'),
  validate({ params: idParams }),
  adminController.decideSubmission,
);
adminRouter.post('/submissions/:id/publish', requirePermission('submission:read'), requirePermission('job:publish'), validate({ params: idParams }), adminController.publishSubmission);

// Reports
adminRouter.get('/reports/summary', requirePermission('report:read'), adminController.reportSummary);
adminRouter.get('/reports/moderators', requirePermission('report:update'), adminController.reportModerators);
adminRouter.get('/reports', requirePermission('report:read'), validate({ query: adminReportListQuerySchema }), adminController.listReports);
adminRouter.patch('/reports/:id', requirePermission('report:update'), validate({ params: idParams }), adminController.triageReport);

// Job seekers
adminRouter.get('/users', requirePermission('user:read'), validate({ query: adminUserListQuerySchema }), adminController.listUsers);
adminRouter.get('/users/:id', requirePermission('user:read'), validate({ params: idParams }), adminController.userProfile);
adminRouter.get('/users/:id/export', requirePermission('user:export'), validate({ params: idParams }), adminController.userExport);
adminRouter.post('/users/:id/support', requirePermission('user:manage'),
  createLimiter({ limit: 15, windowMs: 15 * 60_000, message: 'Too many support actions' }),
  validate({ params: idParams }), adminController.userSupport);
adminRouter.get('/employers', requirePermission('employer:read'), validate({ query: adminEmployerListQuerySchema }), adminController.listEmployers);
adminRouter.patch('/employers/:id/status', requirePermission('employer:manage'), validate({ params: idParams }), adminController.setEmployerStatus);
adminRouter.patch('/users/:id/status', requirePermission('user:update'), validate({ params: idParams }), adminController.setUserStatus);

// Staff and access. Changing staff is reserved for the Super Admin, through `admin:manage`.
adminRouter.get('/staff', requirePermission('admin:read'), adminController.listStaff);
adminRouter.post('/staff', requirePermission('*:manage'), adminController.inviteStaff);
adminRouter.patch('/staff/:id/role', requirePermission('admin:manage'), validate({ params: idParams }), adminController.setStaffRole);
adminRouter.post('/staff/:id/revoke-sessions', requirePermission('admin:manage'), validate({ params: idParams }), adminController.revokeStaffSessions);
adminRouter.patch('/staff/:id/status', requirePermission('admin:manage'), validate({ params: idParams }), adminController.setStaffStatus);

// Roles and the permission matrix
adminRouter.get('/roles', requirePermission('role:read'), adminController.listRoles);
adminRouter.put('/roles/:slug/permissions', requirePermission('role:manage'), adminController.setRolePermissions);

// Analytics and audit
adminRouter.get('/analytics/website', requirePermission('analytics:read'), validate({ query: adminAnalyticsQuerySchema }), async (_req, res) => {
  res.set('Cache-Control', 'no-store');
  sendSuccess(res, await adminAnalyticsService.website(validatedQuery(res, adminAnalyticsQuerySchema)));
});
adminRouter.get(
  '/analytics/overview',
  requirePermission('analytics:read'),
  validate({ query: adminAnalyticsQuerySchema }),
  adminController.analyticsOverview,
);
adminRouter.get(
  '/analytics/export.csv',
  requirePermission('analytics:export'),
  validate({ query: adminAnalyticsQuerySchema }),
  adminController.analyticsExport,
);
adminRouter.get('/audit', requirePermission('audit_log:read'), validate({ query: adminAuditQuerySchema }), adminController.listAudit);
adminRouter.get('/audit/export.csv', requirePermission('audit_log:export'), validate({ query: adminAuditQuerySchema }), adminController.exportAudit);
adminRouter.get('/email-logs', requirePermission('audit_log:read'), adminEmailLogController.list);
adminRouter.get('/activity', requirePermission('audit_log:read'), adminOperationsController.activity);
adminRouter.get('/taxonomy/jobs/:field', requirePermission('job:read'), adminOperationsController.jobVocabulary);
adminRouter.get('/taxonomy/industries', requirePermission('company:read'), adminOperationsController.industries);
adminRouter.get('/system/integrations', requirePermission('setting:read'), adminOperationsController.integrations);
adminRouter.get('/system/storage', requirePermission('setting:read'), mediaController.storage);
adminRouter.get('/system/backups', requirePermission('*:manage'), async (_req, res) => {
  res.set('Cache-Control', 'no-store');
  sendSuccess(res, await backupInventory(env.BACKUP_DIR));
});
adminRouter.post('/system/backups/:name/verify', requirePermission('*:manage'),
  createLimiter({ limit: 5, windowMs: 15 * 60_000, message: 'Too many backup verification requests' }),
  async (req, res) => {
    const name = req.params.name;
    if (typeof name !== 'string') throw ApiError.notFound('Backup archive');
    res.set('Cache-Control', 'no-store');
    sendSuccess(res, await verifyBackupArchive(env.BACKUP_DIR, name));
  });
adminRouter.get('/system/health', requirePermission('setting:read'), async (_req, res) => {
  const result = await healthService.readiness();
  const database = result.checks.database;
  const tasks = database?.status === 'up'
    ? await SchedulerRun.find().select('task status completedAt durationMs lastSucceededAt lastFailedAt -_id').sort({ task: 1 }).lean()
    : [];
  const lastSuccess = tasks.filter((task) => task.lastSucceededAt)
    .sort((a, b) => b.lastSucceededAt!.getTime() - a.lastSucceededAt!.getTime())[0];
  res.setHeader('Cache-Control', 'no-store');
  sendSuccess(res, { ...result, checks: {
    database: database?.status === 'up' ? database : { status: 'down', message: 'Database is unavailable' },
  }, databaseMode: getDatabaseMode(),
    databaseName: mongoose.connection.name || null,
    scheduler: { running: isSchedulerRunning(), tasks: tasks.map((task) => ({ name: task.task, status: task.status, completedAt: task.completedAt, durationMs: task.durationMs })),
      lastSuccessfulTask: lastSuccess ? { name: lastSuccess.task, completedAt: lastSuccess.lastSucceededAt } : null,
      recentFailures: tasks.filter((task) => task.lastFailedAt).map((task) => ({ name: task.task, completedAt: task.lastFailedAt })) },
  });
});
