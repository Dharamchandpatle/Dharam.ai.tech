import { Schema, model, type HydratedDocument, type InferSchemaType, type Model } from 'mongoose';
import { SYSTEM_ROLES } from '@jobsetu/shared';
import {
  ACTIVE_ONLY,
  softDeletePlugin,
  type SoftDeleteFields,
  type SoftDeleteMethods,
} from './plugins/soft-delete';
import { baseSchemaOptions, SLUG_REGEX, slugField } from './plugins/schema-helpers';

// Built-in role identifiers are persisted and used by the staff authorization APIs.
const roleSlugPattern = new RegExp(`${SLUG_REGEX.source}|^(?:${SYSTEM_ROLES.join('|')})$`);

const roleSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    slug: { ...slugField, match: [roleSlugPattern, 'Invalid slug'] },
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
