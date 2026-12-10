import { z } from 'zod';
import { COMPANY_SIZES, COMPANY_TYPES, JOB_TYPES } from '../constants/enums';
import { booleanQuery, csvList, paginationQuerySchema, slugSchema } from './common';
import { mediaLinkSchema } from './platform-operations';

const httpUrl = z
  .string()
  .trim()
  .max(500)
  .url('Enter a full URL starting with https://')
  .refine((v) => /^https?:\/\//i.test(v), 'Use an http or https URL');

const batchYear = z.coerce.number().int().min(2000).max(2100);
const rupees = z.coerce.number().int().min(0).max(100_000_000);

/**
 * Company directory filters. Job-related filters (category, location, batch, salary, job type) keep only companies
 * that have open listings matching them, and the job count shown is the count under those same filters.
 */
export const companyDirectoryQuerySchema = paginationQuerySchema
  .extend({
    q: z.string().trim().max(80).optional(),
    type: z.enum(COMPANY_TYPES).optional(),
    industry: csvList(slugSchema),
    category: csvList(slugSchema),
    location: csvList(slugSchema),
    batch: csvList(batchYear),
    jobType: csvList(z.enum(JOB_TYPES)),
    salaryMin: rupees.optional(),
    salaryMax: rupees.optional(),
    hasOpenJobs: booleanQuery,
    verified: booleanQuery,
    sort: z.enum(['openJobs', 'name', 'featured']).optional(),
  })
  .superRefine((q, ctx) => {
    if (q.salaryMin !== undefined && q.salaryMax !== undefined && q.salaryMin > q.salaryMax) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['salaryMax'], message: 'salaryMax must be at least salaryMin' });
    }
  });
export type CompanyDirectoryQuery = z.infer<typeof companyDirectoryQuerySchema>;
export type CompanyDirectoryQueryInput = z.input<typeof companyDirectoryQuerySchema>;

const socialLinks = z
  .object({
    linkedin: httpUrl.nullable().optional(),
    twitter: httpUrl.nullable().optional(),
    officialProfile: httpUrl.nullable().optional(),
  })
  .partial();

/** Admin: create a company. Verification is set here too, but only by users with `company:manage`. */
export const companyCreateSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: slugSchema.optional(),
  type: z.enum(COMPANY_TYPES).default('private'),
  industry: z.string().trim().max(80).nullable().optional(),
  website: httpUrl.nullable().optional(),
  careersUrl: httpUrl.nullable().optional(),
  description: z.string().trim().max(5000).nullable().optional(),
  size: z.enum(COMPANY_SIZES).nullable().optional(),
  headquarters: z.string().trim().max(120).nullable().optional(),
  foundedYear: z.coerce.number().int().min(1800).max(2100).nullable().optional(),
  logoUrl: mediaLinkSchema.nullable().optional(),
  coverUrl: mediaLinkSchema.nullable().optional(),
  officeLocations: z.array(z.string().trim().min(2).max(120)).max(30).optional(),
  seo: z.object({ metaTitle: z.string().trim().max(70).nullable(), metaDescription: z.string().trim().max(170).nullable() }).optional(),
  socialLinks: socialLinks.optional(),
  isVerified: z.boolean().optional(),
  isFeatured: z.boolean().optional(),
  /** Set when a person has confirmed this is a different company from a near-duplicate. */
  confirmNotDuplicate: z.boolean().optional(),
});
export type CompanyCreateInput = z.input<typeof companyCreateSchema>;

/** Admin: partial update. Every field is optional. */
export const companyUpdateSchema = companyCreateSchema.partial().omit({ slug: true }).extend({
  type: z.enum(COMPANY_TYPES).optional(),
  slug: slugSchema.optional(),
});
export type CompanyUpdateInput = z.input<typeof companyUpdateSchema>;

/** Where a job view or outbound click came from. Recorded so each source can be measured. */
export const JOB_EVENT_SOURCES = [
  'direct',
  'search',
  'category',
  'location',
  'company',
  'related',
  'hiring_update',
  'saved',
  'other',
] as const;
export type JobEventSource = (typeof JOB_EVENT_SOURCES)[number];

/** Client-reported actions that the server cannot see on its own. */
export const jobEventSchema = z.object({
  type: z.enum(['share', 'copy_link']),
  source: z.enum(JOB_EVENT_SOURCES).default('direct'),
});

/** Outbound apply click. Says the user left for the employer's site, never that an application was submitted. */
export const applyClickSchema = z.object({
  source: z.enum(JOB_EVENT_SOURCES).default('direct'),
});

/** Job detail: optional source attribution carried in the URL (?src=). */
export const jobDetailQuerySchema = z.object({
  src: z.enum(JOB_EVENT_SOURCES).optional(),
});
