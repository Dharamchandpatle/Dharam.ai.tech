import type { JobListQueryInput } from '@jobsetu/shared';
import { useQueries } from '@tanstack/react-query';
import { ClockIcon, GraduationCapIcon, HouseIcon, LandmarkIcon, SproutIcon, TrendingUpIcon, type LucideIcon } from 'lucide-react';
import { Link } from 'react-router';
import { queryKeys } from '@/hooks/use-jobs';
import { jobsService } from '@/services/jobs.service';
import { cn } from '@/lib/utils';
import { formatCount } from '@/lib/format';

interface Chip {
  label: string;
  icon: LucideIcon;
  to: string;
  /** Filter that yields a live count. `null` means the chip is a sort, so no count is shown. */
  countQuery: JobListQueryInput | null;
}

export const QUICK_CHIPS: Chip[] = [
  { label: 'Freshers', icon: SproutIcon, to: '/jobs/freshers', countQuery: { experienceLevel: ['fresher'] } },
  { label: 'Internships', icon: GraduationCapIcon, to: '/jobs/internships', countQuery: { jobType: ['internship'] } },
  { label: 'Remote', icon: HouseIcon, to: '/jobs/remote', countQuery: { workMode: ['remote'] } },
  {
    label: 'Experienced',
    icon: TrendingUpIcon,
    to: '/jobs/experienced',
    countQuery: { experienceLevel: ['mid', 'senior', 'lead'] },
  },
  { label: 'Government Jobs', icon: LandmarkIcon, to: '/jobs/government', countQuery: { sector: ['government', 'psu'] } },
  { label: 'Closing Soon', icon: ClockIcon, to: '/jobs/closing-soon', countQuery: null },
];

/** Counts come from the API (limit 1: only the pagination total is needed). Cached, so chips cost one request each per visit. */
export function QuickChips() {
  const countable = QUICK_CHIPS.filter((c) => c.countQuery);
  const results = useQueries({
    queries: countable.map((c) => {
      const query = { ...c.countQuery, limit: 1 } as JobListQueryInput;
      return {
        queryKey: queryKeys.jobs(query),
        queryFn: ({ signal }: { signal: AbortSignal }) => jobsService.list(query, signal),
        staleTime: 5 * 60_000,
      };
    }),
  });
  const counts = new Map(countable.map((c, i) => [c.label, results[i]]));

  return (
    <ul className="flex flex-wrap justify-center gap-2" aria-label="Quick filters">
      {QUICK_CHIPS.map((chip) => {
        const Icon = chip.icon;
        const result = counts.get(chip.label);
        const total = result?.data?.pagination.total;
        return (
          <li key={chip.label}>
            <Link
              to={chip.to}
              aria-label={total !== undefined ? `${chip.label}, ${formatCount(total)} jobs` : chip.label}
              className={cn(
                'group inline-flex h-9 items-center gap-2 rounded-full border border-border bg-card px-3.5 text-sm font-medium text-foreground shadow-xs',
                'transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-px hover:border-primary/40 hover:shadow-card',
                'outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40',
              )}
            >
              <Icon className="size-4 text-primary" aria-hidden />
              {chip.label}
              {result?.isPending && chip.countQuery && <span className="h-3.5 w-7 animate-pulse rounded bg-muted" aria-hidden />}
              {total !== undefined && (
                <span className="rounded-full bg-primary-soft px-1.5 text-xs font-semibold tabular-nums text-primary">
                  {formatCount(total)}
                </span>
              )}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
