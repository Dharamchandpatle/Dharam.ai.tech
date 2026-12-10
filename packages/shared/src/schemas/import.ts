import { z } from 'zod';
import { IMPORT_FIELDS, PUBLISH_POLICIES } from '../constants/import';
import { objectIdSchema, paginationQuerySchema } from './common';
import { adminJobDetailsSchema } from './admin';

const httpsUrl = z
  .string()
  .trim()
  .max(500)
  .url('Enter a full URL')
  .refine((v) => /^https:\/\//i.test(v), 'Sources must use https');

const hourSchema = z.number().int().min(0).max(23);

/** Authorization is declared, not assumed: every source states the permission basis and where its terms are published. */
export const importSourceCreateSchema = z.object({
  name: z.string().trim().min(3).max(120),
  connectorType: z.enum(['csv_url', 'json_url']),
  url: httpsUrl,
  termsUrl: httpsUrl,
  authorizationBasis: z.string().trim().min(20, 'Describe the permission that allows this import (at least 20 characters)').max(1000),
  contactEmail: z.string().trim().toLowerCase().email().max(254),
  frequencyMinutes: z.number().int().min(15).max(10_080).default(1440),
  windowStartHour: hourSchema.default(0),
  windowEndHour: hourSchema.default(23),
  rateLimitPerMinute: z.number().int().min(1).max(10).default(2),
  enabled: z.boolean().default(false),
  publishPolicy: z.enum(PUBLISH_POLICIES).default('on_approval'),
  fieldMap: z.partialRecord(z.enum(IMPORT_FIELDS), z.string().trim().min(1).max(100)),
  defaults: z
    .object({
      jobType: z.string().optional(),
      workMode: z.string().optional(),
      sector: z.string().optional(),
      experienceLevel: z.string().optional(),
    })
    .default({}),
});
export type ImportSourceCreateInput = z.input<typeof importSourceCreateSchema>;

export const importSourceUpdateSchema = importSourceCreateSchema.partial().extend({
  frequencyMinutes: importSourceCreateSchema.shape.frequencyMinutes.removeDefault().optional(),
  windowStartHour: hourSchema.optional(),
  windowEndHour: hourSchema.optional(),
  rateLimitPerMinute: importSourceCreateSchema.shape.rateLimitPerMinute.removeDefault().optional(),
  enabled: z.boolean().optional(),
  publishPolicy: z.enum(PUBLISH_POLICIES).optional(),
  defaults: importSourceCreateSchema.shape.defaults.removeDefault().optional(),
}).refine((v) => Object.keys(v).length > 0, 'Nothing to update');

export const importSourceListQuerySchema = paginationQuerySchema.extend({ q: z.string().trim().max(100).optional() });

/** Pasted or uploaded CSV, with the mapping that says which column is which field. Excel files are not accepted here. */
export const csvUploadSchema = z.object({
  sourceName: z.string().trim().min(3).max(120).default('Manual CSV upload'),
  csv: z.string().min(1, 'The file is empty').max(2_000_000, 'The file is larger than 2 MB'),
  fieldMap: z.partialRecord(z.enum(IMPORT_FIELDS), z.string().trim().min(1).max(100)),
  defaults: z
    .object({ jobType: z.string().optional(), workMode: z.string().optional(), experienceLevel: z.string().optional(), sector: z.string().optional() })
    .default({}),
});
export type CsvUploadInput = z.input<typeof csvUploadSchema>;

export const stagedListQuerySchema = paginationQuerySchema.extend({
  status: z.enum(['needs_review', 'duplicate_review', 'invalid', 'approved', 'rejected', 'published']).optional(),
  sourceId: objectIdSchema.optional(),
});

export const stagedApproveSchema = z.object({
  /** Needed when the company name does not match an existing company. The admin chooses it. Never created silently. */
  companyId: objectIdSchema.optional(),
  /** Required when the record is a possible duplicate. "create" makes a new listing, "skip" rejects it as the same job. */
  duplicateDecision: z.enum(['create', 'skip']).optional(),
  publishAt: z.string().datetime({ offset: true }).nullable().optional(),
});

export const stagedRejectSchema = z.object({ reason: z.string().trim().min(5, 'Give a reason of at least 5 characters').max(500) });

export const stagedBulkSchema = z.object({
  ids: z.array(objectIdSchema).min(1).max(200),
  action: z.enum(['approve', 'reject']),
  reason: z.string().trim().min(5).max(500).optional(),
});

/** Manual job creation by an admin. Attribution is recorded as "admin", and the job is never staff-verified by default. */
export const adminJobCreateSchema = z.object({
  title: z.string().trim().min(3).max(150),
  description: z.string().trim().min(30).max(20_000),
  companyId: objectIdSchema,
  jobType: z.enum(['full_time', 'part_time', 'internship', 'contract', 'apprenticeship', 'freelance']),
  workMode: z.enum(['onsite', 'remote', 'hybrid']),
  experienceLevel: z.enum(['fresher', 'entry', 'mid', 'senior', 'lead']),
  sector: z.enum(['private', 'government', 'psu', 'mnc', 'startup', 'ngo']).default('private'),
  categoryId: objectIdSchema.nullable().default(null),
  locationIds: z.array(objectIdSchema).max(20).default([]),
  skillIds: z.array(objectIdSchema).max(30).default([]),
  applyUrl: httpsUrl.nullable().default(null),
  applyEmail: z.string().trim().toLowerCase().email().max(254).nullable().default(null),
  lastDateToApply: z.string().datetime({ offset: true }).nullable().default(null),
  publishAt: z.string().datetime({ offset: true }).nullable().default(null),
  publishNow: z.boolean().default(false),
}).extend(adminJobDetailsSchema.shape);
export type AdminJobCreateInput = z.input<typeof adminJobCreateSchema>;
export type AdminJobCreateOutput = z.output<typeof adminJobCreateSchema>;
