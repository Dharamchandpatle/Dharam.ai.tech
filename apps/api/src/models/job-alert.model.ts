import { Schema, model, type HydratedDocument, type InferSchemaType, type Model } from 'mongoose';
import {
  ALERT_FREQUENCIES,
  EXPERIENCE_LEVELS,
  JOB_SECTORS,
  JOB_TYPES,
  WORK_MODES,
} from '@jobsetu/shared';
import {
  softDeletePlugin,
  type SoftDeleteFields,
  type SoftDeleteMethods,
} from './plugins/soft-delete';
import { baseSchemaOptions } from './plugins/schema-helpers';

/** Saved search that notifies/emails the user when new matching jobs are published. */
const jobAlertSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    criteria: {
      type: new Schema(
        {
          keywords: { type: String, trim: true, maxlength: 120, default: null },
          skills: [{ type: Schema.Types.ObjectId, ref: 'Skill' }],
          categories: [{ type: Schema.Types.ObjectId, ref: 'Category' }],
          locations: [{ type: Schema.Types.ObjectId, ref: 'Location' }],
          jobTypes: [{ type: String, enum: JOB_TYPES }],
          workModes: [{ type: String, enum: WORK_MODES }],
          experienceLevels: [{ type: String, enum: EXPERIENCE_LEVELS }],
          sectors: [{ type: String, enum: JOB_SECTORS }],
          /** Annual INR, compared with Job.salary.annualMin/annualMax. */
          salaryMin: { type: Number, min: 0, default: null },
          salaryMax: { type: Number, min: 0, default: null },
        },
        { _id: false },
      ),
      default: () => ({}),
    },
    frequency: { type: String, enum: ALERT_FREQUENCIES, default: 'daily' },
    isActive: { type: Boolean, default: true },
    lastSentAt: { type: Date, default: null },
    lastMatchCount: { type: Number, default: 0 },
    /** Hash of the latest one-click unsubscribe token (rotated on every email). */
    unsubscribeTokenHash: { type: String, select: false, default: null },
  },
  baseSchemaOptions,
);

jobAlertSchema.plugin(softDeletePlugin);
jobAlertSchema.index({ user: 1, createdAt: -1 });
// Dispatcher scan: active alerts of a frequency, oldest-sent first.
jobAlertSchema.index({ isActive: 1, frequency: 1, lastSentAt: 1 });
jobAlertSchema.index({ unsubscribeTokenHash: 1 }, { sparse: true });

export type IJobAlert = InferSchemaType<typeof jobAlertSchema> & SoftDeleteFields;
export type JobAlertDocument = HydratedDocument<IJobAlert, SoftDeleteMethods>;
export const JobAlert = model<IJobAlert, Model<IJobAlert, object, SoftDeleteMethods>>(
  'JobAlert',
  jobAlertSchema,
);
