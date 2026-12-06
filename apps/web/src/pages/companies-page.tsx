import { SlidersHorizontalIcon } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { ErrorState, EmptyState } from '@/components/common/states';
import { SectionErrorBoundary } from '@/components/common/error-boundary';
import { CompanyCard } from '@/components/companies/company-card';
import { CompanyFilters } from '@/components/companies/company-filters';
import { ResultsPager } from '@/components/jobs/results-pager';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { WaterWaveLoader } from '@/components/ui/water-wave-loader';
import { Select } from '@/components/ui/form-controls';
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/sheet';
import { useCompanyFilters } from '@/hooks/use-company-filters';
import { useDocumentTitle } from '@/hooks/use-document-title';
import { useSeo } from '@/hooks/use-seo';
import { catalogService } from '@/services/jobs.service';
import { queryKeys } from '@/hooks/use-jobs';
import { formatCount } from '@/lib/format';
import { breadcrumbJsonLd } from '@/lib/structured-data';
import { ROUTES } from '@/lib/routes';

export default function CompaniesPage() {
  useDocumentTitle('Companies hiring in India', 'Browse employers hiring in India, with verified status, open roles, locations and disclosed salary ranges.');
  const { filters, update, clear, activeCount } = useCompanyFilters();
  useSeo({
    canonicalPath: ROUTES.companies,
    jsonLd: [breadcrumbJsonLd([
      { name: 'Home', url: `${window.location.origin}/` },
      { name: 'Companies', url: `${window.location.origin}${ROUTES.companies}` },
    ])],
  });

  const query = useQuery({
    queryKey: queryKeys.companies(filters),
    queryFn: ({ signal }) => catalogService.companies(filters, signal),
    placeholderData: (prev) => prev,
  });

  const total = query.data?.pagination.total;
  const sortValue = filters.sort ?? '';

  return (
    <>
      <PageHeader
        title="Companies hiring in India"
        description="Find employers, check whether DharamAiTech has verified them, and see the roles and pay they have published."
        breadcrumbs={[{ label: 'Companies' }]}
      />

      <PageContainer className="py-8">
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-[17rem_minmax(0,1fr)]">
          <aside className="hidden lg:block" aria-label="Company filters">
            <div className="sticky top-24 max-h-[calc(100svh-7rem)] overflow-y-auto pb-6 pr-2">
              <CompanyFilters facets={query.data?.facets} />
            </div>
          </aside>

          <section aria-labelledby="company-results" className="min-w-0" aria-busy={query.isPending || query.isPlaceholderData}>
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
              <h2 id="company-results" className="flex items-center gap-2 text-base font-semibold">
                {(query.isPending || query.isPlaceholderData) && <WaterWaveLoader size={24} decorative />}
                {total === undefined ? 'Loading companies…' : `${formatCount(total)} ${total === 1 ? 'company' : 'companies'}`}
              </h2>
              <div className="flex items-center gap-2">
                <Sheet>
                  <SheetTrigger asChild>
                    <Button variant="outline" className="lg:hidden">
                      <SlidersHorizontalIcon /> Filters{activeCount ? ` (${activeCount})` : ''}
                    </Button>
                  </SheetTrigger>
                  <SheetContent title="Filter companies" side="right">
                    <div className="flex-1 overflow-y-auto p-4">
                      <CompanyFilters facets={query.data?.facets} />
                    </div>
                  </SheetContent>
                </Sheet>
                <label htmlFor="company-sort" className="sr-only">
                  Sort companies
                </label>
                <Select id="company-sort" className="w-auto" value={sortValue} onChange={(e) => update({ sort: (e.target.value || undefined) as 'openJobs' | 'name' | undefined })}>
                  <option value="">Default order</option>
                  <option value="openJobs">Most open roles</option>
                  <option value="name">Name (A to Z)</option>
                </Select>
              </div>
            </div>

            <SectionErrorBoundary label="company list">
              {query.isError ? (
                <ErrorState error={query.error} onRetry={() => query.refetch()} />
              ) : query.isPending ? (
                <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-busy="true" aria-label="Loading companies">
                  {Array.from({ length: 6 }, (_, i) => (
                    <li key={i}>
                      <Skeleton className="h-36 rounded-xl" />
                    </li>
                  ))}
                </ul>
              ) : query.data.items.length === 0 ? (
                <EmptyState
                  title="No companies match these filters"
                  description="Try removing a filter, or widen the salary range. Filters based on open roles only show companies that have matching listings."
                  action={
                    activeCount > 0 ? (
                      <Button variant="outline" onClick={clear}>
                        Clear filters
                      </Button>
                    ) : undefined
                  }
                />
              ) : (
                <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-label="Companies">
                  {query.data.items.map((c, i) => (
                    <li key={c.id}>
                      <CompanyCard company={c} index={i} />
                    </li>
                  ))}
                </ul>
              )}
            </SectionErrorBoundary>

            {query.data && query.data.items.length > 0 && (
              <ResultsPager
                meta={query.data.pagination}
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
