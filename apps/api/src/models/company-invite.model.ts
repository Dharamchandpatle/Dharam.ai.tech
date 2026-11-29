import { Schema, model, type HydratedDocument, type InferSchemaType, type Model } from 'mongoose';
import { COMPANY_ROLES } from '@jobsetu/shared';
import { baseSchemaOptions } from './plugins/schema-helpers';

const INVITE_DAYS = 7;

/**
 * A pending team invitation. Only a hash of the token is stored. Accepting needs the token and a signed-in employer
 * whose verified email matches the invitation. Expired invitations are removed by the TTL index.
 */
const companyInviteSchema = new Schema(
  {
    company: { type: Schema.Types.ObjectId, ref: 'Company', required: true },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
    role: { type: String, enum: COMPANY_ROLES, required: true },
    tokenHash: { type: String, required: true },
    invitedBy: { type: Schema.Types.ObjectId, ref: 'Employer', required: true },
    expiresAt: { type: Date, required: true, default: () => new Date(Date.now() + INVITE_DAYS * 86_400_000) },
    acceptedAt: { type: Date, default: null },
    acceptedBy: { type: Schema.Types.ObjectId, ref: 'Employer', default: null },
    revokedAt: { type: Date, default: null },
  },
  baseSchemaOptions,
);

companyInviteSchema.index({ tokenHash: 1 }, { unique: true });
companyInviteSchema.index({ company: 1, email: 1, acceptedAt: 1, revokedAt: 1 });
companyInviteSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export type ICompanyInvite = InferSchemaType<typeof companyInviteSchema>;
export type CompanyInviteDocument = HydratedDocument<ICompanyInvite>;
export const CompanyInvite = model<ICompanyInvite, Model<ICompanyInvite>>('CompanyInvite', companyInviteSchema);
