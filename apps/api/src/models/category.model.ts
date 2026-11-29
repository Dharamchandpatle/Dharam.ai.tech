import { Schema, model, type HydratedDocument, type InferSchemaType, type Model } from 'mongoose';
import {
  ACTIVE_ONLY,
  softDeletePlugin,
  type SoftDeleteFields,
  type SoftDeleteMethods,
} from './plugins/soft-delete';
import { baseSchemaOptions, slugField } from './plugins/schema-helpers';

/** Job function, e.g. "Software Development", "Banking", "Teaching". Supports one level of nesting. */
const categorySchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    slug: slugField,
    description: { type: String, trim: true, maxlength: 500, default: null },
    /** lucide-react icon name rendered by the web app. */
    icon: { type: String, trim: true, maxlength: 50, default: null },
    parent: { type: Schema.Types.ObjectId, ref: 'Category', default: null },
    order: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true },
  },
  baseSchemaOptions,
);

categorySchema.plugin(softDeletePlugin);
categorySchema.index({ slug: 1 }, { unique: true, ...ACTIVE_ONLY });
categorySchema.index({ isActive: 1, order: 1 });
categorySchema.index({ parent: 1 });

export type ICategory = InferSchemaType<typeof categorySchema> & SoftDeleteFields;
export type CategoryDocument = HydratedDocument<ICategory, SoftDeleteMethods>;
export const Category = model<ICategory, Model<ICategory, object, SoftDeleteMethods>>(
  'Category',
  categorySchema,
);
