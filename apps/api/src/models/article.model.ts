import { Schema, model, type HydratedDocument, type InferSchemaType, type Model } from 'mongoose';
import { ARTICLE_CATEGORIES, CONTENT_STATUSES } from '@jobsetu/shared';
import {
  ACTIVE_ONLY,
  softDeletePlugin,
  type SoftDeleteFields,
  type SoftDeleteMethods,
} from './plugins/soft-delete';
import { baseSchemaOptions, mediaSchema, slugField } from './plugins/schema-helpers';

/** Hiring news: recruitment drives, government notifications, results/admit cards, company updates. */
const articleSchema = new Schema(
  {
    title: { type: String, required: true, trim: true, minlength: 5, maxlength: 180 },
    slug: slugField,
    excerpt: { type: String, trim: true, maxlength: 300, default: null },
    /** Sanitised HTML/Markdown body. */
    content: { type: String, required: true, maxlength: 100_000 },
    bodyFormat: { type: String, enum: ['plain', 'markdown'], default: 'plain' },
    coverImage: { type: mediaSchema, default: null },
    coverAlt: { type: String, maxlength: 200, default: '' },
    authorName: { type: String, maxlength: 80, default: null },
    officialSourceUrl: { type: String, maxlength: 500, default: null },
    category: { type: String, enum: ARTICLE_CATEGORIES, required: true },
    tags: [{ type: String, trim: true, lowercase: true, maxlength: 40 }],
    status: { type: String, enum: CONTENT_STATUSES, default: 'draft' },
    publishedAt: { type: Date, default: null },
    author: { type: Schema.Types.ObjectId, ref: 'Admin', required: true },
    relatedJobs: [{ type: Schema.Types.ObjectId, ref: 'Job' }],
    relatedCompanies: [{ type: Schema.Types.ObjectId, ref: 'Company' }],
    views: { type: Number, default: 0, min: 0 },
    seo: {
      type: new Schema(
        {
          metaTitle: { type: String, trim: true, maxlength: 70, default: null },
          metaDescription: { type: String, trim: true, maxlength: 170, default: null },
          /** Kept out of search results (duplicates, thin or syndicated copies). */
          noindex: { type: Boolean, default: false },
          /** Preferred address when the same article is published elsewhere. */
          canonicalUrl: { type: String, trim: true, maxlength: 500, default: null },
          socialImage: { type: String, trim: true, maxlength: 500, default: null },
        },
        { _id: false },
      ),
      default: null,
    },
    revisions: { type: [new Schema({ at: { type: Date, required: true }, value: Schema.Types.Mixed })], default: [] },
  },
  { ...baseSchemaOptions, optimisticConcurrency: true },
);

articleSchema.plugin(softDeletePlugin);
articleSchema.pre('validate', function (this: ArticleDocument) {
  if (this.status === 'published' && !this.publishedAt) this.publishedAt = new Date();
});

articleSchema.index({ slug: 1 }, { unique: true, ...ACTIVE_ONLY });
articleSchema.index({ status: 1, publishedAt: -1 });
articleSchema.index({ status: 1, category: 1, publishedAt: -1 });
articleSchema.index(
  { title: 'text', excerpt: 'text', tags: 'text' },
  { name: 'article_text_search', weights: { title: 10, tags: 4, excerpt: 2 } },
);

export type IArticle = InferSchemaType<typeof articleSchema> & SoftDeleteFields;
export type ArticleDocument = HydratedDocument<IArticle, SoftDeleteMethods>;
export const Article = model<IArticle, Model<IArticle, object, SoftDeleteMethods>>(
  'Article',
  articleSchema,
);
