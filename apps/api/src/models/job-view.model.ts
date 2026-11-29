import { Schema, model, type HydratedDocument, type InferSchemaType } from 'mongoose';
import { jobSnapshotSchema } from './saved-job.model';

const RETENTION_DAYS = 90;

/** "Recently viewed" history for signed-in users who allow personalisation. Auto-expires. */
const jobViewSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    job: { type: Schema.Types.ObjectId, ref: 'Job', required: true },
    snapshot: { type: jobSnapshotSchema, required: true },
    viewedAt: { type: Date, required: true, default: () => new Date() },
  },
  { versionKey: false },
);

jobViewSchema.index({ user: 1, job: 1 }, { unique: true });
jobViewSchema.index({ user: 1, viewedAt: -1 });
jobViewSchema.index({ viewedAt: 1 }, { expireAfterSeconds: RETENTION_DAYS * 24 * 3600 });

export type IJobView = InferSchemaType<typeof jobViewSchema>;
export type JobViewDocument = HydratedDocument<IJobView>;
export const JobView = model<IJobView>('JobView', jobViewSchema);
