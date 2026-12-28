import { SITEMAP_CHUNK_SIZE, type SitemapKind } from '@jobsetu/shared';
import { SeoPage } from '../../models/seo-page.model';
import { slugify } from '../../utils/strings';
import type { Types } from 'mongoose';
import { env } from '../../config/env';
import { CmsEntry, Article, Category, Company, Job, Location, Skill } from '../../models';
import { liveJobFilter, originOf, xmlEscape } from './shared';
import { seoSettings } from './settings';

export interface SitemapEntry {
  /** Path on the public site, starting with "/". */
  path: string;
  /** Last change to the underlying record. Pages that never change have none. */
  lastmod: Date | null;
}

/** Pages that always exist. They carry no lastmod because nothing in the database records when they change. */
export const STATIC_PATHS = [
  '/',
  '/jobs',
  '/jobs/freshers',
  '/jobs/internships',
  '/jobs/remote',
  '/jobs/government',
  '/jobs/latest',
  '/jobs/closing-soon',
  '/jobs/experienced',
  '/jobs/highest-paying',
  '/companies',
  '/articles',
  '/hiring-updates',
  '/about',
  '/faq',
  '/contact',
  '/advertise',

];

export const SITEMAP_KIND_ORDER: SitemapKind[] = ['static', 'jobs', 'companies', 'categories', 'locations', 'skills', 'articles', 'landings', 'states', 'job-types', 'batches'];

/** Landing kinds that appear in the sitemap for each city. Category combinations are linked, not enumerated. */
const LANDING_KINDS = ['fresher', 'internship', 'remote'] as const;

/**
 * Live job counts for one reference field. Aggregations do not apply the soft-delete filter, so the live filter carries
 * isDeleted: false itself.
 */
async function liveCounts(field: 'category' | 'locations' | 'skills' | 'company', now: Date): Promise<Map<string, number>> {
  const rows = await Job.aggregate<{ _id: Types.ObjectId; n: number }>([
    { $match: liveJobFilter(now) },
    { $unwind: `$${field}` },
    { $group: { _id: `$${field}`, n: { $sum: 1 } } },
  ]);
  return new Map(rows.map((r) => [String(r._id), r.n]));
}

type Ref = { _id: Types.ObjectId; slug: string; updatedAt: Date };

/**
 * Entries for one kind. A category, city, skill or company is listed only when it has enough live jobs (a company
 * may instead have a published description), so thin placeholder pages stay out of search results.
 */
async function entriesFor(kind: SitemapKind, now: Date, minJobs: number): Promise<SitemapEntry[]> {
  switch (kind) {
    case 'static': {
      const pages = await CmsEntry.find({ key: { $in: ['privacy-policy','terms-of-service','disclaimer','editorial-policy','cookie-policy','employer-information'] },
        live: { $ne: null } }).select('key publishedAt').lean();
      return [...STATIC_PATHS.map(path => ({ path, lastmod: null })), ...pages.map(p => ({ path: '/' + p.key, lastmod: p.publishedAt ?? null }))];
    }

    case 'jobs': {
      const rows = await Job.find(liveJobFilter(now)).select('slug updatedAt').sort({ _id: 1 }).lean<{ slug: string; updatedAt: Date }[]>();
      return rows.map((j) => ({ path: `/jobs/${j.slug}`, lastmod: j.updatedAt }));
    }

    case 'companies': {
      const counts = await liveCounts('company', now);
      const rows = await Company.find({}).select('slug updatedAt description').lean<(Ref & { description?: string | null })[]>();
      return rows
        .filter((c) => (counts.get(String(c._id)) ?? 0) > 0 || Boolean(c.description?.trim()))
        .map((c) => ({ path: `/companies/${c.slug}`, lastmod: c.updatedAt }));
    }

    case 'categories': {
      const counts = await liveCounts('category', now);
      const rows = await Category.find({ isActive: true }).select('slug updatedAt').lean<Ref[]>();
      return rows.filter((r) => (counts.get(String(r._id)) ?? 0) >= minJobs).map((r) => ({ path: `/jobs/category/${r.slug}`, lastmod: r.updatedAt }));
    }

    case 'locations': {
      const counts = await liveCounts('locations', now);
      const rows = await Location.find({}).select('slug updatedAt').lean<Ref[]>();
      return rows.filter((r) => (counts.get(String(r._id)) ?? 0) >= minJobs).map((r) => ({ path: `/jobs/location/${r.slug}`, lastmod: r.updatedAt }));
    }

    case 'skills': {
      const counts = await liveCounts('skills', now);
      const rows = await Skill.find({ isActive: true }).select('slug updatedAt').lean<Ref[]>();
      return rows.filter((r) => (counts.get(String(r._id)) ?? 0) >= minJobs).map((r) => ({ path: `/jobs/skill/${r.slug}`, lastmod: r.updatedAt }));
    }

    case 'articles': {
      // Scheduled articles (future publishedAt), noindex copies and syndicated copies with a canonical elsewhere are left out.
      const rows = await Article.find({
        status: 'published',
        publishedAt: { $lte: now },
        'seo.noindex': { $ne: true },
        'seo.canonicalUrl': null,
      })
        .select('slug updatedAt')
        .lean<{ slug: string; updatedAt: Date }[]>();
      return rows.map((a) => ({ path: `/articles/${a.slug}`, lastmod: a.updatedAt }));
    }

    case 'states': {
      const states = await Job.aggregate<{ _id: string; n: number }>([
        { $match: liveJobFilter(now) }, { $lookup: { from: Location.collection.name, localField: 'locations', foreignField: '_id', as: 'cities' } },
        { $unwind: '$cities' }, { $match: { 'cities.state': { $type: 'string', $ne: '' } } },
        { $group: { _id: { job: '$_id', state: '$cities.state' } } }, { $group: { _id: '$_id.state', n: { $sum: 1 } } },
        { $match: { n: { $gte: minJobs } } }, { $sort: { _id: 1 } },
      ]);
      return states.map(row => ({ path: '/jobs/state/' + slugify(row._id), lastmod: null }));
    }
    case 'job-types':
    case 'batches': {
      const field = kind === 'batches' ? 'batches' : 'jobType';
      const counts = await Job.aggregate<{ _id: string | number; n: number }>([
        { $match: liveJobFilter(now) }, { $unwind: '$' + field }, { $group: { _id: '$' + field, n: { $sum: 1 } } },
        { $match: { n: { $gte: minJobs } } }, { $sort: { _id: 1 } },
      ]);
      return counts.map(row => ({ path: '/jobs/' + (kind === 'batches' ? 'batch/' : 'type/') + String(row._id).replaceAll('_', '-'), lastmod: null }));
    }
    case 'landings': {
      const rows = await Job.aggregate<{ _id: Types.ObjectId; fresher: number; internship: number; remote: number }>([
        { $match: liveJobFilter(now) },
        { $unwind: '$locations' },
        {
          $group: {
            _id: '$locations',
            fresher: { $sum: { $cond: [{ $eq: ['$experienceLevel', 'fresher'] }, 1, 0] } },
            internship: { $sum: { $cond: [{ $eq: ['$jobType', 'internship'] }, 1, 0] } },
            remote: { $sum: { $cond: [{ $eq: ['$workMode', 'remote'] }, 1, 0] } },
          },
        },
      ]);
      const cities = await Location.find({ type: 'city' }).select('slug updatedAt').lean<Ref[]>();
      const byId = new Map(rows.map((r) => [String(r._id), r]));
      const out: SitemapEntry[] = [];
      for (const city of cities) {
        const counts = byId.get(String(city._id));
        if (!counts) continue;
        for (const kind of LANDING_KINDS) {
          if (counts[kind] >= minJobs) out.push({ path: `/jobs/${kind}/in/${city.slug}`, lastmod: city.updatedAt });
        }
      }
      return out;
    }
  }
}

interface CacheEntry {
  at: number;
  entries: SitemapEntry[];
}
const CACHE_MS = 60_000;
const cache = new Map<SitemapKind, CacheEntry>();

/** Forgets cached entries. Call after SEO settings change, and in tests. */
export function clearSitemapCache(): void {
  cache.clear();
}

/** Entries for a kind, cached for one minute. Always empty when indexing is switched off. */
export async function sitemapEntries(kind: SitemapKind, now = new Date()): Promise<SitemapEntry[]> {
  const settings = await seoSettings();
  if (!settings.indexingEnabled) return [];
  const hit = cache.get(kind);
  const fresh = hit && now.getTime() - hit.at < CACHE_MS;
  const entries = fresh ? hit.entries : await entriesFor(kind, now, settings.landingMinJobs);
  if (!fresh) cache.set(kind, { at: now.getTime(), entries });
  const overrides = await SeoPage.find({ $or: [{ noindex: true }, { canonical: { $type: 'string' } }] }).select('canonical noindex').lean();
  const origin = originOf(env.WEB_APP_URL);
  const excluded = new Set(overrides.filter(row => row.noindex || row.canonical !== origin + row._id).map(row => row._id));
  return entries.filter(entry => !excluded.has(entry.path));
}

export interface SitemapStatusRow {
  kind: SitemapKind;
  urls: number;
  files: number;
  generatedAt: string | null;
}

/** URLs and sitemap files per kind, as the search engines will receive them. Used by the admin overview. */
export async function sitemapStatus(now = new Date()): Promise<SitemapStatusRow[]> {
  return Promise.all(SITEMAP_KIND_ORDER.map(async kind => {
    const urls = (await sitemapEntries(kind, now)).length;
    return { kind, urls, files: Math.ceil(urls / SITEMAP_CHUNK_SIZE), generatedAt: cache.get(kind)?.at ? new Date(cache.get(kind)!.at).toISOString() : null };
  }));
}

/** Force fresh database queries for every sitemap kind and return the resulting status. */
export async function refreshSitemaps(now = new Date()): Promise<SitemapStatusRow[]> {
  clearSitemapCache();
  return sitemapStatus(now);
}

/** One sitemap file's worth of entries. Page numbers start at 1. */
export function pageOf(entries: SitemapEntry[], page: number): SitemapEntry[] {
  return entries.slice((page - 1) * SITEMAP_CHUNK_SIZE, page * SITEMAP_CHUNK_SIZE);
}

const isoTime = (d: Date) => d.toISOString();

export function sitemapUrlsetXml(webAppUrl: string, entries: SitemapEntry[]): string {
  const origin = originOf(webAppUrl);
  const items = entries
    .map((e) => `  <url>\n    <loc>${xmlEscape(origin + e.path)}</loc>${e.lastmod ? `\n    <lastmod>${isoTime(e.lastmod)}</lastmod>` : ''}\n  </url>`)
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${items}${items ? '\n' : ''}</urlset>\n`;
}

/** Sitemap index listing every file that has URLs. Each file's lastmod is the newest URL it contains. */
export async function sitemapIndexXml(webAppUrl: string, now = new Date()): Promise<string> {
  const origin = originOf(webAppUrl);
  const lines: string[] = [];
  for (const kind of SITEMAP_KIND_ORDER) {
    const entries = await sitemapEntries(kind, now);
    const pages = Math.ceil(entries.length / SITEMAP_CHUNK_SIZE);
    for (let p = 1; p <= pages; p++) {
      const chunk = pageOf(entries, p);
      const newest = chunk.reduce<Date | null>((max, e) => (e.lastmod && (!max || e.lastmod > max) ? e.lastmod : max), null);
      const loc = `${origin}/api/v1/seo/sitemaps/${kind}?page=${p}`;
      lines.push(`  <sitemap>\n    <loc>${xmlEscape(loc)}</loc>${newest ? `\n    <lastmod>${isoTime(newest)}</lastmod>` : ''}\n  </sitemap>`);
    }
  }
  const items = lines.join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${items}${items ? '\n' : ''}</sitemapindex>\n`;
}

/** The configured public origin the sitemaps describe. */
export const publicOrigin = () => originOf(env.WEB_APP_URL);
