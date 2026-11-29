import { useMutation } from '@tanstack/react-query';
import { Link } from 'react-router';
import { EmptyState, ErrorState } from '@/components/common/states';
import { DashboardHeader } from '@/components/dashboard/dashboard-layout';
import { PersonalJobRow } from '@/components/dashboard/personal-job-row';
import { SaveJobButton } from '@/components/jobs/save-job-button';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useDocumentTitle } from '@/hooks/use-document-title';
import { useInvalidateMe, useProfile, useRecentlyViewed } from '@/hooks/use-me';
import { timeAgo } from '@/lib/format';
import { meService } from '@/services/me.service';

export default function RecentPage() {
  useDocumentTitle('Recently viewed');
  const { data, isLoading, isError, error, refetch } = useRecentlyViewed();
  const { data: profile } = useProfile();
  const invalidate = useInvalidateMe();
  const clear = useMutation({ mutationFn: meService.clearRecentlyViewed, onSuccess: invalidate });
  const personalisationOff = profile?.consent.personalization === false;

  return (
    <>
      <DashboardHeader
        title="Recently viewed"
        description="Jobs you opened in the last 90 days. Only you can see this."
        actions={(data?.length ?? 0) > 0 && <Button variant="outline" onClick={() => clear.mutate()} disabled={clear.isPending}>Clear history</Button>}
      />
      {personalisationOff && (
        <p className="mb-4 rounded-lg border px-4 py-3 text-sm text-muted-foreground">
          History is paused because personalisation is turned off in <Link to="/dashboard/settings" className="font-medium text-primary hover:underline">Settings</Link>.
        </p>
      )}
      {isError ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : isLoading ? (
        <div className="space-y-3">{Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-20 rounded-xl" />)}</div>
      ) : !data?.length ? (
        <EmptyState title="Nothing here yet" description="Jobs you open will appear here so you can find them again." action={<Button asChild><Link to="/jobs">Browse jobs</Link></Button>} />
      ) : (
        <div className="space-y-3">
          {data.map((r) => (
            <PersonalJobRow
              key={r.snapshot.slug}
              snapshot={r.snapshot}
              job={r.job}
              meta={<p className="text-xs text-muted-foreground">Viewed {timeAgo(r.viewedAt)}</p>}
              actions={r.job && <SaveJobButton slug={r.job.slug} title={r.job.title} />}
            />
          ))}
        </div>
      )}
    </>
  );
}
