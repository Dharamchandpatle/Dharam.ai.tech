import {
  adminAnalyticsQuerySchema,
  adminAuditQuerySchema,
  adminEmployerListQuerySchema,
  adminEmployerStatusSchema,
  adminJobBulkSchema,
  adminJobFeatureSchema,
  adminJobListQuerySchema,
  adminJobStatusSchema,
  adminJobUpdateSchema,
  adminReportListQuerySchema,
  adminReportTriageSchema,
  adminRolePermissionsSchema,
  adminStaffRoleSchema,
  adminStatusChangeSchema,
  adminSubmissionDecisionSchema,
  adminSubmissionListQuerySchema,
  adminUserListQuerySchema,
  objectIdSchema,
  staffInviteSchema,
  JOB_TRANSITIONS,
  jobBulkPermission,
} from '@jobsetu/shared';
import type { Request, Response } from 'express';
import { env } from '../config/env';
import { z } from 'zod';
import { hasPermission } from '../utils/permissions';
import { ApiError } from '../utils/api-error';
import { sendPaginated, sendSuccess } from '../utils/api-response';
import { validatedParams, validatedQuery } from '../middleware/validate';
import { adminAnalyticsService } from '../services/admin-analytics.service';
import { adminJobsService, type RequestContextLite, type StaffActor } from '../services/admin-jobs.service';
import { adminPeopleService } from '../services/admin-people.service';
import { adminReviewService } from '../services/admin-review.service';
import { emailLogService } from '../services/email-log.service';
import { emailLogQuerySchema } from '@jobsetu/shared';

export const idParams = z.object({ id: objectIdSchema });

/** The acting staff member, resolved from the database by `requireStaff` for this request. */
function actorOf(res: Response): StaffActor {
  const staff = res.locals.staff;
  if (!staff) throw ApiError.unauthorized();
  return { id: staff.id, email: staff.email, roleSlug: staff.roleSlug, perms: staff.perms };
}

function ctxOf(req: Request, res: Response): RequestContextLite {
  return { ip: req.ip ?? null, userAgent: req.get('user-agent') ?? null, requestId: res.locals.requestId ?? null };
}

/** Per-action check inside a handler, for routes whose required permission depends on the request body. */
function assertCan(res: Response, permission: string) {
  if (!hasPermission(res.locals.staff?.perms, permission)) throw ApiError.forbidden();
}

const sendCsv = (res: Response, filename: string, csv: string) => {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(String.fromCharCode(0xfeff) + csv);
};

export const adminController = {
  /** The caller's own permissions, so the console can hide what they cannot use. Routes still enforce every check. */
  me(_req: Request, res: Response) {
    const staff = res.locals.staff;
    if (!staff) throw ApiError.unauthorized();
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, { roleSlug: staff.roleSlug, perms: staff.perms, jobReviewRequired: env.REQUIRE_STAFF_JOB_REVIEW });
  },

  // ---------- jobs ----------

  async listJobs(_req: Request, res: Response) {
    const query = validatedQuery(res, adminJobListQuerySchema);
    const { items, pagination } = await adminJobsService.list(query);
    res.setHeader('Cache-Control', 'no-store');
    sendPaginated(res, items, pagination);
  },

  async exportJobs(_req: Request, res: Response) {
    assertCan(res, 'job:export');
    const query = validatedQuery(res, adminJobListQuerySchema);
    const { csv, truncated } = await adminJobsService.exportCsv(query);
    res.setHeader('X-Export-Truncated', String(truncated));
    sendCsv(res, `jobs-${new Date().toISOString().slice(0, 10)}.csv`, csv);
  },

  async getJob(_req: Request, res: Response) {
    const { id } = validatedParams(res, idParams);
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, await adminJobsService.get(id));
  },

  async updateJob(req: Request, res: Response) {
    const { id } = validatedParams(res, idParams);
    const body = adminJobUpdateSchema.parse(req.body);
    sendSuccess(res, await adminJobsService.update(id, body, actorOf(res), ctxOf(req, res)));
  },

  /** The permission depends on the action: publishing needs `job:publish`, archiving needs `job:delete`. */
  async jobStatus(req: Request, res: Response) {
    const { id } = validatedParams(res, idParams);
    const body = adminJobStatusSchema.parse(req.body);
    assertCan(res, JOB_TRANSITIONS[body.action].permission);
    sendSuccess(res, await adminJobsService.applyAction(id, body, actorOf(res), ctxOf(req, res)));
  },

  async bulkJobs(req: Request, res: Response) {
    const body = adminJobBulkSchema.parse(req.body);
    assertCan(res, jobBulkPermission(body.action));
    sendSuccess(res, await adminJobsService.bulk(body, actorOf(res), ctxOf(req, res)));
  },

  async featureJob(req: Request, res: Response) {
    const { id } = validatedParams(res, idParams);
    const { featured } = adminJobFeatureSchema.parse(req.body);
    sendSuccess(res, await adminJobsService.setFeatured(id, featured, actorOf(res), ctxOf(req, res)));
  },

  async duplicateJob(req: Request, res: Response) {
    const { id } = validatedParams(res, idParams);
    sendSuccess(res, await adminJobsService.duplicate(id, actorOf(res), ctxOf(req, res)), 201);
  },

  async jobHistory(_req: Request, res: Response) {
    const { id } = validatedParams(res, idParams);
    const { items, pagination } = await adminPeopleService.listAudit({ page: 1, limit: 50, resourceType: 'Job', resourceId: id });
    sendPaginated(res, items, pagination);
  },

  // ---------- submissions ----------

  async listSubmissions(_req: Request, res: Response) {
    const query = validatedQuery(res, adminSubmissionListQuerySchema);
    const { items, pagination } = await adminReviewService.listSubmissions(query);
    res.setHeader('Cache-Control', 'no-store');
    sendPaginated(res, items, pagination);
  },

  async getSubmission(_req: Request, res: Response) {
    const { id } = validatedParams(res, idParams);
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, await adminReviewService.getSubmission(id));
  },

  async decideSubmission(req: Request, res: Response) {
    const { id } = validatedParams(res, idParams);
    const input = adminSubmissionDecisionSchema.parse(req.body);
    sendSuccess(res, await adminReviewService.decide(id, input, actorOf(res), ctxOf(req, res)));
  },

  async publishSubmission(req: Request, res: Response) {
    const { id } = validatedParams(res, idParams);
    const { expectedUpdatedAt } = z.object({ expectedUpdatedAt: z.string().datetime().optional() }).parse(req.body ?? {});
    sendSuccess(res, await adminReviewService.publish(id, actorOf(res), ctxOf(req, res), expectedUpdatedAt));
  },

  // ---------- reports ----------

  async reportSummary(req: Request, res: Response) {
    const query = adminReportListQuerySchema.parse(req.query);
    sendSuccess(res, await adminReviewService.reportSummary(query));
  },
  async reportModerators(_req: Request, res: Response) { sendSuccess(res, await adminReviewService.moderators()); },
  async listReports(_req: Request, res: Response) {
    const query = validatedQuery(res, adminReportListQuerySchema);
    const { items, pagination } = await adminReviewService.listReports(query);
    res.setHeader('Cache-Control', 'no-store');
    sendPaginated(res, items, pagination);
  },

  async triageReport(req: Request, res: Response) {
    const { id } = validatedParams(res, idParams);
    const input = adminReportTriageSchema.parse(req.body);
    if (input.archiveArticle) assertCan(res, 'article:publish');
    if (input.closeListing) assertCan(res, 'job:update');
    sendSuccess(res, await adminReviewService.triage(id, input, actorOf(res), ctxOf(req, res)));
  },

  // ---------- users ----------

  async listUsers(_req: Request, res: Response) {
    const query = validatedQuery(res, adminUserListQuerySchema);
    const { items, pagination } = await adminPeopleService.listUsers(query);
    res.setHeader('Cache-Control', 'no-store');
    sendPaginated(res, items, pagination);
  },
  async userProfile(_req: Request, res: Response) {
    const { id } = validatedParams(res, idParams);
    res.set('Cache-Control', 'no-store');
    sendSuccess(res, await adminPeopleService.userProfile(id));
  },

  async userSupport(req: Request, res: Response) {
    const { id } = validatedParams(res, idParams);
    const { action } = z.object({ action: z.enum(['revoke_sessions', 'password_reset', 'withdraw_marketing']) }).parse(req.body);
    res.set('Cache-Control', 'no-store');
    sendSuccess(res, await adminPeopleService.userSupport(id, action, actorOf(res), ctxOf(req, res)));
  },

  async userExport(req: Request, res: Response) {
    const { id } = validatedParams(res, idParams);
    res.set('Cache-Control', 'no-store');
    sendSuccess(res, await adminPeopleService.exportUserProfile(id, actorOf(res), ctxOf(req, res)));
  },

  async listEmployers(_req: Request, res: Response) {
    const query = validatedQuery(res, adminEmployerListQuerySchema);
    const { items, pagination } = await adminPeopleService.listEmployers(query);
    res.setHeader('Cache-Control', 'no-store');
    sendPaginated(res, items, pagination);
  },

  async setEmployerStatus(req: Request, res: Response) {
    const { id } = validatedParams(res, idParams);
    sendSuccess(res, await adminPeopleService.setEmployerStatus(id, adminEmployerStatusSchema.parse(req.body), actorOf(res), ctxOf(req, res)));
  },

  async setUserStatus(req: Request, res: Response) {
    const { id } = validatedParams(res, idParams);
    const input = adminStatusChangeSchema.parse(req.body);
    sendSuccess(res, await adminPeopleService.setUserStatus(id, input, actorOf(res), ctxOf(req, res)));
  },

  // ---------- staff ----------

  async listStaff(_req: Request, res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, await adminPeopleService.listStaff());
  },

  async inviteStaff(req: Request, res: Response) {
    const input = staffInviteSchema.parse(req.body);
    sendSuccess(res, await adminPeopleService.inviteStaff(input, actorOf(res), ctxOf(req, res)), 201);
  },

  async revokeStaffSessions(req: Request, res: Response) {
    await adminPeopleService.revokeStaffSessions(validatedParams(res, idParams).id, actorOf(res), ctxOf(req, res));
    res.status(204).end();
  },
  async setStaffRole(req: Request, res: Response) {
    const { id } = validatedParams(res, idParams);
    const input = adminStaffRoleSchema.parse(req.body);
    sendSuccess(res, await adminPeopleService.setStaffRole(id, input, actorOf(res), ctxOf(req, res)));
  },

  async setStaffStatus(req: Request, res: Response) {
    const { id } = validatedParams(res, idParams);
    const input = adminStatusChangeSchema.parse(req.body);
    sendSuccess(res, await adminPeopleService.setStaffStatus(id, input, actorOf(res), ctxOf(req, res)));
  },

  // ---------- roles ----------

  async listRoles(_req: Request, res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, await adminPeopleService.listRoles());
  },

  async setRolePermissions(req: Request, res: Response) {
    const slug = z.string().regex(/^[a-z_]+$/).parse(req.params.slug);
    const { permissions } = adminRolePermissionsSchema.parse(req.body);
    sendSuccess(res, await adminPeopleService.setRolePermissions(slug, permissions, actorOf(res), ctxOf(req, res)));
  },

  // ---------- analytics ----------

  async analyticsOverview(_req: Request, res: Response) {
    const query = validatedQuery(res, adminAnalyticsQuerySchema);
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, await adminAnalyticsService.overview(query));
  },

  async analyticsExport(_req: Request, res: Response) {
    const query = validatedQuery(res, adminAnalyticsQuerySchema);
    sendCsv(res, `analytics-${query.from}-to-${query.to}.csv`, await adminAnalyticsService.exportSeriesCsv(query));
  },

  // ---------- audit ----------

  async listAudit(_req: Request, res: Response) {
    const query = validatedQuery(res, adminAuditQuerySchema);
    const { items, pagination } = await adminPeopleService.listAudit(query);
    res.setHeader('Cache-Control', 'no-store');
    sendPaginated(res, items, pagination);
  },

  async exportAudit(_req: Request, res: Response) {
    const query = validatedQuery(res, adminAuditQuerySchema);
    sendCsv(res, `audit-${new Date().toISOString().slice(0, 10)}.csv`, await adminPeopleService.exportAudit(query));
  },
};

export const adminEmailLogController = {
  async list(_req: Request, res: Response) {
    const query = emailLogQuerySchema.parse(_req.query);
    const { items, pagination } = await emailLogService.list(query);
    res.setHeader('Cache-Control', 'no-store');
    sendPaginated(res, items, pagination);
  },
};
