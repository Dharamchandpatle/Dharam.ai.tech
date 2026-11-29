import { jobListQuerySchema, type JobListQuery, type JobListQueryInput } from '@jobsetu/shared';
import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { toSearchParams } from '@/services/api-client';

export type ListFilterKey =
  | 'category'
  | 'location'
  | 'state'
  | 'industry'
  | 'company'
  | 'skill'
  | 'education'
  | 'jobType'
  | 'workMode'
  | 'experienceLevel'
  | 'sector';
export type FilterPreset = Partial<JobListQuery>;

/**
 * The URL is the single source of truth for job search state, so every filtered view is shareable and
 * survives reloads. Parsing reuses the API's Zod schema.
 *
 * A `preset` belongs to a route, such as /jobs/freshers. It is merged into the filters but never written to
 * the URL, so the route's scope cannot be changed by editing the query string.
 */
export function useJobFilters(preset: FilterPreset = {}) {
  const [searchParams, setSearchParams] = useSearchParams();

  const fromUrl = useMemo<JobListQuery>(() => {
    const raw = Object.fromEntries(searchParams.entries());
    const parsed = jobListQuerySchema.safeParse(raw);
    return parsed.success ? parsed.data : jobListQuerySchema.parse({});
  }, [searchParams]);

  // Preset keys are stable per route, so this object only changes when the route's scope does.
  const presetKey = JSON.stringify(preset);
  const filters = useMemo<JobListQuery>(() => ({ ...fromUrl, ...(JSON.parse(presetKey) as FilterPreset) }), [fromUrl, presetKey]);
  const lockedKeys = useMemo(() => Object.keys(JSON.parse(presetKey) as FilterPreset) as (keyof JobListQuery)[], [presetKey]);

  /** Applies a patch to the URL-owned filters. Any change other than paging resets to page 1. */
  const update = useCallback(
    (patch: Partial<JobListQueryInput>) => {
      const next: Record<string, unknown> = { ...fromUrl, ...patch };
      for (const k of lockedKeys) delete next[k];
      if (!('page' in patch)) next.page = undefined;
      if (next.page === 1) next.page = undefined;
      if (next.limit === 20) next.limit = undefined;
      setSearchParams(toSearchParams(next as Record<string, string>), { replace: false });
    },
    [fromUrl, lockedKeys, setSearchParams],
  );

  const toggle = useCallback(
    (key: ListFilterKey, value: string) => {
      const current = (fromUrl[key] as string[] | undefined) ?? [];
      const next = current.includes(value) ? current.filter((v) => v !== value) : [...current, value];
      update({ [key]: next.length ? next : undefined } as Partial<JobListQueryInput>);
    },
    [fromUrl, update],
  );

  /** Clears the URL-owned filters. Preset scope stays, because it belongs to the route. */
  const clear = useCallback(() => setSearchParams(new URLSearchParams()), [setSearchParams]);

  const activeCount = useMemo(() => {
    // Each multi-select counts its values; each range, date window and flag counts once.
    const keys: (keyof JobListQuery)[] = [
      'q', 'category', 'industry', 'location', 'state', 'company', 'skill', 'education', 'batch',
      'jobType', 'workMode', 'experienceLevel', 'sector',
      'expMin', 'expMax', 'salaryMin', 'salaryMax', 'stipendMin', 'stipendMax',
      'postedWithin', 'deadlineWithin', 'verified', 'featured', 'drive',
    ];
    return keys.reduce((n, k) => {
      if (lockedKeys.includes(k)) return n;
      const v = fromUrl[k];
      return n + (Array.isArray(v) ? v.length : v !== undefined && v !== false && v !== '' ? 1 : 0);
    }, 0);
  }, [fromUrl, lockedKeys]);

  return { filters, update, toggle, clear, activeCount, lockedKeys, urlFilters: fromUrl };
}
