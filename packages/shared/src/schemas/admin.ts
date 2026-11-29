import { z } from 'zod';
import {
  ACCOUNT_STATUSES,
  APPLY_METHODS,
  EXPERIENCE_LEVELS,
  JOB_SECTORS,
  JOB_STATUSES,
  JOB_TYPES,
  REPORT_REASONS,
  REPORT_STATUSES,
  REPORT_TARGETS,
  SUBMISSION_STATUSES,
  SYSTEM_ROLES,
  WORK_MODES,
} from '../constants/enums';
import { booleanQuery, csvList, objectIdSchema, paginationQuerySchema } from './common';

/** Admin job list. Server-side paging, filters and sorting; the same filters drive the CSV export. */
export const ADMIN_JOB_SORTS = ['updated', 'created', 'postedAt', 'deadline', 'views', 'title'] as const;

export const adminJobListQuerySchema = paginationQuerySchema.extend({
  q: z.string().trim().max(100).optional(),
  status: csvList(z.enum(JOB_STATUSES)),
  company: objectIdSchema.optional(),
  featured: booleanQuery,
  source: z.enum(['admin', 'employer', 'submission', 'import']).optional(),
  sort: z.enum(ADMIN_JOB_SORTS).default('updated'),
  dir: z.enum(['asc', 'desc']).default('desc'),
});
export type AdminJobListQuery = z.output<typeof adminJobListQuerySchema>;

/** Editable job fields. Status changes go through the status action, never through this schema. */
export const adminJobUpdateSchema = z
  .object({
    title: z.string().trim().min(3).max(150),
    description: z.string().trim().min(20).max(20_000),
    jobType: z.enum(JOB_TYPES),
    workMode: z.enum(WORK_MODES),
    experienceLevel: z.enum(EXPERIENCE_LEVELS),
    sector: z.enum(JOB_SECTORS),
    applyMethod: z.enum(APPLY_METHODS),
    /** Only web links. `z.string().url()` alone accepts javascript: and other schemes, which must never become an apply link. */
    applyUrl: z
      .string()
      .trim()
      .url()
      .max(500)
      .refine((v) => /^https?:\/\//i.test(v), 'Use an http or https link')
      .nullable(),
    applyEmail: z.string().trim().toLowerCase().email().max(254).nullable(),
    lastDateToApply: z.string().datetime({ offset: true }).nullable(),
    openings: z.number().int().min(1).max(10_000).nullable(),
    isUrgent: z.boolean(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type AdminJobUpdateInput = z.input<typeof adminJobUpdateSchema>;

/** Lifecycle actions. Each one has a fixed target status; `restore` returns an archived job to draft. */
export const JOB_ADMIN_ACTIONS = ['publish', 'unpublish', 'expire', 'close', 'archive', 'restore'] as const;
export type JobAdminAction = (typeof JOB_ADMIN_ACTIONS)[number];

export const adminJobStatusSchema = z.object({
  action: z.enum(JOB_ADMIN_ACTIONS),
});

export const adminJobBulkSchema = z.object({
  ids: z.array(objectIdSchema).min(1).max(100),
  action: z.enum(JOB_ADMIN_ACTIONS),
});
export type AdminJobBulkInput = z.input<typeof adminJobBulkSchema>;

export const adminJobFeatureSchema = z.object({ featured: z.boolean() });

/** Approval queue. Approving creates a live job; rejecting and asking for changes both need a written note. */
export const adminSubmissionListQuerySchema = paginationQuerySchema.extend({
  q: z.string().trim().max(100).optional(),
  status: z.enum(SUBMISSION_STATUSES).default('submitted'),
});

export const adminSubmissionDecisionSchema = z.discriminatedUnion('decision', [
  z.object({
    decision: z.literal('approve'),
    /** Required when the submission is not already linked to a company. */
    companyId: objectIdSchema.optional(),
  }),
  z.object({
    decision: z.literal('reject'),
    reason: z.string().trim().min(5, 'Give a reason of at least 5 characters').max(500),
  }),
  z.object({
    decision: z.literal('request_changes'),
    note: z.string().trim().min(5, 'Say what needs changing, at least 5 characters').max(1000),
  }),
]);
export type AdminSubmissionDecisionInput = z.input<typeof adminSubmissionDecisionSchema>;

export const adminReportListQuerySchema = paginationQuerySchema.extend({
  status: csvList(z.enum(REPORT_STATUSES)),
  targetType: z.enum(REPORT_TARGETS).optional(),
  reason: z.enum(REPORT_REASONS).optional(),
});

export const adminReportTriageSchema = z
  .object({
    status: z.enum(REPORT_STATUSES),
    resolutionNote: z.string().trim().max(2000).nullable().optional(),
    /** Closes the reported listing as part of resolving the report. Only meaningful for Job reports. */
    closeListing: z.boolean().optional(),
  })
  .refine((v) => v.status === 'open' || v.status === 'investigating' || Boolean(v.resolutionNote?.trim()), {
    message: 'A resolution note is required to resolve or dismiss a report',
    path: ['resolutionNote'],
  });
export type AdminReportTriageInput = z.input<typeof adminReportTriageSchema>;

export const adminUserListQuerySchema = paginationQuerySchema.extend({
  q: z.string().trim().max(100).optional(),
  status: z.enum(ACCOUNT_STATUSES).optional(),
});

export const adminStatusChangeSchema = z.object({
  status: z.enum(['active', 'suspended']),
  reason: z.string().trim().min(3, 'Give a reason of at least 3 characters').max(500).optional(),
});
export type AdminStatusChangeInput = z.input<typeof adminStatusChangeSchema>;

export const adminStaffRoleSchema = z.object({ role: z.enum(SYSTEM_ROLES) });

export const adminRolePermissionsSchema = z.object({
  permissions: z
    .array(z.string().regex(/^[a-z_]+:[a-z_]+$/, 'Use the form resource:action'))
    .max(200)
    .refine((list) => !list.includes('*:manage'), 'The wildcard permission can only belong to the Super Admin role'),
});
export type AdminRolePermissionsInput = z.input<typeof adminRolePermissionsSchema>;

/** Analytics window. Dates are calendar days, interpreted in India Standard Time. */
const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

export const adminAnalyticsQuerySchema = z
  .object({
    from: isoDay,
    to: isoDay,
    compare: booleanQuery,
  })
  .refine((v) => v.from <= v.to, { message: '"to" must be on or after "from"', path: ['to'] })
  .refine(
    (v) => {
      const days = (Date.parse(v.to) - Date.parse(v.from)) / 86_400_000 + 1;
      return days <= 366;
    },
    { message: 'The window can be at most 366 days', path: ['to'] },
  );
export type AdminAnalyticsQuery = z.output<typeof adminAnalyticsQuerySchema>;

export const adminAuditQuerySchema = paginationQuerySchema.extend({
  action: z.string().trim().max(80).optional(),
  resourceType: z.string().trim().max(40).optional(),
  resourceId: objectIdSchema.optional(),
  actorId: objectIdSchema.optional(),
});
export type AdminAuditQuery = z.output<typeof adminAuditQuerySchema>;
export type AdminSubmissionListQuery = z.output<typeof adminSubmissionListQuerySchema>;
export type AdminSubmissionDecisionOutput = z.output<typeof adminSubmissionDecisionSchema>;
export type AdminReportListQuery = z.output<typeof adminReportListQuerySchema>;
export type AdminReportTriageOutput = z.output<typeof adminReportTriageSchema>;
export type AdminUserListQuery = z.output<typeof adminUserListQuerySchema>;
export type AdminStaffRoleInput = z.output<typeof adminStaffRoleSchema>;
export type AdminStatusChangeOutput = z.output<typeof adminStatusChangeSchema>;
