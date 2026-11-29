import { Schema, model, type HydratedDocument, type InferSchemaType, type Model } from 'mongoose';
import { IMPORT_RUN_STATUSES } from '@jobsetu/shared';

const RETENTION_DAYS = 180;

/**
 * One fetch-and-stage attempt. Keeps counts and the first row errors, so an administrator can see why a run was partial
 * and download the error report. Raw source content is never stored here.
 */
const importRunSchema = new Schema(
  {
    source: { type: Schema.Types.ObjectId, ref: 'JobSource', default: null },
    sourceName: { type: String, required: true, maxlength: 120 },
    trigger: { type: String, enum: ['schedule', 'manual', 'upload'], required: true },
    triggeredBy: { type: Schema.Types.ObjectId, ref: 'Admin', default: null },
    status: { type: String, enum: IMPORT_RUN_STATUSES, default: 'queued' },
    attempt: { type: Number, default: 1, min: 1 },
    startedAt: { type: Date, default: null },
    finishedAt: { type: Date, default: null },
    counts: {
      type: new Schema(
        {
          fetched: { type: Number, default: 0 },
          staged: { type: Number, default: 0 },
          invalid: { type: Number, default: 0 },
          duplicates: { type: Number, default: 0 },
          unchanged: { type: Number, default: 0 },
        },
        { _id: false },
      ),
      default: () => ({}),
    },
    /** Row-level problems, capped. Full detail is available through the error report download. */
    errors: {
      type: [new Schema({ row: Number, message: { type: String, maxlength: 300 } }, { _id: false })],
      default: [],
    },
    error: { type: String, default: null, maxlength: 500 },
    nextAttemptAt: { type: Date, default: null },
    createdAt: { type: Date, default: () => new Date() },
  },
  { versionKey: false },
);

importRunSchema.index({ source: 1, createdAt: -1 });
importRunSchema.index({ status: 1, createdAt: -1 });
importRunSchema.index({ createdAt: 1 }, { expireAfterSeconds: RETENTION_DAYS * 86_400 });

export type IImportRun = InferSchemaType<typeof importRunSchema>;
export type ImportRunDocument = HydratedDocument<IImportRun>;
export const ImportRun = model<IImportRun, Model<IImportRun>>('ImportRun', importRunSchema);
