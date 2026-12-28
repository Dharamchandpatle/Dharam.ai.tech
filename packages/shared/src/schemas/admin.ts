import { z } from 'zod';
import {
  ACCOUNT_STATUSES,
  APPLY_METHODS,
  EDUCATION_LEVELS,
  EXPERIENCE_LEVELS,
  JOB_SECTORS,
  JOB_STATUSES,
  JOB_TYPES,
  type JobStatus,
  REPORT_REASONS,
  REPORT_STATUSES,
  REPORT_TARGETS,
  SALARY_PERIODS,
  SUBMISSION_STATUSES,
  SYSTEM_ROLES,
  WORK_MODES,
} from '../constants/enums';
import { booleanQuery, csvList, objectIdSchema, paginationQuerySchema, slugSchema } from './common';
import { emailSchema } from './auth';
import { mediaLinkSchema } from './platform-operations';

const optionalLines = (length: number) => z.array(z.string().trim().min(1).max(length)).max(30).optional();
const jobMoney = z.number().min(0).max(100_000_000).nullable();
const jobWebLink = z.string().trim().url().max(500).refine((url) => /^https?:\/\//i.test(url), 'Use an http or https link');
export const adminJobDetailsSchema = z.object({
  slug: slugSchema.optional(),
  experience: z.object({ min: z.number().min(0).max(50), max: z.number().min(0).max(50).nullable() }).optional(),
  salary: z.object({
    min: jobMoney, max: jobMoney, currency: z.string().regex(/^[A-Z]{3}$/), period: z.enum(SALARY_PERIODS),
    isDisclosed: z.boolean(),
  }).optional(),
  openings: z.number().int().min(1).max(10_000).nullable().optional(),
  batches: z.array(z.number().int().min(2000).max(2100)).max(30).optional(),
  educationLevels: z.array(z.enum(EDUCATION_LEVELS)).max(EDUCATION_LEVELS.length).optional(),
  responsibilities: optionalLines(500),
  requirements: optionalLines(500),
  qualifications: optionalLines(200),
  benefits: optionalLines(300),
  seo: z.object({
    metaTitle: z.string().trim().max(70).nullable(),
    metaDescription: z.string().trim().max(170).nullable(),
    socialImage: mediaLinkSchema.nullable().optional(),
  }).nullable().optional(),
  officialSourceUrl: jobWebLink.nullable().optional(),
  government: z.object({
    department: z.string().trim().max(200).nullable(),
    advertisementNumber: z.string().trim().max(100).nullable(),
    totalVacancies: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER).nullable(),
    applicationFee: z.string().trim().max(300).nullable(),
    ageLimit: z.string().trim().max(200).nullable(),
    selectionProcess: optionalLines(200),
    officialNotificationUrl: jobWebLink.nullable(),
  }).nullable().optional(),
});
export type AdminJobDetailsInput = z.input<typeof adminJobDetailsSchema>;

/** Admin job list. Server-side paging, filters and sorting; the same filters drive the CSV export. */
export const ADMIN_JOB_SORTS = ['updated', 'created', 'postedAt', 'deadline', 'views', 'title'] as const;

export const adminJobListQuerySchema = paginationQuerySchema.extend({
  q: z.string().trim().max(100).optional(),
  status: csvList(z.enum(JOB_STATUSES)),
  company: objectIdSchema.optional(),
  featured: booleanQuery,
  queue: z.enum(['scheduled', 'closing_soon']).optional(),
  source: z.enum(['admin', 'employer', 'submission', 'import', 'ai']).optional(),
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
    companyId: objectIdSchema,
    categoryId: objectIdSchema.nullable(),
    locationIds: z.array(objectIdSchema).max(20),
    skillIds: z.array(objectIdSchema).max(30),
    isUrgent: z.boolean(),
  })
  .extend(adminJobDetailsSchema.shape)
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type AdminJobUpdateInput = z.input<typeof adminJobUpdateSchema>;

/** Lifecycle actions. Each one has a fixed target status; `restore` returns an archived job to draft. */
export const JOB_ADMIN_ACTIONS = ['submit_for_review', 'approve', 'reject', 'schedule', 'cancel_schedule', 'publish', 'unpublish', 'expire', 'close', 'archive', 'restore'] as const;
export type JobAdminAction = (typeof JOB_ADMIN_ACTIONS)[number];

export const JOB_TRANSITIONS: Record<JobAdminAction, { from: JobStatus[]; to?: JobStatus; permission: string }> = {
  submit_for_review: { from: ['draft', 'rejected'], to: 'pending_review', permission: 'job:update' },
  approve: { from: ['pending_review'], to: 'approved', permission: 'job:approve' },
  reject: { from: ['pending_review'], to: 'rejected', permission: 'job:reject' },
  schedule: { from: ['draft', 'approved'], permission: 'job:publish' },
  cancel_schedule: { from: ['draft', 'approved'], permission: 'job:publish' },
  publish: { from: ['draft', 'pending_review', 'approved', 'expired', 'closed'], to: 'published', permission: 'job:publish' },
  unpublish: { from: ['published'], to: 'draft', permission: 'job:update' },
  expire: { from: ['published'], to: 'expired', permission: 'job:update' },
  close: { from: ['published'], to: 'closed', permission: 'job:update' },
  archive: { from: ['draft', 'pending_review', 'approved', 'rejected', 'published', 'expired', 'closed'], to: 'archived', permission: 'job:delete' },
  restore: { from: ['archived'], to: 'draft', permission: 'job:update' },
};

const jobReason = z.string().trim().min(5).max(500);
export const adminJobStatusSchema = z.object({
  action: z.enum(JOB_ADMIN_ACTIONS),
  reason: jobReason.optional(),
  publishAt: z.string().datetime({ offset: true }).optional(),
}).superRefine(({ action, reason, publishAt }, ctx) => {
  if (action === 'reject' && !reason) ctx.addIssue({ code: 'custom', path: ['reason'], message: 'Enter a reason for rejection' });
  if (action === 'schedule' && !publishAt) ctx.addIssue({ code: 'custom', path: ['publishAt'], message: 'Choose a publishing time' });
});
export type AdminJobStatusInput = z.output<typeof adminJobStatusSchema>;

export const JOB_BULK_ACTIONS = ['submit_for_review', 'approve', 'publish', 'unpublish', 'expire', 'close', 'archive', 'restore', 'assign_category', 'update_deadline'] as const;

export function jobBulkPermission(action: (typeof JOB_BULK_ACTIONS)[number]): string {
  return action === 'assign_category' || action === 'update_deadline' ? 'job:update' : JOB_TRANSITIONS[action].permission;
}

export const adminJobBulkSchema = z.object({
  ids: z.array(objectIdSchema).min(1).max(100),
  action: z.enum(JOB_BULK_ACTIONS),
  categoryId: objectIdSchema.nullable().optional(),
  lastDateToApply: z.string().datetime({ offset: true }).nullable().optional(),
}).superRefine(({ action, categoryId, lastDateToApply }, ctx) => {
  if (action === 'assign_category' && categoryId === undefined) ctx.addIssue({ code: 'custom', path: ['categoryId'], message: 'Choose a category' });
  if (action === 'update_deadline' && lastDateToApply === undefined) ctx.addIssue({ code: 'custom', path: ['lastDateToApply'], message: 'Choose a deadline or clear it' });
});
export type AdminJobBulkInput = z.input<typeof adminJobBulkSchema>;

export const adminJobFeatureSchema = z.object({ featured: z.boolean() });

/** Approval queue. Approving creates a live job; rejecting and asking for changes both need a written note. */
export const adminSubmissionListQuerySchema = paginationQuerySchema.extend({
  q: z.string().trim().max(100).optional(),
  status: z.enum(SUBMISSION_STATUSES).default('submitted'),
  source: z.enum(['Employer', 'User', 'Guest']).optional(),
});

export const adminSubmissionDecisionSchema = z.discriminatedUnion('decision', [
  z.object({ decision: z.literal('start_review'), expectedUpdatedAt: z.string().datetime().optional() }),
  z.object({
    decision: z.literal('approve'),
    expectedUpdatedAt: z.string().datetime().optional(),
    /** Required when the submission is not already linked to a company. */
    companyId: objectIdSchema.optional(),
  }),
  z.object({
    decision: z.literal('reject'),
    expectedUpdatedAt: z.string().datetime().optional(),
    reason: z.string().trim().min(5, 'Give a reason of at least 5 characters').max(500),
  }),
  z.object({
    decision: z.literal('request_changes'),
    expectedUpdatedAt: z.string().datetime().optional(),
    note: z.string().trim().min(5, 'Say what needs changing, at least 5 characters').max(1000),
  }),
]);
export type AdminSubmissionDecisionInput = z.input<typeof adminSubmissionDecisionSchema>;

export const adminReportListQuerySchema = paginationQuerySchema.extend({
  status: csvList(z.enum(REPORT_STATUSES)),
  targetType: z.enum(REPORT_TARGETS).optional(),
  scope: z.literal('content').optional(),
  reason: z.enum(REPORT_REASONS).optional(),
});

export const adminReportTriageSchema = z
  .object({
    status: z.enum(REPORT_STATUSES),
    expectedUpdatedAt: z.string().datetime().optional(),
    resolutionNote: z.string().trim().max(2000).nullable().optional(),
    /** Closes the reported listing as part of resolving the report. Only meaningful for Job reports. */
    closeListing: z.boolean().optional(), archiveArticle: z.boolean().optional(), assignee: objectIdSchema.optional(),
    internalNote: z.string().trim().min(1).max(1000).optional(), correction: z.string().trim().min(5).max(800).optional(),
  })
  .refine((v) => v.status === 'open' || v.status === 'investigating' || Boolean(v.resolutionNote?.trim()), {
    message: 'A resolution note is required to resolve or dismiss a report',
    path: ['resolutionNote'],
  });
export type AdminReportTriageInput = z.input<typeof adminReportTriageSchema>;

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD').refine((value) => {
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, 'Use a valid calendar date');

const accountListQuerySchema = paginationQuerySchema.extend({
  q: z.string().trim().max(100).optional(),
  verified: booleanQuery,
  registeredFrom: isoDay.optional(),
  registeredTo: isoDay.optional(),
});
const validRegistrationWindow = ({ registeredFrom, registeredTo }: { registeredFrom?: string; registeredTo?: string }) =>
  !registeredFrom || !registeredTo || registeredFrom <= registeredTo;
const registrationWindowError = { path: ['registeredTo'], message: 'End date must be on or after start date' };
export const adminUserListQuerySchema = accountListQuerySchema.extend({ status: z.enum(ACCOUNT_STATUSES).optional() })
  .refine(validRegistrationWindow, registrationWindowError);
export const adminEmployerListQuerySchema = accountListQuerySchema.extend({ status: z.enum([...ACCOUNT_STATUSES, 'rejected']).optional() })
  .refine(validRegistrationWindow, registrationWindowError);
export type AdminEmployerListQuery = z.output<typeof adminEmployerListQuerySchema>;

export const adminStatusChangeSchema = z.object({
  status: z.enum(['active', 'suspended']),
  reason: z.string().trim().min(3, 'Give a reason of at least 3 characters').max(500).optional(),
});
export type AdminStatusChangeInput = z.input<typeof adminStatusChangeSchema>;
export const adminEmployerStatusSchema = adminStatusChangeSchema.extend({ status: z.enum(['active', 'suspended', 'rejected']) })
  .refine(({ status, reason }) => status === 'active' || Boolean(reason), { path: ['reason'], message: 'Give a reason for this decision' });
export type AdminEmployerStatusInput = z.output<typeof adminEmployerStatusSchema>;

export const adminStaffRoleSchema = z.object({ role: z.enum(SYSTEM_ROLES) });

export const staffInviteSchema = z.object({
  name: z.string().trim().min(2).max(80), email: emailSchema,
  role: z.enum(SYSTEM_ROLES).exclude(['super_admin']),
});
export type StaffInviteInput = z.output<typeof staffInviteSchema>;

export const adminRolePermissionsSchema = z.object({
  permissions: z
    .array(z.string().regex(/^[a-z_]+:[a-z_]+$/, 'Use the form resource:action'))
    .max(200)
    .refine((list) => !list.includes('*:manage'), 'The wildcard permission can only belong to the Super Admin role'),
});
export type AdminRolePermissionsInput = z.input<typeof adminRolePermissionsSchema>;

/** Analytics window. Dates are calendar days, interpreted in India Standard Time. */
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
  result: z.enum(['success', 'failure']).optional(),
  from: z.coerce.date().optional(),
  to: z.preprocess((value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T23:59:59.999Z` : value, z.coerce.date()).optional(),
}).refine((value) => !value.from || !value.to || value.from <= value.to, { path: ['to'], message: 'End date must be after start date' });
export type AdminAuditQuery = z.output<typeof adminAuditQuerySchema>;
export type AdminSubmissionListQuery = z.output<typeof adminSubmissionListQuerySchema>;
export type AdminSubmissionDecisionOutput = z.output<typeof adminSubmissionDecisionSchema>;
export type AdminReportListQuery = z.output<typeof adminReportListQuerySchema>;
export type AdminReportTriageOutput = z.output<typeof adminReportTriageSchema>;
export type AdminUserListQuery = z.output<typeof adminUserListQuerySchema>;
export type AdminStaffRoleInput = z.output<typeof adminStaffRoleSchema>;
export type AdminStatusChangeOutput = z.output<typeof adminStatusChangeSchema>;
