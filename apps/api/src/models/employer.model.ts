import { Schema, model, type HydratedDocument, type InferSchemaType, type Model } from 'mongoose';
import { ACCOUNT_STATUSES } from '@jobsetu/shared';
import {
  ACTIVE_ONLY,
  softDeletePlugin,
  type SoftDeleteFields,
  type SoftDeleteMethods,
} from './plugins/soft-delete';
import {
  INDIAN_MOBILE_REGEX,
  accountFields,
  baseSchemaOptions,
  emailField,
} from './plugins/schema-helpers';

/** Recruiter account linked to a Company. Starts `pending` until staff verify it. */
const employerSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
    email: emailField,
    phone: { type: String, trim: true, match: [INDIAN_MOBILE_REGEX, 'Invalid mobile number'], default: null },
    designation: { type: String, trim: true, maxlength: 80, default: null },
    /** Company name given at sign-up; staff link or create the Company during verification. */
    companyName: { type: String, trim: true, maxlength: 120, default: null },
    company: { type: Schema.Types.ObjectId, ref: 'Company', default: null },
    status: { type: String, enum: ACCOUNT_STATUSES, default: 'pending' },
    reviewDecision: { type: String, enum: ['approved', 'rejected', null], default: null },
    reviewedAt: { type: Date, default: null },
    verifiedBy: { type: Schema.Types.ObjectId, ref: 'Admin', default: null },
    verifiedAt: { type: Date, default: null },
    ...accountFields,
  },
  baseSchemaOptions,
);

employerSchema.plugin(softDeletePlugin);
employerSchema.index({ email: 1 }, { unique: true, ...ACTIVE_ONLY });
employerSchema.index({ company: 1 });
employerSchema.index({ status: 1, createdAt: -1 });

export type IEmployer = InferSchemaType<typeof employerSchema> & SoftDeleteFields;
export type EmployerDocument = HydratedDocument<IEmployer, SoftDeleteMethods>;
export const Employer = model<IEmployer, Model<IEmployer, object, SoftDeleteMethods>>(
  'Employer',
  employerSchema,
);
