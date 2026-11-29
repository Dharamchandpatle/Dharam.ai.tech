import type { SlugRedirectType } from '@jobsetu/shared';
import { Article, Company, Job, SlugRedirect } from '../../models';

export type SlugResolution =
  | { status: 'ok' }
  | { status: 'redirect'; path: string }
  | { status: 'gone' }
  | { status: 'not_found' };

const PATH: Record<SlugRedirectType, string> = { job: '/jobs', company: '/companies', article: '/articles' };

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
  const moved = await SlugRedirect.findOne({ entityType: type, fromSlug: slug }).lean<{ toSlug: string } | null>();
  if (!moved) return { status: 'not_found' };
  const target = await lookup(type, moved.toSlug);
  if (!target.visible) return { status: 'gone' };
  return { status: 'redirect', path: `${PATH[type]}/${moved.toSlug}` };
}
