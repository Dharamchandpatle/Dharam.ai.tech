import type { AdminArticleDTO, ArticleCreateInput, ArticleDetailDTO, ArticleListQuery, ArticleSummaryDTO, ArticleUpdateInput } from '@jobsetu/shared';
import { randomBytes } from 'node:crypto';
import type { Types } from 'mongoose';
import { logger } from '../config/logger';
import { Article } from '../models';
import { ApiError } from '../utils/api-error';
import { buildPagination, skipFor } from '../utils/pagination';
import { hasPermission } from '../utils/permissions';
import { escapeRegex, slugify } from '../utils/strings';
import { recordAudit, type AuditEntry } from './audit.service';

const WORDS_PER_MINUTE = 200;

interface ArticleRow {
  _id: Types.ObjectId;
  title: string;
  slug: string;
  excerpt?: string | null;
  content: string;
  category: string;
  tags: string[];
  status: 'draft' | 'published' | 'archived';
  publishedAt?: Date | null;
  coverImage?: { url: string; publicId: string } | null;
  views: number;
  seo?: { metaTitle?: string | null; metaDescription?: string | null; noindex?: boolean; canonicalUrl?: string | null } | null;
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
    views: a.views ?? 0,
    seo: a.seo
      ? { metaTitle: a.seo.metaTitle ?? null, metaDescription: a.seo.metaDescription ?? null, noindex: Boolean(a.seo.noindex), canonicalUrl: a.seo.canonicalUrl ?? null }
      : null,
  };
}

function adminOf(a: ArticleRow): AdminArticleDTO {
  return {
    ...detailOf(a),
    status: a.status,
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
export function assertCanSetStatus(perms: string[], status: 'draft' | 'published' | 'archived') {
  if (status === 'published' && !hasPermission(perms, 'article:publish')) {
    throw ApiError.forbidden('Your role cannot publish articles. Save as a draft for an editor-in-chief to publish.');
  }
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
  async getPublic(slug: string): Promise<ArticleDetailDTO> {
    const row = await Article.findOne({ slug, status: 'published', publishedAt: { $lte: new Date() } }).lean<ArticleRow>();
    if (!row) throw ApiError.notFound('Article');
    // Counter is informational. A failed increment must not fail the page.
    Article.updateOne({ _id: row._id }, { $inc: { views: 1 } }).catch((err: unknown) => logger.warn({ err, slug }, 'Failed to count article view'));
    return detailOf(row);
  },

  async listAdmin(query: ArticleListQuery & { status?: 'draft' | 'published' | 'archived' }) {
    const filter: Record<string, unknown> = {};
    if (query.status) filter.status = query.status;
    if (query.category) filter.category = query.category;
    if (query.q) {
      const re = new RegExp(escapeRegex(query.q), 'i');
      filter.$or = [{ title: re }, { slug: re }];
    }
    const [rows, total] = await Promise.all([
      Article.find(filter).sort({ updatedAt: -1, _id: -1 }).skip(skipFor(query.page, query.limit)).limit(query.limit).lean<ArticleRow[]>(),
      Article.countDocuments(filter),
    ]);
    return { items: rows.map(adminOf), pagination: buildPagination(query.page, query.limit, total) };
  },

  async getAdmin(id: string): Promise<AdminArticleDTO> {
    const row = await Article.findById(id).lean<ArticleRow>();
    if (!row) throw ApiError.notFound('Article');
    return adminOf(row);
  },

  async create(input: ArticleCreateInput, actor: { id: string; email: string; perms: string[] }, context?: AuditEntry['context']) {
    assertCanSetStatus(actor.perms, input.status ?? 'draft');
    const doc = await Article.create({
      title: input.title,
      slug: newSlug(input.title),
      excerpt: input.excerpt ?? null,
      content: input.content,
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

  async update(id: string, input: ArticleUpdateInput, actor: { id: string; email: string; perms: string[] }, context?: AuditEntry['context']) {
    const doc = await Article.findById(id);
    if (!doc) throw ApiError.notFound('Article');
    if (input.status && input.status !== doc.status) assertCanSetStatus(actor.perms, input.status);
    const before: Record<string, unknown> = {};
    const after: Record<string, unknown> = {};
    if (input.publishAt !== undefined) {
      const next = input.publishAt ?? null;
      const current = doc.publishedAt ?? null;
      if (JSON.stringify(current) !== JSON.stringify(next)) {
        before.publishedAt = current;
        after.publishedAt = next;
        doc.set('publishedAt', next);
      }
    }
    for (const [key, value] of Object.entries(input)) {
      if (key === 'coverImageUrl' || key === 'coverImagePublicId' || key === 'publishAt') continue;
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
    await doc.save();
    await recordAudit({
      actor: { kind: 'Admin', id: actor.id, email: actor.email },
      action: input.status === 'published' && before.status !== undefined ? 'article.publish' : 'article.update',
      resource: { type: 'Article', id: doc._id },
      changes: { before, after },
      context,
    });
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
