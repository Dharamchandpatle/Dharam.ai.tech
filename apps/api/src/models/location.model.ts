import { Schema, model, type HydratedDocument, type InferSchemaType, type Model } from 'mongoose';
import { LOCATION_TYPES } from '@jobsetu/shared';
import {
  ACTIVE_ONLY,
  softDeletePlugin,
  type SoftDeleteFields,
  type SoftDeleteMethods,
} from './plugins/soft-delete';
import { baseSchemaOptions, slugField } from './plugins/schema-helpers';

/** City / state / "Pan India" / "Remote" — normalised so filters and SEO pages stay consistent. */
const locationSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    slug: slugField,
    state: { type: String, trim: true, maxlength: 80, default: null },
    country: { type: String, trim: true, default: 'India' },
    type: { type: String, enum: LOCATION_TYPES, default: 'city' },
    isPopular: { type: Boolean, default: false },
    order: { type: Number, default: 0 },
  },
  baseSchemaOptions,
);

locationSchema.plugin(softDeletePlugin);
locationSchema.index({ slug: 1 }, { unique: true, ...ACTIVE_ONLY });
locationSchema.index({ isPopular: -1, order: 1, name: 1 });
locationSchema.index({ state: 1 });

export type ILocation = InferSchemaType<typeof locationSchema> & SoftDeleteFields;
export type LocationDocument = HydratedDocument<ILocation, SoftDeleteMethods>;
export const Location = model<ILocation, Model<ILocation, object, SoftDeleteMethods>>(
  'Location',
  locationSchema,
);
