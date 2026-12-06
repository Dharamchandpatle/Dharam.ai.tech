import { useQuery } from '@tanstack/react-query';
import { BRAND, brandingCmsSchema, preferencesCmsSchema } from '@jobsetu/shared';
import { apiRequest } from '../services/api-client';

export const SITE_SETTINGS_KEY = ['site-settings'] as const;

export function useSiteSettings() {
  return useQuery({
    queryKey: SITE_SETTINGS_KEY,
    queryFn: ({ signal }) => apiRequest<Record<string, unknown>>('/api/v1/site-settings', { signal, cache: 'no-cache' }).then((response) => response.data),
    staleTime: 30_000,
    refetchOnWindowFocus: 'always',
  });
}

export function useWebsitePreferences() {
  return preferencesCmsSchema.safeParse(useSiteSettings().data?.['cms.preferences']).data;
}

export function useBranding() {
  const brand = brandingCmsSchema.safeParse(useSiteSettings().data?.['cms.branding']).data;
  return { ...brand, name: brand?.name || BRAND.name, tagline: brand?.tagline || BRAND.tagline };
}
