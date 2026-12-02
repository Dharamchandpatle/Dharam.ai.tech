import type { ArticleDetailDTO, ArticleSummaryDTO, PaginatedMeta } from '@jobsetu/shared';
import { apiRequest } from './api-client';

/** Public content API. Only published articles are returned by the server. */
export const contentService = {
  async articles(query: { page?: number; limit?: number; category?: string; q?: string }, signal?: AbortSignal) {
    const clean = Object.fromEntries(Object.entries(query).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, String(v)]));
    const { data, meta } = await apiRequest<ArticleSummaryDTO[], PaginatedMeta>('/api/v1/articles', { query: clean, signal });
    return { items: data, pagination: meta!.pagination };
  },

  async article(slug: string, signal?: AbortSignal) {
    return (await apiRequest<ArticleDetailDTO>(`/api/v1/articles/${encodeURIComponent(slug)}`, { signal })).data;
  },
  async recordOpen(slug: string) {
    await apiRequest<void>(`/api/v1/articles/${encodeURIComponent(slug)}/open`, { method: 'POST', keepalive: true });
  },
};
