import { JOB_SORTS, type JobEventSource, type JobFacets, type JobListQuery, type JobSort } from '@jobsetu/shared';
import { SlidersHorizontalIcon } from 'lucide-react';
import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { ErrorState } from '@/components/common/states';
import { SectionErrorBoundary } from '@/components/common/error-boundary';
import { ListingSkeleton } from '@/components/common/skeletons';
import { ActiveFilters } from '@/components/jobs/active-filters';
import { DiscoveryEmptyState } from '@/components/jobs/discovery-empty-state';
import { FilterSheetFooter, JobFilters } from '@/components/jobs/job-filters';
import { JobCard } from '@/components/jobs/job-card';
import { KeywordSearch } from '@/components/jobs/keyword-search';
import { ResultsPager } from '@/components/jobs/results-pager';
import type { Crumb } from '@/components/layout/breadcrumbs';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { WaterWaveLoader } from '@/components/ui/water-wave-loader';
import { Select } from '@/components/ui/form-controls';
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/sheet';
import { useDocumentTitle } from '@/hooks/use-document-title';
import { useJobFilters, type FilterPreset } from '@/hooks/use-job-filters';
import { useCategories, useJobs, useLocations, useSkills } from '@/hooks/use-jobs';
import { useWebsitePreferences } from '@/hooks/use-site-settings';
import { buildFilterChips, humanize, type LabelOf, type NamedKind } from '@/lib/filter-chips';
import { formatCount } from '@/lib/format';

const SORT_LABELS: Record<JobSort, string> = {
  relevance: 'Most relevant',
  recent: 'Newest',
  deadline: 'Closing soon',
  salary_desc: 'Highest salary',
  views: 'Most viewed',
  updated: 'Recently updated',
};

/** Builds a human heading from the active filters, e.g. "Internships in Bengaluru". */
function useHeading(filters: JobListQuery) {
  const { data: categories } = useCategories();
  const { data: locations } = useLocations();
  const category = filters.category?.length === 1 ? categories?.find((c) => c.slug === filters.category![0])?.name : undefined;
  const location = filters.location?.length === 1 ? locations?.find((l) => l.slug === filters.location![0])?.name : undefined;

  let noun = 'Jobs';
  if (filters.jobType?.length === 1 && filters.jobType[0] === 'internship') noun = 'Internships';
  else if (filters.experienceLevel?.length === 1 && filters.experienceLevel[0] === 'fresher') noun = 'Fresher jobs';
  else if (filters.sector?.every((s) => s === 'government' || s === 'psu')) noun = 'Government jobs';
  else if (filters.sector?.length === 1 && filters.sector[0] === 'mnc') noun = 'MNC jobs';
  if (filters.workMode?.length === 1 && filters.workMode[0] === 'remote') noun = `Remote ${noun.toLowerCase()}`;
  if (category) noun = `${category} ${noun.toLowerCase()}`;
  if (filters.q) noun = `“${filters.q}” ${noun.toLowerCase()}`;
  return location && location !== 'Remote' ? `${noun} in ${location}` : noun;
}

/**
 * Resolves a slug to a display name. Facet labels for the current results come first, because they are the names
 * the API used for these exact counts. The catalogue covers selected values that are no longer in the results.
 */
function useLabelOf(facets: JobFacets | undefined): LabelOf {
  const categories = useCategories();
  const locations = useLocations();
  const skills = useSkills();
  return useCallback<LabelOf>(
    (kind: NamedKind, slug: string) => {
      const fromFacet = facets?.options[kind]?.find((o) => o.value === slug)?.label;
      if (fromFacet) return fromFacet;
      if (kind === 'category') return categories.data?.find((c) => c.slug === slug)?.name ?? humanize(slug);
      if (kind === 'location') return locations.data?.find((l) => l.slug === slug)?.name ?? humanize(slug);
      if (kind === 'skill') return skills.data?.find((s) => s.slug === slug)?.name ?? humanize(slug);
      return humanize(slug);
    },
    [facets, categories.data, locations.data, skills.data],
  );
}

export interface JobsPageProps {
  /** Route scope, e.g. `{ experienceLevel: ['fresher'] }`. Locked: users cannot widen it. */
  preset?: FilterPreset;
  /** Sort used until the user picks another one. */
  defaultSort?: JobSort;
  title?: string;
  description?: string;
  breadcrumbs?: Crumb[];
}

/**
 * The job discovery engine. Every discovery route renders this with its own preset, default sort and heading.
 * Filters, keyword, sort, page and page size all live in the URL, so any result view can be shared or bookmarked.
 */
export default function JobsPage({ preset, defaultSort, title, description, breadcrumbs }: JobsPageProps = {}) {
  const { filters, urlFilters, update, clear, toggle, activeCount, lockedKeys } = useJobFilters(preset ?? {});
  const [searchParams] = useSearchParams();
  const prefs = useWebsitePreferences();
  const sort = filters.sort ?? defaultSort;
  const limit = !searchParams.has('limit') && prefs ? prefs.pageSize : filters.limit;
  const { data, isPending, isError, error, refetch, isPlaceholderData } = useJobs({ ...filters, limit, sort });
  const derivedHeading = useHeading(filters);
  const heading = title ?? derivedHeading;
  useDocumentTitle(heading, description ?? `${heading}: open roles across India, with salary, experience and deadline details.`);

  const facets = data?.facets;
  const labelOf = useLabelOf(facets);
  const chips = useMemo(() => buildFilterChips(urlFilters, labelOf), [urlFilters, labelOf]);
  const sortValue = sort ?? (filters.q ? 'relevance' : 'recent');
  // Where this list was reached from. Attached to each job link so the job page can attribute its views.
  const listSource: JobEventSource = filters.q
    ? "search"
    : filters.category?.length
      ? "category"
      : filters.location?.length || filters.state?.length
        ? "location"
        : filters.company?.length
          ? "company"
          : "direct";
  const total = data?.pagination.total;

  const removeChip = (chip: (typeof chips)[number]) => update(chip.remove);

  return (
    <>
      <PageHeader title={heading} description={description} breadcrumbs={breadcrumbs ?? [{ label: 'All jobs' }]} />

      <PageContainer className="py-8">
        <KeywordSearch
          value={filters.q ?? ''}
          onSubmit={(q) => update({ q: q || undefined })}
          onPickFilter={(kind, slug) => {
            if (kind === 'company') toggle('company', slug);
            else if (kind === 'skill') toggle('skill', slug);
            else if (kind === 'category') toggle('category', slug);
            else if (kind === 'location' && !lockedKeys.includes('location')) toggle('location', slug);
          }}
        />

        <div className="mt-8 grid gap-8 lg:grid-cols-[17rem_1fr]">
          <aside className="hidden lg:block" aria-label="Filters">
            <div className="sticky top-24 max-h-[calc(100svh-7rem)] overflow-y-auto pr-2 pb-6">
              <JobFilters locked={lockedKeys} facets={facets} />
            </div>
          </aside>

          <section aria-labelledby="results-heading" aria-busy={isPending || isPlaceholderData} className="min-w-0">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 id="results-heading" className="flex items-center gap-2 text-base font-semibold">
                  {isPlaceholderData && <WaterWaveLoader size={16} decorative />}
                  {total === undefined ? 'Loading jobs…' : `${formatCount(total)} open ${total === 1 ? 'job' : 'jobs'}`}
                </h2>
              </div>
              <div className="flex items-center gap-2">
                <Sheet>
                  <SheetTrigger asChild>
                    <Button variant="outline" className="lg:hidden">
                      <SlidersHorizontalIcon /> Filters{activeCount ? ` (${activeCount})` : ''}
                    </Button>
                  </SheetTrigger>
                  <SheetContent title="Filters" side="right">
                    <div className="flex-1 overflow-y-auto p-4">
                      <JobFilters locked={lockedKeys} facets={facets} />
                    </div>
                    <FilterSheetFooter count={total} activeCount={activeCount} onClear={clear} />
                  </SheetContent>
                </Sheet>
                <label htmlFor="sort" className="sr-only">
                  Sort jobs by
                </label>
                <Select id="sort" className="w-auto" value={sortValue} onChange={(e) => update({ sort: e.target.value as JobSort })}>
                  {JOB_SORTS.filter((s) => s !== 'relevance' || filters.q).map((s) => (
                    <option key={s} value={s}>
                      {SORT_LABELS[s]}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            <ActiveFilters chips={chips} onRemove={removeChip} onClear={clear} />

            <SectionErrorBoundary label="job results">
              {isError ? (
                <ErrorState error={error} onRetry={() => refetch()} />
              ) : isPending ? (
                <ListingSkeleton rows={5} />
              ) : data && data.items.length === 0 ? (
                <DiscoveryEmptyState hasFilters={activeCount > 0} onClear={clear} />
              ) : (
                <div className={isPlaceholderData ? 'space-y-4 opacity-60 transition-opacity' : 'space-y-4'}>
                  <ul className="space-y-4" aria-label="Job listings">
                    {data?.items.map((job, i) => (
                      <li key={job.id}>
                        <JobCard job={job} index={i} source={listSource} />
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </SectionErrorBoundary>

            {data && data.items.length > 0 && (
              <ResultsPager
                meta={data.pagination}
                onPage={(page) => {
                  update({ page });
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                onPageSize={(limit) => update({ limit })}
              />
            )}
          </section>
        </div>
      </PageContainer>
    </>
  );
}
