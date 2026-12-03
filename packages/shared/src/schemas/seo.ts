import { z } from 'zod';
import { LANDING_KINDS, SITEMAP_KINDS, SLUG_REDIRECT_TYPES } from '../constants/seo';
import { cmsHttps } from './cms';
import { mediaLinkSchema } from './platform-operations';
import { paginationQuerySchema } from './common';

export const seoPathSchema = z.string().trim().max(500).regex(/^\/(?:[a-z0-9-]+(?:\/[a-z0-9-]+)*)?$/, 'Enter a public page path starting with /.');
export const seoPageSchema = z.object({
  path: seoPathSchema, title: z.string().trim().max(70).default(''), description: z.string().trim().max(170).default(''),
  socialTitle: z.string().trim().max(100).default(''), socialDescription: z.string().trim().max(200).default(''),
  image: mediaLinkSchema.nullable().default(null), canonical: cmsHttps.nullable().default(null), noindex: z.boolean().default(false),
});
export type SeoPageInput = z.output<typeof seoPageSchema>;

const slug = z.string().trim().min(1).max(200).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use a lowercase slug');

export const seoResolveQuerySchema = z.object({
  type: z.enum(SLUG_REDIRECT_TYPES),
  slug,
});
export type SeoResolveQuery = z.output<typeof seoResolveQuerySchema>;

export const seoRedirectCreateSchema = z.object({ entityType: z.enum(SLUG_REDIRECT_TYPES), fromSlug: slug, toSlug: slug })
  .refine(({ fromSlug, toSlug }) => fromSlug !== toSlug, { path: ['toSlug'], message: 'Choose a different destination.' });
export const seoRedirectListSchema = paginationQuerySchema.extend({ entityType: z.enum(SLUG_REDIRECT_TYPES).optional() });
export type SeoRedirectCreate = z.output<typeof seoRedirectCreateSchema>;

export const seoLandingQuerySchema = z
  .object({
    kind: z.enum(LANDING_KINDS),
    city: slug.optional(),
    category: slug.optional(),
  })
  // A category landing needs a category and a city. A fresher, internship or remote landing needs a city or a category.
  .refine((v) => v.kind !== 'category' || (Boolean(v.category) && Boolean(v.city)), { message: 'A category landing needs a category and a city', path: ['city'] })
  .refine((v) => v.kind === 'category' || Boolean(v.city) || Boolean(v.category), { message: 'Choose a city or a category', path: ['city'] });
export type SeoLandingQuery = z.output<typeof seoLandingQuerySchema>;

export const sitemapParamsSchema = z.object({ kind: z.enum(SITEMAP_KINDS) });
export const sitemapQuerySchema = z.object({ page: z.coerce.number().int().min(1).max(10_000).default(1) });
