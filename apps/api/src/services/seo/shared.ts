import { startOfTodayIST } from '../../repositories/job.repository';

/**
 * A job a search engine may show as open: published, not archived, and either without a deadline or with one that has
 * not passed. An unknown deadline is never treated as expired.
 */
export function liveJobFilter(now: Date): Record<string, unknown> {
  return {
    status: 'published',
    isDeleted: false,
    archivedAt: null,
    $or: [{ lastDateToApply: null }, { lastDateToApply: { $gte: startOfTodayIST(now) } }],
  };
}

/** A published job whose deadline has passed. It still has a page, but is never offered as open. */
export function expiredJobFilter(now: Date): Record<string, unknown> {
  return { status: 'published', isDeleted: false, archivedAt: null, lastDateToApply: { $lt: startOfTodayIST(now) } };
}

export const originOf = (webAppUrl: string) => webAppUrl.replace(/\/+$/, '');

/** XML text content, escaped. Every value that reaches a sitemap passes through this. */
export function xmlEscape(value: string): string {
  return value.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]!);
}
