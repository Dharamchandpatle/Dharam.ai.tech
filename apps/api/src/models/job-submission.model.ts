import { Schema, model, type HydratedDocument, type InferSchemaType, type Model } from 'mongoose';
import {
  EXPERIENCE_LEVELS,
  JOB_SECTORS,
  JOB_TYPES,
  SALARY_PERIODS,
  SUBMISSION_STATUSES,
  WORK_MODES,
} from '@jobsetu/shared';
import {
  softDeletePlugin,
  type SoftDeleteFields,
  type SoftDeleteMethods,
} from './plugins/soft-delete';
import { EMAIL_REGEX, baseSchemaOptions, emailField, urlField } from './plugins/schema-helpers';

/**
 * A job posted by an employer or the public, held for moderation.
 * Publication creates a `Job` and links it via `job` after a separate approval.
 */
const jobSubmissionSchema = new Schema(
  {
    submittedBy: {
      type: new Schema(
        {
          kind: { type: String, enum: ['Employer', 'User', 'Guest'], required: true },
          id: { type: Schema.Types.ObjectId, default: null },
        },
        { _id: false },
      ),
      required: true,
    },
    contact: {
      type: new Schema(
        {
          name: { type: String, required: true, trim: true, maxlength: 80 },
          email: emailField,
          phone: { type: String, trim: true, maxlength: 20, default: null },
        },
        { _id: false },
      ),
      required: true,
    },
    company: { type: Schema.Types.ObjectId, ref: 'Company', default: null },
    payload: {
      type: new Schema(
        {
          /* Required for submission, not for drafts. The service enforces the full set before a submission can leave draft. */
          title: { type: String, trim: true, minlength: 3, maxlength: 150, default: '' },
          companyName: { type: String, trim: true, maxlength: 120, default: '' },
          description: { type: String, trim: true, maxlength: 20_000, default: '' },
          jobType: { type: String, enum: JOB_TYPES, default: null },
          workMode: { type: String, enum: WORK_MODES, default: null },
          experienceLevel: { type: String, enum: EXPERIENCE_LEVELS, default: null },
          sector: { type: String, enum: JOB_SECTORS, default: 'private' },
          locationText: { type: String, trim: true, maxlength: 200, default: null },
          salaryText: { type: String, trim: true, maxlength: 100, default: null },
          applyUrl: urlField(),
          applyEmail: { type: String, trim: true, lowercase: true, match: EMAIL_REGEX, default: null },
          lastDateToApply: { type: Date, default: null },
          /* Structured fields used when the listing is created on approval. */
          category: { type: Schema.Types.ObjectId, ref: 'Category', default: null },
          locations: [{ type: Schema.Types.ObjectId, ref: 'Location' }],
          skills: [{ type: Schema.Types.ObjectId, ref: 'Skill' }],
          preferredSkills: [{ type: Schema.Types.ObjectId, ref: 'Skill' }],
          educationLevels: [{ type: String }],
          batches: [{ type: Number, min: 2000, max: 2100 }],
          experience: { type: new Schema({ min: { type: Number, min: 0, max: 50, default: 0 }, max: { type: Number, min: 0, max: 50, default: null } }, { _id: false }), default: null },
          salary: { type: new Schema({ isDisclosed: { type: Boolean, default: false }, min: { type: Number, min: 0, default: null }, max: { type: Number, min: 0, default: null }, period: { type: String, enum: SALARY_PERIODS, default: 'year' } }, { _id: false }), default: null },
          openings: { type: Number, min: 1, default: null },
          eligibilityNotes: { type: String, trim: true, maxlength: 2000, default: null },
          selectionProcess: [{ type: String, trim: true, maxlength: 200 }],
        },
        { _id: false },
      ),
      required: true,
    },
    status: { type: String, enum: SUBMISSION_STATUSES, default: 'draft' },
    submittedAt: { type: Date, default: null },
    reviewedBy: { type: Schema.Types.ObjectId, ref: 'Admin', default: null },
    reviewedAt: { type: Date, default: null },
    reviewNotes: { type: String, trim: true, maxlength: 2000, default: null },
    previousSubmission: { type: Schema.Types.ObjectId, ref: 'JobSubmission', default: null },
    /** Snapshot of the reviewed fields before the submitter made corrections. Written by the review service. */
    previousPayload: { type: Schema.Types.Mixed, default: null },
    job: { type: Schema.Types.ObjectId, ref: 'Job', default: null },
    /** SHA-256 of submitter IP, for abuse throttling without storing raw IPs. */
    ipHash: { type: String, select: false, default: null },
  },
  baseSchemaOptions,
);

jobSubmissionSchema.plugin(softDeletePlugin);
jobSubmissionSchema.pre('validate', function (this: JobSubmissionDocument) {
  // A draft may be incomplete. The submit step checks every required field before a submission can be reviewed.
  if (this.status === 'draft') return;
  if (this.payload && !this.payload.applyUrl && !this.payload.applyEmail) {
    this.invalidate('payload.applyUrl', 'Provide an application URL or email');
  }
});

jobSubmissionSchema.index({ status: 1, createdAt: -1 });
jobSubmissionSchema.index({ 'submittedBy.kind': 1, 'submittedBy.id': 1, createdAt: -1 });
jobSubmissionSchema.index({ 'contact.email': 1, createdAt: -1 });

type JobSubmissionFields = InferSchemaType<typeof jobSubmissionSchema>;
// Older records can still have the pre-migration review status.
export type IJobSubmission = Omit<JobSubmissionFields, 'status'> & {
  status: JobSubmissionFields['status'] | 'pending';
} & SoftDeleteFields;
export type JobSubmissionDocument = HydratedDocument<IJobSubmission, SoftDeleteMethods>;
export const JobSubmission = model<IJobSubmission, Model<IJobSubmission, object, SoftDeleteMethods>>(
  'JobSubmission',
  jobSubmissionSchema,
);
