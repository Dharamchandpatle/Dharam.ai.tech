import { Schema, model, type HydratedDocument, type InferSchemaType, type Model } from 'mongoose';
import {
  ACTIVE_ONLY,
  softDeletePlugin,
  type SoftDeleteFields,
  type SoftDeleteMethods,
} from './plugins/soft-delete';
import { baseSchemaOptions, slugField } from './plugins/schema-helpers';

const skillSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    slug: slugField,
    /** Alternate spellings used for matching ("JS" → JavaScript). */
    aliases: [{ type: String, trim: true, lowercase: true, maxlength: 60 }],
    isActive: { type: Boolean, default: true },
  },
  baseSchemaOptions,
);

skillSchema.plugin(softDeletePlugin);
skillSchema.index({ slug: 1 }, { unique: true, ...ACTIVE_ONLY });
skillSchema.index({ aliases: 1 });

export type ISkill = InferSchemaType<typeof skillSchema> & SoftDeleteFields;
export type SkillDocument = HydratedDocument<ISkill, SoftDeleteMethods>;
export const Skill = model<ISkill, Model<ISkill, object, SoftDeleteMethods>>('Skill', skillSchema);
