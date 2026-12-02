import { Schema, model, type HydratedDocument, type InferSchemaType } from 'mongoose';
import { ACTIVITY_TYPES } from '@jobsetu/shared';

const RETENTION_DAYS = 365;

/**
 * Per-account security/activity history shown to the account owner
 * (distinct from AuditLog, which records privileged staff actions).
 */
const accountActivitySchema = new Schema(
  {
    account: { type: Schema.Types.ObjectId, required: true, refPath: 'accountModel' },
    accountModel: { type: String, required: true, enum: ['User', 'Employer', 'Admin'] },
    type: { type: String, enum: ACTIVITY_TYPES, required: true },
    /** Masked for display (last octet / last groups hidden). */
    ipMasked: { type: String, default: null },
    userAgent: { type: String, maxlength: 300, default: null },
    /** SHA-256 of the user agent — used to detect sign-ins from new devices. */
    deviceHash: { type: String, default: null },
    metadata: { type: Schema.Types.Mixed, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

accountActivitySchema.index({ account: 1, accountModel: 1, createdAt: -1 });
accountActivitySchema.index({ accountModel: 1, createdAt: -1, _id: -1 });
accountActivitySchema.index({ account: 1, accountModel: 1, deviceHash: 1 });
accountActivitySchema.index({ createdAt: 1 }, { expireAfterSeconds: RETENTION_DAYS * 24 * 3600 });

export type IAccountActivity = InferSchemaType<typeof accountActivitySchema>;
export type AccountActivityDocument = HydratedDocument<IAccountActivity>;
export const AccountActivity = model<IAccountActivity>('AccountActivity', accountActivitySchema);
