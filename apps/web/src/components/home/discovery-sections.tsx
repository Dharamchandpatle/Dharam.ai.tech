import { HOME_SECTIONS, siteSectionsSchema, type JobListItemDTO, type JobListQueryInput } from '@jobsetu/shared';
import { ArrowRightIcon, BriefcaseIcon, MapPinIcon } from 'lucide-react';
import { Link } from 'react-router';
import { EmptyState, ErrorState } from '@/components/common/states';
import { Section, SectionHeader } from '@/components/common/section-header';
import { CompanyLogo } from '@/components/jobs/company-logo';
import { JobCard, JobCardSkeleton } from '@/components/jobs/job-card';
import { JobRow, JobRowSkeleton } from '@/components/jobs/job-row';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useCategories, useCompanies, useJobs, useLocations } from '@/hooks/use-jobs';
import { useSiteSettings } from '@/hooks/use-site-settings';
import { formatCount } from '@/lib/format';
import { iconFor } from '@/lib/icons';
import { cn } from '@/lib/utils';

/* minmax(0, 1fr): a card wider than its column wraps its own text instead of widening the page. */
const GRID = 'grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2 xl:grid-cols-3';

/** A grid of job cards with its own loading, error and empty states. */
function JobGridSection({
  id,
  eyebrow,
  title,
  description,
  query,
  action,
  count,
  hideWhenEmpty = false,
}: {
  id: string;
  eyebrow: string;
  title: string;
  description: string;
  query: JobListQueryInput;
  action: { label: string; to: string };
  count: number;
  hideWhenEmpty?: boolean;
}) {
  const { data, isPending, isError, error, refetch } = useJobs({ ...query, limit: count });
  if (!isPending && !isError && data?.items.length === 0 && hideWhenEmpty) return null;

  return (
    <Section labelledBy={id}>
      <SectionHeader id={id} eyebrow={eyebrow} title={title} description={description} action={action} />
      {isError ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : isPending ? (
        <div className={GRID} aria-busy="true">
          {Array.from({ length: count }, (_, i) => (
            <JobCardSkeleton key={i} />
          ))}
        </div>
      ) : data.items.length === 0 ? (
        <EmptyState title="No listings here yet" description="New openings are added every day. Check back soon or browse all jobs." action={<Link className="text-sm font-medium text-primary hover:underline" to="/jobs">Browse all jobs</Link>} />
      ) : (
        <div className={GRID}>
          {data.items.map((job, i) => (
            <JobCard key={job.id} job={job} index={i} />
          ))}
        </div>
      )}
    </Section>
  );
}

/** Dense ranked list for closing-soon and most-viewed. Sits in a card so two can share a row on large screens. */
function JobListPanel({
  id,
  eyebrow,
  title,
  description,
  query,
  action,
  ranked = false,
}: {
  id: string;
  eyebrow: string;
  title: string;
  description: string;
  query: JobListQueryInput;
  action: { label: string; to: string };
  ranked?: boolean;
}) {
  const { data, isPending, isError, error, refetch } = useJobs({ ...query, limit: 5 });
  const items: JobListItemDTO[] = data?.items ?? [];

  return (
    <Card className="overflow-hidden">
      <section aria-labelledby={id} className="flex h-full flex-col">
        <div className="border-b border-border px-5 pb-4 pt-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-primary">{eyebrow}</p>
          <div className="mt-1 flex items-end justify-between gap-3">
            <h3 id={id} className="text-lg font-semibold tracking-tight">{title}</h3>
            <Link to={action.to} className="shrink-0 text-sm font-medium text-primary hover:underline underline-offset-4">
              {action.label}
            </Link>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">{description}</p>
        </div>
        {isError ? (
          <div className="p-5">
            <ErrorState error={error} onRetry={() => refetch()} />
          </div>
        ) : isPending ? (
          <ul aria-busy="true" className="divide-y divide-border">
            {Array.from({ length: 5 }, (_, i) => (
              <JobRowSkeleton key={i} />
            ))}
          </ul>
        ) : items.length === 0 ? (
          <div className="p-5">
            <EmptyState title="Nothing listed yet" description="We'll show jobs here as soon as they're published." />
          </div>
        ) : (
          <ol className="divide-y divide-border" aria-label={title}>
            {items.map((job, i) => (
              <JobRow key={job.id} job={job} rank={ranked ? i + 1 : undefined} />
            ))}
          </ol>
        )}
      </section>
    </Card>
  );
}

function TrendingCategories() {
  const { data, isPending, isError, error, refetch } = useCategories();
  const categories = (data ?? [])
    .filter((c) => c.openJobs > 0)
    .sort((a, b) => b.openJobs - a.openJobs)
    .slice(0, 8);

  if (!isPending && !isError && categories.length === 0) return null;
  return (
    <Section labelledBy="categories-heading">
      <SectionHeader
        id="categories-heading"
        eyebrow="Trending categories"
        title="Where the openings are"
        description="Categories with the most open roles right now."
        action={{ label: 'All jobs', to: '/jobs' }}
      />
      {isError ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : (
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {isPending
            ? Array.from({ length: 8 }, (_, i) => (
                <li key={i}>
                  <Skeleton className="h-[72px] rounded-xl" />
                </li>
              ))
            : categories.map((c) => {
                const Icon = iconFor(c.icon);
                return (
                  <li key={c.id}>
                    <Link
                      to={`/jobs/category/${c.slug}`}
                      className="group flex h-full items-center gap-3.5 rounded-xl border border-border bg-card p-4 shadow-xs transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-px hover:border-primary/40 hover:shadow-card outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40"
                    >
                      <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
                        <Icon className="size-5" aria-hidden />
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold">{c.name}</span>
                        <span className="text-xs tabular-nums text-muted-foreground">
                          {formatCount(c.openJobs)} open {c.openJobs === 1 ? 'role' : 'roles'}
                        </span>
                      </span>
                    </Link>
                  </li>
                );
              })}
        </ul>
      )}
    </Section>
  );
}

function JobsByCity() {
  const { data, isPending, isError, error, refetch } = useLocations();
  const cities = (data ?? [])
    .filter((l) => l.openJobs > 0)
    .sort((a, b) => b.openJobs - a.openJobs)
    .slice(0, 8);

  if (!isPending && !isError && cities.length === 0) return null;
  return (
    <Section labelledBy="cities-heading">
      <SectionHeader
        id="cities-heading"
        eyebrow="Jobs by city"
        title="Hiring in your city"
        description="Pick a city to see openings near you, or use remote to work from anywhere."
        action={{ label: 'All locations', to: '/jobs' }}
      />
      {isError ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : (
        <ul className="flex flex-wrap gap-2.5">
          {isPending
            ? Array.from({ length: 8 }, (_, i) => (
                <li key={i}>
                  <Skeleton className="h-11 w-40 rounded-full" />
                </li>
              ))
            : cities.map((c) => (
                <li key={c.id}>
                  <Link
                    to={`/jobs/location/${c.slug}`}
                    aria-label={`${c.name}: ${formatCount(c.openJobs)} open jobs`}
                    className="inline-flex h-11 items-center gap-2.5 rounded-full border border-border bg-card pl-3.5 pr-4 text-sm shadow-xs transition-[border-color,transform] duration-200 hover:-translate-y-px hover:border-primary/40 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40"
                  >
                    <MapPinIcon className="size-4 text-primary" aria-hidden />
                    <span className="font-medium">{c.name}</span>
                    <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold tabular-nums text-muted-foreground">
                      {formatCount(c.openJobs)}
                    </span>
                  </Link>
                </li>
              ))}
        </ul>
      )}
    </Section>
  );
}

function PopularCompanies() {
  const { data, isPending, isError, error, refetch } = useCompanies({ limit: 8, hasOpenJobs: true, sort: 'featured' });
  const companies = data?.items ?? [];

  if (!isPending && !isError && companies.length === 0) return null;
  return (
    <Section labelledBy="companies-heading">
      <SectionHeader
        id="companies-heading"
        eyebrow="Popular companies"
        title="Employers hiring now"
        description="Featured employers and companies with open roles on DharamAiTech."
        action={{ label: 'All companies', to: '/companies' }}
      />
      {isError ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : (
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {isPending
            ? Array.from({ length: 8 }, (_, i) => (
                <li key={i}>
                  <Skeleton className="h-[76px] rounded-xl" />
                </li>
              ))
            : companies.map((c) => (
                <li key={c.id}>
                  <Link
                    to={`/companies/${c.slug}`}
                    className="group flex h-full items-center gap-3.5 rounded-xl border border-border bg-card p-4 shadow-xs transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-px hover:border-primary/40 hover:shadow-card outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40"
                  >
                    <CompanyLogo name={c.name} logoUrl={c.logoUrl} size="md" />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1 truncate text-sm font-semibold group-hover:text-primary">
                        <span className="truncate">{c.name}</span>
                      </span>
                      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <BriefcaseIcon className="size-3.5" aria-hidden />
                        {formatCount(c.openJobs)} open {c.openJobs === 1 ? 'role' : 'roles'}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
        </ul>
      )}
    </Section>
  );
}

function EmployerBand() {
  return (
    <section aria-labelledby="employer-band" className="rounded-2xl border border-border bg-surface p-6 sm:p-10">
      <div className="flex flex-col items-start gap-6 md:flex-row md:items-center md:justify-between">
        <div className="max-w-xl">
          <h2 id="employer-band" className="text-xl font-semibold tracking-tight sm:text-2xl">
            Hiring in India? Reach candidates who are searching right now.
          </h2>
          <p className="mt-2 text-sm text-muted-foreground sm:text-[15px]">
            Register your company, get verified, and publish roles for freshers, experienced hires, internships and walk-in drives.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-3">
          <Link
            to="/employer/register"
            className="inline-flex h-11 items-center gap-2 rounded-md bg-primary px-5 text-sm font-medium text-primary-foreground shadow-sm transition hover:bg-primary-hover outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40"
          >
            Post a job <ArrowRightIcon className="size-4" aria-hidden />
          </Link>
          <Link
            to="/companies"
            className={cn(
              'inline-flex h-11 items-center gap-2 rounded-md border border-border bg-card px-5 text-sm font-medium transition hover:bg-secondary outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40',
            )}
          >
            Browse companies
          </Link>
        </div>
      </div>
    </section>
  );
}

/** Everything below the hero, in the order a candidate scans: fresh → featured → urgent → paying → where → who → drives. */
export function DiscoverySections() {
  const settings = useSiteSettings().data;
  const sections = siteSectionsSchema.safeParse(settings?.['site.home_sections']).data ?? HOME_SECTIONS;
  return (
    <div className="mx-auto flex max-w-[1280px] flex-col gap-20 px-4 py-16 sm:px-6 sm:py-20">
      {sections.includes('latest') && <JobGridSection
        id="latest-heading"
        eyebrow="Latest"
        title="Latest job openings"
        description="Published in the last few days, newest first."
        query={{ sort: 'recent' }}
        action={{ label: 'View all jobs', to: '/jobs' }}
        count={6}
      />}

      {sections.includes('featured') && <JobGridSection
        id="featured-heading"
        eyebrow="Featured"
        title="Featured opportunities"
        description="Roles our team has highlighted for their growth and reputation."
        query={{ featured: true }}
        action={{ label: 'All featured', to: '/jobs?featured=true' }}
        count={3}
        hideWhenEmpty
      />}

      {(sections.includes('closing_soon') || sections.includes('most_viewed')) && <div className={sections.includes('closing_soon') && sections.includes('most_viewed') ? 'grid gap-6 lg:grid-cols-2' : 'grid'}>
        {sections.includes('closing_soon') && <JobListPanel
          id="closing-heading"
          eyebrow="Closing soon"
          title="Apply before the deadline"
          description="Listings with the nearest last date to apply."
          query={{ sort: 'deadline' }}
          action={{ label: 'See all', to: '/jobs/closing-soon' }}
        />}
        {sections.includes('most_viewed') && <JobListPanel
          id="viewed-heading"
          eyebrow="Most viewed"
          title="What candidates are opening"
          description="The jobs people looked at the most."
          query={{ sort: 'views' }}
          action={{ label: 'See all', to: '/jobs?sort=views' }}
          ranked
        />}
      </div>}

      {sections.includes('highest_paying') && <JobGridSection
        id="paying-heading"
        eyebrow="Highest paying"
        title="Top salaries on the platform"
        description="Roles with the highest disclosed annual pay. Compare offers before you apply."
        query={{ sort: 'salary_desc' }}
        action={{ label: 'Highest salary', to: '/jobs/highest-paying' }}
        count={3}
      />}

      {sections.includes('categories') && <TrendingCategories />}
      {sections.includes('cities') && <JobsByCity />}
      {sections.includes('companies') && <PopularCompanies />}

      {sections.includes('hiring_drives') && <JobGridSection
        id="drives-heading"
        eyebrow="Recently added"
        title="Hiring drives and walk-ins"
        description="Walk-in interviews and campus drives with dates and venues on the listing."
        query={{ drive: true, sort: 'recent' }}
        action={{ label: 'All drives', to: '/hiring-updates' }}
        count={3}
        hideWhenEmpty
      />}

      {sections.includes('employer') && <EmployerBand />}
    </div>
  );
}
