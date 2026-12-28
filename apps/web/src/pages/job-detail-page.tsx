import {
  EXPERIENCE_LEVEL_LABELS,
  JOB_EVENT_SOURCES,
  JOB_TYPE_LABELS,
  WORK_MODE_LABELS,
  type JobEventSource,
} from '@jobsetu/shared';
import { BadgeCheckIcon, BriefcaseIcon, CalendarIcon, EyeIcon, GraduationCapIcon, IndianRupeeIcon, MapPinIcon, ZapIcon } from 'lucide-react';
import { useEffect } from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router';
import { trackEvent } from '@/lib/analytics';
import { EmptyState, ErrorState, NotFoundState } from '@/components/common/states';
import { DetailSkeleton } from '@/components/common/skeletons';
import { Breadcrumbs } from '@/components/layout/breadcrumbs';
import { ExploreLinks } from '@/components/layout/explore-links';
import { CompanyLogo } from '@/components/jobs/company-logo';
import { CmsBannerSlot } from '@/components/layout/cms-banner';
import { ApplyPanel } from '@/components/job-detail/apply-panel';
import { JobDetailSections } from '@/components/job-detail/detail-sections';
import { JobStatusBadges } from '@/components/job-detail/status-badges';
import { RelatedJobs } from '@/components/job-detail/related-jobs';
import { SharePanel } from '@/components/job-detail/share-panel';
import { Card, CardContent } from '@/components/ui/card';
import { useDocumentTitle } from '@/hooks/use-document-title';
import { useJob } from '@/hooks/use-jobs';
import { snippet, useSeo } from '@/hooks/use-seo';
import { useSlugResolution } from '@/hooks/use-slug-resolution';
import { breadcrumbJsonLd, jobPostingJsonLd } from '@/lib/structured-data';
import { mediaUrl } from '@/lib/media';
import { formatJobDeadline, formatExperience, formatSalary, timeAgo } from '@/lib/format';
import { paths, ROUTES } from '@/lib/routes';
import { jobsService } from '@/services/jobs.service';
import { ApiRequestError } from '@/services/api-client';

/** The `src` parameter is attribution. Only known sources are accepted; anything else counts as direct. */
function parseSource(value: string | null): JobEventSource {
  return (JOB_EVENT_SOURCES as readonly string[]).includes(value ?? '') ? (value as JobEventSource) : 'direct';
}

export default function JobDetailPage() {
  const { slug = '' } = useParams();
  const [params] = useSearchParams();
  const source = parseSource(params.get('src'));
  const { data: job, isPending, isError, error, refetch } = useJob(slug, source);
  const url = job ? `${window.location.origin}${paths.job(job.slug)}` : undefined;
  const jobId = job?.id ?? null;
  useEffect(() => {
    if (job) trackEvent('job_view', { job_id: job.id, expired: job.lifecycle.isExpired, source });
    // One view per loaded listing; the analysis of a listing's views is keyed on its id.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobId]);

  const title = job?.seo?.metaTitle || (job ? `${job.title} at ${job.company.name}` : undefined);
  const description = job?.seo?.metaDescription || snippet(job?.description);
  useDocumentTitle(title, description ?? undefined);
  // Expired listings are never presented as open: no JobPosting markup, and search engines are asked not to list them.
  const expired = job ? !job.lifecycle.canApply : true;
  useSeo({
    canonicalPath: job ? paths.job(job.slug) : undefined,
    robots: expired ? 'noindex' : 'index',
    title, description, ogImage: job?.seo?.socialImage ? mediaUrl(job.seo.socialImage) : null,
    jsonLd: job && url
      ? [
          ...(expired ? [] : [jobPostingJsonLd(job, url)]),
          breadcrumbJsonLd([
            { name: 'Home', url: `${window.location.origin}/` },
            { name: 'All jobs', url: `${window.location.origin}${ROUTES.jobs}` },
            { name: job.title, url },
          ]),
        ]
      : undefined,
  });

  const notFound = isError && error instanceof ApiRequestError && error.isNotFound;
  const resolution = useSlugResolution('job', slug, notFound);

  if (isPending) return <DetailSkeleton />;
  if (isError) {
    if (error instanceof ApiRequestError && error.isNotFound) {
      if (resolution.data?.status === 'redirect') return <Navigate to={resolution.data.path} replace />;
      if (resolution.data?.status === 'gone') {
        return (
          <NotFoundState
            title="This listing has been removed"
            description="The employer or our team took this listing down. Search for similar openings instead."
            links={[{ label: 'All jobs', to: ROUTES.jobs }, { label: 'Companies', to: ROUTES.companies }]}
          />
        );
      }
      return (
        <NotFoundState
          title="We can’t find this job"
          description="The link may be wrong, or the listing was removed. Expired and closed listings stay visible with their status."
          links={[{ label: 'All jobs', to: ROUTES.jobs }, { label: 'Companies', to: ROUTES.companies }]}
        />
      );
    }
    return (
      <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
        <ErrorState error={error} onRetry={() => refetch()} />
      </div>
    );
  }
  if (!job) return <EmptyState title="Job unavailable" />;

  const c = job.company;
  const categoryCrumb = job.category ? [{ label: job.category.name, to: paths.jobsByCategory(job.category.slug) }] : [];

  return (
    <article className="mx-auto max-w-[1280px] px-4 py-8 sm:px-6">
      <Breadcrumbs
        className="mb-6"
        items={[{ label: 'All jobs', to: ROUTES.jobs }, ...categoryCrumb, { label: job.title }]}
      />

      {/* Header: identity, status, the apply action and the save/share actions. */}
      <header className="space-y-5 border-b border-border pb-8">
        <div className="flex gap-4">
          <CompanyLogo name={c.name} logoUrl={c.logoUrl} size="lg" />
          <div className="min-w-0 space-y-1.5">
            <h1 id="page-title" tabIndex={-1} className="text-balance text-2xl font-semibold tracking-tight outline-none sm:text-3xl">
              {job.title}
            </h1>
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[15px] text-muted-foreground">
              <Link to={paths.company(c.slug)} className="font-medium text-foreground hover:text-primary hover:underline underline-offset-4">
                {c.name}
              </Link>
              {c.isVerified ? (
                <span className="inline-flex items-center gap-1 text-primary">
                  <BadgeCheckIcon className="size-4" aria-hidden /> Verified by DharamAiTech
                </span>
              ) : (
                <span className="text-xs">Not verified by DharamAiTech yet</span>
              )}
            </p>
            <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <MapPinIcon className="size-4" aria-hidden />
                {job.locations.length ? job.locations.map((l) => l.name).join(', ') : 'India'}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <BriefcaseIcon className="size-4" aria-hidden />
                {JOB_TYPE_LABELS[job.jobType]} · {WORK_MODE_LABELS[job.workMode]}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <IndianRupeeIcon className="size-4" aria-hidden />
                {job.salary.isDisclosed ? formatSalary(job.salary) : 'Salary not disclosed'}
              </span>
            </p>
          </div>
        </div>

        <JobStatusBadges lifecycle={job.lifecycle} isFeatured={job.isFeatured} lastDateToApply={job.lastDateToApply} />

        <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <ApplyPanel job={job} source={source} onTrack={(s) => {
            trackEvent('apply_click', { job_id: job.id, source: s, expired: job.lifecycle.isExpired });
            void jobsService.trackApply(job.slug, s).catch(() => undefined);
          }} />
          <SharePanel
            slug={job.slug}
            title={`${job.title} at ${c.name}`}
            source={source}
            onRecord={(type) => void jobsService.recordEvent(job.slug, type, source)}
          />
        </div>
      </header>

      <div className="mt-8 grid gap-10 lg:grid-cols-[minmax(0,1fr)_19rem]">
        <div className="min-w-0">
          <JobDetailSections job={job} />
          {job.officialSourceUrl && <p className="mt-5 text-sm"><a className="font-medium text-primary underline-offset-4 hover:underline" href={job.officialSourceUrl} target="_blank" rel="noopener noreferrer nofollow">View official source</a></p>}
        </div>

        <aside aria-label="Key facts" className="space-y-5 lg:sticky lg:top-24 lg:self-start">
          <CmsBannerSlot placement="sidebar" />
          <Card>
            <CardContent className="space-y-4 text-sm">
              <h2 className="font-semibold">Key facts</h2>
              <dl className="space-y-3">
                <div className="flex justify-between gap-3">
                  <dt className="text-muted-foreground">Experience</dt>
                  <dd className="text-right font-medium">{formatExperience(job.experience)}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-muted-foreground">Level</dt>
                  <dd className="text-right font-medium">{EXPERIENCE_LEVEL_LABELS[job.experienceLevel]}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-muted-foreground">Salary</dt>
                  <dd className="text-right font-medium">{job.salary.isDisclosed ? formatSalary(job.salary) : 'Not disclosed'}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-muted-foreground">Last date</dt>
                  <dd className="text-right font-medium">{job.lastDateToApply ? formatJobDeadline(job.lastDateToApply, job.deadlineHasTime) : 'Not stated'}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-muted-foreground">Posted</dt>
                  <dd className="text-right font-medium">
                    <time dateTime={job.postedAt}>{timeAgo(job.postedAt)}</time>
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-muted-foreground">Views</dt>
                  <dd className="inline-flex items-center gap-1 font-medium">
                    <EyeIcon className="size-3.5" aria-hidden /> {job.views.toLocaleString('en-IN')}
                  </dd>
                </div>
              </dl>

              <div className="space-y-2 border-t border-border pt-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Browse more</p>
                <ul className="flex flex-wrap gap-1.5">
                  {job.locations.map((l) => (
                    <li key={l.id}>
                      <Link to={paths.jobsByLocation(l.slug)} className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs hover:border-primary/40 hover:text-primary">
                        <MapPinIcon className="size-3" aria-hidden /> {l.name}
                      </Link>
                    </li>
                  ))}
                  {job.batches.map((y) => (
                    <li key={y}>
                      <Link to={paths.jobsByBatch(y)} className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs hover:border-primary/40 hover:text-primary">
                        <GraduationCapIcon className="size-3" aria-hidden /> Batch {y}
                      </Link>
                    </li>
                  ))}
                  {job.drive && (
                    <li>
                      <Link to={paths.hiringUpdate(job.slug)} className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs hover:border-primary/40 hover:text-primary">
                        <CalendarIcon className="size-3" aria-hidden /> Hiring drive details
                      </Link>
                    </li>
                  )}
                  {job.lifecycle.isNew && (
                    <li>
                      <Link to={ROUTES.latest} className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs hover:border-primary/40 hover:text-primary">
                        <ZapIcon className="size-3" aria-hidden /> Latest jobs
                      </Link>
                    </li>
                  )}
                </ul>
              </div>
            </CardContent>
          </Card>
        </aside>
      </div>

      <section aria-labelledby="related-heading" className="mt-14 border-t border-border pt-10">
        <h2 id="related-heading" className="mb-6 text-2xl font-semibold tracking-tight">
          Related openings
        </h2>
        <RelatedJobs slug={job.slug} companyName={c.name} />
      </section>

      <ExploreLinks />
    </article>
  );
}
