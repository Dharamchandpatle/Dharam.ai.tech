import type { JobListItemDTO, JobSnapshotDTO } from '@jobsetu/shared';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { CompanyLogo } from '@/components/jobs/company-logo';
import { DeadlineBadge } from '@/components/jobs/job-card';
import { Badge } from '@/components/ui/badge';
import { formatSalary } from '@/lib/format';

/** Compact row for personal lists (saved, recently viewed). Falls back to the snapshot if the job closed. */
export function PersonalJobRow({ snapshot, job, meta, actions }: { snapshot: JobSnapshotDTO; job: JobListItemDTO | null; meta?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 rounded-xl border bg-card p-4 sm:flex-row sm:items-start">
      <CompanyLogo name={job?.company.name ?? snapshot.companyName} logoUrl={job?.company.logoUrl ?? null} />
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          {job ? (
            <Link to={`/jobs/${job.slug}`} className="font-semibold hover:text-primary">
              {job.title}
            </Link>
          ) : (
            <span className="font-semibold text-muted-foreground">{snapshot.title}</span>
          )}
          {!job && <Badge variant="outline">No longer accepting applications</Badge>}
          {job && <DeadlineBadge lastDateToApply={job.lastDateToApply} />}
        </div>
        <p className="text-sm text-muted-foreground">
          {job?.company.name ?? snapshot.companyName}
          {job && ` · ${job.locations.map((l) => l.name).join(', ') || 'India'} · ${formatSalary(job.salary)}`}
        </p>
        {meta}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 sm:justify-end">{actions}</div>}
    </div>
  );
}
