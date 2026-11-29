import { Schema, model, type HydratedDocument, type InferSchemaType, type Model } from 'mongoose';
import { COMPANY_ROLES } from '@jobsetu/shared';
import { baseSchemaOptions } from './plugins/schema-helpers';

/**
 * Which employer account may act for which company, and with what role. This is the tenant boundary: every employer
 * route looks up a membership first, and a company the caller is not a member of is reported as not found.
 */
const companyMemberSchema = new Schema(
  {
    company: { type: Schema.Types.ObjectId, ref: 'Company', required: true },
    employer: { type: Schema.Types.ObjectId, ref: 'Employer', required: true },
    role: { type: String, enum: COMPANY_ROLES, required: true },
    addedBy: { type: Schema.Types.ObjectId, ref: 'Employer', default: null },
    removedAt: { type: Date, default: null },
  },
  baseSchemaOptions,
);

// One active membership per person per company. Removed rows stay for history and may be re-added.
companyMemberSchema.index(
  { company: 1, employer: 1 },
  { unique: true, partialFilterExpression: { removedAt: null } },
);
companyMemberSchema.index({ employer: 1, removedAt: 1 });
companyMemberSchema.index({ company: 1, role: 1, removedAt: 1 });

export type ICompanyMember = InferSchemaType<typeof companyMemberSchema>;
export type CompanyMemberDocument = HydratedDocument<ICompanyMember>;
export const CompanyMember = model<ICompanyMember, Model<ICompanyMember>>('CompanyMember', companyMemberSchema);
