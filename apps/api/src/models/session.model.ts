import { Schema, model, type HydratedDocument, type InferSchemaType } from 'mongoose';

/**
 * One row per issued refresh token (rotation + reuse detection).
 * - Each refresh revokes the current row and issues a new one in the same `family`.
 * - Presenting an already-revoked token means it was stolen/replayed → the whole family is revoked.
 * - Expired rows are removed by the TTL index.
 */
const sessionSchema = new Schema(
  {
    account: { type: Schema.Types.ObjectId, required: true, refPath: 'accountModel' },
    accountModel: { type: String, required: true, enum: ['User', 'Employer', 'Admin'] },
    /** SHA-256 of the refresh token's `jti`. */
    tokenHash: { type: String, required: true },
    family: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
    revokedReason: {
      type: String,
      enum: ['rotated', 'logout', 'logout_all', 'reuse_detected', 'password_changed', 'account_suspended', null],
      default: null,
    },
    lastUsedAt: { type: Date, default: () => new Date() },
    userAgent: { type: String, maxlength: 300, default: null },
    ipHash: { type: String, default: null },
  },
  { timestamps: true, versionKey: false },
);

sessionSchema.index({ tokenHash: 1 }, { unique: true });
sessionSchema.index({ account: 1, accountModel: 1, revokedAt: 1 });
sessionSchema.index({ family: 1 });
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export type ISession = InferSchemaType<typeof sessionSchema>;
export type SessionDocument = HydratedDocument<ISession>;
export const Session = model<ISession>('Session', sessionSchema);
