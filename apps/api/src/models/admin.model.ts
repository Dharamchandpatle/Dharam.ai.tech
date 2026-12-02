import { Schema, model, type HydratedDocument, type InferSchemaType, type Model } from 'mongoose';
import { ACCOUNT_STATUSES } from '@jobsetu/shared';
import {
  ACTIVE_ONLY,
  softDeletePlugin,
  type SoftDeleteFields,
  type SoftDeleteMethods,
} from './plugins/soft-delete';
import { accountFields, baseSchemaOptions, emailField } from './plugins/schema-helpers';

/** Staff account (moderators, editors, admins). Authorisation comes from its Role. */
const adminSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
    email: emailField,
    role: { type: Schema.Types.ObjectId, ref: 'Role', required: true },
    status: { type: String, enum: ACCOUNT_STATUSES, default: 'active' },
    ...accountFields,
    /** Incremented when operator recovery changes credentials so previously issued staff tokens are rejected. */
    credentialVersion: { type: Number, default: 0 },
  },
  baseSchemaOptions,
);

adminSchema.plugin(softDeletePlugin);
adminSchema.index({ email: 1 }, { unique: true, ...ACTIVE_ONLY });
adminSchema.index({ role: 1 });

export type IAdmin = InferSchemaType<typeof adminSchema> & SoftDeleteFields;
export type AdminDocument = HydratedDocument<IAdmin, SoftDeleteMethods>;
export const Admin = model<IAdmin, Model<IAdmin, object, SoftDeleteMethods>>('Admin', adminSchema);
