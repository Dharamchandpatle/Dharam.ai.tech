import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { WaterWaveLoader } from '@/components/ui/water-wave-loader';
import { PageContainer } from '@/components/layout/page-header';
import { JobCardSkeleton } from '@/components/jobs/job-card';
import { JobRowSkeleton } from '@/components/jobs/job-row';

/** Generic page-level skeleton, shown while a lazily loaded route chunk is fetched. */
export function PageSkeleton({ label = 'Loading page' }: { label?: string } = {}) {
  return (
    <PageContainer className="space-y-4 py-10" >
      <div aria-busy="true" aria-label={label} role="status" className="space-y-4">
        <WaterWaveLoader size={40} decorative />
        <Skeleton className="h-8 w-1/3" />
        <Skeleton className="h-4 w-2/3" />
        <Skeleton className="h-40 w-full" />
      </div>
    </PageContainer>
  );
}

/** Skeleton for a listing page: heading band, then a column of job cards. */
export function ListingSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div aria-busy="true" aria-label="Loading jobs" role="status" className="space-y-4">
      <WaterWaveLoader size={24} decorative />
      {Array.from({ length: rows }, (_, i) => (
        <JobCardSkeleton key={i} />
      ))}
    </div>
  );
}

/** Skeleton for a detail page: title, meta and body blocks. */
export function DetailSkeleton() {
  return (
    <PageContainer className="space-y-5 py-10">
      <div aria-busy="true" aria-label="Loading details" role="status" className="space-y-5">
        <Skeleton className="h-9 w-2/3" />
        <Skeleton className="h-5 w-1/3" />
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    </PageContainer>
  );
}

/** Skeleton for an article or prose page. */
export function ProseSkeleton() {
  return (
    <PageContainer width="prose" className="space-y-4 py-12">
      <div aria-busy="true" aria-label="Loading article" role="status" className="space-y-4">
        <Skeleton className="h-9 w-4/5" />
        <Skeleton className="h-4 w-1/3" />
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-4 w-full" />
        ))}
      </div>
    </PageContainer>
  );
}

/** Skeleton for a dense ranked list. */
export function RowsSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <Card className="overflow-hidden">
      <ul aria-busy="true" className="divide-y divide-border">
        {Array.from({ length: rows }, (_, i) => (
          <JobRowSkeleton key={i} />
        ))}
      </ul>
    </Card>
  );
}
