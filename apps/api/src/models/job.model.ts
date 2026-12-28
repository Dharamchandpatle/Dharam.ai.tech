import { Schema, model, type HydratedDocument, type InferSchemaType, type Model } from 'mongoose';
import {
  mediaLinkSchema,
  ACTOR_MODELS,
  APPLY_METHODS,
  EDUCATION_LEVELS,
  EXPERIENCE_LEVELS,
  JOB_SECTORS,
  JOB_SOURCES,
  JOB_STATUSES,
  JOB_TYPES,
  SALARY_PERIODS,
  WORK_MODES,
  type SalaryPeriod,
  APPLICATION_URL_STATUSES,
  JOB_VERIFICATION,
} from '@jobsetu/shared';
import {
  ACTIVE_ONLY,
  softDeletePlugin,
  type SoftDeleteFields,
  type SoftDeleteMethods,
} from './plugins/soft-delete';
import { EMAIL_REGEX, baseSchemaOptions, slugField, urlField } from './plugins/schema-helpers';

const ANNUAL_FACTOR: Record<SalaryPeriod, number> = { year: 1, month: 12, hour: 2080, one_time: 1 };

const stringList =(max: number) => ({
  type: [{ type: String, trim: true, maxlength: max }],
  default: [],
  validate: { validator: (v: string[]) => v.length <= 50, message: 'Too many items' },
});

const jobSchema = new Schema(
  {
    title: { type: String, required: true, trim: true, minlength: 3, maxlength: 150 },
    slug: slugField,
    company: { type: Schema.Types.ObjectId, ref: 'Company', required: true },
    /** Denormalised for full-text search; kept in sync by the job service. */
    companyName: { type: String, required: true, trim: true, maxlength: 120 },
    category: { type: Schema.Types.ObjectId, ref: 'Category', default: null },
    skills: [{ type: Schema.Types.ObjectId, ref: 'Skill' }],
    locations: [{ type: Schema.Types.ObjectId, ref: 'Location' }],

    jobType: { type: String, enum: JOB_TYPES, required: true },
    workMode: { type: String, enum: WORK_MODES, required: true, default: 'onsite' },
    experienceLevel: { type: String, enum: EXPERIENCE_LEVELS, required: true },
    experience: {
      type: new Schema(
        {
          min: { type: Number, min: 0, max: 50, default: 0 },
          max: { type: Number, min: 0, max: 50, default: null },
        },
        { _id: false },
      ),
      default: () => ({}),
    },
    sector: { type: String, enum: JOB_SECTORS, required: true, default: 'private' },
    salary: {
      type: new Schema(
        {
          min: { type: Number, min: 0, default: null },
          max: { type: Number, min: 0, default: null },
          currency: { type: String, default: 'INR', match: /^[A-Z]{3}$/ },
          period: { type: String, enum: SALARY_PERIODS, default: 'year' },
          isDisclosed: { type: Boolean, default: false },
          /** Derived annual figures (pre-validate) so monthly stipends and yearly CTCs compare and sort together. */
          annualMin: { type: Number, default: null },
          annualMax: { type: Number, default: null },
        },
        { _id: false },
      ),
      default: () => ({}),
    },

    description: { type: String, required: true, trim: true, maxlength: 20_000 },
    responsibilities: stringList(500),
    requirements: stringList(500),
    benefits: stringList(300),
    qualifications: stringList(200),
    /** Eligible graduation years ("2025 batch"), central to fresher hiring. */
    batches: [{ type: Number, min: 2000, max: 2100 }],
    /** Skills the employer lists as a plus. Shown separately from required skills. */
    preferredSkills: [{ type: Schema.Types.ObjectId, ref: 'Skill' }],
    /** Education the listing asks for. Empty = not stated, which matches every education filter. */
    educationLevels: { type: [{ type: String, enum: EDUCATION_LEVELS }], default: [] },
    openings: { type: Number, min: 1, default: null },

    applyMethod: { type: String, enum: APPLY_METHODS, required: true, default: 'external' },
    applyUrl: urlField(),
    applyEmail: { type: String, trim: true, lowercase: true, match: EMAIL_REGEX, default: null },

    status: { type: String, enum: JOB_STATUSES, default: 'draft' },
    postedAt: { type: Date, default: null },
    lastDateToApply: { type: Date, default: null },
    /** Staff-entered deadlines use the exact instant. Older listings retain calendar-day expiry. */
    deadlineHasTime: { type: Boolean, default: false },
    isFeatured: { type: Boolean, default: false },
    isUrgent: { type: Boolean, default: false },

    isRecruitmentDrive: { type: Boolean, default: false },
    drive: {
      type: new Schema(
        {
          date: { type: Date, default: null },
          venue: { type: String, trim: true, maxlength: 300, default: null },
        },
        { _id: false },
      ),
      default: null,
    },

    government: {
      type: new Schema(
        {
          department: { type: String, trim: true, maxlength: 200, default: null },
          advertisementNumber: { type: String, trim: true, maxlength: 100, default: null },
          totalVacancies: { type: Number, min: 1, default: null },
          applicationFee: { type: String, trim: true, maxlength: 300, default: null },
          ageLimit: { type: String, trim: true, maxlength: 200, default: null },
          selectionProcess: stringList(200),
          officialNotificationUrl: urlField(),
        },
        { _id: false },
      ),
      default: null,
    },

    tags: [{ type: String, trim: true, lowercase: true, maxlength: 40 }],
    /**
     * Denormalised keyword text: title, company, category, skills, locations, tags. Written by
     * `buildSearchText` (services/job-search-text.ts). Every writer of a job must set it, because the
     * text index reads only this field and the description.
     */
    searchText: { type: String, default: '', maxlength: 4000 },
    source: { type: String, enum: JOB_SOURCES, default: 'admin' },
    /**
     * Where the listing came from and how far it has been checked. Importing a job never sets `verification` to
     * staff_verified; only a staff decision does.
     */
    attribution: {
      type: new Schema(
        {
          verification: { type: String, enum: JOB_VERIFICATION, default: 'unverified' },
          verifiedBy: { type: Schema.Types.ObjectId, ref: 'Admin', default: null },
          verifiedAt: { type: Date, default: null },
          /** The last time the source still listed this job. A sighting, not a staff check. */
          lastSeenInSourceAt: { type: Date, default: null },
          sourceId: { type: Schema.Types.ObjectId, ref: 'JobSource', default: null },
          sourceName: { type: String, trim: true, maxlength: 120, default: null },
          sourceIdentifier: { type: String, trim: true, maxlength: 200, default: null },
          sourceUrl: { type: String, trim: true, maxlength: 500, default: null },
          importedAt: { type: Date, default: null },
          editedBy: { type: Schema.Types.ObjectId, ref: 'Admin', default: null },
          applicationUrlStatus: { type: String, enum: APPLICATION_URL_STATUSES, default: 'unchecked' },
          applicationUrlCheckedAt: { type: Date, default: null },
          applicationUrlFailures: { type: Number, default: 0, min: 0 },
        },
        { _id: false },
      ),
      default: () => ({}),
    },
    /** Normalised keys for duplicate detection (see services/import/normalize.ts). Written whenever the job is written. */
    dedupe: {
      type: new Schema(
        {
          companyKey: { type: String, default: null },
          titleKey: { type: String, default: null },
          locationKey: { type: String, default: null },
          urlKey: { type: String, default: null },
        },
        { _id: false },
      ),
      default: () => ({}),
    },
    /** Drafts and approved jobs can be published automatically when their scheduled time arrives. */
    publishAt: { type: Date, default: null },
    archivedAt: { type: Date, default: null },
    createdBy: {
      type: new Schema(
        {
          kind: { type: String, enum: ACTOR_MODELS, required: true },
          id: { type: Schema.Types.ObjectId, default: null },
        },
        { _id: false },
      ),
      default: () => ({ kind: 'System' }),
    },
    submission: { type: Schema.Types.ObjectId, ref: 'JobSubmission', default: null },

    stats: {
      type: new Schema(
        {
          views: { type: Number, default: 0, min: 0 },
          applyClicks: { type: Number, default: 0, min: 0 },
          saves: { type: Number, default: 0, min: 0 },
        },
        { _id: false },
      ),
      default: () => ({}),
    },
    seo: {
      type: new Schema(
        {
          metaTitle: { type: String, trim: true, maxlength: 70, default: null },
          metaDescription: { type: String, trim: true, maxlength: 170, default: null },
          socialImage: { type: String, validate: (value: string | null) => value === null || mediaLinkSchema.safeParse(value).success, default: null },
        },
        { _id: false },
      ),
      default: null,
    },
  },
  baseSchemaOptions,
);

jobSchema.plugin(softDeletePlugin);

// Cross-field rules that per-path validators cannot express.
jobSchema.pre('validate', function (this: JobDocument) {
  const staffDraft = this.createdBy?.kind === 'Admin' && this.source === 'admin' && this.status !== 'published' && this.publishAt == null;
  if (!staffDraft && this.applyMethod === 'external' && !this.applyUrl) {
    this.invalidate('applyUrl', 'applyUrl is required when applyMethod is "external"');
  }
  if (!staffDraft && this.applyMethod === 'email' && !this.applyEmail) {
    this.invalidate('applyEmail', 'applyEmail is required when applyMethod is "email"');
  }
  const exp = this.experience;
  if (exp?.max != null && exp.min != null && exp.max < exp.min) {
    this.invalidate('experience.max', 'experience.max must be ≥ experience.min');
  }
  const sal = this.salary;
  if (sal?.max != null && sal.min != null && sal.max < sal.min) {
    this.invalidate('salary.max', 'salary.max must be ≥ salary.min');
  }
  if (sal) {
    const factor = ANNUAL_FACTOR[sal.period as SalaryPeriod] ?? 1;
    sal.annualMin = sal.isDisclosed && sal.min != null ? Math.round(sal.min * factor) : null;
    sal.annualMax =
      sal.isDisclosed && (sal.max ?? sal.min) != null ? Math.round((sal.max ?? sal.min)! * factor) : null;
  }
  if (this.status === 'published' && !this.postedAt) this.postedAt = new Date();
});

// --- Indexes ---
// Every public query filters on `status` first, then one discovery dimension, then sorts. Each index below
// supports one of those shapes. `npm run db:indexes` syncs them to the database.
jobSchema.index({ slug: 1 }, { unique: true, ...ACTIVE_ONLY });
// Acquisition and automation indexes.
jobSchema.index({ 'attribution.sourceId': 1, 'attribution.sourceIdentifier': 1 });
jobSchema.index({ 'dedupe.companyKey': 1, 'dedupe.titleKey': 1 });
jobSchema.index({ 'dedupe.urlKey': 1 });
jobSchema.index({ status: 1, publishAt: 1 });
jobSchema.index({ status: 1, archivedAt: 1 });
jobSchema.index({ status: 1, postedAt: -1 });
jobSchema.index({ status: 1, updatedAt: -1 });
jobSchema.index({ status: 1, category: 1, postedAt: -1 });
jobSchema.index({ status: 1, locations: 1, postedAt: -1 });
jobSchema.index({ status: 1, company: 1, postedAt: -1 });
jobSchema.index({ status: 1, skills: 1, postedAt: -1 });
jobSchema.index({ status: 1, sector: 1, postedAt: -1 });
jobSchema.index({ status: 1, jobType: 1, postedAt: -1 });
jobSchema.index({ status: 1, experienceLevel: 1, postedAt: -1 });
jobSchema.index({ status: 1, workMode: 1, postedAt: -1 });
jobSchema.index({ status: 1, batches: 1, postedAt: -1 });
jobSchema.index({ status: 1, educationLevels: 1, postedAt: -1 });
jobSchema.index({ status: 1, isRecruitmentDrive: 1, postedAt: -1 });
jobSchema.index({ status: 1, isFeatured: -1, postedAt: -1 });
jobSchema.index({ status: 1, lastDateToApply: 1 });
jobSchema.index({ status: 1, 'experience.min': 1, 'experience.max': 1 });
jobSchema.index({ status: 1, 'salary.annualMax': -1 });
jobSchema.index({ status: 1, 'salary.annualMin': 1, 'salary.annualMax': 1 });
jobSchema.index({ status: 1, 'stats.views': -1 });
jobSchema.index({ 'createdBy.kind': 1, 'createdBy.id': 1, createdAt: -1 });
jobSchema.index(
  { title: 'text', companyName: 'text', searchText: 'text', tags: 'text', description: 'text' },
  {
    name: 'job_text_search',
    weights: { title: 10, companyName: 6, searchText: 5, tags: 4, description: 1 },
    default_language: 'english',
  },
);

export type IJob = InferSchemaType<typeof jobSchema> & SoftDeleteFields;
export type JobDocument = HydratedDocument<IJob, SoftDeleteMethods>;
export const Job = model<IJob, Model<IJob, object, SoftDeleteMethods>>('Job', jobSchema);
