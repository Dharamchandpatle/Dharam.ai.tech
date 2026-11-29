import { APPLICATION_STATUSES, type ApplicationStatus } from '@jobsetu/shared';
import { ArrowRightIcon, BellIcon, BookmarkIcon, BriefcaseIcon, SirenIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ErrorState } from '@/components/common/states';
import { DashboardHeader } from '@/components/dashboard/dashboard-layout';
import { PersonalJobRow } from '@/components/dashboard/personal-job-row';
import { StatusBadge } from '@/components/dashboard/status-badge';
import { JobCard } from '@/components/jobs/job-card';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/contexts/auth-context';
import { useDocumentTitle } from '@/hooks/use-document-title';
import { useDashboard } from '@/hooks/use-me';
import { timeAgo } from '@/lib/format';

function StatCard({ to, icon, label, value }: { to: string; icon: ReactNode; label: string; value: number }) {
  return (
    <Link to={to}>
      <Card className="flex items-center gap-3 p-4 transition hover:border-primary/40 hover:shadow-sm">
        <span className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary [&_svg]:size-5">{icon}</span>
        <div>
          <p className="text-2xl font-bold leading-none">{value}</p>
          <p className="mt-1 text-xs text-muted-foreground">{label}</p>
        </div>
      </Card>
    </Link>
  );
}

function Section({ title, to, children }: { title: string; to?: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between">
        <CardTitle>{title}</CardTitle>
        {to && (
          <Button asChild variant="link" size="sm" className="h-auto p-0">
            <Link to={to}>View all <ArrowRightIcon /></Link>
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-3">{children}</CardContent>
    </Card>
  );
}

const Empty = ({ children }: { children: ReactNode }) => <p className="text-sm text-muted-foreground">{children}</p>;

export default function OverviewPage() {
  useDocumentTitle('Dashboard');
  const { account } = useAuth();
  const [params] = useSearchParams();
  const { data, isLoading, isError, error, refetch } = useDashboard();
  const firstName = account?.name.split(' ')[0];

  if (isError) return <ErrorState error={error} onRetry={() => refetch()} />;

  return (
    <>
      <DashboardHeader
        title={params.get('welcome') ? `Welcome, ${firstName}!` : `Hi, ${firstName}`}
        description="Your saved jobs, applications and alerts in one place. Browsing jobs never requires filling out a profile."
        actions={<Button asChild><Link to="/jobs">Browse jobs</Link></Button>}
      />

      {isLoading || !data ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-20 rounded-xl" />)}
        </div>
      ) : (
        <div className="space-y-6">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard to="/dashboard/saved" icon={<BookmarkIcon />} label="Saved jobs" value={data.counts.savedJobs} />
            <StatCard to="/dashboard/applications" icon={<BriefcaseIcon />} label="Applications tracked" value={data.counts.applications} />
            <StatCard to="/dashboard/alerts" icon={<SirenIcon />} label="Active alerts" value={data.counts.activeAlerts} />
            <StatCard to="/dashboard/notifications" icon={<BellIcon />} label="Unread notifications" value={data.counts.unreadNotifications} />
          </div>

          {data.counts.applications > 0 && (
            <Section title="Application pipeline" to="/dashboard/applications">
              <div className="flex flex-wrap gap-2">
                {APPLICATION_STATUSES.filter((s) => data.applicationsByStatus[s] > 0).map((s: ApplicationStatus) => (
                  <Link key={s} to={`/dashboard/applications?status=${s}`} className="flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm hover:bg-muted">
                    <StatusBadge status={s} /> <span className="font-semibold">{data.applicationsByStatus[s]}</span>
                  </Link>
                ))}
              </div>
            </Section>
          )}

          <div className="grid gap-6 xl:grid-cols-2">
            <Section title="Closing soon" to="/dashboard/saved?sort=deadline">
              {data.closingSoon.length ? (
                data.closingSoon.map((s) => <PersonalJobRow key={s.id} snapshot={s.snapshot} job={s.job} />)
              ) : (
                <Empty>None of your saved jobs close in the next 7 days.</Empty>
              )}
            </Section>
            <Section title="Recent notifications" to="/dashboard/notifications">
              {data.recentNotifications.length ? (
                <ul className="divide-y">
                  {data.recentNotifications.map((n) => (
                    <li key={n.id} className="py-2 text-sm">
                      <Link to={n.link ?? '/dashboard/notifications'} className={n.readAt ? 'text-muted-foreground' : 'font-medium'}>
                        {n.title}
                      </Link>
                      <span className="ml-2 text-xs text-muted-foreground">{timeAgo(n.createdAt)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty>You’re all caught up.</Empty>
              )}
            </Section>
          </div>

          <Section title="Recently viewed" to="/dashboard/recent">
            {data.recentlyViewed.length ? (
              data.recentlyViewed.map((r) => <PersonalJobRow key={r.snapshot.slug} snapshot={r.snapshot} job={r.job} />)
            ) : (
              <Empty>Jobs you open will appear here.</Empty>
            )}
          </Section>

          {data.recommended.length > 0 ? (
            <section aria-labelledby="rec-heading">
              <h2 id="rec-heading" className="mb-3 text-lg font-semibold">Recommended from your preferences</h2>
              <div className="grid gap-4 xl:grid-cols-2">
                {data.recommended.map((j, i) => <JobCard key={j.id} job={j} index={i} />)}
              </div>
            </section>
          ) : (
            <Card className="border-dashed">
              <CardContent className="flex flex-col gap-3 text-sm sm:flex-row sm:items-center">
                <p className="flex-1 text-muted-foreground">
                  Optional: add skills and preferred categories to your profile to see recommendations here.
                </p>
                <Button asChild variant="outline" size="sm"><Link to="/dashboard/profile">Add preferences</Link></Button>
              </CardContent>
            </Card>
          )}
        </div>
      )}
    </>
  );
}
