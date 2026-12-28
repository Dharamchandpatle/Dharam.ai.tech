import { Schema, model, type HydratedDocument, type InferSchemaType, type Model } from 'mongoose';
import { COMPANY_SIZES, COMPANY_TYPES, COMPANY_VERIFICATION_STATUSES } from '@jobsetu/shared';
import {
  ACTIVE_ONLY,
  softDeletePlugin,
  type SoftDeleteFields,
  type SoftDeleteMethods,
} from './plugins/soft-delete';
import { baseSchemaOptions, mediaSchema, slugField, urlField } from './plugins/schema-helpers';

const companySchema = new Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 120 },
    slug: slugField,
    logo: { type: mediaSchema, default: null },
    cover: { type: mediaSchema, default: null },
    website: urlField(),
    careersUrl: urlField(),
    officeLocations: [{ type: String, trim: true, maxlength: 120 }],
    description: { type: String, trim: true, maxlength: 5000, default: null },
    industry: { type: String, trim: true, maxlength: 80, default: null },
    type: { type: String, enum: COMPANY_TYPES, required: true, default: 'private' },
    size: { type: String, enum: [...COMPANY_SIZES, null], default: null },
    headquarters: { type: String, trim: true, maxlength: 120, default: null },
    foundedYear: { type: Number, min: 1800, max: 2100, default: null },
    socialLinks: {
      type: new Schema({ linkedin: urlField(), twitter: urlField(), officialProfile: urlField() }, { _id: false }),
      default: () => ({}),
    },
    /** Verified by staff — shown as a trust badge on listings. */
    isVerified: { type: Boolean, default: false },
    isFeatured: { type: Boolean, default: false },
    seo: {
      type: new Schema({
        metaTitle: { type: String, trim: true, maxlength: 70, default: null },
        metaDescription: { type: String, trim: true, maxlength: 170, default: null },
      }, { _id: false }),
      default: null,
    },
    /** Identity check requested by the company and decided by staff. Official contact details live here, not on the account. */
    verification: {
      type: new Schema(
        {
          status: { type: String, enum: COMPANY_VERIFICATION_STATUSES, default: 'none' },
          officialEmail: { type: String, trim: true, lowercase: true, maxlength: 254, default: null },
          officialPhone: { type: String, trim: true, maxlength: 20, default: null },
          requestedWebsite: urlField(),
          requestedBy: { type: Schema.Types.ObjectId, ref: 'Employer', default: null },
          requestedAt: { type: Date, default: null },
          reviewedBy: { type: Schema.Types.ObjectId, ref: 'Admin', default: null },
          reviewedAt: { type: Date, default: null },
          note: { type: String, trim: true, maxlength: 1000, default: null },
          decisionNote: { type: String, trim: true, maxlength: 1000, default: null },
        },
        { _id: false },
      ),
      default: () => ({}),
    },
  },
  baseSchemaOptions,
);

companySchema.plugin(softDeletePlugin);
companySchema.index({ slug: 1 }, { unique: true, ...ACTIVE_ONLY });
companySchema.index({ name: 1 });
companySchema.index({ type: 1, name: 1 });

export type ICompany = InferSchemaType<typeof companySchema> & SoftDeleteFields;
export type CompanyDocument = HydratedDocument<ICompany, SoftDeleteMethods>;
export const Company = model<ICompany, Model<ICompany, object, SoftDeleteMethods>>(
  'Company',
  companySchema,
);
