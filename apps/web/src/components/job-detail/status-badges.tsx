import type { JobLifecycleDTO } from '@jobsetu/shared';
import { BadgeCheckIcon, CalendarClockIcon, CircleSlashIcon, ClockIcon, SparklesIcon, ZapIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { daysLeft } from '@/lib/format';

/**
 * Status indicators for a listing. Each one comes from the lifecycle the API derived from stored dates and statuses.
 * "Verified" refers to the company, not to the job posting itself.
 */
export function JobStatusBadges({
  lifecycle,
  isFeatured,
  lastDateToApply,
}: {
  lifecycle: JobLifecycleDTO;
  isFeatured: boolean;
  lastDateToApply: string | null;
}) {
  const left = daysLeft(lastDateToApply);
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label="Listing status">
      {lifecycle.isExpired && (
        <li>
          <Badge variant="secondary">
            <CircleSlashIcon /> Expired
          </Badge>
        </li>
      )}
      {lifecycle.isClosed && (
        <li>
          <Badge variant="secondary">
            <CircleSlashIcon /> Closed by employer
          </Badge>
        </li>
      )}
      {lifecycle.isNew && (
        <li>
          <Badge variant="success">
            <SparklesIcon /> New
          </Badge>
        </li>
      )}
      {lifecycle.isCompanyVerified && (
        <li>
          <Badge variant="default">
            <BadgeCheckIcon /> Verified company
          </Badge>
        </li>
      )}
      {isFeatured && (
        <li>
          <Badge variant="accent">
            <ZapIcon /> Featured
          </Badge>
        </li>
      )}
      {lifecycle.isClosingSoon && left !== null && (
        <li>
          <Badge variant="destructive">
            <ClockIcon /> {left === 0 ? 'Closes today' : `Closes in ${left} day${left === 1 ? '' : 's'}`}
          </Badge>
        </li>
      )}
      {lastDateToApply && !lifecycle.isExpired && !lifecycle.isClosingSoon && (
        <li>
          <Badge variant="outline">
            <CalendarClockIcon /> Open until {new Date(lastDateToApply).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
          </Badge>
        </li>
      )}
    </ul>
  );
}
