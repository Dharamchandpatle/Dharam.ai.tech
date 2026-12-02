import {
  JOB_SECTOR_LABELS,
  JOB_TYPE_LABELS,
  WORK_MODE_LABELS,
  type JobListItemDTO,
} from '@jobsetu/shared';
import { motion } from 'framer-motion';
import {
  BadgeCheckIcon,
  BriefcaseIcon,
  CalendarDaysIcon,
  ClockIcon,
  GraduationCapIcon,
  IndianRupeeIcon,
  MapPinIcon,
  ZapIcon,
} from 'lucide-react';
import { Link } from 'react-router';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { daysLeft, formatDate, formatExperience, formatSalary, timeAgo } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { JobEventSource } from '@jobsetu/shared';
import { CompanyLogo } from './company-logo';
import { SaveJobButton } from './save-job-button';

/** "Closes today" / "3 days left" pill, shown only when the deadline is within a week. */
export function DeadlineBadge({ lastDateToApply }: { lastDateToApply: string | null }) {
  const left = daysLeft(lastDateToApply);
  if (left === null || left > 7) return null;
  return (
    <Badge variant="destructive">
      <ClockIcon /> {left === 0 ? 'Closes today' : `${left} day${left === 1 ? '' : 's'} left`}
    </Badge>
  );
}

function locationLabel(job: JobListItemDTO) {
  const names = job.locations.map((l) => l.name);
  if (job.workMode === 'remote' && names.length === 0) return 'Remote, India';
  if (names.length === 0) return 'India';
  if (names.length > 2) return `${names.slice(0, 2).join(', ')} +${names.length - 2}`;
  return names.join(', ');
}

function batchLabel(batches: number[]) {
  return batches.length ? `Batch ${batches.join(', ')}` : 'Batch not specified';
}

/** Shared meta row used by the card and the compact row: location, experience and salary. */
function JobMeta({ job }: { job: JobListItemDTO }) {
  return (
    <ul className="grid grid-cols-1 gap-x-5 gap-y-2 text-sm text-muted-foreground sm:grid-cols-2">
      <li className="flex min-w-0 items-center gap-2">
        <MapPinIcon className="size-4 shrink-0" aria-hidden />
        <span className="truncate">{locationLabel(job)}</span>
      </li>
      <li className="flex items-center gap-2">
        <BriefcaseIcon className="size-4 shrink-0" aria-hidden />
        <span>{formatExperience(job.experience)}</span>
      </li>
      <li className="flex items-center gap-2 font-medium text-foreground">
        <IndianRupeeIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <span>{formatSalary(job.salary)}</span>
      </li>
      <li className="flex items-center gap-2">
        <GraduationCapIcon className="size-4 shrink-0" aria-hidden />
        <span className="truncate">{batchLabel(job.batches)}</span>
      </li>
    </ul>
  );
}

/** A listing is "New" for seven days after it is published. Computed from the posted date the API returned. */
const isNewListing = (postedAt: string) => Date.now() - Date.parse(postedAt) <= 7 * 24 * 60 * 60 * 1000;

/**
 * `source` names the page that linked here (search, category, company, related…). It is attached to the link so
 * the job page can attribute the view. It contains no personal data.
 */
export function JobCard({
  job,
  index = 0,
  className,
  source,
}: {
  job: JobListItemDTO;
  index?: number;
  className?: string;
  source?: JobEventSource;
}) {
  const deadline = job.lastDateToApply ? `Apply by ${formatDate(job.lastDateToApply)}` : 'Rolling hiring';
  const href = source && source !== 'direct' ? `/jobs/${job.slug}?src=${source}` : `/jobs/${job.slug}`;
  const visibleSkills = job.skills.slice(0, 4);

  return (
    <motion.article
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, delay: Math.min(index, 8) * 0.03 }}
      className={cn('h-full', className)}
    >
      <Card
        className={cn(
          'group relative flex h-full flex-col gap-4 p-5 transition duration-200',
          'hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-lift',
          'focus-within:ring-[3px] focus-within:ring-ring/40',
          job.isFeatured && 'border-accent/60',
        )}
      >
        <div className="flex items-start gap-3.5">
          <CompanyLogo name={job.company.name} logoUrl={job.company.logoUrl} />
          <div className="min-w-0 flex-1">
            <h3 className="text-[15px] font-semibold leading-snug">
              {/* Stretched link: the whole card is one target but only one tab stop. */}
              <Link
                to={href}
                className="rounded-sm outline-none after:absolute after:inset-0 after:rounded-xl group-hover:text-primary focus-visible:text-primary"
              >
                {job.title}
              </Link>
            </h3>
            <p className="mt-0.5 flex items-center gap-1 truncate text-sm text-muted-foreground">
              <Link to={`/companies/${job.company.slug}`} className="relative z-10 truncate rounded-sm outline-none hover:text-primary hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/40">{job.company.name}</Link>
              {job.company.isVerified && (
                <BadgeCheckIcon className="size-4 shrink-0 text-primary" aria-label="Verified company" role="img" />
              )}
            </p>
          </div>
          <SaveJobButton slug={job.slug} title={job.title} className="-mr-1.5 -mt-1" />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {isNewListing(job.postedAt) && <Badge variant="success">New</Badge>}
          {job.isFeatured && (
            <Badge variant="accent">
              <ZapIcon /> Featured
            </Badge>
          )}
          {job.isRecruitmentDrive && <Badge variant="success">Hiring drive</Badge>}
          <Badge variant="secondary">{JOB_TYPE_LABELS[job.jobType]}</Badge>
          <Badge variant="secondary">{WORK_MODE_LABELS[job.workMode]}</Badge>
          {job.sector !== 'private' && <Badge variant="outline">{JOB_SECTOR_LABELS[job.sector]}</Badge>}
          <DeadlineBadge lastDateToApply={job.lastDateToApply} />
        </div>

        <JobMeta job={job} />

        {visibleSkills.length > 0 && (
          <ul className="flex flex-wrap gap-1.5" aria-label="Skills">
            {visibleSkills.map((s) => (
              <li key={s.id} className="rounded-md bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
                {s.name}
              </li>
            ))}
            {job.skills.length > visibleSkills.length && (
              <li className="px-1 py-0.5 text-xs text-muted-foreground">+{job.skills.length - visibleSkills.length} more</li>
            )}
          </ul>
        )}

        <div className="mt-auto flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t pt-3 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <CalendarDaysIcon className="size-3.5" aria-hidden /> {deadline}
          </span>
          <time dateTime={job.postedAt}>Posted {timeAgo(job.postedAt)}</time>
        </div>
      </Card>
    </motion.article>
  );
}

export function JobCardSkeleton() {
  return (
    <Card className="flex h-full flex-col gap-4 p-5" aria-hidden>
      <div className="flex gap-3.5">
        <Skeleton className="size-11 shrink-0 rounded-lg" />
        <div className="flex-1 space-y-2.5">
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-3.5 w-1/2" />
        </div>
      </div>
      <div className="flex gap-1.5">
        <Skeleton className="h-5 w-20 rounded-full" />
        <Skeleton className="h-5 w-16 rounded-full" />
      </div>
      <div className="grid grid-cols-2 gap-2.5">
        <Skeleton className="h-3.5 w-full" />
        <Skeleton className="h-3.5 w-full" />
        <Skeleton className="h-3.5 w-full" />
        <Skeleton className="h-3.5 w-full" />
      </div>
      <div className="mt-auto border-t pt-3">
        <Skeleton className="h-3 w-1/2" />
      </div>
    </Card>
  );
}
