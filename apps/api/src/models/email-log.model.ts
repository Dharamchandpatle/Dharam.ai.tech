import { Schema, model, type HydratedDocument, type InferSchemaType, type Model } from 'mongoose';

const RETENTION_DAYS = 90;

/**
 * One row per delivery attempt. Recipients are stored masked and bodies are never stored, so the log can answer
 * "was this sent, and when did it fail" without becoming a copy of personal mail.
 */
const emailLogSchema = new Schema(
  {
    provider: { type: String, enum: ['memory', 'console', 'resend', 'custom'], required: true },
    tag: { type: String, required: true, trim: true, maxlength: 60 },
    to: { type: String, required: true, maxlength: 200 },
    subject: { type: String, required: true, maxlength: 200 },
    status: { type: String, enum: ['sent', 'failed'], required: true },
    error: { type: String, default: null, maxlength: 300 },
    attempts: { type: Number, default: 1, min: 1 },
    createdAt: { type: Date, default: () => new Date() },
  },
  { versionKey: false },
);

emailLogSchema.index({ createdAt: -1 });
emailLogSchema.index({ status: 1, createdAt: -1 });
emailLogSchema.index({ tag: 1, createdAt: -1 });
emailLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: RETENTION_DAYS * 24 * 3600 });

export type IEmailLog = InferSchemaType<typeof emailLogSchema>;
export type EmailLogDocument = HydratedDocument<IEmailLog>;
export const EmailLog = model<IEmailLog, Model<IEmailLog>>('EmailLog', emailLogSchema);
