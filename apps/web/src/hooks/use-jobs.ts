import type { CompanyDirectoryQueryInput, JobEventSource, JobListQueryInput } from '@jobsetu/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { catalogService, jobsService, searchService, systemService } from '@/services/jobs.service';

/** Central query-key factory so invalidation stays consistent as features grow. */
export const queryKeys = {
  jobs: (q: JobListQueryInput) => ['jobs', 'list', q] as const,
  job: (slug: string) => ['jobs', 'detail', slug] as const,
  similar: (slug: string) => ['jobs', 'similar', slug] as const,
  categories: ['catalog', 'categories'] as const,
  locations: ['catalog', 'locations'] as const,
  skills: ['catalog', 'skills'] as const,
  companies: (q: CompanyDirectoryQueryInput) => ['catalog', 'companies', q] as const,
  company: (slug: string) => ['catalog', 'company', slug] as const,
  stats: ['meta', 'stats'] as const,
  health: ['system', 'health'] as const,
};

export function useJobs(query: JobListQueryInput) {
  return useQuery({
    queryKey: queryKeys.jobs(query),
    queryFn: ({ signal }) => jobsService.list(query, signal),
    placeholderData: keepPreviousData,
  });
}

export function useJob(slug: string, source?: JobEventSource) {
  return useQuery({
    queryKey: queryKeys.job(slug),
    queryFn: ({ signal }) => jobsService.get(slug, source, signal),
    enabled: Boolean(slug),
  });
}

export function useCategories() {
  return useQuery({
    queryKey: queryKeys.categories,
    queryFn: ({ signal }) => catalogService.categories(signal),
    staleTime: 10 * 60_000,
  });
}

export function useLocations() {
  return useQuery({
    queryKey: queryKeys.locations,
    queryFn: ({ signal }) => catalogService.locations(signal),
    staleTime: 10 * 60_000,
  });
}

export function useSkills() {
  return useQuery({
    queryKey: queryKeys.skills,
    queryFn: ({ signal }) => catalogService.skills(signal),
    staleTime: 30 * 60_000,
  });
}

export function useCompanies(query: CompanyDirectoryQueryInput) {
  return useQuery({
    queryKey: queryKeys.companies(query),
    queryFn: ({ signal }) => catalogService.companies(query, signal),
    placeholderData: keepPreviousData,
  });
}

export function useCompany(slug: string) {
  return useQuery({
    queryKey: queryKeys.company(slug),
    queryFn: ({ signal }) => catalogService.company(slug, signal),
    enabled: Boolean(slug),
  });
}

export function usePlatformStats() {
  return useQuery({
    queryKey: queryKeys.stats,
    queryFn: ({ signal }) => catalogService.stats(signal),
    staleTime: 2 * 60_000,
  });
}

export function useSystemHealth() {
  return useQuery({
    queryKey: queryKeys.health,
    queryFn: ({ signal }) => systemService.health(signal),
    refetchInterval: 15_000,
    retry: false,
  });
}

/** Keyword suggestions for the search box. Debounced by the caller; the query only runs for two or more characters. */
export function useSearchSuggestions(q: string) {
  return useQuery({
    queryKey: ['search', 'suggestions', q] as const,
    queryFn: ({ signal }) => searchService.suggestions(q, signal),
    enabled: q.length >= 2,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
}

/** Related openings in four groups (same company, category, location, skills). */
export function useRelatedJobs(slug: string) {
  return useQuery({
    queryKey: ['jobs', 'related', slug] as const,
    queryFn: ({ signal }) => jobsService.related(slug, signal),
    enabled: Boolean(slug),
    staleTime: 2 * 60_000,
  });
}
