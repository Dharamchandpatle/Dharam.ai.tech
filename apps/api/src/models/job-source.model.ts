import { Schema, model, type HydratedDocument, type InferSchemaType, type Model } from 'mongoose';
import { IMPORT_CONNECTOR_TYPES, PUBLISH_POLICIES, SOURCE_HEALTH_STATES } from '@jobsetu/shared';
import { baseSchemaOptions, EMAIL_REGEX } from './plugins/schema-helpers';

/**
 * A permitted job source: an official career API, an employer feed or an approved data provider. Each source declares
 * the basis on which it may be used. Disabled sources are never fetched.
 */
const jobSourceSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 3, maxlength: 120 },
    slug: { type: String, required: true, trim: true, lowercase: true, maxlength: 140 },
    connectorType: { type: String, enum: IMPORT_CONNECTOR_TYPES, required: true },
    url: { type: String, required: true, trim: true, maxlength: 500, match: /^https:\/\//i },
    termsUrl: { type: String, required: true, trim: true, maxlength: 500, match: /^https:\/\//i },
    authorizationBasis: { type: String, required: true, trim: true, maxlength: 1000 },
    contactEmail: { type: String, required: true, trim: true, lowercase: true, match: EMAIL_REGEX },
    enabled: { type: Boolean, default: false },
    frequencyMinutes: { type: Number, required: true, min: 15, max: 10_080, default: 1440 },
    /** Run window in India time, hours 0-23. A window that wraps midnight (start > end) is supported. */
    window: {
      type: new Schema(
        { startHour: { type: Number, min: 0, max: 23, default: 0 }, endHour: { type: Number, min: 0, max: 23, default: 23 } },
        { _id: false },
      ),
      default: () => ({}),
    },
    rateLimitPerMinute: { type: Number, min: 1, max: 10, default: 2 },
    publishPolicy: { type: String, enum: PUBLISH_POLICIES, default: 'on_approval' },
    /** Maps canonical fields (title, companyName, …) to column names in the source file. */
    fieldMap: { type: Schema.Types.Mixed, default: () => ({}) },
    defaults: { type: Schema.Types.Mixed, default: () => ({}) },
    /** Scheduling and concurrency. A lease stops two workers from fetching the same source at once. */
    nextRunAt: { type: Date, default: null },
    leaseUntil: { type: Date, default: null },
    lastRequestAt: { type: Date, default: null },
    health: {
      type: new Schema(
        {
          state: { type: String, enum: SOURCE_HEALTH_STATES, default: 'unknown' },
          lastRunAt: { type: Date, default: null },
          lastSuccessAt: { type: Date, default: null },
          consecutiveFailures: { type: Number, default: 0, min: 0 },
          lastError: { type: String, trim: true, maxlength: 500, default: null },
          /** 0-100. Share of recent runs that succeeded without row errors. Recomputed after each run. */
          reliability: { type: Number, min: 0, max: 100, default: null },
          recentRuns: { type: [Boolean], default: [] },
        },
        { _id: false },
      ),
      default: () => ({}),
    },
    createdBy: { type: Schema.Types.ObjectId, ref: 'Admin', default: null },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'Admin', default: null },
  },
  baseSchemaOptions,
);

jobSourceSchema.index({ slug: 1 }, { unique: true });
jobSourceSchema.index({ enabled: 1, nextRunAt: 1 });

export type IJobSource = InferSchemaType<typeof jobSourceSchema>;
export type JobSourceDocument = HydratedDocument<IJobSource>;
export const JobSource = model<IJobSource, Model<IJobSource>>('JobSource', jobSourceSchema);
