import { Schema, model, type HydratedDocument, type InferSchemaType, type Model } from 'mongoose';
import { SLUG_REDIRECT_TYPES } from '@jobsetu/shared';

/**
 * Remembers an old slug after an entity's slug changes, so links from search results and old emails still land on the
 * current page. Resolved by the SEO service, which answers with a permanent redirect target.
 */
const slugRedirectSchema = new Schema(
  {
    entityType: { type: String, enum: SLUG_REDIRECT_TYPES, required: true },
    fromSlug: { type: String, required: true, trim: true, lowercase: true, maxlength: 200 },
    toSlug: { type: String, required: true, trim: true, lowercase: true, maxlength: 200 },
  },
  { timestamps: true },
);

slugRedirectSchema.index({ entityType: 1, fromSlug: 1 }, { unique: true });

export type ISlugRedirect = InferSchemaType<typeof slugRedirectSchema>;
export type SlugRedirectDocument = HydratedDocument<ISlugRedirect>;
export const SlugRedirect = model<ISlugRedirect, Model<ISlugRedirect>>('SlugRedirect', slugRedirectSchema);
