import { Schema, model, type HydratedDocument, type InferSchemaType, type Model } from 'mongoose';

const RETENTION_DAYS = 180;

/**
 * Measured actions on a listing, including apply button clicks and HTTP redirects issued to employer websites.
 */
const jobEventSchema = new Schema(
  {
    job: { type: Schema.Types.ObjectId, ref: 'Job', required: true },
    type: { type: String, enum: ['view', 'apply_click', 'external_redirect', 'share', 'copy_link'], required: true },
    source: {
      type: String,
      enum: ['direct', 'search', 'category', 'location', 'company', 'related', 'hiring_update', 'saved', 'other'],
      default: 'direct',
    },
    at: { type: Date, required: true, default: () => new Date() },
  },
  { versionKey: false },
);

jobEventSchema.index({ job: 1, type: 1, at: -1 });
jobEventSchema.index({ at: 1 }, { expireAfterSeconds: RETENTION_DAYS * 24 * 3600 });

export type IJobEvent = InferSchemaType<typeof jobEventSchema>;
export type JobEventDocument = HydratedDocument<IJobEvent>;
export const JobEvent = model<IJobEvent, Model<IJobEvent>>('JobEvent', jobEventSchema);
