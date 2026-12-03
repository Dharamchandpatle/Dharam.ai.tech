import { CalendarDaysIcon, MapPinIcon, ArrowRightIcon } from 'lucide-react';
import { Link, useParams } from 'react-router';
import { ErrorState, NotFoundState, EmptyState } from '@/components/common/states';
import { DetailSkeleton, RowsSkeleton } from '@/components/common/skeletons';
import { CompanyLogo } from '@/components/jobs/company-logo';
import { ExploreLinks } from '@/components/layout/explore-links';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useDocumentTitle } from '@/hooks/use-document-title';
import { useJob, useJobs } from '@/hooks/use-jobs';
import { formatDate, timeAgo } from '@/lib/format';
import { paths, ROUTES } from '@/lib/routes';
import { ApiRequestError } from '@/services/api-client';

/** Hiring updates are the platform's recruitment drives. Each one is a real job listing flagged as a drive. */
export function HiringUpdatesPage() {
  useDocumentTitle('Hiring updates', 'Walk-in interviews and recruitment drives from employers on DharamAiTech, with dates and venues.');
  const drives = useJobs({ drive: true, sort: 'recent', limit: 30 });

  return (
    <>
      <PageHeader
        eyebrow="Hiring updates"
        title="Hiring drives and walk-ins"
        description="Walk-in interviews and recruitment drives from employers on DharamAiTech. Each update links to the full listing. Company news and notices are coming later."
        breadcrumbs={[{ label: 'Hiring updates' }]}
      />
      <PageContainer className="py-10">
        {drives.isError ? (
          <ErrorState error={drives.error} onRetry={() => drives.refetch()} />
        ) : drives.isPending ? (
          <RowsSkeleton rows={5} />
        ) : drives.data.items.length === 0 ? (
          <EmptyState
            title="No hiring drives are scheduled right now"
            description="Drives are added as employers publish them. Browse open jobs in the meantime."
            action={
              <Button asChild variant="outline">
                <Link to={ROUTES.jobs}>Browse all jobs</Link>
              </Button>
            }
          />
        ) : (
          <ul className="space-y-3" aria-label="Hiring drives">
            {drives.data.items.map((job) => (
              <li key={job.id}>
                <Card className="group flex flex-col gap-4 p-5 transition-[border-color,box-shadow] hover:border-primary/30 hover:shadow-card sm:flex-row sm:items-center">
                  <CompanyLogo name={job.company.name} logoUrl={job.company.logoUrl} />
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <Badge variant="success">Hiring drive</Badge>
                      <span>Posted {timeAgo(job.postedAt)}</span>
                    </p>
                    <h2 className="mt-1.5 text-base font-semibold leading-snug">
                      <Link to={paths.hiringUpdate(job.slug)} className="rounded-sm outline-none after:absolute after:inset-0 group-hover:text-primary focus-visible:text-primary">
                        {job.title}
                      </Link>
                    </h2>
                    <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
                      <span>{job.company.name}</span>
                      <span className="inline-flex items-center gap-1">
                        <MapPinIcon className="size-3.5" aria-hidden />
                        {job.locations.map((l) => l.name).join(', ') || 'India'}
                      </span>
                      {job.lastDateToApply && (
                        <span className="inline-flex items-center gap-1">
                          <CalendarDaysIcon className="size-3.5" aria-hidden />
                          Apply by {formatDate(job.lastDateToApply)}
                        </span>
                      )}
                    </p>
                  </div>
                  <ArrowRightIcon className="hidden size-5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 sm:block" aria-hidden />
                </Card>
              </li>
            ))}
          </ul>
        )}
        <ExploreLinks />
      </PageContainer>
    </>
  );
}

/** One hiring drive: date, venue and the link to the full listing. Non-drive slugs are not shown here. */
export function HiringUpdateDetailPage() {
  const { slug = '' } = useParams();
  const job = useJob(slug);
  useDocumentTitle(job.data ? `${job.data.title} hiring drive` : undefined);

  if (job.isPending) return <DetailSkeleton />;
  if (job.isError) {
    if (job.error instanceof ApiRequestError && job.error.isNotFound) {
      return <NotFoundState title="This hiring update is no longer available" description="The drive may have ended or been closed." links={[{ label: 'Hiring updates', to: ROUTES.hiringUpdates }]} />;
    }
    return (
      <PageContainer className="py-10">
        <ErrorState error={job.error} onRetry={() => job.refetch()} />
      </PageContainer>
    );
  }
  const j = job.data;
  if (!j.drive && !j.isRecruitmentDrive) {
    return (
      <NotFoundState
        title="This listing is not a hiring drive"
        description="It is a regular job listing. You can view it on its own page."
        links={[{ label: 'View the job', to: paths.job(j.slug) }, { label: 'Hiring updates', to: ROUTES.hiringUpdates }]}
      />
    );
  }

  return (
    <>
      <PageHeader
        eyebrow="Hiring drive"
        title={j.title}
        description={`${j.company.name}${j.locations.length ? ` · ${j.locations.map((l) => l.name).join(', ')}` : ''}`}
        breadcrumbs={[{ label: 'Hiring updates', to: ROUTES.hiringUpdates }, { label: j.title }]}
        actions={
          <Button asChild>
            <Link to={paths.job(j.slug)}>
              View full listing <ArrowRightIcon />
            </Link>
          </Button>
        }
      />
      <PageContainer className="grid gap-6 py-10 md:grid-cols-[1fr_18rem]">
        <div className="space-y-6">
          <Card className="space-y-4 p-6">
            <div className="flex items-center gap-3">
              <CompanyLogo name={j.company.name} logoUrl={j.company.logoUrl} size="lg" />
              <div>
                <p className="font-semibold">{j.company.name}</p>
                <p className="text-sm text-muted-foreground">{j.company.industry ?? 'Employer on DharamAiTech'}</p>
              </div>
            </div>
            <dl className="grid gap-4 sm:grid-cols-2">
              <div>
                <dt className="text-xs text-muted-foreground">Drive date</dt>
                <dd className="font-medium">{j.drive?.date ? formatDate(j.drive.date) : 'Listed on the job page'}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Venue</dt>
                <dd className="font-medium">{j.drive?.venue ?? 'Listed on the job page'}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Last date to apply</dt>
                <dd className="font-medium">{j.lastDateToApply ? formatDate(j.lastDateToApply) : 'Open until filled'}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Openings</dt>
                <dd className="font-medium">{j.openings ?? 'Not specified'}</dd>
              </div>
            </dl>
          </Card>
          <p className="text-sm text-muted-foreground">
            Confirm the date, venue and documents on the full listing before you travel. Never pay anyone to attend a drive.
          </p>
        </div>
        <aside className="space-y-3 text-sm">
          <p className="font-semibold">Related</p>
          <Link className="block text-primary hover:underline" to={paths.company(j.company.slug)}>
            About {j.company.name}
          </Link>
          <Link className="block text-primary hover:underline" to={paths.jobsByCompany(j.company.slug)}>
            All {j.company.name} jobs
          </Link>
          <Link className="block text-primary hover:underline" to={ROUTES.hiringUpdates}>
            All hiring drives
          </Link>
        </aside>
      </PageContainer>
    </>
  );
}
