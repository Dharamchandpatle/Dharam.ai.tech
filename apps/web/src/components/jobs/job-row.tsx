import type { JobListItemDTO } from '@jobsetu/shared';
import { Link } from 'react-router';
import { Skeleton } from '@/components/ui/skeleton';
import { daysLeft, formatSalary } from '@/lib/format';
import { cn } from '@/lib/utils';
import { CompanyLogo } from './company-logo';
import { SaveJobButton } from './save-job-button';

/** Dense single-line listing for ranked lists (closing soon, most viewed). */
export function JobRow({ job, rank, className }: { job: JobListItemDTO; rank?: number; className?: string }) {
  const left = daysLeft(job.lastDateToApply);
  const deadline = left === null ? 'Rolling hiring' : left === 0 ? 'Closes today' : `${left} day${left === 1 ? '' : 's'} left`;
  const urgent = left !== null && left <= 3;

  return (
    <li className={cn('group relative flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-secondary/60 focus-within:bg-secondary/60', className)}>
      {rank !== undefined && (
        <span aria-hidden className="w-5 shrink-0 text-center text-sm font-semibold tabular-nums text-muted-foreground">
          {rank}
        </span>
      )}
      <CompanyLogo name={job.company.name} logoUrl={job.company.logoUrl} size="sm" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold group-hover:text-primary">
          <Link to={`/jobs/${job.slug}`} className="rounded-sm outline-none after:absolute after:inset-0 focus-visible:text-primary">
            {job.title}
          </Link>
        </p>
        <p className="truncate text-xs text-muted-foreground">
          {job.company.name} · {job.locations[0]?.name ?? (job.workMode === 'remote' ? 'Remote' : 'India')}
        </p>
      </div>
      <div className="hidden shrink-0 text-right sm:block">
        <p className="text-sm font-medium">{formatSalary(job.salary)}</p>
        <p className={cn('text-xs', urgent ? 'font-medium text-destructive' : 'text-muted-foreground')}>{deadline}</p>
      </div>
      <SaveJobButton slug={job.slug} title={job.title} className="relative z-10 shrink-0" />
    </li>
  );
}

export function JobRowSkeleton() {
  return (
    <li className="flex items-center gap-3 px-4 py-3.5" aria-hidden>
      <Skeleton className="size-9 rounded-md" />
      <div className="flex-1 space-y-2">
        <Skeleton className="h-3.5 w-2/3" />
        <Skeleton className="h-3 w-1/3" />
      </div>
      <Skeleton className="hidden h-3.5 w-20 sm:block" />
    </li>
  );
}
