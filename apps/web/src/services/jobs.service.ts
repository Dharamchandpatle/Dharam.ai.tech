import type {
  ApplyMethod,
  CategoryDTO,
  CompanyDetailDTO,
  CompanyDirectoryFacets,
  CompanyDirectoryQueryInput,
  CompanyDTO,
  HealthReport,
  JobDetailDTO,
  JobEventSource,
  JobListItemDTO,
  JobListQueryInput,
  JobReportInput,
  JobsPaginatedMeta,
  LocationDTO,
  PaginatedMeta,
  PlatformStatsDTO,
  RelatedJobsDTO,
} from '@jobsetu/shared';
import { API_BASE, apiRequest } from './api-client';

export const jobsService = {
  async list(query: JobListQueryInput, signal?: AbortSignal) {
    const { data, meta } = await apiRequest<JobListItemDTO[], JobsPaginatedMeta>('/api/v1/jobs', {
      query: query as Record<string, string>,
      signal,
    });
    return { items: data, pagination: meta!.pagination, facets: meta!.facets };
  },

  /** `source` records where the visitor came from. It is attribution, not personal data. */
  async get(slug: string, source?: JobEventSource, signal?: AbortSignal) {
    return (
      await apiRequest<JobDetailDTO>(`/api/v1/jobs/${encodeURIComponent(slug)}`, {
        query: source && source !== 'direct' ? { src: source } : undefined,
        signal,
      })
    ).data;
  },

  async related(slug: string, signal?: AbortSignal) {
    return (await apiRequest<RelatedJobsDTO>(`/api/v1/jobs/${encodeURIComponent(slug)}/related`, { signal })).data;
  },

  /**
   * Records an outbound click. The API counts it as a click on the employer's link. It does not record an application,
   * and the UI must not describe it as one.
   */
  async trackApply(slug: string, source: JobEventSource) {
    return (
      await apiRequest<{ applyMethod: ApplyMethod; applyUrl: string | null; applyEmail: string | null }>(
        `/api/v1/jobs/${encodeURIComponent(slug)}/apply`,
        { method: 'POST', body: { source }, keepalive: true },
      )
    ).data;
  },

  applyRedirectUrl(slug: string, source: JobEventSource) {
    return `${API_BASE}/api/v1/jobs/${encodeURIComponent(slug)}/apply/redirect?src=${encodeURIComponent(source)}`;
  },

  /** Files a report for review. It is stored for the moderation team and does not change the listing by itself. */
  async reportJob(slug: string, body: JobReportInput, section: 'jobs' | 'companies' | 'articles' = 'jobs') {
    return (
      await apiRequest<{ reported: boolean }>(`/api/v1/${section}/${encodeURIComponent(slug)}/report`, { method: 'POST', body })
    ).data;
  },

  /** Share and copy-link actions. Fire-and-forget; a failure never blocks the user. */
  async recordEvent(slug: string, type: 'share' | 'copy_link', source: JobEventSource) {
    return apiRequest<{ recorded: boolean }>(`/api/v1/jobs/${encodeURIComponent(slug)}/events`, {
      method: 'POST',
      body: { type, source },
      keepalive: true,
    }).catch(() => undefined);
  },
};

export const catalogService = {
  async categories(signal?: AbortSignal) {
    return (await apiRequest<CategoryDTO[]>('/api/v1/categories', { signal })).data;
  },
  async locations(signal?: AbortSignal) {
    return (await apiRequest<LocationDTO[]>('/api/v1/locations', { signal })).data;
  },
  async companies(query: CompanyDirectoryQueryInput, signal?: AbortSignal) {
    const { data, meta } = await apiRequest<CompanyDTO[], PaginatedMeta & { facets: CompanyDirectoryFacets }>('/api/v1/companies', {
      query: query as Record<string, string>,
      signal,
    });
    return { items: data, pagination: meta!.pagination, facets: meta!.facets };
  },
  async skills(signal?: AbortSignal) {
    return (await apiRequest<{ id: string; slug: string; name: string }[]>('/api/v1/skills', { signal })).data;
  },
  async company(slug: string, signal?: AbortSignal) {
    return (await apiRequest<CompanyDetailDTO>(`/api/v1/companies/${encodeURIComponent(slug)}`, { signal, cache: 'no-cache' })).data;
  },
  async stats(signal?: AbortSignal) {
    return (await apiRequest<PlatformStatsDTO>('/api/v1/meta/stats', { signal })).data;
  },
};

export const systemService = {
  /** Readiness returns 503 with a report body when degraded; surface the report either way. */
  async health(signal?: AbortSignal): Promise<HealthReport> {
    const res = await fetch(`${API_BASE}/health/ready`, { signal, headers: { Accept: 'application/json' } });
    const body = (await res.json().catch(() => null)) as { data?: HealthReport } | null;
    if (!body?.data) throw new Error(`API unreachable (HTTP ${res.status})`);
    return body.data;
  },
};

export interface SearchSuggestions {
  jobs: { slug: string; title: string; company: string }[];
  companies: { slug: string; name: string }[];
  skills: { slug: string; name: string }[];
  categories: { slug: string; name: string }[];
  locations: { slug: string; name: string }[];
}

export const searchService = {
  async suggestions(q: string, signal?: AbortSignal) {
    return (await apiRequest<SearchSuggestions>('/api/v1/search/suggestions', { query: { q }, signal })).data;
  },
};
