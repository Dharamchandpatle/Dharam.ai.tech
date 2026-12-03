import { z } from 'zod';
import {
  ALERT_FREQUENCIES,
  APPLICATION_STATUSES,
  EXPERIENCE_LEVELS,
  JOB_SECTORS,
  JOB_TYPES,
  WORK_MODES,
} from '../constants/enums';
import { indianMobileSchema } from './auth';
import { paginationQuerySchema, slugSchema } from './common';

const slugList = (max: number) => z.array(slugSchema).max(max).transform((v) => [...new Set(v)]);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional();
const httpUrl = z
  .string()
  .trim()
  .max(2048)
  .refine((v) => v === '' || /^https?:\/\/\S+$/i.test(v), 'Enter a full link starting with http:// or https://')
  .transform((v) => (v === '' ? null : v))
  .nullable()
  .optional();

// ---------- Profile (all optional beyond name: never block discovery on completion) ----------
export const profileUpdateSchema = z.object({
  name: z.string().trim().min(2, 'Enter your full name').max(80).optional(),
  phone: z.union([z.literal(''), indianMobileSchema]).optional(),
  city: optionalText(80),
  state: optionalText(80),
  skills: slugList(50).optional(),
  preferredLocations: slugList(20).optional(),
  preferredCategories: slugList(20).optional(),
  jobTypes: z.array(z.enum(JOB_TYPES)).max(JOB_TYPES.length).optional(),
  workModes: z.array(z.enum(WORK_MODES)).max(WORK_MODES.length).optional(),
  experienceLevel: z.enum(EXPERIENCE_LEVELS).nullable().optional(),
  graduationYear: z.coerce.number().int().min(1980).max(2100).nullable().optional(),
});
export type ProfileUpdateInput = z.input<typeof profileUpdateSchema>;

export const notificationPreferencesSchema = z.object({
  email: z.object({
    jobAlerts: z.boolean(),
    deadlineReminders: z.boolean(),
    securityAlerts: z.boolean(),
    productUpdates: z.boolean(),
  }),
  inApp: z.object({
    jobAlerts: z.boolean(),
    deadlineReminders: z.boolean(),
  }),
});
export type NotificationPreferences = z.infer<typeof notificationPreferencesSchema>;

export const consentSchema = z.object({
  /** Occasional product and hiring-season emails. */
  marketingEmails: z.boolean(),
  /** Use browsing history (recently viewed) and preferences to personalise the dashboard. */
  personalization: z.boolean(),
  /** Anonymous usage analytics. */
  analytics: z.boolean(),
});
export type ConsentSettings = z.infer<typeof consentSchema>;

export const deleteAccountSchema = z.object({
  /** Required when the account has a password. Google-only accounts confirm with their email. */
  password: z.string().max(72).optional(),
  confirmEmail: z.string().trim().toLowerCase().email('Type your account email to confirm'),
});

// ---------- Saved jobs ----------
export const SAVED_AVAILABILITY = ['open', 'closed'] as const;
export const savedJobsQuerySchema = paginationQuerySchema.extend({
  q: z.string().trim().max(100).optional(),
  status: z.enum([...APPLICATION_STATUSES, 'untracked']).optional(),
  availability: z.enum(SAVED_AVAILABILITY).optional(),
  sort: z.enum(['recent', 'deadline']).optional(),
});
export type SavedJobsQuery = z.infer<typeof savedJobsQuerySchema>;

export const savedJobUpdateSchema = z
  .object({
    note: optionalText(500),
    remindBeforeDeadline: z.boolean().optional(),
    /** Moves the job into the application tracker (creates or updates the linked application). */
    status: z.enum(APPLICATION_STATUSES).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');

// ---------- Job alerts ----------
export const jobAlertInputSchema = z
  .object({
    name: z.string().trim().min(2, 'Give this alert a name').max(80),
    keywords: optionalText(120),
    skills: slugList(20).default([]),
    locations: slugList(20).default([]),
    categories: slugList(20).default([]),
    jobTypes: z.array(z.enum(JOB_TYPES)).default([]),
    workModes: z.array(z.enum(WORK_MODES)).default([]),
    experienceLevels: z.array(z.enum(EXPERIENCE_LEVELS)).default([]),
    sectors: z.array(z.enum(JOB_SECTORS)).default([]),
    /** Annual INR. */
    salaryMin: z.coerce.number().int().min(0).max(100_000_000).nullable().optional(),
    salaryMax: z.coerce.number().int().min(0).max(100_000_000).nullable().optional(),
    frequency: z.enum(ALERT_FREQUENCIES).default('daily'),
    isActive: z.boolean().default(true),
  })
  .refine((v) => v.salaryMin == null || v.salaryMax == null || v.salaryMax >= v.salaryMin, {
    path: ['salaryMax'],
    message: 'Maximum must be at least the minimum',
  })
  .refine(
    (v) =>
      Boolean(v.keywords) ||
      [v.skills, v.locations, v.categories, v.jobTypes, v.workModes, v.experienceLevels, v.sectors].some((a) => a.length) ||
      v.salaryMin != null,
    { path: ['keywords'], message: 'Add at least one keyword or filter so the alert is specific' },
  );
export type JobAlertInput = z.input<typeof jobAlertInputSchema>;

export const jobAlertToggleSchema = z.object({ isActive: z.boolean() });

// ---------- Application tracker ----------
const applicationFields = {
  jobTitle: z.string().trim().min(2, 'Enter the job title').max(150),
  companyName: z.string().trim().min(1, 'Enter the company').max(120),
  location: optionalText(120),
  applicationUrl: httpUrl,
  // Evaluated per request (a module-level max date would go stale on a long-running server).
  appliedAt: z.coerce
    .date()
    .refine((d) => d.getTime() <= Date.now() + 24 * 3_600_000, 'Date cannot be in the future')
    .nullable()
    .optional(),
  status: z.enum(APPLICATION_STATUSES).default('applied'),
  notes: optionalText(5000),
  /** When to remind the person to follow up. Any date is allowed. */
  followUpAt: z.coerce.date().nullable().optional(),
};

export const applicationCreateSchema = z.object({
  /** Optional link to a DharamAiTech job; title/company are prefilled from it when omitted. */
  jobSlug: slugSchema.optional(),
  ...applicationFields,
  jobTitle: applicationFields.jobTitle.optional(),
  companyName: applicationFields.companyName.optional(),
});
export type ApplicationCreateInput = z.input<typeof applicationCreateSchema>;

export const applicationUpdateSchema = z
  .object({
    jobTitle: applicationFields.jobTitle.optional(),
    companyName: applicationFields.companyName.optional(),
    location: applicationFields.location,
    applicationUrl: applicationFields.applicationUrl,
    appliedAt: applicationFields.appliedAt,
    status: z.enum(APPLICATION_STATUSES).optional(),
    notes: applicationFields.notes,
  })
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type ApplicationUpdateInput = z.input<typeof applicationUpdateSchema>;

export const applicationsQuerySchema = paginationQuerySchema.extend({
  q: z.string().trim().max(100).optional(),
  status: z.enum(APPLICATION_STATUSES).optional(),
  sort: z.enum(['updated', 'applied']).optional(),
});

// ---------- Notifications & activity ----------
export const notificationsQuerySchema = paginationQuerySchema.extend({
  unread: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
});
