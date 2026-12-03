import { Schema, model, type HydratedDocument, type InferSchemaType, type Model } from 'mongoose';
import {
  ACTIVE_ONLY,
  softDeletePlugin,
  type SoftDeleteFields,
  type SoftDeleteMethods,
} from './plugins/soft-delete';
import { baseSchemaOptions, slugField } from './plugins/schema-helpers';

const roleSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    slug: slugField,
    description: { type: String, trim: true, maxlength: 300, default: null },
    membershipRevision: { type: Number, default: 0 },
    permissions: [{ type: Schema.Types.ObjectId, ref: 'Permission' }],
    /** Built-in roles cannot be deleted or renamed through the admin UI. */
    isSystem: { type: Boolean, default: false },
  },
  baseSchemaOptions,
);

roleSchema.plugin(softDeletePlugin);
roleSchema.index({ slug: 1 }, { unique: true, ...ACTIVE_ONLY });

export type IRole = InferSchemaType<typeof roleSchema> & SoftDeleteFields;
export type RoleDocument = HydratedDocument<IRole, SoftDeleteMethods>;
export const Role = model<IRole, Model<IRole, object, SoftDeleteMethods>>('Role', roleSchema);
