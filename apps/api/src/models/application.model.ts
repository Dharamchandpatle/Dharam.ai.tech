import { Schema, model, type HydratedDocument, type InferSchemaType } from 'mongoose';
import { APPLICATION_STATUSES } from '@jobsetu/shared';
import { baseSchemaOptions, urlField } from './plugins/schema-helpers';

/**
 * Personal application tracker entry. DharamAiTech does not process applications — users record
 * where they applied (on DharamAiTech-listed jobs or anywhere else) and track progress privately.
 */
const applicationSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    /** Optional link to a DharamAiTech listing. */
    job: { type: Schema.Types.ObjectId, ref: 'Job', default: null },
    jobSlug: { type: String, default: null },
    jobTitle: { type: String, required: true, trim: true, maxlength: 150 },
    companyName: { type: String, required: true, trim: true, maxlength: 120 },
    location: { type: String, trim: true, maxlength: 120, default: null },
    applicationUrl: urlField(),
    appliedAt: { type: Date, default: null },
    status: { type: String, enum: APPLICATION_STATUSES, default: 'applied' },
    notes: { type: String, trim: true, maxlength: 5000, default: null },
    /** Follow-up reminder: the person asks to be reminded on this date. Sent once. */
    followUpAt: { type: Date, default: null },
    followUpReminderSentAt: { type: Date, default: null },
    statusHistory: {
      type: [
        new Schema(
          {
            status: { type: String, enum: APPLICATION_STATUSES, required: true },
            changedAt: { type: Date, required: true },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
  },
  baseSchemaOptions,
);

applicationSchema.pre('save', function (this: ApplicationDocument) {
  if (this.isNew || this.isModified('status')) {
    this.statusHistory.push({ status: this.status, changedAt: new Date() });
    // Moving past "interested" without a date: assume it happened now.
    if (this.status !== 'interested' && this.status !== 'withdrawn' && !this.appliedAt) this.appliedAt = new Date();
  }
});

applicationSchema.index({ user: 1, updatedAt: -1 });
applicationSchema.index({ user: 1, status: 1, updatedAt: -1 });
// One tracker entry per DharamAiTech listing per user; unlimited manual (job-less) entries.
applicationSchema.index(
  { user: 1, job: 1 },
  { unique: true, partialFilterExpression: { job: { $type: 'objectId' } } },
);

export type IApplication = InferSchemaType<typeof applicationSchema>;
export type ApplicationDocument = HydratedDocument<IApplication>;
export const Application = model<IApplication>('Application', applicationSchema);
