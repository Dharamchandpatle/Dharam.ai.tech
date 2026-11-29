import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ApiRequestError } from '@/services/api-client';
import { contentService } from '@/services/content.service';

/** Query keys for public content. Articles change rarely, so they are cached for a few minutes. */
export const contentKeys = {
  articles: (q: object) => ['content', 'articles', q] as const,
  article: (slug: string) => ['content', 'article', slug] as const,
};

export function useArticles(query: { page: number; limit: number; category?: string; q?: string }) {
  return useQuery({
    queryKey: contentKeys.articles(query),
    queryFn: ({ signal }) => contentService.articles(query, signal),
    placeholderData: keepPreviousData,
    staleTime: 5 * 60_000,
  });
}

export function useArticle(slug: string) {
  return useQuery({
    queryKey: contentKeys.article(slug),
    queryFn: ({ signal }) => contentService.article(slug, signal),
    enabled: slug.length > 0,
    staleTime: 5 * 60_000,
    // A missing article is final; only transient failures are retried.
    retry: (count, err) => count < 2 && !(err instanceof ApiRequestError && err.isNotFound),
  });
}
