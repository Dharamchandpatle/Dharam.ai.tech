import { z } from 'zod';

export const HOME_SECTIONS = [
  'latest', 'featured', 'closing_soon', 'most_viewed', 'highest_paying',
  'categories', 'cities', 'companies', 'hiring_drives', 'employer',
] as const;

export const siteHeroSchema = z.object({ title: z.string().trim().max(120), description: z.string().trim().max(360) }).strict();
export const siteSectionsSchema = z.array(z.enum(HOME_SECTIONS)).max(HOME_SECTIONS.length).refine((values) => new Set(values).size === values.length, 'Choose each section at most once.');
export const siteFaqSchema = z.array(z.object({ question: z.string().trim().min(3).max(160), answer: z.string().trim().min(3).max(1800) }).strict()).max(20);
export const siteFooterCopySchema = z.string().trim().max(360);
export const SITE_NAV_ITEMS = ['all-jobs', 'freshers', 'internships', 'experienced', 'remote', 'government', 'companies', 'hiring-updates', 'articles'] as const;
export const siteNavigationSchema = z.array(z.enum(SITE_NAV_ITEMS)).max(SITE_NAV_ITEMS.length)
  .refine((values) => new Set(values).size === values.length, 'Choose each navigation item at most once.');
export const siteStaticCopySchema = z.object({ about: z.string().trim().max(1200), contact: z.string().trim().max(500) }).strict();
export const siteMaintenanceSchema = z.object({ enabled: z.boolean(), message: z.string().trim().max(350) }).strict();
export const siteSponsorshipSchema = z.object({
  enabled: z.boolean(), title: z.string().trim().max(120), description: z.string().trim().max(350),
  url: z.union([z.literal(''), z.string().trim().max(500).url().refine((value) => /^https:\/\//i.test(value), 'Use an HTTPS destination.')]),
}).strict().refine((value) => !value.enabled || (Boolean(value.title) && Boolean(value.url)), { message: 'Supply a title and HTTPS link before publishing.', path: ['enabled'] });

export const SITE_CONTENT_SETTINGS = [
  { key: 'site.hero', value: { title: '', description: '' }, valueType: 'json', description: 'Homepage headline and introduction. Empty fields use the default copy.', schema: siteHeroSchema },
  { key: 'site.home_sections', value: [...HOME_SECTIONS], valueType: 'json', description: 'Discovery sections shown on the homepage.', schema: siteSectionsSchema },
  { key: 'site.faq', value: [], valueType: 'json', description: 'Additional questions on the public FAQ page.', schema: siteFaqSchema },
  { key: 'site.footer_copy', value: '', valueType: 'string', description: 'Short brand description in the site footer. Empty uses the default copy.', schema: siteFooterCopySchema },
  { key: 'site.navigation', value: [...SITE_NAV_ITEMS], valueType: 'json', description: 'Visible primary navigation links. Job search stays available from the page header.', schema: siteNavigationSchema },
  { key: 'site.static_copy', value: { about: '', contact: '' }, valueType: 'json', description: 'Introduction text for the public About and Contact pages.', schema: siteStaticCopySchema },
  { key: 'site.maintenance', value: { enabled: false, message: '' }, valueType: 'json', description: 'Temporarily pause the public job and content pages and their APIs.', schema: siteMaintenanceSchema },
  { key: 'site.sponsorship', value: { enabled: false, title: '', description: '', url: '' }, valueType: 'json', description: 'One labeled sponsored placement on the public homepage.', schema: siteSponsorshipSchema },
] as const;
