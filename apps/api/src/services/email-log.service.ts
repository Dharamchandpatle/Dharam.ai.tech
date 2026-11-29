import type { EmailLogQuery } from '@jobsetu/shared';
import { EmailLog } from '../models';
import { buildPagination, skipFor } from '../utils/pagination';

export const emailLogService = {
  async list(query: EmailLogQuery) {
    const filter: Record<string, unknown> = {};
    if (query.status) filter.status = query.status;
    if (query.tag) filter.tag = query.tag;
    const [rows, total] = await Promise.all([
      EmailLog.find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip(skipFor(query.page, query.limit))
        .limit(query.limit)
        .lean<{ _id: unknown; provider: string; tag: string; to: string; subject: string; status: string; error: string | null; createdAt: Date }[]>(),
      EmailLog.countDocuments(filter),
    ]);
    return {
      items: rows.map((r) => ({
        id: String(r._id),
        provider: r.provider,
        tag: r.tag,
        to: r.to,
        subject: r.subject,
        status: r.status,
        error: r.error,
        createdAt: new Date(r.createdAt).toISOString(),
      })),
      pagination: buildPagination(query.page, query.limit, total),
    };
  },
};
