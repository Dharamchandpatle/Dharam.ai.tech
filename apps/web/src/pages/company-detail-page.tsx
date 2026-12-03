import { JOB_SECTOR_LABELS, JOB_TYPE_LABELS, type JobListItemDTO } from '@jobsetu/shared';
import { BadgeCheckIcon, ExternalLinkIcon, LinkIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { trackEvent } from '@/lib/analytics';
import { Link, Navigate, useParams } from 'react-router';
import { EmptyState, ErrorState, NotFoundState } from '@/components/common/states';
import { DetailSkeleton } from '@/components/common/skeletons';
import { JobCard, JobCardSkeleton } from '@/components/jobs/job-card';
import { CompanyLogo } from '@/components/jobs/company-logo';
import { ResultsPager } from '@/components/jobs/results-pager';
import { Breadcrumbs } from '@/components/layout/breadcrumbs';
import { ExploreLinks } from '@/components/layout/explore-links';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useDocumentTitle } from '@/hooks/use-document-title';
import { useCompany, useJobs } from '@/hooks/use-jobs';
import { useSeo } from '@/hooks/use-seo';
import { useSlugResolution } from '@/hooks/use-slug-resolution';
import { mediaUrl } from '@/lib/media';
import { ShareLinks } from '@/components/common/share-links';
import { formatCount, formatSalary } from '@/lib/format';
import { breadcrumbJsonLd, organizationJsonLd } from '@/lib/structured-data';
import { paths, ROUTES } from '@/lib/routes';
import { ApiRequestError } from '@/services/api-client';

const NOT_PROVIDED = 'Not provided by the company.';

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export default function CompanyDetailPage() {
  const { slug = '' } = useParams();
  const [page, setPage] = useState(1);
  const company = useCompany(slug);
  const openings = useJobs({ company: slug, page, limit: 10 });
  const c = company.data;
  const cover = c?.coverUrl ? mediaUrl(c.coverUrl) : null;
  const title = c?.seo?.metaTitle || (c ? `${c.name}: jobs and profile` : undefined);
  const description = c?.seo?.metaDescription || c?.description;
  const notFound = company.isError && company.error instanceof ApiRequestError && company.error.isNotFound;
  const resolution = useSlugResolution('company', slug, Boolean(notFound));

  useDocumentTitle(title, description ?? (c ? `${c.name}: open roles, locations and published pay.` : undefined));
  const url = c ? `${window.location.origin}${paths.company(c.slug)}` : undefined;
  const companySlug = c?.slug ?? null;
  useEffect(() => {
    if (companySlug) trackEvent('company_view', { company_slug: companySlug });
  }, [companySlug]);
  useSeo({
    canonicalPath: c ? paths.company(c.slug) : undefined,
    title, description, ogImage: cover,
    jsonLd: c && url
      ? [
          organizationJsonLd(c, url),
          breadcrumbJsonLd([
            { name: 'Home', url: `${window.location.origin}/` },
            { name: 'Companies', url: `${window.location.origin}${ROUTES.companies}` },
            { name: c.name, url },
          ]),
        ]
      : undefined,
  });

  if (company.isPending) return <DetailSkeleton />;
  if (company.isError) {
    if (company.error instanceof ApiRequestError && company.error.isNotFound) {
      if (resolution.data?.status === 'redirect') return <Navigate to={resolution.data.path} replace />;
      return <NotFoundState title="We don’t have this company" description="Browse the company directory to find employers hiring now." links={[{ label: 'All companies', to: ROUTES.companies }]} />;
    }
    return (
      <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
        <ErrorState error={company.error} onRetry={() => company.refetch()} />
      </div>
    );
  }
  if (!c) return null;

  const s = c.stats;
  const salaryRange =
    s.salaryMinAnnual !== null && s.salaryMaxAnnual !== null
      ? formatSalary({ min: s.salaryMinAnnual, max: s.salaryMaxAnnual, currency: 'INR', period: 'year', isDisclosed: true })
      : null;
  const social = [
    { label: 'LinkedIn', href: c.socialLinks.linkedin },
    { label: 'X / Twitter', href: c.socialLinks.twitter },
    { label: 'Official profile', href: c.socialLinks.officialProfile },
  ].filter((l): l is { label: string; href: string } => Boolean(l.href));

  return (
    <article className="mx-auto max-w-[1280px] px-4 py-8 sm:px-6">
      <Breadcrumbs className="mb-6" items={[{ label: 'Companies', to: ROUTES.companies }, { label: c.name }]} />
      <Link className="mb-4 inline-block text-sm underline" to={'/report-job?type=companies&job=' + c.slug}>Report this company</Link>
      {cover && <img className="mb-6 aspect-[4/1] w-full rounded-xl border border-border object-cover" src={cover} alt="" decoding="async" />}

      <header className="flex flex-col gap-5 border-b border-border pb-8 sm:flex-row sm:items-start">
        <CompanyLogo name={c.name} logoUrl={c.logoUrl} size="lg" />
        <div className="min-w-0 flex-1 space-y-2.5">
          <h1 id="page-title" tabIndex={-1} className="flex flex-wrap items-center gap-2 text-balance text-3xl font-semibold tracking-tight outline-none">
            {c.name}
            {c.isVerified ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-primary-soft px-2.5 py-0.5 text-sm font-medium text-primary">
                <BadgeCheckIcon className="size-4" aria-hidden /> Verified by DharamAiTech
              </span>
            ) : (
              <span className="rounded-full border px-2.5 py-0.5 text-sm font-normal text-muted-foreground">Not verified by DharamAiTech yet</span>
            )}
          </h1>
          <div className="flex flex-wrap gap-1.5">
            <Badge variant="outline">{JOB_SECTOR_LABELS[c.type]}</Badge>
            {c.industry && <Badge variant="secondary">{c.industry}</Badge>}
            {c.headquarters && <Badge variant="secondary">HQ: {c.headquarters}</Badge>}
            {c.size && <Badge variant="secondary">{c.size} employees</Badge>}
            {c.foundedYear && <Badge variant="secondary">Founded {c.foundedYear}</Badge>}
          </div>
          <p className="max-w-3xl text-[15px] leading-relaxed text-muted-foreground">{c.description ?? 'The company has not added a description yet.'}</p>
          {!!c.officeLocations?.length && <p className="text-sm text-muted-foreground">Offices · {c.officeLocations.join(', ')}</p>}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {c.website ? (
              <Button asChild variant="outline">
                <a href={c.website} target="_blank" rel="noopener noreferrer nofollow">
                  <ExternalLinkIcon /> Official website
                </a>
              </Button>
            ) : (
              <span className="text-sm text-muted-foreground">Website: {NOT_PROVIDED}</span>
            )}
            {c.careersUrl && <Button asChild variant="outline"><a href={c.careersUrl} target="_blank" rel="noopener noreferrer nofollow"><ExternalLinkIcon /> Careers website</a></Button>}
            {social.map((l) => (
              <Button key={l.label} asChild variant="ghost" size="sm">
                <a href={l.href} target="_blank" rel="noopener noreferrer nofollow">
                  <LinkIcon /> {l.label}
                </a>
              </Button>
            ))}
          </div>
        </div>
      </header>
      <div className="py-4"><ShareLinks url={url ?? ''} title={c?.name ?? ''} /></div>

      <section aria-labelledby="hiring-heading" className="mt-8 space-y-4">
        <h2 id="hiring-heading" className="text-lg font-semibold tracking-tight">
          Hiring now
        </h2>
        <p className="text-sm text-muted-foreground">Every figure below is counted from this company’s open listings on DharamAiTech.</p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Open roles" value={formatCount(s.openJobs)} />
          <Stat label="Added this week" value={formatCount(s.newThisWeek)} />
          <Stat label="Closing within 7 days" value={formatCount(s.closingSoon)} />
          <Stat label="Walk-ins and drives" value={formatCount(s.walkInDrives)} />
        </div>
        <Card>
          <CardContent className="space-y-1 text-sm">
            <p className="font-medium">Pay</p>
            {s.salaryDisclosedCount > 0 ? (
              <p>
                {formatCount(s.salaryDisclosedCount)} of {formatCount(s.openJobs)} open {s.openJobs === 1 ? 'role' : 'roles'} publish a salary.
                {salaryRange && <> Published range: <span className="font-medium">{salaryRange}</span>. Monthly stipends are converted to annual figures.</>}
              </p>
            ) : (
              <p className="text-muted-foreground">
                {s.openJobs === 0 ? 'No open roles to show pay for.' : 'None of the open roles publish a salary. Undisclosed pay is never estimated.'}
              </p>
            )}
          </CardContent>
        </Card>
      </section>

      <div className="mt-10 grid gap-8 lg:grid-cols-[minmax(0,1fr)_17rem]">
        <section aria-labelledby="openings-heading" className="min-w-0">
          <h2 id="openings-heading" className="mb-5 text-lg font-semibold tracking-tight">
            Open positions ({formatCount(c.openJobs)})
          </h2>
          {openings.isError ? (
            <ErrorState error={openings.error} onRetry={() => openings.refetch()} />
          ) : openings.isPending ? (
            <div className="space-y-4">
              {Array.from({ length: 3 }, (_, i) => (
                <JobCardSkeleton key={i} />
              ))}
            </div>
          ) : openings.data.items.length === 0 ? (
            <EmptyState title={`${c.name} has no open positions right now`} description="New roles appear here as the company publishes them." />
          ) : (
            <>
              <ul className="space-y-4" aria-label="Open positions">
                {openings.data.items.map((j: JobListItemDTO, i) => (
                  <li key={j.id}>
                    <JobCard job={j} index={i} source="company" />
                  </li>
                ))}
              </ul>
              <ResultsPager meta={openings.data.pagination} onPage={setPage} />
            </>
          )}
        </section>

        <aside aria-label="Where and what they hire" className="space-y-6 text-sm">
          <FacetList title="Locations" items={c.locations} base={paths.jobsByCompany(c.slug)} param="location" />
          <FacetList title="Categories" items={c.categories} base={paths.jobsByCompany(c.slug)} param="category" />
          <FacetList title="Job types" items={c.jobTypes.map((t) => ({ ...t, label: JOB_TYPE_LABELS[t.value as keyof typeof JOB_TYPE_LABELS] ?? t.label }))} base={paths.jobsByCompany(c.slug)} param="jobType" />
          <FacetList title="Graduation batches" items={c.batches.map((b) => ({ ...b, label: `Batch ${b.label}` }))} base={paths.jobsByCompany(c.slug)} param="batch" />
          <Link to={paths.jobsByCompany(c.slug)} className="inline-flex font-medium text-primary hover:underline underline-offset-4">
            See all {c.name} listings with filters
          </Link>
        </aside>
      </div>

      <ExploreLinks />
    </article>
  );
}

/** Counts from this company's open listings, each linking to the company's filtered listings. */
function FacetList({
  title,
  items,
  base,
  param,
}: {
  title: string;
  items: { value: string; label: string; count: number }[] | undefined;
  base: string;
  param: string;
}) {
  if (!items?.length) return null;
  return (
    <div>
      <h3 className="mb-2 font-semibold">{title}</h3>
      <ul className="space-y-1.5">
        {items.slice(0, 8).map((i) => (
          <li key={i.value} className="flex justify-between gap-2">
            <Link to={`${base}?${param}=${encodeURIComponent(i.value)}`} className="truncate text-primary hover:underline underline-offset-4">
              {i.label}
            </Link>
            <span className="shrink-0 tabular-nums text-muted-foreground">{formatCount(i.count)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
