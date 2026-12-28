import type { JobLifecycleDTO } from '@jobsetu/shared';
import { jobDeadlinePassed, startOfTodayIST } from '../repositories/job.repository';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface LifecycleInput {
  status: string;
  postedAt?: Date | null;
  lastDateToApply?: Date | null;
  deadlineHasTime?: boolean;
  company?: { isVerified?: boolean } | null;
}

/**
 * Status flags derived from stored data only. A listing with no deadline is never "closing soon" or "expired",
 * and a listing with no posted date is never "new".
 */
export function lifecycleOf(job: LifecycleInput, now = new Date()): JobLifecycleDTO {
  const today = startOfTodayIST(now);
  const deadline = job.lastDateToApply ? new Date(job.lastDateToApply) : null;
  const pastDeadline = jobDeadlinePassed(deadline, job.deadlineHasTime, now);
  const isExpired = job.status === 'expired' || pastDeadline;
  const isClosed = job.status === 'closed';
  const isNew = job.status === 'published' && job.postedAt !== null && job.postedAt !== undefined && now.getTime() - new Date(job.postedAt).getTime() <= 7 * DAY_MS;
  const isClosingSoon = job.status === 'published' && deadline !== null && !pastDeadline && deadline.getTime() < today.getTime() + 7 * DAY_MS;
  return {
    isNew,
    isClosingSoon,
    isExpired,
    isClosed,
    isCompanyVerified: Boolean(job.company?.isVerified),
    canApply: job.status === 'published' && !isExpired && !isClosed,
  };
}
