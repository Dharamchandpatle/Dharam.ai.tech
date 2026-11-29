import { useQuery } from '@tanstack/react-query';
import { apiRequest, ApiRequestError } from '@/services/api-client';

/** Where an address for a slug should go now: the page itself, a new address, a removed record, or nothing. */
export type SlugResolution = { status: 'ok' } | { status: 'redirect'; path: string } | { status: 'gone' } | { status: 'not_found' };

/**
 * Asked only after a page reports "not found", to find out whether the slug moved (send the visitor on, permanently)
 * or was removed (say so, instead of a generic missing page).
 */
export function useSlugResolution(type: 'job' | 'company' | 'article', slug: string, enabled: boolean) {
  return useQuery({
    queryKey: ['seo', 'resolve', type, slug],
    enabled: enabled && slug.length > 0,
    retry: false,
    staleTime: 60_000,
    queryFn: async ({ signal }): Promise<SlugResolution> => {
      try {
        const { data } = await apiRequest<SlugResolution>('/api/v1/seo/resolve', { query: { type, slug }, signal });
        return data;
      } catch (err) {
        if (err instanceof ApiRequestError && err.status === 410) return { status: 'gone' };
        if (err instanceof ApiRequestError && err.status === 404) return { status: 'not_found' };
        throw err;
      }
    },
  });
}
