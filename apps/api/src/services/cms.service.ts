import { bannerCmsSchema, bannerIsActive, brandingCmsSchema, CMS_PAGE_ALIAS, footerCmsSchema, homeCmsSchema, HOME_JOB_COMPONENTS,
  HOME_SECTIONS, LEGAL_CMS_PAGES, mediaPathSchema, navigationCmsSchema, preferencesCmsSchema, siteSectionsSchema, STATIC_CMS_PAGES,
  socialMediaCmsSchema, staticPageCmsSchema, type CmsAction, type CmsDocument, type CmsKey, type CmsOverview, type StaticCmsKey } from '@jobsetu/shared';
import type { Types } from 'mongoose';
import { env } from '../config/env';
import { Article, CmsBannerMetric, CmsEntry, Company, DiscoveryEvent, Job, MediaAsset, SystemSetting } from '../models';
import { jobRepository, publicJobFilter } from '../repositories/job.repository';
import { toCompany, toJobListItem, type PopulatedJob } from './mappers';
import { ApiError } from '../utils/api-error';
import { recordAudit, type AuditEntry } from './audit.service';

type Entry = NonNullable<Awaited<ReturnType<typeof findEntry>>>;
const findEntry = (key: CmsKey) => CmsEntry.findOne({ key }).lean();
const schemas = { home: homeCmsSchema, navigation: navigationCmsSchema, footer: footerCmsSchema, branding: brandingCmsSchema, 'social-media': socialMediaCmsSchema, banners: bannerCmsSchema, preferences: preferencesCmsSchema };

function changedFields(before: unknown, after: unknown, prefix = ''): string[] {
  if (JSON.stringify(before) === JSON.stringify(after)) return [];
  if (before && after && typeof before === 'object' && typeof after === 'object' && !Array.isArray(before) && !Array.isArray(after)) {
    const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
    return [...keys].flatMap((key) => changedFields((before as Record<string, unknown>)[key], (after as Record<string, unknown>)[key], prefix ? `${prefix}.${key}` : key));
  }
  return [prefix || 'content'];
}

function actorDTO(actor?: { id?: unknown; email?: string | null } | null) {
  return actor?.id && actor.email ? { id: String(actor.id), email: actor.email } : null;
}

const dto = (key: CmsKey, row?: Entry | null): CmsDocument => ({
  key, state: (row?.state ?? 'draft') as CmsDocument['state'], version: row?.version ?? 0,
  draft: row?.draft ?? null, live: row?.live ?? null, editedAt: row?.editedAt?.toISOString() ?? null,
  createdAt: row?.createdAt?.toISOString() ?? null, updatedAt: row?.updatedAt?.toISOString() ?? null,
  editedBy: actorDTO(row?.editedBy),
  publishedAt: row?.publishedAt?.toISOString() ?? null,
  scheduledAt: row?.scheduledAt?.toISOString() ?? null, scheduleError: row?.scheduleError ?? null,
  reviewNote: row?.reviewNote ?? null,
  publishedVersion: row?.publishedVersion ?? null,
  revisions: (row?.revisions ?? []).map((item) => ({
    id: String(item._id), at: item.at.toISOString(), action: item.action as 'publish' | 'archive', value: item.value,
    editor: actorDTO(item.editor), changedFields: item.changedFields ?? [],
  })),
});
const parseDraft = (key: CmsKey, value: unknown) => (schemas[key as keyof typeof schemas] ?? staticPageCmsSchema).parse(value);

const BASE_SIZE = '/api/v1/media/'.length;
function mediaReferences(value: unknown): string[] {
  if (typeof value === 'string') return mediaPathSchema.safeParse(value).success ? [value.slice(BASE_SIZE)] : [];
  return typeof value === 'object' && value !== null ? Object.values(value).flatMap(mediaReferences) : [];
}
const managedOnly = new Set(['/employer-information', '/editorial-policy', '/cookie-policy']);
export function managedLinks(value: unknown): string[] {
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([key, item]) => key === 'url' && typeof item === 'string' &&
    (managedOnly.has(item) || CMS_PAGE_ALIAS.test(item)) ? [item] : managedLinks(item));
}
export async function unavailableLinks(links: string[]) {
  if (!links.length) return [];
  const rows = await CmsEntry.find({ live: { $ne: null } }).select('key live.slug').lean();
  const current = new Set(rows.flatMap((row) => {
    const slug = (row.live as { slug?: string } | null)?.slug;
    return [`/${row.key}`, ...(slug ? [`/pages/${slug}`] : [])];
  }));
  return [...new Set(links.filter((link) => !current.has(link)))];
}
async function assertUnusedDestinations(id: Types.ObjectId, destinations: string[]) {
  const others = await CmsEntry.find({ _id: { $ne: id }, live: { $ne: null } }).select('live').lean();
  if (others.some((item) => managedLinks(item.live).some((url) => destinations.includes(url)))) {
    throw ApiError.conflict('Update live navigation or banner links to this page before removing its address.');
  }
}

async function validatePublication(key: CmsKey, draft: unknown) {
  if (key === 'social-media' && socialMediaCmsSchema.parse(draft).links.some((link) => link.enabled && !link.url)) {
    throw ApiError.badRequest('Enter an HTTPS URL for each enabled social platform before publishing.');
  }
  if (Object.hasOwn(STATIC_CMS_PAGES, key)) {
    const page = staticPageCmsSchema.parse(draft);
    if (!page.content) throw ApiError.badRequest('Enter the page content before publishing.');
    if (LEGAL_CMS_PAGES.includes(key as StaticCmsKey) && !page.ownerReviewed) {
      throw ApiError.badRequest('Record the site owner’s review before publishing this policy.');
    }
  }
  if (key === 'home') {
    const { sections } = homeCmsSchema.parse(draft);
    const jobs = [...new Set(sections.filter((row) => row.enabled && row.source === 'manual' && HOME_JOB_COMPONENTS.includes(row.type)).flatMap((row) => row.items))];
    const companies = [...new Set(sections.filter((row) => row.enabled && row.source === 'manual' && row.type === 'companies').flatMap((row) => row.items))];
    const [jobCount, companyCount] = await Promise.all([
      jobs.length ? Job.countDocuments({ ...publicJobFilter(), slug: { $in: jobs } }) : 0,
      companies.length ? Company.countDocuments({ slug: { $in: companies } }) : 0,
    ]);
    if (jobCount !== jobs.length || companyCount !== companies.length) throw ApiError.badRequest('Remove unavailable jobs or companies from the manual selections before publishing.');
  }
  if (key === 'banners') {
    const { items } = bannerCmsSchema.parse(draft);
    for (const item of items.filter(row => row.active && row.type === 'promotion' && row.entitySlug)) {
      const available = item.promotionKind === 'sponsored_job' ? await Job.exists({ ...publicJobFilter(), slug: item.entitySlug })
        : item.promotionKind === 'featured_company' ? await Company.exists({ slug: item.entitySlug }) : true;
      if (!available) throw ApiError.badRequest('Choose a public listing for this promotion.');
    }
  }
  const ids = [...new Set(mediaReferences(draft))];
  const broken = await unavailableLinks(managedLinks(draft));
  if (broken.length) throw ApiError.badRequest('Publish the destination page before linking to it.', broken.map((link) => ({ path: 'destination', message: link })));
  if (ids.length && await MediaAsset.countDocuments({ _id: { $in: ids }, retiredAt: null }) !== ids.length) {
    throw ApiError.badRequest('A selected media asset is unavailable. Upload or choose another asset.');
  }
}

export const cmsService = {
  async get(key: CmsKey) { return dto(key, await findEntry(key)); },

  async save(key: CmsKey, version: number, value: unknown, actor: AuditEntry['actor'], context?: AuditEntry['context']) {
    const draft = parseDraft(key, value);
    const before = await CmsEntry.findOne({ key, version }).select('draft').lean();
    if (!before && version !== 0) throw ApiError.conflict('This document changed. Reload it before saving.');
    const fields = changedFields(before?.draft ?? null, draft);
    const update = { $set: { draft, state: 'draft', editedAt: new Date(), editedBy: { id: actor.id, email: actor.email }, scheduledAt: null, scheduleError: null, scheduleAttempts: 0 }, $inc: { version: 1 } };
    let row: Entry | null;
    try {
      row = await CmsEntry.findOneAndUpdate({ key, version }, update, { new: true, upsert: version === 0, setDefaultsOnInsert: false }).lean();
    } catch (error) {
      if ((error as { code?: number }).code === 11000) throw ApiError.conflict('This document changed. Reload it before saving.');
      throw error;
    }
    if (!row) throw ApiError.conflict('This document changed. Reload it before saving.');
    await recordAudit({ actor, action: 'cms.save_draft', resource: { type: 'SystemSetting', id: row._id }, changes: { before: { fields: fields }, after: { fields } }, metadata: { key, version: row.version }, context });
    return dto(key, row);
  },

  async action(key: CmsKey, { version, action, revisionId, note, scheduledAt }: CmsAction, actor: AuditEntry['actor'], context?: AuditEntry['context']) {
    const row = await findEntry(key);
    if (!row || row.version !== version) throw ApiError.conflict('This document changed. Reload it before continuing.');
    const transitions: Record<CmsAction['action'], string[]> = {
      review: ['draft', 'changes_requested', 'rejected'], approve: ['review'], reopen: ['review', 'approved'], reject: ['review'], publish: ['approved'],
      archive: ['draft', 'review', 'changes_requested', 'approved', 'rejected', 'published'], restore: ['draft', 'review', 'changes_requested', 'approved', 'rejected', 'published', 'archived'],
      schedule: ['approved'], cancel_schedule: ['approved'],
    };
    if (!transitions[action].includes(row.state) || (action === 'archive' && !row.live)) throw ApiError.conflict('This action is unavailable for the current document.');
    const states: Record<CmsAction['action'], CmsDocument['state']> = {
      review: 'review', approve: 'approved', reopen: 'changes_requested', reject: 'rejected', publish: 'published', archive: 'archived', restore: 'draft',
      schedule: 'approved', cancel_schedule: 'approved',
    };
    const now = new Date();
    const set: Record<string, unknown> = { state: states[action], editedAt: now, editedBy: { id: actor.id, email: actor.email } };
    if (action === 'review') set.reviewNote = '';
    if (action === 'reopen' || action === 'reject') set.reviewNote = note;
    if (action === 'schedule') {
      const at = scheduledAt ? new Date(scheduledAt) : null;
      if (!at || at <= now) throw ApiError.badRequest('Choose a future publication date and time.');
      if (!row.draft) throw ApiError.conflict('Save and approve a draft before scheduling it.');
      set.scheduledAt = at;
      set.scheduleError = '';
      set.scheduleAttempts = 0;
    }
    if (action === 'cancel_schedule') {
      if (!row.scheduledAt) throw ApiError.conflict('This document has no scheduled publication.');
      set.scheduledAt = null;
      set.scheduleError = '';
      set.scheduleAttempts = 0;
    }
    if (action === 'publish') {
      if (row.scheduledAt && row.scheduledAt > now) throw ApiError.conflict('Cancel or wait for the scheduled publication before publishing now.');
      const draft = parseDraft(key, row.draft);
      await validatePublication(key, draft);
      if (Object.hasOwn(STATIC_CMS_PAGES, key)) {
        const oldSlug = staticPageCmsSchema.safeParse(row.live).data?.slug;
        const newSlug = staticPageCmsSchema.parse(draft).slug;
        if (oldSlug && oldSlug !== newSlug) await assertUnusedDestinations(row._id, [`/pages/${oldSlug}`]);
      }
      set.live = draft;
      set.publishedAt = now;
      set.publishedVersion = version + 1;
      set.scheduledAt = null;
      set.scheduleError = '';
    }
    if (action === 'archive') {
      if (Object.hasOwn(STATIC_CMS_PAGES, key)) {
        const page = staticPageCmsSchema.safeParse(row.live).data;
        const destinations = [`/${key}`, ...(page?.slug ? [`/pages/${page.slug}`] : [])];
        await assertUnusedDestinations(row._id, destinations);
      }
      set.live = null;
      set.publishedAt = null;
      set.publishedVersion = null;
      set.scheduledAt = null;
    }
    if (action === 'restore') {
      const revision = row.revisions?.find((item) => String(item._id) === revisionId);
      if (!revision) throw ApiError.notFound('Revision');
      set.draft = parseDraft(key, revision.value);
    }
    const snapshot = action === 'publish' || action === 'archive' ? {
      $push: { revisions: { $each: [{ value: action === 'publish' ? row.draft : row.live, at: now, action,
        editor: { id: actor.id, email: actor.email }, changedFields: action === 'publish' ? changedFields(row.live, row.draft) : [] }], $position: 0, $slice: 20 } },
    } : {};
    const updated = await CmsEntry.findOneAndUpdate({ _id: row._id, version }, { $set: set, $inc: { version: 1 }, ...snapshot }, { new: true }).lean();
    if (!updated) throw ApiError.conflict('This document changed. Reload it before continuing.');
    await recordAudit({ actor, action: `cms.${action}`, resource: { type: 'SystemSetting', id: row._id },
      changes: { before: { state: row.state, fields: action === 'publish' ? changedFields(row.live, row.draft) : [] }, after: { state: updated.state, fields: action === 'publish' ? changedFields(row.live, row.draft) : [] } }, metadata: { key, revisionId, note, scheduledAt }, context });
    return dto(key, updated);
  },

  async publishDue(now = new Date(), limit = 50) {
    const due = await CmsEntry.find({ state: 'approved', scheduledAt: { $ne: null, $lte: now } }).sort({ scheduledAt: 1, _id: 1 }).limit(limit).lean();
    let published = 0;
    for (const row of due) {
      const actor = row.editedBy;
      try {
        const draft = parseDraft(row.key as CmsKey, row.draft);
        await validatePublication(row.key as CmsKey, draft);
        const oldSlug = row.key !== 'home' && row.key !== 'navigation' && row.key !== 'footer' && row.key !== 'branding' && row.key !== 'social-media' && row.key !== 'banners' && row.key !== 'preferences'
          ? staticPageCmsSchema.safeParse(row.live).data?.slug : undefined;
        const newSlug = row.key !== 'home' && row.key !== 'navigation' && row.key !== 'footer' && row.key !== 'branding' && row.key !== 'social-media' && row.key !== 'banners' && row.key !== 'preferences'
          ? staticPageCmsSchema.parse(draft).slug : undefined;
        if (oldSlug && oldSlug !== newSlug) await assertUnusedDestinations(row._id, [`/pages/${oldSlug}`]);
        const snapshot = row.live ? { value: row.live, at: now, action: 'publish', editor: actor, changedFields: changedFields(row.live, draft) } : null;
        const update = await CmsEntry.updateOne({ _id: row._id, state: 'approved', version: row.version, scheduledAt: { $lte: now } }, {
          $set: { live: draft, publishedAt: now, publishedVersion: row.version + 1, state: 'published', scheduledAt: null, scheduleError: '', scheduleAttempts: 0 },
          $inc: { version: 1 }, ...(snapshot ? { $push: { revisions: { $each: [snapshot], $position: 0, $slice: 20 } } } : {}),
        });
        if (update.modifiedCount) {
          published++;
          if (actor?.id && actor.email) await recordAudit({ actor: { kind: 'Admin', id: String(actor.id), email: actor.email }, action: 'cms.publish_scheduled', resource: { type: 'SystemSetting', id: row._id }, changes: { after: { state: 'published', fields: changedFields(row.live, draft) } }, metadata: { key: row.key, scheduledAt: row.scheduledAt?.toISOString() } });
        }
      } catch (error) {
        const attempts = (row.scheduleAttempts ?? 0) + 1;
        const message = error instanceof Error ? error.message.slice(0, 500) : 'Scheduled publication failed.';
        await CmsEntry.updateOne({ _id: row._id, state: 'approved', version: row.version, scheduledAt: { $lte: now } }, {
          $set: { scheduleError: message, ...(attempts >= 5 ? { scheduledAt: null } : {}) }, $inc: { scheduleAttempts: 1 },
        });
        if (attempts >= 5 && actor?.id && actor.email) await recordAudit({ actor: { kind: 'Admin', id: String(actor.id), email: actor.email }, action: 'cms.scheduled_publish_failed', resource: { type: 'SystemSetting', id: row._id }, changes: { after: { attempts, error: message } }, metadata: { key: row.key } });
      }
    }
    return { checked: due.length, published };
  },

  async publicValues(): Promise<Record<string, unknown>> {
    const rows = await CmsEntry.find({ live: { $ne: null } }).select('key live publishedAt').lean();
    const banners = bannerCmsSchema.safeParse(rows.find(row => row.key === 'banners')?.live).data;
    const promotedJobs = banners?.items.filter(item => item.promotionKind === 'sponsored_job' && item.entitySlug).map(item => item.entitySlug!) ?? [];
    const promotedCompanies = banners?.items.filter(item => item.promotionKind === 'featured_company' && item.entitySlug).map(item => item.entitySlug!) ?? [];
    const [jobs, companies] = await Promise.all([
      promotedJobs.length ? Job.distinct('slug', { ...publicJobFilter(), slug: { $in: promotedJobs } }) : [],
      promotedCompanies.length ? Company.distinct('slug', { slug: { $in: promotedCompanies } }) : [],
    ]);
    const liveJobs = new Set(jobs);
    const liveCompanies = new Set(companies);
    return Object.fromEntries(rows.flatMap(r => {
      if (r.key === 'social-media') {
        const social = socialMediaCmsSchema.safeParse(r.live).data;
        if (!social) return [];
        return [['cms.social-media', { ...social, links: social.links.filter((link) => link.enabled && link.url).sort((a, b) => a.order - b.order) }],
          ['cms.social-media.publishedAt', r.publishedAt?.toISOString() ?? null]];
      }
      const value = r.key === 'banners' && banners ? { ...banners, items: banners.items.filter(item =>
        item.promotionKind === 'sponsored_job' ? Boolean(item.entitySlug && liveJobs.has(item.entitySlug)) :
          item.promotionKind === 'featured_company' ? Boolean(item.entitySlug && liveCompanies.has(item.entitySlug)) : true) } : r.live;
      return [[`cms.${r.key}`, value], [`cms.${r.key}.publishedAt`, r.publishedAt?.toISOString() ?? null]];
    }));
  },

  async selection(jobs: string[], companies: string[]) {
    const [jobRows, companyRows] = await Promise.all([
      jobs.length ? jobRepository.findMany({ ...publicJobFilter(), slug: { $in: jobs } }, { _id: 1 }, 0, 12, false) : [],
      companies.length ? Company.find({ slug: { $in: companies } }).select('slug name logo type isVerified website description industry size headquarters foundedYear').lean() : [],
    ]);
    const companyCounts = companyRows.length ? await jobRepository.countOpenBy('company', undefined, { company: { $in: companyRows.map((row) => row._id) } }) : new Map();
    const byJobSlug = new Map((jobRows as unknown as PopulatedJob[]).filter((row) => row.company).map((row) => [row.slug, toJobListItem(row)]));
    const byCompanySlug = new Map(companyRows.map((row) => [row.slug, toCompany(row, companyCounts.get(String(row._id)) ?? 0)]));
    return { jobs: jobs.flatMap((slug) => byJobSlug.get(slug) ?? []), companies: companies.flatMap((slug) => byCompanySlug.get(slug) ?? []) };
  },

  async recordBanner(id: string, event: 'impression' | 'click' | 'landing' | 'referral', path?: string) {
    const config = bannerCmsSchema.safeParse((await CmsEntry.findOne({ key: 'banners' }).select('live').lean())?.live).data;
    const item = config?.items.find(row => row.id === id && bannerIsActive(row));
    if (!item || (event === 'click' && !item.cta && !item.entitySlug) || (['landing','referral'].includes(event) && item.type !== 'promotion')) return;
    if (event === 'landing' || event === 'referral') {
      const expected = item.promotionKind === 'sponsored_job' ? `/jobs/${item.entitySlug}` :
        item.promotionKind === 'featured_company' ? `/companies/${item.entitySlug}` : item.cta?.url;
      if (!expected?.startsWith('/') || path !== new URL(expected, env.WEB_APP_URL).pathname) return;
    }
    const prefs = preferencesCmsSchema.safeParse((await CmsEntry.findOne({ key: 'preferences' }).select('live').lean())?.live).data;
    if (prefs?.features.websiteAnalytics === false || prefs?.features.promotions === false) return;
    const field = { click: 'clicks', impression: 'impressions', landing: 'landings', referral: 'referrals' }[event];
    const inc = { $inc: { [field]: 1 } };
    try { await CmsBannerMetric.updateOne({ _id: id }, inc, { upsert: true, setDefaultsOnInsert: false }); }
    catch (error) {
      if ((error as { code?: number }).code !== 11000) throw error;
      await CmsBannerMetric.updateOne({ _id: id }, inc);
    }
  },

  async overview(includeSite: boolean): Promise<CmsOverview> {
    const now = new Date();
    const [stateCounts, recent, missingSeo, rows, counts, entries, legacy] = await Promise.all([
      Article.aggregate<{ _id: string; n: number }>([
        { $group: { _id: { $cond: [{ $and: [{ $eq: ['$status', 'published'] }, { $gt: ['$publishedAt', now] }] }, 'scheduled', '$status'] }, n: { $sum: 1 } } },
      ]),
      Article.find().sort({ updatedAt: -1, _id: -1 }).limit(8).select('title updatedAt').lean(),
      Article.countDocuments({ status: 'published', $or: [{ 'seo.metaDescription': { $in: ['', null] } }, { 'seo.metaTitle': { $in: ['', null] } }] }),
      Article.aggregate<{ count: number }>([
        { $match: { status: 'published', 'coverImage.url': /^\/api\/v1\/media\/[a-f0-9]{24}$/ } },
        { $project: { asset: { $toObjectId: { $substrBytes: ['$coverImage.url', BASE_SIZE, 24] } } } },
        { $lookup: { from: MediaAsset.collection.name, localField: 'asset', foreignField: '_id', as: 'matches' } },
        { $match: { 'matches.0': { $exists: false } } }, { $count: 'count' },
      ]),
      DiscoveryEvent.aggregate<{ _id: Types.ObjectId; opens: number; title: string }>([
        { $match: { kind: 'article_open', at: { $gte: new Date(Date.now() - 30 * 86_400_000) } } },
        { $group: { _id: '$target', opens: { $sum: 1 } } }, { $sort: { opens: -1, _id: 1 } },
        { $lookup: { from: Article.collection.name, localField: '_id', foreignField: '_id', as: 'article' } },
        { $unwind: '$article' }, { $match: { 'article.isDeleted': false } }, { $limit: 8 },
        { $project: { opens: 1, title: '$article.title' } },
      ]),
      includeSite ? CmsEntry.find().select('key state live editedAt').lean() : [],
      includeSite ? SystemSetting.findOne({ key: 'site.home_sections' }).select('value').lean() : null,
    ]);
    const state = new Map(stateCounts.map((r) => [r._id, r.n]));
    const home = homeCmsSchema.safeParse(entries.find((r) => r.key === 'home')?.live).data;
    const banners = bannerCmsSchema.safeParse(entries.find((r) => r.key === 'banners')?.live).data;
    const prefs = preferencesCmsSchema.safeParse(entries.find((r) => r.key === 'preferences')?.live).data;
    const legacyBanner = includeSite && !banners ? await SystemSetting.findOne({ key: 'site.announcement' }).select('value').lean() : null;
    const metricRows = banners?.items.length ? await CmsBannerMetric.find({ _id: { $in: banners.items.map((row) => row.id) } }).lean() : [];
    const metricsById = new Map(metricRows.map((item) => [item._id, item]));
    const site = includeSite ? {
      awaitingReview: entries.filter((r) => r.state === 'review').length,
      activeBanners: prefs?.features.promotions === false ? 0 : (banners?.items.filter((r) => bannerIsActive(r)).length ??
        (typeof legacyBanner?.value === 'string' && legacyBanner.value.trim() ? 1 : 0)),
      homepageSections: home?.sections.filter((r) => r.enabled).length ?? (siteSectionsSchema.safeParse(legacy?.value).data ?? HOME_SECTIONS).length,
      edited: entries.filter((r) => r.editedAt != null).map((r) => ({ key: r.key as CmsKey, at: r.editedAt!.toISOString() })).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 6),
      bannerPerformance: (banners?.items ?? []).flatMap((item) => {
        const metrics = metricsById.get(item.id);
        return [{ id: item.id, title: item.campaign || item.title, impressions: metrics?.impressions ?? 0, clicks: metrics?.clicks ?? 0,
          landings: metrics?.landings ?? 0, referrals: metrics?.referrals ?? 0 }];
      }).sort((a, b) => b.impressions - a.impressions),
      brokenInternal: await unavailableLinks(entries.flatMap((entry) => managedLinks(entry.live))),
    } : undefined;
    return {
      articles: { published: state.get('published') ?? 0, draft: state.get('draft') ?? 0, scheduled: state.get('scheduled') ?? 0,
        archived: state.get('archived') ?? 0, waitingReview: state.get('review') ?? 0 },
      recent: recent.map((r) => ({ id: String(r._id), title: r.title, updatedAt: r.updatedAt.toISOString() })),
      performance: counts.map((r) => ({ id: String(r._id), title: r.title, opens: r.opens })),
      missingSeo, brokenMedia: rows[0]?.count ?? 0,
      ...(site && { site }),
    };
  },
};
