import type { SeoRedirectCreate, SlugRedirectType } from '@jobsetu/shared';
import { Article, Company, Job, SlugRedirect } from '../../models';
import { ApiError } from '../../utils/api-error';
import { buildPagination, skipFor } from '../../utils/pagination';

export type SlugResolution =
  | { status: 'ok' }
  | { status: 'redirect'; path: string }
  | { status: 'gone' }
  | { status: 'not_found' };

const PATH: Record<SlugRedirectType, string> = { job: '/jobs', company: '/companies', article: '/articles' };
const RESERVED_JOB_SLUGS = new Set(['freshers', 'internships', 'experienced', 'remote', 'government', 'latest', 'closing-soon', 'highest-paying']);
export function assertJobSlugAvailable(slug: string) {
  if (RESERVED_JOB_SLUGS.has(slug)) throw ApiError.conflict('This slug is reserved for a DharamAiTech landing page.');
}

/** Keeps a link from an old slug working. Called whenever an entity's slug changes. */
export async function recordSlugChange(type: SlugRedirectType, fromSlug: string, toSlug: string): Promise<void> {
  if (fromSlug === toSlug) return;
  await SlugRedirect.updateOne({ entityType: type, fromSlug }, { $set: { toSlug } }, { upsert: true });
}

interface Found {
  exists: boolean;
  deleted: boolean;
  visible: boolean;
}

/** Whether a slug belongs to a record, and whether the public site shows it. Expired and closed jobs stay visible. */
async function lookup(type: SlugRedirectType, slug: string): Promise<Found> {
  const base = { slug };
  if (type === 'job') {
    const row = await Job.findOne(base).setOptions({ withDeleted: true }).select('status isDeleted').lean<{ status: string; isDeleted?: boolean } | null>();
    if (!row) return { exists: false, deleted: false, visible: false };
    return { exists: true, deleted: Boolean(row.isDeleted), visible: ['published', 'closed', 'expired'].includes(row.status) && !row.isDeleted };
  }
  if (type === 'company') {
    const row = await Company.findOne(base).setOptions({ withDeleted: true }).select('isDeleted').lean<{ isDeleted?: boolean } | null>();
    if (!row) return { exists: false, deleted: false, visible: false };
    return { exists: true, deleted: Boolean(row.isDeleted), visible: !row.isDeleted };
  }
  const row = await Article.findOne(base).setOptions({ withDeleted: true }).select('status isDeleted publishedAt').lean<{ status: string; isDeleted?: boolean; publishedAt?: Date | null } | null>();
  if (!row) return { exists: false, deleted: false, visible: false };
  const live = row.status === 'published' && (row.publishedAt ? new Date(row.publishedAt) <= new Date() : false);
  return { exists: true, deleted: Boolean(row.isDeleted), visible: live && !row.isDeleted };
}

/**
 * Decides what an address for a slug should do:
 * - ok: the record is shown here.
 * - redirect: the slug changed; send a permanent redirect to the current address.
 * - gone: the record was permanently removed; answer 410, not 404.
 * - not_found: nothing ever had this slug.
 */
export async function resolveSlug(type: SlugRedirectType, slug: string): Promise<SlugResolution> {
  const current = await lookup(type, slug);
  if (current.exists) {
    if (current.deleted) return { status: 'gone' };
    return current.visible ? { status: 'ok' } : { status: 'not_found' };
  }
  const visited = new Set([slug]);
  let fromSlug = slug;
  for (let hop = 0; hop < 10; hop++) {
    const moved = await SlugRedirect.findOne({ entityType: type, fromSlug }).select('toSlug').lean();
    if (!moved) return { status: hop === 0 ? 'not_found' : 'gone' };
    if (visited.has(moved.toSlug)) return { status: 'gone' };
    const target = await lookup(type, moved.toSlug);
    if (target.visible) return { status: 'redirect', path: `${PATH[type]}/${moved.toSlug}` };
    if (target.exists) return { status: 'gone' };
    visited.add(moved.toSlug);
    fromSlug = moved.toSlug;
  }
  return { status: 'gone' };
}

export const redirectManagement = {
  async list(page: number, limit: number, entityType?: SlugRedirectType) {
    const filter = entityType ? { entityType } : {};
    const [rows, total] = await Promise.all([
      SlugRedirect.find(filter).sort({ updatedAt: -1, _id: -1 }).skip(skipFor(page, limit)).limit(limit).lean(),
      SlugRedirect.countDocuments(filter),
    ]);
    return { items: rows.map((row) => ({ id: String(row._id), entityType: row.entityType, fromSlug: row.fromSlug, toSlug: row.toSlug, updatedAt: row.updatedAt })), pagination: buildPagination(page, limit, total) };
  },
  async create(input: SeoRedirectCreate) {
    if (input.entityType === 'job' && (RESERVED_JOB_SLUGS.has(input.fromSlug) || RESERVED_JOB_SLUGS.has(input.toSlug))) {
      throw ApiError.badRequest('That slug is reserved for a job collection.');
    }
    const [source, destination] = await Promise.all([lookup(input.entityType, input.fromSlug), lookup(input.entityType, input.toSlug)]);
    if (source.exists) throw ApiError.conflict('The old slug already belongs to a record.');
    if (!destination.visible) throw ApiError.badRequest('The destination must be a visible public page.');
    return SlugRedirect.create(input);
  },
  async remove(id: string) {
    const row = await SlugRedirect.findByIdAndDelete(id).lean();
    if (!row) throw ApiError.notFound('Redirect');
    return row;
  },
};
