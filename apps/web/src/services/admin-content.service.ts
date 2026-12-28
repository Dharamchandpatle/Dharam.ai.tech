import type { AdminArticleDTO, ArticleCreateInput, ArticleUpdateInput, ContentStatus, PaginationMeta } from '@jobsetu/shared';
import { apiRequest } from './api-client';

/**
 * Admin client for the article CMS and the SEO overview. Every permission is enforced by the API; this file only sends
 * requests and shapes responses.
 */

export interface AdminArticleQuery {
  page?: number;
  limit?: number;
  status?: ContentStatus | 'scheduled';
  category?: string;
  q?: string;
}

export interface SeoOverview {
  indexing: { enabled: boolean; landingMinJobs: number };
  sitemaps: { kind: string; urls: number; files: number; generatedAt: string | null }[];
  sitemapsGeneratedAt: string | null;
  sitemapTotalUrls: number;
  expiredListingsHidden: number;
  brokenApplyLinks: { count: number; sample: { title: string; slug: string; checkedAt: string | null }[] };
  brokenInternalLinks?: { count: number; sample: string[] };
  noindexArticles: number;
  slugRedirects: number;
  articleMetadata: {
    missingDescription: number;
    missingDescriptionSample: { title: string; slug: string }[];
    duplicateTitleGroups: { title: string; count: number; slugs: string[] }[];
  };
  listingMetadata?: {
    missingDescription: number;
    missingDescriptionSample: { name: string; slug: string }[];
    duplicateTitleGroups: { title: string; count: number; slugs: string[] }[];
  };
}

const clean = (q: object) =>
  Object.fromEntries(Object.entries(q).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, String(v)]));

export const adminContentService = {
  async listArticles(query: AdminArticleQuery, signal?: AbortSignal) {
    const { data, meta } = await apiRequest<AdminArticleDTO[], { pagination: PaginationMeta }>('/api/v1/admin/articles', {
      query: clean(query),
      signal,
    });
    return { items: data, pagination: meta!.pagination };
  },

  async getArticle(id: string, signal?: AbortSignal) {
    return (await apiRequest<AdminArticleDTO>(`/api/v1/admin/articles/${encodeURIComponent(id)}`, { signal })).data;
  },

  async createArticle(body: ArticleCreateInput) {
    return (await apiRequest<AdminArticleDTO>('/api/v1/admin/articles', { method: 'POST', body })).data;
  },

  async updateArticle(id: string, body: ArticleUpdateInput) {
    return (await apiRequest<AdminArticleDTO>(`/api/v1/admin/articles/${encodeURIComponent(id)}`, { method: 'PATCH', body })).data;
  },

  async deleteArticle(id: string) {
    await apiRequest<null>(`/api/v1/admin/articles/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },
  async restoreArticle(id: string, revision: string) {
    return (await apiRequest<AdminArticleDTO>(`/api/v1/admin/articles/${encodeURIComponent(id)}/revisions/${encodeURIComponent(revision)}/restore`, { method: 'POST' })).data;
  },

  async seoOverview(signal?: AbortSignal) {
    return (await apiRequest<SeoOverview>('/api/v1/admin/seo/overview', { signal })).data;
  },
  async refreshSitemaps() {
    return (await apiRequest<{ generatedAt: string; totalUrls: number; sitemaps: SeoOverview['sitemaps'] }>('/api/v1/admin/seo/sitemaps/refresh', { method: 'POST' })).data;
  },
};
