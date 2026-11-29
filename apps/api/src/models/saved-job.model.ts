import { Schema, model, type HydratedDocument, type InferSchemaType } from 'mongoose';
import { baseSchemaOptions } from './plugins/schema-helpers';

/** Snapshot of the job at save time, so personal records survive the listing expiring. */
export const jobSnapshotSchema = new Schema(
  {
    slug: { type: String, required: true },
    title: { type: String, required: true },
    companyName: { type: String, required: true },
  },
  { _id: false },
);

/**
 * A user's bookmark. Un-saving hard-deletes the row (no history value).
 * Tracking status lives on the linked Application (single source of truth).
 */
const savedJobSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    job: { type: Schema.Types.ObjectId, ref: 'Job', required: true },
    snapshot: { type: jobSnapshotSchema, required: true },
    note: { type: String, trim: true, maxlength: 500, default: null },
    /** Opt-in reminder before `lastDateToApply`. */
    remindBeforeDeadline: { type: Boolean, default: true },
    reminderSentAt: { type: Date, default: null },
  },
  baseSchemaOptions,
);

savedJobSchema.index({ user: 1, job: 1 }, { unique: true });
savedJobSchema.index({ user: 1, createdAt: -1 });
savedJobSchema.index({ job: 1, remindBeforeDeadline: 1, reminderSentAt: 1 });

export type ISavedJob = InferSchemaType<typeof savedJobSchema>;
export type SavedJobDocument = HydratedDocument<ISavedJob>;
export const SavedJob = model<ISavedJob>('SavedJob', savedJobSchema);
