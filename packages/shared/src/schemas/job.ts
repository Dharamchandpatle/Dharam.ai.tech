import { z } from 'zod';
import {
  COMPANY_TYPES,
  DEADLINE_WITHIN,
  EDUCATION_LEVELS,
  EXPERIENCE_LEVELS,
  JOB_SECTORS,
  JOB_SORTS,
  JOB_TYPES,
  POSTED_WITHIN,
  REPORT_REASONS,
  WORK_MODES,
} from '../constants/enums';
import { booleanQuery, csvList, paginationQuerySchema, slugSchema } from './common';

/** Years of experience, 0–50. */
const years = z.coerce.number().int().min(0).max(50);
/** Rupees, annual or monthly depending on the filter. */
const rupees = z.coerce.number().int().min(0).max(100_000_000);
const batchYear = z.coerce.number().int().min(2000).max(2100);

/**
 * Query string accepted by `GET /api/v1/jobs`. The same schema validates the API request and parses the
 * web app's URL state, so a bookmarked URL means the same thing on both sides.
 *
 * Multi-select filters are comma lists (`jobType=internship,contract`) and match ANY value.
 * Ranges are inclusive. Salary filters compare against the listing's annualised pay (monthly × 12),
 * and stipend filters compare against monthly pay for listings that quote one.
 */
export const jobListQuerySchema = paginationQuerySchema
  .extend({
    /** Keyword across title, company, description, skills, category, locations and tags. */
    q: z.string().trim().max(120).optional(),
    category: csvList(slugSchema),
    industry: csvList(slugSchema),
    location: csvList(slugSchema),
    state: csvList(slugSchema),
    company: csvList(slugSchema),
    skill: csvList(slugSchema),
    education: csvList(z.enum(EDUCATION_LEVELS)),
    batch: csvList(batchYear),
    jobType: csvList(z.enum(JOB_TYPES)),
    workMode: csvList(z.enum(WORK_MODES)),
    experienceLevel: csvList(z.enum(EXPERIENCE_LEVELS)),
    sector: csvList(z.enum(JOB_SECTORS)),
    /** Experience range in years. A listing matches when its own range overlaps this one. */
    expMin: years.optional(),
    expMax: years.optional(),
    /** Annual pay range in rupees (e.g. 600000 = ₹6 LPA). Overlaps the listing's pay range. */
    salaryMin: rupees.optional(),
    salaryMax: rupees.optional(),
    /** Monthly stipend range in rupees, for listings whose pay period is "month". */
    stipendMin: rupees.optional(),
    stipendMax: rupees.optional(),
    /** Salary filters only match disclosed pay unless this is set. */
    includeUndisclosed: booleanQuery,
    postedWithin: z.enum(POSTED_WITHIN).optional(),
    deadlineWithin: z.enum(DEADLINE_WITHIN).optional(),
    verified: booleanQuery,
    featured: booleanQuery,
    drive: booleanQuery,
    sort: z.enum(JOB_SORTS).optional(),
  })
  .superRefine((q, ctx) => {
    if (q.expMin !== undefined && q.expMax !== undefined && q.expMin > q.expMax) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['expMax'], message: 'expMax must be at least expMin' });
    }
    if (q.salaryMin !== undefined && q.salaryMax !== undefined && q.salaryMin > q.salaryMax) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['salaryMax'], message: 'salaryMax must be at least salaryMin' });
    }
    if (q.stipendMin !== undefined && q.stipendMax !== undefined && q.stipendMin > q.stipendMax) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['stipendMax'], message: 'stipendMax must be at least stipendMin' });
    }
  });
export type JobListQuery = z.infer<typeof jobListQuerySchema>;
export type JobListQueryInput = z.input<typeof jobListQuerySchema>;

/** Page sizes offered in the UI. The API accepts any value up to PAGINATION.maxLimit. */
export const PAGE_SIZE_OPTIONS = [10, 20, 50] as const;

/** Keyword suggestions. Requires at least two characters so results stay meaningful. */
export const searchSuggestionQuerySchema = z.object({
  q: z.string().trim().min(2, 'Type at least 2 characters').max(80),
});

export const companyListQuerySchema = paginationQuerySchema.extend({
  q: z.string().trim().max(80).optional(),
  type: z.enum(COMPANY_TYPES).optional(),
});
export type CompanyListQuery = z.infer<typeof companyListQuerySchema>;

/**
 * Report a listing. Signed-in users are recorded by account; guests may leave an email so the team can follow up.
 * A report is a trust-and-safety signal. It is not an application and does not change the listing by itself.
 */
export const jobReportSchema = z.object({
  reason: z.enum(REPORT_REASONS),
  details: z.string().trim().max(2000).optional(),
  reporterEmail: z.string().trim().toLowerCase().email('Enter a valid email address').max(254).optional(),
});
export type JobReportInput = z.input<typeof jobReportSchema>;
