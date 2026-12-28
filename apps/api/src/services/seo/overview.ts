import { Article, CmsEntry, Company, Job, SlugRedirect } from '../../models';
import { managedLinks, unavailableLinks } from '../cms.service';
import { expiredJobFilter, liveJobFilter } from './shared';
import { seoSettings } from './settings';
import { sitemapStatus } from './sitemap';

const LIST_LIMIT = 20;

/**
 * Metadata problems on published articles: no meta description (and no excerpt to fall back on), and titles that
 * appear more than once, which search engines treat as duplicates. Only the effective title counts (SEO title if set).
 */
async function articleMetadataCheck(now: Date) {
  const published = { status: 'published' as const, publishedAt: { $lte: now } };
  const [missingCount, missingSample, duplicateGroups] = await Promise.all([
    Article.countDocuments({ ...published, 'seo.metaDescription': null, excerpt: null }),
    Article.find({ ...published, 'seo.metaDescription': null, excerpt: null })
      .sort({ publishedAt: -1 })
      .limit(LIST_LIMIT)
      .select('title slug')
      .lean<{ title: string; slug: string }[]>(),
    Article.aggregate<{ _id: string; titles: string[]; slugs: string[]; n: number }>([
      { $match: { ...published, isDeleted: false } },
      { $project: { slug: 1, title: { $ifNull: ['$seo.metaTitle', '$title'] } } },
      { $group: { _id: { $toLower: '$title' }, titles: { $push: '$title' }, slugs: { $push: '$slug' }, n: { $sum: 1 } } },
      { $match: { n: { $gt: 1 } } },
      { $sort: { n: -1 } },
      { $limit: LIST_LIMIT },
    ]),
  ]);
  return {
    missingDescription: missingCount,
    missingDescriptionSample: missingSample,
    duplicateTitleGroups: duplicateGroups.map((g) => ({ title: g.titles[0] ?? g._id, count: g.n, slugs: g.slugs })),
  };
}

async function listingMetadataCheck(now: Date) {
  const [companyIds, duplicateGroups] = await Promise.all([
    Job.distinct('company', liveJobFilter(now)),
    Job.aggregate<{ _id: string; titles: string[]; slugs: string[]; n: number }>([
      { $match: liveJobFilter(now) },
      { $project: { slug: 1, title: { $ifNull: ['$seo.metaTitle', { $concat: ['$title', ' at ', '$companyName'] }] } } },
      { $group: { _id: { $toLower: '$title' }, titles: { $push: '$title' }, slugs: { $push: '$slug' }, n: { $sum: 1 } } },
      { $match: { n: { $gt: 1 } } },
      { $sort: { n: -1 } },
      { $limit: LIST_LIMIT },
    ]),
  ]);
  const missing = { _id: { $in: companyIds }, description: { $in: [null, ''] }, 'seo.metaDescription': { $in: [null, ''] } };
  const [missingDescription, sample] = await Promise.all([
    Company.countDocuments(missing),
    Company.find(missing).sort({ name: 1 }).limit(LIST_LIMIT).select('name slug').lean<{ name: string; slug: string }[]>(),
  ]);
  return { missingDescription, missingDescriptionSample: sample, duplicateTitleGroups: duplicateGroups.map(g => ({ title: g.titles[0] ?? g._id, count: g.n, slugs: g.slugs })) };
}

/**
 * Admin view of search readiness: indexing controls, sitemap sizes, expired listings kept out of the index, broken
 * application links, noindex articles, article metadata problems and slug redirects. Counts come straight from the
 * database; sitemap timestamps reflect the current process cache generation, not request time.
 */
export async function seoOverview(now = new Date()) {
  const [settings, sitemaps, expiredHidden, brokenCount, brokenSample, noindexArticles, redirects, articleMetadata, listingMetadata, liveCms] = await Promise.all([
    seoSettings(),
    sitemapStatus(now),
    Job.countDocuments(expiredJobFilter(now)),
    Job.countDocuments({ status: 'published', isDeleted: false, 'attribution.applicationUrlStatus': 'broken' }),
    Job.find({ status: 'published', isDeleted: false, 'attribution.applicationUrlStatus': 'broken' })
      .sort({ 'attribution.applicationUrlCheckedAt': -1 })
      .limit(LIST_LIMIT)
      .select('title slug attribution.applicationUrlCheckedAt')
      .lean<{ title: string; slug: string; attribution?: { applicationUrlCheckedAt?: Date | null } }[]>(),
    Article.countDocuments({ status: 'published', 'seo.noindex': true }),
    SlugRedirect.countDocuments({}),
    articleMetadataCheck(now),
    listingMetadataCheck(now),
    CmsEntry.find({ live: { $ne: null } }).select('live').lean(),
  ]);
  const brokenInternal = await unavailableLinks(liveCms.flatMap(entry => managedLinks(entry.live)));

  return {
    articleMetadata,
    listingMetadata,
    indexing: { enabled: settings.indexingEnabled, landingMinJobs: settings.landingMinJobs },
    sitemaps,
    sitemapsGeneratedAt: sitemaps.map(row => row.generatedAt).filter((value): value is string => Boolean(value)).sort().at(-1) ?? null,
    sitemapTotalUrls: sitemaps.reduce((total, row) => total + row.urls, 0),
    expiredListingsHidden: expiredHidden,
    brokenApplyLinks: {
      count: brokenCount,
      sample: brokenSample.map((j) => ({
        title: j.title,
        slug: j.slug,
        checkedAt: j.attribution?.applicationUrlCheckedAt ? new Date(j.attribution.applicationUrlCheckedAt).toISOString() : null,
      })),
    },
    brokenInternalLinks: { count: brokenInternal.length, sample: brokenInternal.slice(0, LIST_LIMIT) },
    noindexArticles,
    slugRedirects: redirects,
  };
}
