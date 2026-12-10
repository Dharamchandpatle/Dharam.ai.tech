import { z } from 'zod';
import { ARTICLE_CATEGORIES, CONTENT_STATUSES } from '../constants/enums';
import { objectIdSchema, paginationQuerySchema, slugSchema } from './common';
import { mediaLinkSchema } from './platform-operations';
import { cmsHttps } from './cms';

/** Article bodies are plain text. Paragraphs are separated by a blank line. The web app renders them as text, never as HTML. */
const plainText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    // Control characters have no place in an article body and can hide content from readers and reviewers.
    .refine((v) => {
      // Tab, line feed and carriage return are allowed. Other control characters are not.
      for (let i = 0; i < v.length; i++) {
        const c = v.charCodeAt(i);
        if (c < 0x20 && c !== 9 && c !== 10 && c !== 13) return false;
      }
      return true;
    }, 'Remove control characters from the text');

export const articleListQuerySchema = paginationQuerySchema.extend({
  category: z.enum(ARTICLE_CATEGORIES).optional(),
  q: z.string().trim().max(100).optional(),
});
export type ArticleListQuery = z.output<typeof articleListQuerySchema>;

export const articleCreateSchema = z.object({
  title: z.string().trim().min(5).max(180),
  slug: slugSchema.optional(),
  excerpt: plainText(300).nullable().optional(),
  content: plainText(100_000).pipe(z.string().min(20, 'The article needs at least 20 characters')),
  bodyFormat: z.enum(['plain', 'markdown']).optional(),
  category: z.enum(ARTICLE_CATEGORIES),
  tags: z.array(z.string().trim().min(1).max(40)).max(10).default([]),
  status: z.enum(CONTENT_STATUSES).default('draft'),
  coverImageUrl: mediaLinkSchema.nullable().optional(),
  coverImagePublicId: z.string().trim().max(200).nullable().optional(),
  coverAlt: plainText(200).optional(),
  authorName: plainText(80).nullable().optional(),
  officialSourceUrl: cmsHttps.nullable().optional(),
  relatedJobSlugs: z.array(slugSchema).max(12).optional(),
  relatedCompanySlugs: z.array(slugSchema).max(12).optional(),
  /** Scheduled publication: a published article with a future date stays hidden until that time. */
  publishAt: z.coerce.date().nullable().optional(),
  seo: z
    .object({
      metaTitle: z.string().trim().max(70).nullable().optional(),
      metaDescription: z.string().trim().max(170).nullable().optional(),
      /** Keep this page out of search results. Use for duplicates and syndicated copies. */
      noindex: z.boolean().optional(),
      /** Absolute https address of the preferred version, when it lives elsewhere. */
      canonicalUrl: cmsHttps.nullable().optional(),
      socialImage: mediaLinkSchema.nullable().optional(),
    })
    .nullable()
    .optional(),
});
export type ArticleCreateInput = z.input<typeof articleCreateSchema>;

export const articleUpdateSchema = articleCreateSchema.partial().extend({
  tags: articleCreateSchema.shape.tags.removeDefault().optional(),
  status: z.enum(CONTENT_STATUSES).optional(),
  expectedUpdatedAt: z.string().datetime().optional(),
})
  .refine((v) => Object.keys(v).some((key) => key !== 'expectedUpdatedAt'), 'Nothing to update');
export type ArticleUpdateInput = z.input<typeof articleUpdateSchema>;

export const articleSlugParams = z.object({ slug: slugSchema });
export const articleIdParams = z.object({ id: objectIdSchema });
export const articleRevisionParams = articleIdParams.extend({ revision: objectIdSchema });
