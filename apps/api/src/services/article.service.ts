import type { AdminArticleDTO, ArticleDetailDTO, ArticleListQuery, ArticleSummaryDTO, ArticleUpdateInput, ContentStatus, articleCreateSchema } from '@jobsetu/shared';
import { randomBytes } from 'node:crypto';
import type { Types } from 'mongoose';
import type { z } from 'zod';
import { logger } from '../config/logger';
import { Article, Company, Job, type ArticleDocument } from '../models';
import { publicJobFilter } from '../repositories/job.repository';
import { ApiError } from '../utils/api-error';
import { buildPagination, skipFor } from '../utils/pagination';
import { hasPermission } from '../utils/permissions';
import { escapeRegex, slugify } from '../utils/strings';
import { recordAudit, type AuditEntry } from './audit.service';
import { recordSlugChange } from './seo/redirects';

const WORDS_PER_MINUTE = 200;

interface ArticleRow {
  _id: Types.ObjectId;
  title: string;
  slug: string;
  excerpt?: string | null;
  content: string;
  category: string;
  tags: string[];
  status: ContentStatus;
  publishedAt?: Date | null;
  coverImage?: { url: string; publicId: string } | null;
  views: number;
  seo?: { metaTitle?: string | null; metaDescription?: string | null; noindex?: boolean; canonicalUrl?: string | null; socialImage?: string | null } | null;
  bodyFormat?: 'plain' | 'markdown';
  coverAlt?: string;
  authorName?: string | null;
  officialSourceUrl?: string | null;
  relatedJobs?: Types.ObjectId[];
  relatedCompanies?: Types.ObjectId[];
  revisions?: { _id: Types.ObjectId; at: Date }[];
  createdAt: Date;
  updatedAt: Date;
}

/** Paragraphs are separated by one or more blank lines. Nothing here interprets markup; the text is shown as text. */
const paragraphsOf = (content: string) =>
  content
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);

const readMinutesOf = (content: string) => Math.max(1, Math.round(content.split(/\s+/).filter(Boolean).length / WORDS_PER_MINUTE));

function summaryOf(a: ArticleRow): ArticleSummaryDTO {
  return {
    id: String(a._id),
    slug: a.slug,
    title: a.title,
    excerpt: a.excerpt ?? null,
    category: a.category,
    tags: a.tags ?? [],
    coverImageUrl: a.coverImage?.url ?? null,
    publishedAt: new Date(a.publishedAt ?? a.createdAt).toISOString(),
    readMinutes: readMinutesOf(a.content),
  };
}

function detailOf(a: ArticleRow): ArticleDetailDTO {
  return {
    ...summaryOf(a),
    paragraphs: paragraphsOf(a.content),
    ...(a.bodyFormat === 'markdown' && { markdown: a.content }),
    coverAlt: a.coverAlt ?? '',
    authorName: a.authorName ?? null,
    officialSourceUrl: a.officialSourceUrl ?? null,
    views: a.views ?? 0,
    seo: a.seo
      ? { metaTitle: a.seo.metaTitle ?? null, metaDescription: a.seo.metaDescription ?? null, noindex: Boolean(a.seo.noindex), canonicalUrl: a.seo.canonicalUrl ?? null,
        ...(a.seo.socialImage && { socialImage: a.seo.socialImage }) }
      : null,
  };
}

function adminOf(a: ArticleRow): AdminArticleDTO {
  return {
    ...detailOf(a),
    status: a.status,
    publishAt: a.publishedAt?.toISOString() ?? null,
    revisions: (a.revisions ?? []).map((entry) => ({ id: String(entry._id), at: entry.at.toISOString() })),
    createdAt: new Date(a.createdAt).toISOString(),
    updatedAt: new Date(a.updatedAt).toISOString(),
  };
}

/** Slugs are readable and unique. A short random suffix means two articles with the same title never collide. */
const newSlug = (title: string) => {
  const base = slugify(title).slice(0, 110).replace(/-+$/, '') || 'article';
  return `${base}-${randomBytes(3).toString('hex')}`;
};

/** A status change to published needs the publish permission. Everything else needs the action's own permission. */
export function assertCanSetStatus(perms: string[], status: ContentStatus) {
  if ((status === 'published' || status === 'approved') && !hasPermission(perms, 'article:publish')) {
    throw ApiError.forbidden('Your role cannot publish articles. Save as a draft for an editor-in-chief to publish.');
  }
}

type ArticleActor = { id: string; email: string; perms: string[] };
function snapshot(doc: ArticleDocument) {
  const row = doc.toObject();
  const { title, slug, excerpt, content, bodyFormat, coverImage, coverAlt, authorName, officialSourceUrl, category, tags,
    status, publishedAt, relatedJobs, relatedCompanies, seo } = row;
  return { title, slug, excerpt, content, bodyFormat, coverImage, coverAlt, authorName, officialSourceUrl, category, tags,
    status, publishedAt, relatedJobs, relatedCompanies, seo };
}

async function relatedLinks(row: ArticleRow, publicOnly: boolean) {
  const [jobs, companies] = await Promise.all([
    row.relatedJobs?.length ? Job.find({ _id: { $in: row.relatedJobs }, ...(publicOnly && publicJobFilter()) }).select('title slug').lean() : [],
    row.relatedCompanies?.length ? Company.find({ _id: { $in: row.relatedCompanies } }).select('name slug').lean() : [],
  ]);
  const jobById = new Map(jobs.map((item) => [String(item._id), { title: item.title, slug: item.slug }]));
  const companyById = new Map(companies.map((item) => [String(item._id), { name: item.name, slug: item.slug }]));
  return { relatedJobs: (row.relatedJobs ?? []).flatMap((id) => jobById.get(String(id)) ?? []),
    relatedCompanies: (row.relatedCompanies ?? []).flatMap((id) => companyById.get(String(id)) ?? []) };
}

async function relatedIds(input: { relatedJobSlugs?: string[]; relatedCompanySlugs?: string[] }) {
  const jobs = [...new Set(input.relatedJobSlugs ?? [])];
  const companies = [...new Set(input.relatedCompanySlugs ?? [])];
  const [jobRows, companyRows] = await Promise.all([
    jobs.length ? Job.find({ slug: { $in: jobs } }).select('slug').lean() : [],
    companies.length ? Company.find({ slug: { $in: companies } }).select('slug').lean() : [],
  ]);
  if (jobs.length !== jobRows.length || companies.length !== companyRows.length) throw ApiError.badRequest('Check that each related job or company slug exists.');
  const jobIds = new Map(jobRows.map((item) => [item.slug, item._id]));
  const companyIds = new Map(companyRows.map((item) => [item.slug, item._id]));
  return { ...(input.relatedJobSlugs && { relatedJobs: jobs.map((slug) => jobIds.get(slug)!) }),
    ...(input.relatedCompanySlugs && { relatedCompanies: companies.map((slug) => companyIds.get(slug)!) }) };
}

async function saveVersion(doc: ArticleDocument, previous: ReturnType<typeof snapshot>) {
  doc.revisions = [{ at: new Date(), value: previous }, ...(doc.revisions ?? [])].slice(0, 10) as typeof doc.revisions;
  try { await doc.save(); }
  catch (error) {
    if ((error as { name?: string }).name === 'VersionError') throw ApiError.conflict('This article was edited elsewhere. Reload before applying changes.');
    throw error;
  }
  if (doc.slug !== previous.slug) await recordSlugChange('article', previous.slug, doc.slug);
}

export const articleService = {
  /** Public listing. Only published articles whose publish date has passed. */
  async listPublic(query: ArticleListQuery) {
    const now = new Date();
    const filter: Record<string, unknown> = { status: 'published', publishedAt: { $lte: now } };
    if (query.category) filter.category = query.category;
    if (query.q) {
      const re = new RegExp(escapeRegex(query.q), 'i');
      filter.$or = [{ title: re }, { excerpt: re }, { tags: re }];
    }
    const [rows, total] = await Promise.all([
      Article.find(filter)
        .sort({ publishedAt: -1, _id: -1 })
        .skip(skipFor(query.page, query.limit))
        .limit(query.limit)
        .lean<ArticleRow[]>(),
      Article.countDocuments(filter),
    ]);
    return { items: rows.map(summaryOf), pagination: buildPagination(query.page, query.limit, total) };
  },

  /** Public detail. Drafts, archived and not-yet-due articles look exactly like missing ones. */
  async getPublic(slug: string, countView = true): Promise<ArticleDetailDTO> {
    const row = await Article.findOne({ slug, status: 'published', publishedAt: { $lte: new Date() } }).lean<ArticleRow>();
    if (!row) throw ApiError.notFound('Article');
    // Counter is informational. A failed increment must not fail the page.
    if (countView) Article.updateOne({ _id: row._id }, { $inc: { views: 1 } }, { timestamps: false }).catch((err: unknown) => logger.warn({ err, slug }, 'Failed to count article view'));
    return { ...detailOf(row), ...await relatedLinks(row, true) };
  },

  async listAdmin(query: ArticleListQuery & { status?: ContentStatus | 'scheduled' }) {
    const filter: Record<string, unknown> = {};
    if (query.status) filter.status = query.status === 'scheduled' ? 'published' : query.status;
    if (query.status === 'scheduled' || query.status === 'published') filter.publishedAt = query.status === 'scheduled' ? { $gt: new Date() } : { $lte: new Date() };
    if (query.category) filter.category = query.category;
    if (query.q) {
      const re = new RegExp(escapeRegex(query.q), 'i');
      filter.$or = [{ title: re }, { slug: re }];
    }
    const [rows, total] = await Promise.all([
      Article.find(filter).select('-revisions').sort({ updatedAt: -1, _id: -1 }).skip(skipFor(query.page, query.limit)).limit(query.limit).lean<ArticleRow[]>(),
      Article.countDocuments(filter),
    ]);
    return { items: rows.map(adminOf), pagination: buildPagination(query.page, query.limit, total) };
  },

  async getAdmin(id: string): Promise<AdminArticleDTO> {
    const row = await Article.findById(id).select('-revisions.value').lean<ArticleRow>();
    if (!row) throw ApiError.notFound('Article');
    return { ...adminOf(row), ...await relatedLinks(row, false) };
  },

  async create(input: z.output<typeof articleCreateSchema>, actor: ArticleActor, context?: AuditEntry['context'], id?: Types.ObjectId) {
    assertCanSetStatus(actor.perms, input.status ?? 'draft');
    if (input.status && input.status !== 'draft' && input.status !== 'published') throw ApiError.conflict('Create a draft before starting editorial review.');
    const references = await relatedIds(input);
    const doc = await Article.create({
      ...(id && { _id: id }),
      title: input.title,
      slug: input.slug ?? newSlug(input.title),
      excerpt: input.excerpt ?? null,
      content: input.content,
      bodyFormat: input.bodyFormat ?? 'plain',
      coverAlt: input.coverAlt ?? '',
      authorName: input.authorName ?? null,
      officialSourceUrl: input.officialSourceUrl ?? null,
      ...references,
      category: input.category,
      tags: input.tags ?? [],
      status: input.status ?? 'draft',
      // A future publishAt keeps a published article hidden until that time (the public list filters on publishedAt).
      publishedAt: input.publishAt ?? null,
      coverImage: input.coverImageUrl ? { url: input.coverImageUrl, publicId: input.coverImagePublicId ?? 'external' } : null,
      seo: input.seo ?? null,
      author: actor.id,
    });
    await recordAudit({
      actor: { kind: 'Admin', id: actor.id, email: actor.email },
      action: 'article.create',
      resource: { type: 'Article', id: doc._id },
      changes: { after: { title: doc.title, status: doc.status, category: doc.category } },
      context,
    });
    return this.getAdmin(String(doc._id));
  },

  async update(id: string, input: ArticleUpdateInput, actor: ArticleActor, context?: AuditEntry['context']) {
    const doc = await Article.findById(id);
    if (!doc) throw ApiError.notFound('Article');
    if (input.expectedUpdatedAt && doc.updatedAt.toISOString() !== input.expectedUpdatedAt) throw ApiError.conflict('This article was edited elsewhere. Reload before saving.');
    if (doc.status === 'published') assertCanSetStatus(actor.perms, 'published');
    if (input.status && input.status !== doc.status) {
      assertCanSetStatus(actor.perms, input.status);
      const valid: Record<ContentStatus, ContentStatus[]> = {
        draft: ['review', 'published', 'archived'],
        review: ['draft', 'approved', 'archived'],
        approved: ['draft', 'published', 'archived'],
        published: ['draft', 'archived'],
        archived: ['draft', 'published'],
      };
      if (!valid[doc.status].includes(input.status)) throw ApiError.conflict('This article cannot move directly to that status.');
    }
    const previous = snapshot(doc);
    const before: Record<string, unknown> = {};
    const after: Record<string, unknown> = {};
    if (input.publishAt !== undefined) {
      const next = input.publishAt ?? null;
      const current = doc.publishedAt ?? null;
      if (JSON.stringify(current) !== JSON.stringify(next)) {
        if (doc.status === 'published' || doc.status === 'approved' || input.status === 'published') assertCanSetStatus(actor.perms, 'published');
        before.publishedAt = current;
        after.publishedAt = next;
        doc.set('publishedAt', next);
      }
    }
    const references = await relatedIds(input);
    for (const [key, value] of Object.entries({ ...input, ...references })) {
      if (['coverImageUrl', 'coverImagePublicId', 'publishAt', 'relatedJobSlugs', 'relatedCompanySlugs', 'expectedUpdatedAt'].includes(key)) continue;
      const current = (doc as unknown as Record<string, unknown>)[key];
      if (JSON.stringify(current ?? null) === JSON.stringify(value ?? null)) continue;
      before[key] = current ?? null;
      after[key] = value ?? null;
      doc.set(key, value);
    }
    if (input.coverImageUrl !== undefined) {
      const next = input.coverImageUrl ? { url: input.coverImageUrl, publicId: input.coverImagePublicId ?? 'external' } : null;
      before.coverImage = doc.coverImage?.url ?? null;
      after.coverImage = next?.url ?? null;
      doc.set('coverImage', next);
    }
    if (Object.keys(after).length === 0) return this.getAdmin(id);
    if (previous.status === 'review' || previous.status === 'approved') {
      const contentChanged = Object.keys(after).some((key) => key !== 'status' && key !== 'publishedAt');
      if (contentChanged && input.status !== 'draft') throw ApiError.conflict('Return the article to draft before changing reviewed content.');
    }
    await saveVersion(doc, previous);
    await recordAudit({
      actor: { kind: 'Admin', id: actor.id, email: actor.email },
      action: input.status === 'published' && before.status !== undefined ? 'article.publish' : 'article.update',
      resource: { type: 'Article', id: doc._id },
      changes: { before, after },
      context,
    });
    return this.getAdmin(id);
  },

  async restoreRevision(id: string, revisionId: string, actor: ArticleActor, context?: AuditEntry['context']) {
    const doc = await Article.findById(id);
    if (!doc) throw ApiError.notFound('Article');
    const revision = doc.revisions?.find((item) => String(item._id) === revisionId);
    if (!revision) throw ApiError.notFound('Article revision');
    const previous = snapshot(doc);
    if (doc.status === 'published') assertCanSetStatus(actor.perms, 'published');
    if (doc.status === 'review' || doc.status === 'approved') throw ApiError.conflict('Return the article to draft before restoring a revision.');
    doc.set({ ...(revision.value as ReturnType<typeof snapshot>), status: 'draft', publishedAt: null });
    await saveVersion(doc, previous);
    await recordAudit({ actor: { kind: 'Admin', id: actor.id, email: actor.email }, action: 'article.restore_revision',
      resource: { type: 'Article', id }, metadata: { revisionId }, context });
    return this.getAdmin(id);
  },

  /** Soft delete: the article disappears from the site and its history stays in the database. */
  async remove(id: string, actor: { id: string; email: string }, context?: AuditEntry['context']) {
    const doc = await Article.findById(id);
    if (!doc) throw ApiError.notFound('Article');
    await doc.softDelete(actor.id);
    await recordAudit({
      actor: { kind: 'Admin', id: actor.id, email: actor.email },
      action: 'article.delete',
      resource: { type: 'Article', id: doc._id },
      changes: { before: { title: doc.title, status: doc.status } },
      context,
    });
  },
};
