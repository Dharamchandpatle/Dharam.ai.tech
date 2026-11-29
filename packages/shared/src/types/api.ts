import type { ErrorCode } from '../constants/errors';

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
}

export interface ApiSuccess<T, M = undefined> {
  success: true;
  data: T;
  meta?: M;
  requestId: string;
}

export interface ApiErrorDetail {
  path: string;
  message: string;
}

export interface ApiFailure {
  success: false;
  error: {
    code: ErrorCode;
    message: string;
    details?: ApiErrorDetail[];
  };
  requestId: string;
}

export type ApiResponse<T, M = undefined> = ApiSuccess<T, M> | ApiFailure;
export type PaginatedMeta = { pagination: PaginationMeta };

/** One choice in a filter group, with how many jobs it would match under the current filters. */
export interface FacetOption {
  value: string;
  label: string;
  count: number;
}

export type JobFacetKey =
  | 'category'
  | 'industry'
  | 'location'
  | 'state'
  | 'company'
  | 'skill'
  | 'education'
  | 'batch'
  | 'jobType'
  | 'workMode'
  | 'experienceLevel'
  | 'sector';

/**
 * Counts for every filter group. Each group is counted with ITS OWN filter removed, so an option that is not
 * selected still shows how many jobs it would add. Boolean facets are counts of matching listings.
 */
export interface JobFacets {
  options: Record<JobFacetKey, FacetOption[]>;
  verified: number;
  featured: number;
  drive: number;
}

export type JobsPaginatedMeta = { pagination: PaginationMeta; facets: JobFacets };

export type HealthCheckStatus = 'up' | 'down' | 'disabled';

export interface HealthReport {
  status: 'ok' | 'degraded' | 'down';
  service: string;
  version: string;
  environment: string;
  uptimeSeconds: number;
  timestamp: string;
  checks: Record<string, { status: HealthCheckStatus; latencyMs?: number; message?: string }>;
}

/** Company directory: the company page plus counts that match the active filters. */
export interface CompanyDirectoryFacets {
  industries: { value: string; label: string; count: number }[];
  types: { value: string; label: string; count: number }[];
  /** Counts are open listings, not companies, so they reflect the same job filters the directory applies. */
  categories: { value: string; label: string; count: number }[];
  locations: { value: string; label: string; count: number }[];
  batches: { value: string; label: string; count: number }[];
}
