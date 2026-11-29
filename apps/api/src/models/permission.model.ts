import { Schema, model, type HydratedDocument, type InferSchemaType } from 'mongoose';
import { PERMISSION_ACTIONS, PERMISSION_RESOURCES } from '@jobsetu/shared';
import { baseSchemaOptions } from './plugins/schema-helpers';

/**
 * Atomic capability, keyed `resource:action` (e.g. `job:publish`).
 * `resource:manage` implies every action on that resource; `*:manage` is super-admin.
 * Permissions are system-defined (seeded), so they are hard-deleted, not soft-deleted.
 */
const permissionSchema = new Schema(
  {
    key: { type: String, required: true, trim: true, match: /^(\*|[a-z_]+):[a-z_]+$/ },
    resource: { type: String, required: true, enum: [...PERMISSION_RESOURCES, '*'] },
    action: { type: String, required: true, enum: PERMISSION_ACTIONS },
    description: { type: String, trim: true, maxlength: 200, default: null },
  },
  baseSchemaOptions,
);

permissionSchema.pre('validate', function (this: PermissionDocument) {
  this.key = `${this.resource}:${this.action}`;
});

permissionSchema.index({ key: 1 }, { unique: true });

export type IPermission = InferSchemaType<typeof permissionSchema>;
export type PermissionDocument = HydratedDocument<IPermission>;
export const Permission = model<IPermission>('Permission', permissionSchema);
