/** Shared SEO vocabulary. The API builds sitemaps and robots rules from these; the web app reads the same names. */

/** Sitemap files. "landings" lists only SEO landing pages that have enough matching jobs to be indexed. */
export const SITEMAP_KINDS = ['static', 'jobs', 'companies', 'categories', 'locations', 'skills', 'articles', 'landings', 'states', 'job-types', 'batches'] as const;
export type SitemapKind = (typeof SITEMAP_KINDS)[number];

/** Search engines accept at most 50,000 URLs per sitemap file. */
export const SITEMAP_CHUNK_SIZE = 50_000;

/** Taxonomy pages (a category, city or skill) are indexed only when they hold at least this many live jobs by default. */
export const DEFAULT_LANDING_MIN_JOBS = 3;

/** Landing pages generated from combinations: freshers, internships and remote roles, each optionally in a city or category. */
export const LANDING_KINDS = ['fresher', 'internship', 'remote', 'category'] as const;
export type LandingKind = (typeof LANDING_KINDS)[number];

/** Entities whose slugs can change and so need redirects. */
export const SLUG_REDIRECT_TYPES = ['job', 'company', 'article'] as const;
export type SlugRedirectType = (typeof SLUG_REDIRECT_TYPES)[number];

/** Routes a search engine must never index: staff areas, personal pages, sign-in flows and internal API paths. */
export const PRIVATE_PATH_PREFIXES = [
  '/admin',
  '/dashboard',
  '/employer',
  '/account',
  '/alerts',
  '/applications',
  '/notifications',
  '/profile',
  '/saved',
  '/settings',
  '/audit',
  '/people',
  '/review',
  '/invite',
  '/login',
  '/register',
  '/forgot-password',
  '/reset-password',
  '/verify-email',
  '/report-job',
  '/recent',
  '/api/',
] as const;

/** Settings keys read by the SEO service. Missing rows fall back to these defaults. */
export const SEO_SETTING_KEYS = {
  indexingEnabled: 'seo.indexing_enabled',
  landingMinJobs: 'seo.landing_min_jobs',
} as const;
