import { z } from 'zod';
import { BRAND } from '../constants/brand';
import { objectIdSchema, slugSchema } from './common';
import { mediaLinkSchema } from './platform-operations';
import { HOME_SECTIONS } from './site-content';

export const STATIC_CMS_PAGES = {
  about: 'About us', contact: 'Contact us', 'privacy-policy': 'Privacy policy', 'terms-of-service': 'Terms and conditions',
  disclaimer: 'Disclaimer', faq: 'FAQ', advertise: 'Advertise with us', 'employer-information': 'Employer information',
  'report-job': 'Report a job', 'editorial-policy': 'Editorial policy', 'cookie-policy': 'Cookie policy',
} as const;
export type StaticCmsKey = keyof typeof STATIC_CMS_PAGES;
export const STATIC_CMS_PATHS: Record<StaticCmsKey, string> = {
  about: '/about', contact: '/contact', 'privacy-policy': '/privacy-policy', 'terms-of-service': '/terms-of-service',
  disclaimer: '/disclaimer', faq: '/faq', advertise: '/advertise', 'employer-information': '/employer-information',
  'report-job': '/report-job', 'editorial-policy': '/editorial-policy', 'cookie-policy': '/cookie-policy',
};
export const LEGAL_CMS_PAGES: readonly StaticCmsKey[] = ['privacy-policy', 'terms-of-service', 'disclaimer', 'editorial-policy', 'cookie-policy'];
export const CMS_INTERNAL_LINKS = [
  '/', '/jobs', '/jobs/latest', '/jobs/freshers', '/jobs/internships', '/jobs/experienced', '/jobs/remote',
  '/jobs/government', '/jobs/closing-soon', '/jobs/highest-paying', '/companies', '/articles', '/hiring-updates',
  '/about', '/contact', '/faq', '/advertise', '/privacy-policy', '/terms-of-service', '/disclaimer', '/report-job',
  '/employer/register', '/status',
  '/employer-information', '/editorial-policy', '/cookie-policy',
] as const;

export const cmsHttps = z.string().trim().max(500).url().refine((value) => {
  if (!/^https:\/\//i.test(value) || /[\\\s]/u.test(value)) return false;
  try {
    const url = new URL(value);
    return !url.username && !url.password;
  } catch {
    return false;
  }
}, 'Use an HTTPS URL without credentials');

export const CMS_PAGE_ALIAS = /^\/pages\/[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const cmsDestination = z.union([z.enum(CMS_INTERNAL_LINKS), z.string().max(167).regex(CMS_PAGE_ALIAS), cmsHttps]);
const text = (max: number) => z.string().trim().max(max);
const label = (max: number) => text(max).min(1);
const link = z.object({ label: label(40), url: cmsDestination }).strict();
const optionalLink = link.nullable();
export const CMS_DEVICES = ['all', 'desktop', 'mobile'] as const;
const device = z.enum(CMS_DEVICES);
const uniqueBy = <T, K>(rows: T[], key: (item: T) => K) => rows.length === new Set(rows.map(key)).size;

export const HOME_COMPONENTS = [
  ...HOME_SECTIONS, 'freshers', 'internships', 'experienced', 'remote', 'government', 'skills',
  'hiring_updates', 'articles', 'newsletter', 'whatsapp', 'telegram', 'promotion',
] as const;
export const HOME_JOB_COMPONENTS: readonly string[] = ['latest', 'featured', 'closing_soon', 'most_viewed', 'highest_paying', 'hiring_drives',
  'freshers', 'internships', 'experienced', 'remote', 'government'];
const homeSection = z.object({
  type: z.enum(HOME_COMPONENTS), enabled: z.boolean(), heading: text(100), description: text(300),
  layout: z.enum(['cards', 'list']), limit: z.number().int().min(1).max(12), device, cta: optionalLink,
  source: z.enum(['automatic', 'manual']), items: z.array(slugSchema).max(12).refine((items) => uniqueBy(items, (item) => item)),
}).strict().superRefine((item, ctx) => {
  if (item.source === 'manual' && ![...HOME_JOB_COMPONENTS, 'companies'].includes(item.type)) {
    ctx.addIssue({ code: 'custom', path: ['source'], message: 'Manual selections are available for jobs and companies' });
  }
});
export const homeCmsSchema = z.object({
  hero: z.object({
    title: text(120), description: text(360), searchPlaceholder: text(100), image: mediaLinkSchema.nullable(),
    imageAlt: text(200), trust: text(120), showStats: z.boolean(), primary: optionalLink, secondary: optionalLink,
  }).strict(),
  sections: z.array(homeSection).max(HOME_COMPONENTS.length).refine((rows) => uniqueBy(rows, (row) => row.type), 'Each section can appear once'),
}).strict();
export type HomeCms = z.output<typeof homeCmsSchema>;
export type HomeCmsSection = HomeCms['sections'][number];

export const navigationCmsSchema = z.object({ items: z.array(z.object({
  ...link.shape, enabled: z.boolean(), device, children: z.array(link).max(8),
}).strict()).max(12) }).strict().superRefine(({ items }, ctx) => {
  const destinations = new Map<string, string>();
  items.forEach((item, index) => {
    for (const [childIndex, entry] of [item, ...item.children].entries()) {
      const key = entry.url.toLowerCase();
      const path = childIndex === 0 ? ['items', index, 'url'] : ['items', index, 'children', childIndex - 1, 'url'];
      const previous = destinations.get(key);
      if (previous) ctx.addIssue({ code: 'custom', path, message: `This destination duplicates ${previous}.` });
      else destinations.set(key, `${item.label || `item ${index + 1}`} ${childIndex === 0 ? '(parent)' : `child ${childIndex}`}`);
    }
  });
});
export type NavigationCms = z.output<typeof navigationCmsSchema>;
export const footerCmsSchema = z.object({
  description: text(360), logo: mediaLinkSchema.nullable(), supportEmail: z.string().trim().email().max(254).nullable(),
  copyright: text(140), newsletter: z.boolean(), whatsapp: cmsHttps.nullable(), telegram: cmsHttps.nullable(),
  socials: z.array(link).max(12), groups: z.array(z.object({ title: label(40), links: z.array(link).max(12) }).strict()).max(6),
}).strict();
export type FooterCms = z.output<typeof footerCmsSchema>;

export const SOCIAL_PLATFORMS = {
  x: 'X (Twitter)', whatsapp: 'WhatsApp', instagram: 'Instagram', discord: 'Discord',
  telegram: 'Telegram', linkedin: 'LinkedIn',
} as const;
export type SocialPlatform = keyof typeof SOCIAL_PLATFORMS;
const socialPlatform = z.enum(['x', 'whatsapp', 'instagram', 'discord', 'telegram', 'linkedin']);
const socialLink = z.object({
  platform: socialPlatform, name: label(40), url: cmsHttps.nullable(), enabled: z.boolean(),
  order: z.number().int().min(0).max(999), tooltip: text(80), openInNewTab: z.boolean(),
  desktop: z.boolean(), mobile: z.boolean(), footer: z.boolean(), floating: z.boolean(),
}).strict();
export const socialMediaCmsSchema = z.object({
  floatingEnabled: z.boolean(), position: z.enum(['right', 'left']), defaultExpanded: z.boolean(),
  desktop: z.boolean(), mobile: z.boolean(),
  links: z.array(socialLink).max(6).refine((rows) => uniqueBy(rows, (row) => row.platform), 'Each platform can appear once'),
}).strict();
export type SocialMediaCms = z.output<typeof socialMediaCmsSchema>;
export type SocialMediaLink = SocialMediaCms['links'][number];

export const BANNER_PLACEMENTS = ['home_top', 'home_sections', 'jobs', 'job_detail', 'companies', 'articles', 'sidebar', 'announcement_bar'] as const;
export type BannerPlacement = (typeof BANNER_PLACEMENTS)[number];
export const BANNER_TYPES = ['promotion', 'important', 'new_feature', 'hiring_alert', 'maintenance', 'community'] as const;
export const bannerCmsSchema = z.object({
  items: z.array(z.object({
    id: slugSchema, type: z.enum(BANNER_TYPES), title: label(120), description: text(350),
    advertiser: text(100).optional(), campaign: text(100).optional(), utmCampaign: z.string().regex(/^[a-zA-Z0-9_-]{0,80}$/).optional(),
    promotionKind: z.enum(['advertisement', 'sponsored_job', 'featured_company']).optional(), entitySlug: slugSchema.optional(),
    image: mediaLinkSchema.nullable(), mobileImage: mediaLinkSchema.nullable(), imageAlt: text(200), cta: optionalLink,
    placement: z.enum(BANNER_PLACEMENTS), priority: z.number().int().min(0).max(1000),
    startsAt: z.string().datetime({ offset: true }).nullable(), endsAt: z.string().datetime({ offset: true }).nullable(),
    active: z.boolean(), audience: z.enum(['everyone', 'guests', 'job_seekers', 'employers']), device, dismissible: z.boolean(),
  }).strict().refine(item => !item.promotionKind || item.promotionKind === 'advertisement' || (item.type === 'promotion' && !!item.entitySlug),
    { path: ['entitySlug'], message: 'Select promotion and enter the listing slug.' }).refine((item) => !item.startsAt || !item.endsAt || Date.parse(item.startsAt) < Date.parse(item.endsAt),
    { path: ['endsAt'], message: 'End time must follow the start time' })).max(25)
    .refine((rows) => uniqueBy(rows, (row) => row.id), 'Banner IDs must be unique'),
}).strict();
export type BannerCms = z.output<typeof bannerCmsSchema>;
export type CmsBanner = BannerCms['items'][number];
export function bannerIsActive(item: CmsBanner, now = Date.now()) {
  return item.active && (!item.startsAt || Date.parse(item.startsAt) <= now) && (!item.endsAt || Date.parse(item.endsAt) > now);
}
export const bannerEventSchema = z.object({ id: slugSchema, event: z.enum(['impression', 'click', 'landing', 'referral']),
  path: z.string().max(300).regex(/^\/[a-z0-9/-]*$/).optional() }).strict();

const hexColor = z.string().regex(/^#[0-9a-f]{6}$/i, 'Use a six-digit hex color');
export const brandingCmsSchema = z.object({
  name: text(40), tagline: text(140), description: text(360), logo: mediaLinkSchema.nullable(), darkLogo: mediaLinkSchema.nullable(),
  mobileLogo: mediaLinkSchema.nullable().optional(),
  googleVerification: z.string().regex(/^[a-zA-Z0-9_-]{0,160}$/).optional(),
  bingVerification: z.string().regex(/^[a-zA-Z0-9_-]{0,160}$/).optional(),
  homeBreadcrumb: text(40).optional(),
  disallowPaths: z.array(z.string().max(180).regex(/^\/[a-z0-9-]+(?:\/[a-z0-9-]+)*\/?$/, 'Enter one public path per line')).max(40).optional(),
  favicon: mediaLinkSchema.nullable(), primary: hexColor.nullable(), secondary: hexColor.nullable(), contact: text(200),
  supportEmail: z.string().trim().email().max(254).nullable(), metaTitle: text(70), metaDescription: text(170), socialImage: mediaLinkSchema.nullable(),
}).strict().transform((brand) => brand.name.toLowerCase() === 'jobsetu'
  ? { ...brand, name: BRAND.name, metaTitle: brand.metaTitle.replace(/\bJobSetu\b/gi, BRAND.name) }
  : brand);
export type BrandingCms = z.output<typeof brandingCmsSchema>;

const timezone = z.string().max(80).refine((value) => {
  try { new Intl.DateTimeFormat('en-IN', { timeZone: value }); return true; } catch { return false; }
}, 'Enter a valid IANA time zone');
export const preferencesCmsSchema = z.object({
  timezone, pageSize: z.union([z.literal(10), z.literal(20), z.literal(50)]), defaultExpiryDays: z.number().int().min(1).max(365).nullable(),
  firstGraduationYear: z.number().int().min(2000).max(2100).optional(),
  lastGraduationYear: z.number().int().min(2000).max(2100).optional(),
  features: z.object({ newsletter: z.boolean(), promotions: z.boolean(), websiteAnalytics: z.boolean() }).strict(),
}).strict().refine((value) => (value.firstGraduationYear ?? 2000) <= (value.lastGraduationYear ?? 2100), {
  path: ['lastGraduationYear'], message: 'The last graduation year must be on or after the first.',
});
export type PreferencesCms = z.output<typeof preferencesCmsSchema>;

export const staticPageCmsSchema = z.object({
  title: label(120), description: text(350), content: text(28_000), metaTitle: text(70), metaDescription: text(170),
  slug: slugSchema.optional(),
  ownerReviewed: z.boolean(),
}).strict();
export type StaticPageCms = z.output<typeof staticPageCmsSchema>;
export const CMS_KEYS = ['home', 'navigation', 'footer', 'branding', 'social-media', 'banners', 'preferences', ...Object.keys(STATIC_CMS_PAGES) as StaticCmsKey[]] as const;
export const cmsKeySchema = z.enum(CMS_KEYS);
export type CmsKey = z.output<typeof cmsKeySchema>;
export const cmsDraftSchema = z.object({ version: z.number().int().nonnegative(), draft: z.unknown() }).strict();
export const cmsActionSchema = z.object({
  version: z.number().int().nonnegative(), action: z.enum(['review', 'approve', 'reopen', 'reject', 'publish', 'archive', 'restore', 'schedule', 'cancel_schedule']),
  revisionId: objectIdSchema.optional(),
  scheduledAt: z.string().datetime({ offset: true }).optional(),
  note: z.string().trim().min(5).max(500).optional(),
}).strict().superRefine((value, ctx) => {
  if (value.action === 'reopen' || value.action === 'reject') {
    if (!value.note || value.note.trim().length < 5) ctx.addIssue({ code: 'custom', path: ['note'], message: 'Add a review reason of at least 5 characters.' });
  }
  if (value.action === 'schedule' && !value.scheduledAt) ctx.addIssue({ code: 'custom', path: ['scheduledAt'], message: 'Choose a publication date and time.' });
  if (value.action === 'restore' && !value.revisionId) ctx.addIssue({ code: 'custom', path: ['revisionId'], message: 'Choose a version to restore.' });
});
export type CmsAction = z.output<typeof cmsActionSchema>;
export interface CmsDocument<T = unknown> {
  key: CmsKey;
  state: 'draft' | 'review' | 'changes_requested' | 'approved' | 'rejected' | 'published' | 'archived';
  version: number;
  draft: T | null;
  live: T | null;
  createdAt: string | null;
  updatedAt: string | null;
  editedAt: string | null;
  editedBy: { id: string; email: string } | null;
  publishedAt: string | null;
  scheduledAt: string | null;
  scheduleError: string | null;
  reviewNote: string | null;
  publishedVersion: number | null;
  revisions: { id: string; at: string; action: 'publish' | 'archive'; value: T; editor: { id: string; email: string } | null; changedFields: string[] }[];
}
export interface CmsOverview {
  articles: { published: number; draft: number; scheduled: number; archived: number; waitingReview: number };
  recent: { id: string; title: string; updatedAt: string }[];
  performance: { id: string; title: string; opens: number }[];
  missingSeo: number;
  brokenMedia: number;
  site?: { awaitingReview: number; activeBanners: number; homepageSections: number; edited: { key: CmsKey; at: string }[];
    bannerPerformance: { id: string; title: string; impressions: number; clicks: number; landings?: number; referrals?: number }[]; brokenInternal: string[] };
}
