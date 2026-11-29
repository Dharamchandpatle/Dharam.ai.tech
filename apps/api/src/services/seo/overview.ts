import { Article, Job, SlugRedirect } from '../../models';
import { expiredJobFilter } from './shared';
import { seoSettings } from './settings';
import { sitemapStatus } from './sitemap';

const LIST_LIMIT = 20;

/**
 * Metadata problems on published articles: no meta description (and no excerpt to fall back on), and titles that
 * appear more than once, which search engines treat as duplicates. Only the effective title counts (SEO title if set).
 */
async function articleMetadataCheck(now: Date) {
  const published = { status: 'published', publishedAt: { $lte: now } };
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

/**
 * Admin view of search readiness: indexing controls, sitemap sizes, expired listings kept out of the index, broken
 * application links, noindex articles, article metadata problems and slug redirects. Counts come straight from the
 * database; nothing is cached, so the sitemap "generated" time is the moment this was requested.
 */
export async function seoOverview(now = new Date()) {
  const [settings, sitemaps, expiredHidden, brokenCount, brokenSample, noindexArticles, redirects, articleMetadata] = await Promise.all([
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
  ]);

  return {
    articleMetadata,
    indexing: { enabled: settings.indexingEnabled, landingMinJobs: settings.landingMinJobs },
    sitemaps,
    sitemapsGeneratedAt: now.toISOString(),
    expiredListingsHidden: expiredHidden,
    brokenApplyLinks: {
      count: brokenCount,
      sample: brokenSample.map((j) => ({
        title: j.title,
        slug: j.slug,
        checkedAt: j.attribution?.applicationUrlCheckedAt ? new Date(j.attribution.applicationUrlCheckedAt).toISOString() : null,
      })),
    },
    noindexArticles,
    slugRedirects: redirects,
  };
}
