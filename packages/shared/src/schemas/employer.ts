import { z } from 'zod';
import { COMPANY_ROLES } from '../constants/employer';
import {
  COMPANY_SIZES,
  COMPANY_TYPES,
  EDUCATION_LEVELS,
  EXPERIENCE_LEVELS,
  JOB_SECTORS,
  JOB_TYPES,
  SALARY_PERIODS,
  WORK_MODES,
} from '../constants/enums';
import { objectIdSchema, paginationQuerySchema } from './common';
import { mediaLinkSchema } from './platform-operations';

const httpsLink = z
  .string()
  .trim()
  .max(500)
  .url('Enter a full URL')
  .refine((v) => /^https?:\/\//i.test(v), 'Use an http or https link');

const rupees = z.number().int().min(0).max(100_000_000);

/** Company profile. Every field is optional on update; an empty value clears it. */
export const employerCompanyCreateSchema = z.object({
  name: z.string().trim().min(2, 'Enter the company name').max(120),
  type: z.enum(COMPANY_TYPES).default('private'),
  industry: z.string().trim().max(80).nullable().optional(),
  website: httpsLink.nullable().optional(),
  headquarters: z.string().trim().max(120).nullable().optional(),
  description: z.string().trim().max(5000).nullable().optional(),
  size: z.enum(COMPANY_SIZES).nullable().optional(),
  foundedYear: z.number().int().min(1800).max(2100).nullable().optional(),
  /** Set when the person has checked that this is a different company from a near-duplicate that already exists. */
  confirmNotDuplicate: z.boolean().optional(),
});

export const employerCompanyUpdateSchema = z
  .object({
    industry: z.string().trim().max(80).nullable(),
    website: httpsLink.nullable(),
    headquarters: z.string().trim().max(120).nullable(),
    description: z.string().trim().max(5000).nullable(),
    size: z.enum(COMPANY_SIZES).nullable(),
    foundedYear: z.number().int().min(1800).max(2100).nullable(),
    logoUrl: mediaLinkSchema.nullable(),
    socialLinks: z.object({ linkedin: httpsLink.nullable().optional(), twitter: httpsLink.nullable().optional() }).optional(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');

export const employerMemberInviteSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address').max(254),
  role: z.enum(COMPANY_ROLES),
});

export const employerMemberRoleSchema = z.object({ role: z.enum(COMPANY_ROLES) });

export const employerInviteAcceptSchema = z.object({ token: z.string().trim().min(20).max(200) });

/** Official contact details. Verification compares the officialEmail host with the company website host. */
export const employerVerificationSchema = z.object({
  officialEmail: z.string().trim().toLowerCase().email('Enter the company’s own email address').max(254),
  officialPhone: z.string().trim().max(20).nullable().optional(),
  website: httpsLink,
  note: z.string().trim().max(1000).nullable().optional(),
});

/** A job submission. Saving a draft is lenient; submitting for review runs the full checks in the service. */
const employerSubmissionFields = z.object({
  title: z.string().trim().min(3).max(150),
  description: z.string().trim().max(20_000),
  jobType: z.enum(JOB_TYPES),
  workMode: z.enum(WORK_MODES),
  experienceLevel: z.enum(EXPERIENCE_LEVELS),
  sector: z.enum(JOB_SECTORS),
  categoryId: objectIdSchema.nullable(),
  locationIds: z.array(objectIdSchema).max(20),
  skillIds: z.array(objectIdSchema).max(30),
  preferredSkillIds: z.array(objectIdSchema).max(20),
  educationLevels: z.array(z.enum(EDUCATION_LEVELS)).max(10),
  batches: z.array(z.number().int().min(2000).max(2100)).max(10),
  experience: z
    .object({ min: z.number().int().min(0).max(50), max: z.number().int().min(0).max(50).nullable() })
    .nullable(),
  salary: z
    .object({
      isDisclosed: z.boolean(),
      min: rupees.nullable(),
      max: rupees.nullable(),
      period: z.enum(SALARY_PERIODS),
    })
    .nullable(),
  openings: z.number().int().min(1).max(10_000).nullable(),
  applyUrl: httpsLink.nullable(),
  applyEmail: z.string().trim().toLowerCase().email().max(254).nullable(),
  lastDateToApply: z.string().datetime({ offset: true }).nullable(),
  eligibilityNotes: z.string().trim().max(2000).nullable(),
  selectionProcess: z.array(z.string().trim().min(2).max(200)).max(10),
});
const submissionFields = employerSubmissionFields.shape;
export const employerSubmissionSchema = employerSubmissionFields.extend({
  sector: submissionFields.sector.default('private'),
  locationIds: submissionFields.locationIds.default([]),
  skillIds: submissionFields.skillIds.default([]),
  preferredSkillIds: submissionFields.preferredSkillIds.default([]),
  educationLevels: submissionFields.educationLevels.default([]),
  batches: submissionFields.batches.default([]),
  experience: submissionFields.experience.default(null),
  salary: submissionFields.salary.default(null),
  openings: submissionFields.openings.default(null),
  applyUrl: submissionFields.applyUrl.default(null),
  applyEmail: submissionFields.applyEmail.default(null),
  lastDateToApply: submissionFields.lastDateToApply.default(null),
  eligibilityNotes: submissionFields.eligibilityNotes.default(null),
  selectionProcess: submissionFields.selectionProcess.default([]),
});
export type EmployerSubmissionInput = z.input<typeof employerSubmissionSchema>;

export const employerSubmissionDraftSchema = employerSubmissionFields.partial();
export const employerSubmissionPatchSchema = employerSubmissionDraftSchema.refine((v) => Object.keys(v).length > 0, 'Nothing to update');

export const employerSubmissionListQuerySchema = paginationQuerySchema.extend({
  status: z.enum(['draft', 'submitted', 'under_review', 'changes_requested', 'approved', 'published', 'rejected', 'expired']).optional(),
  q: z.string().trim().max(100).optional(),
});

export const employerDashboardQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(365).default(30),
});

export const employerListingActionSchema = z.object({
  action: z.enum(['pause', 'resume', 'close']),
});

export type EmployerCompanyCreateInput = z.output<typeof employerCompanyCreateSchema>;
export type EmployerCompanyUpdateInput = z.output<typeof employerCompanyUpdateSchema>;
export type EmployerMemberInviteInput = z.output<typeof employerMemberInviteSchema>;
