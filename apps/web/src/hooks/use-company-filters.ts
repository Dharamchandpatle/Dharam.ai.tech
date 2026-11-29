import { companyDirectoryQuerySchema, type CompanyDirectoryQuery, type CompanyDirectoryQueryInput } from '@jobsetu/shared';
import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { toSearchParams } from '@/services/api-client';

/**
 * Company directory state lives in the URL, parsed with the same schema the API uses, so a filtered directory can be
 * bookmarked and shared exactly as it was seen.
 */
export function useCompanyFilters() {
  const [searchParams, setSearchParams] = useSearchParams();

  const filters = useMemo<CompanyDirectoryQuery>(() => {
    const parsed = companyDirectoryQuerySchema.safeParse(Object.fromEntries(searchParams.entries()));
    return parsed.success ? parsed.data : companyDirectoryQuerySchema.parse({});
  }, [searchParams]);

  const update = useCallback(
    (patch: Partial<CompanyDirectoryQueryInput>) => {
      const next: Record<string, unknown> = { ...paramsToObject(searchParams), ...patch };
      if (!('page' in patch)) next.page = undefined;
      if (next.page === 1) next.page = undefined;
      if (next.limit === 20) next.limit = undefined;
      setSearchParams(toSearchParams(next as Record<string, string>));
    },
    [searchParams, setSearchParams],
  );

  const clear = useCallback(() => setSearchParams(new URLSearchParams()), [setSearchParams]);

  const activeCount = useMemo(() => {
    const f = filters;
    return [f.q, f.type, f.salaryMin, f.salaryMax, f.verified, f.hasOpenJobs, f.sort].filter((v) => v !== undefined && v !== false && v !== '').length
      + (f.industry?.length ?? 0) + (f.category?.length ?? 0) + (f.location?.length ?? 0) + (f.batch?.length ?? 0) + (f.jobType?.length ?? 0);
  }, [filters]);

  return { filters, update, clear, activeCount };
}

function paramsToObject(params: URLSearchParams): Record<string, string> {
  return Object.fromEntries(params.entries());
}
