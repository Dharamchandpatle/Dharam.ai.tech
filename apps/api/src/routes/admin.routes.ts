import { Router } from 'express';
import {
  adminAnalyticsQuerySchema,
  adminAuditQuerySchema,
  adminJobListQuerySchema,
  adminReportListQuerySchema,
  adminSubmissionListQuerySchema,
  adminUserListQuerySchema,
} from '@jobsetu/shared';
import { adminController, adminEmailLogController, idParams } from '../controllers/admin.controller';
import { requireAuth, requirePermission, requireStaff } from '../middleware/authenticate';
import { validate } from '../middleware/validate';
import { adminCompaniesRouter } from './admin-companies.routes';
import { adminArticleRouter } from './article.routes';
import { adminSettingsRouter, catalogRouter } from './admin-catalog.routes';
import { adminVerificationController } from '../controllers/admin-verification.controller';
import { adminImportController } from '../controllers/admin-import.controller';
import { importRouter } from './admin-import.routes';
import { adminNotificationRouter } from './notification.routes';
import { adminSeoRouter } from './seo.routes';

/**
 * Staff console API, mounted at `/api/v1/admin`. Every route runs three checks in order: a valid Admin session, an
 * active staff account (read from the database on each request), and the permission for the route. Handlers that
 * depend on the request, such as the job status actions, check the specific permission again. The web console hides
 * controls the user cannot use, but these checks are what protect the data.
 */
export const adminRouter = Router();
adminRouter.use(requireAuth('Admin'), requireStaff);

adminRouter.use('/companies', adminCompaniesRouter);
adminRouter.use('/articles', adminArticleRouter);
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
  requirePermission('submission:approve'),
  validate({ params: idParams }),
  adminController.decideSubmission,
);

// Reports
adminRouter.get('/reports', requirePermission('report:read'), validate({ query: adminReportListQuerySchema }), adminController.listReports);
adminRouter.patch('/reports/:id', requirePermission('report:update'), validate({ params: idParams }), adminController.triageReport);

// Job seekers
adminRouter.get('/users', requirePermission('user:read'), validate({ query: adminUserListQuerySchema }), adminController.listUsers);
adminRouter.patch('/users/:id/status', requirePermission('user:update'), validate({ params: idParams }), adminController.setUserStatus);

// Staff and access. Changing staff is reserved for the Super Admin, through `admin:manage`.
adminRouter.get('/staff', requirePermission('admin:read'), adminController.listStaff);
adminRouter.patch('/staff/:id/role', requirePermission('admin:manage'), validate({ params: idParams }), adminController.setStaffRole);
adminRouter.patch('/staff/:id/status', requirePermission('admin:manage'), validate({ params: idParams }), adminController.setStaffStatus);

// Roles and the permission matrix
adminRouter.get('/roles', requirePermission('role:read'), adminController.listRoles);
adminRouter.put('/roles/:slug/permissions', requirePermission('role:manage'), adminController.setRolePermissions);

// Analytics and audit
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
adminRouter.get('/email-logs', requirePermission('audit_log:read'), adminEmailLogController.list);
