import { Schema, model, type HydratedDocument, type InferSchemaType, type Model } from 'mongoose';
import { STAGED_STATUSES } from '@jobsetu/shared';
import { baseSchemaOptions } from './plugins/schema-helpers';

/**
 * A normalised candidate listing waiting for review. Nothing here is public. Approval creates a Job, and that Job keeps
 * the source attribution copied from this record.
 */
const stagedJobSchema = new Schema(
  {
    source: { type: Schema.Types.ObjectId, ref: 'JobSource', default: null },
    /** Source id for a configured source, or upload:<runId> for a manual file. Keeps identifiers apart between sources and uploads. */
    sourceKey: { type: String, required: true, maxlength: 80 },
    sourceName: { type: String, required: true, maxlength: 120 },
    run: { type: Schema.Types.ObjectId, ref: 'ImportRun', default: null },
    sourceIdentifier: { type: String, required: true, trim: true, maxlength: 200 },
    /** Normalised values the review screen shows and approval uses. */
    retryFields: { type: Schema.Types.Mixed },
    retryDefaults: { type: Schema.Types.Mixed },
    fields: { type: Schema.Types.Mixed, default: () => ({}) },
    /** Checks that failed. Invalid records cannot be approved. */
    issues: {
      type: [new Schema({ field: String, message: String, severity: { type: String, enum: ['error', 'warning'] } }, { _id: false })],
      default: [],
    },
    /** Existing jobs this candidate may duplicate, with the reason for each match. */
    duplicateOf: {
      type: [new Schema({ job: { type: Schema.Types.ObjectId, ref: 'Job' }, reason: String }, { _id: false })],
      default: [],
    },
    status: { type: String, enum: STAGED_STATUSES, default: 'needs_review' },
    dedupe: { type: Schema.Types.Mixed, default: () => ({}) },
    sourceUrl: { type: String, default: null, maxlength: 500 },
    reviewedBy: { type: Schema.Types.ObjectId, ref: 'Admin', default: null },
    reviewedAt: { type: Date, default: null },
    reviewNote: { type: String, default: null, maxlength: 500 },
    job: { type: Schema.Types.ObjectId, ref: 'Job', default: null },
    lastSeenAt: { type: Date, default: () => new Date() },
  },
  baseSchemaOptions,
);

/** One staged record per source key and identifier, so a repeated import updates the record rather than duplicating it. */
stagedJobSchema.index({ sourceKey: 1, sourceIdentifier: 1 }, { unique: true });
stagedJobSchema.index({ status: 1, createdAt: -1 });
stagedJobSchema.index({ run: 1 });

export type IStagedJob = InferSchemaType<typeof stagedJobSchema>;
export type StagedJobDocument = HydratedDocument<IStagedJob>;
export const StagedJob = model<IStagedJob, Model<IStagedJob>>('StagedJob', stagedJobSchema);
