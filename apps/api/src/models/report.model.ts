import { Schema, model, type HydratedDocument, type InferSchemaType } from 'mongoose';
import { REPORT_REASONS, REPORT_STATUSES, REPORT_TARGETS } from '@jobsetu/shared';
import { EMAIL_REGEX, baseSchemaOptions } from './plugins/schema-helpers';

/** User-flagged listing (scam, payment demand, expired, wrong details). Kept for trust & safety history. */
const reportSchema = new Schema(
  {
    targetType: { type: String, enum: REPORT_TARGETS, required: true },
    target: { type: Schema.Types.ObjectId, required: true, refPath: 'targetType' },
    reason: { type: String, enum: REPORT_REASONS, required: true },
    details: { type: String, trim: true, maxlength: 2000, default: null },
    reporter: {
      type: new Schema(
        {
          kind: { type: String, enum: ['User', 'Guest'], required: true },
          id: { type: Schema.Types.ObjectId, ref: 'User', default: null },
          email: { type: String, trim: true, lowercase: true, match: EMAIL_REGEX, default: null },
        },
        { _id: false },
      ),
      required: true,
    },
    status: { type: String, enum: REPORT_STATUSES, default: 'open' },
    assignee: { type: Schema.Types.ObjectId, ref: 'Admin', default: null }, assigneeName: String,
    history: { type: [new Schema({ actor: { type: Schema.Types.ObjectId, ref: 'Admin' }, at: Date, status: String, action: String, note: String }, { _id: false })], default: [] },
    resolvedBy: { type: Schema.Types.ObjectId, ref: 'Admin', default: null },
    resolvedAt: { type: Date, default: null },
    resolutionNote: { type: String, trim: true, maxlength: 2000, default: null },
    ipHash: { type: String, select: false, default: null },
  },
  baseSchemaOptions,
);

reportSchema.index({ status: 1, createdAt: -1 });
reportSchema.index({ targetType: 1, target: 1, status: 1 });

export type IReport = InferSchemaType<typeof reportSchema>;
export type ReportDocument = HydratedDocument<IReport>;
export const Report = model<IReport>('Report', reportSchema);
