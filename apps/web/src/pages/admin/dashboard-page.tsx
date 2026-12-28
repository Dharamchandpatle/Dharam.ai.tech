import { ArrowUpRightIcon, DownloadIcon, RefreshCwIcon } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useSearchParams } from 'react-router';
import { adminAnalyticsQuerySchema, type HealthReport } from '@jobsetu/shared';
import { AdminSkeleton, PageHeader } from '@/components/admin/admin-shell';
import { ADMIN_ACTIONS } from '@/components/admin/admin-navigation';
import { RankedBars, SeriesChart } from '@/components/admin/series-chart';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { ErrorState } from '@/components/common/states';
import { adminService, downloadCsv, type Overview, type Series } from '@/services/admin.service';
import { useAdminPerms } from '@/hooks/use-admin-perms';
import { SocialSettingsNotice } from '@/components/admin/social-settings-notice';
import { workspaceService } from '@/services/admin-workspace.service';

import { ANALYTICS_RANGES, analyticsRange, calendarDay, shiftDays, type AnalyticsRange } from '@/lib/admin-dates';

const n = (v: number) => v.toLocaleString('en-IN');

function Kpi({ label, value, hint, href }: { label: string; value: number | string; hint?: string; href?: string }) {
  const body = (
    <Card className="h-full">
      <CardContent className="space-y-1 p-4">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <p className="text-2xl font-semibold tabular-nums">{typeof value === 'number' ? n(value) : value}</p>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </CardContent>
    </Card>
  );
  return href ? (
    <Link to={href} className="block rounded-xl hover:ring-2 hover:ring-primary/30 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
      {body}
    </Link>
  ) : (
    body
  );
}

function Delta({ current, previous }: { current: number; previous: number }) {
  const difference = current - previous;
  const pct = previous === 0 ? null : (difference / previous) * 100;
  const signed = (value: number) => `${value > 0 ? '+' : ''}${value.toLocaleString('en-IN', { maximumFractionDigits: 1 })}`;
  return (
    <dl className="mt-2 space-y-0.5 text-xs text-muted-foreground">
      <div className="flex flex-wrap justify-between gap-x-2"><dt>Previous</dt><dd>{n(previous)}</dd></div>
      <div className="flex flex-wrap justify-between gap-x-2"><dt>Difference</dt><dd>{signed(difference)}</dd></div>
      <div className="flex flex-wrap justify-between gap-x-2"><dt>Change</dt><dd>{pct === null ? 'N/A' : `${signed(pct)}%`}</dd></div>
    </dl>
  );
}

export default function AdminDashboardPage({ analyticsOnly = false }: { analyticsOnly?: boolean }) {
  const { can, roleSlug } = useAdminPerms();
  const [params] = useSearchParams();
  const { hash } = useLocation();
  const section = analyticsOnly ? params.get('section') : null;
  const [range, setRange] = useState<AnalyticsRange>('30');
  const [custom, setCustom] = useState<{ from: string; to: string } | null>(null);
  const [dateError, setDateError] = useState<string | null>(null);
  const [compare, setCompare] = useState(true);
  const today = calendarDay(new Date());
  const { from, to } = analyticsRange(range, today, custom);
  const q = { from, to, compare };
  const overview = useQuery({
    queryKey: ['admin', 'overview', from, to, compare],
    queryFn: () => adminService.overview(q),
    staleTime: 60_000,
    enabled: can('analytics:read'),
    refetchInterval: 60_000,
  });
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const hasOverview = Boolean(overview.data);
  useEffect(() => {
    if (!section || !hasOverview) return;
    const target = document.getElementById(`analytics-${section}`);
    target?.scrollIntoView({ block: 'start' });
    target?.focus({ preventScroll: true });
  }, [section, hasOverview]);
  useEffect(() => {
    if (hash !== '#quick-actions') return;
    const shortcuts = document.getElementById('quick-actions');
    shortcuts?.scrollIntoView({ block: 'start' });
    shortcuts?.focus({ preventScroll: true });
  }, [hash]);

  if (!analyticsOnly && params.get('view') === 'actions') return <Navigate to="/admin#quick-actions" replace />;

  const doExport = async () => {
    setExporting(true);
    setExportError(null);
    try {
      await downloadCsv('/api/v1/admin/analytics/export.csv', q, `jobsetu-analytics-${from}-to-${to}.csv`);
    } catch (err) {
      setExportError((err as Error).message);
    } finally {
      setExporting(false);
    }
  };

  return (
    <>
      <PageHeader
        title={analyticsOnly ? 'Platform analytics' : 'Dashboard'}
        description="Platform inventory and activity in India Standard Time."
        actions={
          <>
            <label className="sr-only" htmlFor="range">Date range</label>
            <select
              id="range"
              value={range}
              onChange={(e) => { setDateError(null); setExportError(null); setRange(e.target.value as AnalyticsRange); }}
              className="h-9 rounded-md border border-input bg-background px-3 text-sm"
            >
              {ANALYTICS_RANGES.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
            <label className="inline-flex items-center gap-2 text-sm">
              <input type="checkbox" checked={compare} onChange={(e) => setCompare(e.target.checked)} className="size-4 accent-primary" />
              Compare with previous period
            </label>
            <Button variant="outline" size="icon" aria-label="Refresh dashboard" disabled={overview.isFetching} onClick={() => { void overview.refetch(); }}><RefreshCwIcon /></Button>
            {can('analytics:export') && (
              <Button variant="outline" size="sm" onClick={doExport} disabled={exporting || !overview.data}>
                <DownloadIcon /> {exporting ? 'Preparing…' : 'Export CSV'}
              </Button>
            )}
          </>
        }
      />
      {!analyticsOnly && roleSlug === 'super_admin' && <SocialSettingsNotice />}
      {range === 'custom' && <form className="mb-5 flex flex-wrap items-end gap-3" onSubmit={(event) => {
        event.preventDefault(); const data = new FormData(event.currentTarget);
        const parsed = adminAnalyticsQuerySchema.safeParse({ from: data.get('from'), to: data.get('to') });
        if (!parsed.success) { setDateError(parsed.error.issues[0]?.message ?? 'Choose a valid date range.'); return; }
        setDateError(null); setCustom({ from: parsed.data.from, to: parsed.data.to });
      }}>
        <label className="grid gap-1.5 text-sm">From<input name="from" required type="date" defaultValue={from} max={today} className="h-9 rounded-md border border-input bg-card px-2" /></label>
        <label className="grid gap-1.5 text-sm">To<input name="to" required type="date" defaultValue={to} max={today} className="h-9 rounded-md border border-input bg-card px-2" /></label>
        <Button size="sm">Apply dates</Button>
        {dateError && <p className="text-sm text-destructive" role="alert">{dateError}</p>}
      </form>}
      {!analyticsOnly && <QuickActions />}
      {exportError && (
        <p role="alert" className="mb-4 text-sm text-destructive">
          {exportError}
        </p>
      )}

      {overview.isLoading && <AdminSkeleton />}
      {overview.isError && <ErrorState error={overview.error} onRetry={() => overview.refetch()} />}

      {overview.data && <Body data={overview.data} analyticsOnly={analyticsOnly} />}
    </>
  );
}

function QuickActions() {
  const { can } = useAdminPerms();
  const actions = ADMIN_ACTIONS.filter((action) => can(action.permission) && (!action.alsoRequires || can(action.alsoRequires)));
  if (!actions.length) return null;
  return <section id="quick-actions" tabIndex={-1} aria-labelledby="quick-actions-heading" className="mb-6 scroll-mt-24 rounded-xl border border-border bg-card p-4">
    <h2 id="quick-actions-heading" className="mb-3 text-sm font-semibold">Quick actions</h2>
    <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{actions.map(({ label, to, description }) => <li key={to}>
      <Link className="block h-full rounded-lg border border-border px-3 py-2 hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring" to={to}>
        <span className="inline-flex items-center gap-1 text-sm font-medium">{label}<ArrowUpRightIcon className="size-3.5" aria-hidden /></span>
        <span className="block text-xs text-muted-foreground">{description}</span>
      </Link>
    </li>)}</ul>
  </section>;
}

const SERIES_KEYS = ['jobsPublished', 'registrations', 'views', 'applyClicks', 'externalRedirects', 'trackedApplications'] as const;
type Grouping = 'daily' | 'weekly' | 'monthly';

function groupedSeries(series: Series[], grouping: Grouping) {
  if (grouping === 'daily') return series;
  const buckets = new Map<string, Series>();
  for (const point of series) {
    const weekday = new Date(`${point.date}T00:00:00Z`).getUTCDay();
    const date = grouping === 'monthly' ? point.date.slice(0, 7) : shiftDays(point.date, -((weekday + 6) % 7));
    const bucket = buckets.get(date) ?? { date: point.date, jobsPublished: 0, registrations: 0, views: 0, applyClicks: 0,
      externalRedirects: 0, trackedApplications: 0, reportsOpened: 0 };
    for (const key of SERIES_KEYS) bucket[key] += point[key];
    bucket.endDate = point.date;
    buckets.set(date, bucket);
  }
  return [...buckets.values()];
}

function Body({ data, analyticsOnly }: { data: Overview; analyticsOnly: boolean }) {
  const { can } = useAdminPerms();
  const [groupingOverride, setGrouping] = useState<Grouping | null>(null);
  const grouping = groupingOverride ?? (data.window.days > 31 ? 'weekly' : 'daily');
  const t = data.totals;
  const c = data.current;
  const p = data.previous;
  const g = data.growth;

  return (
    <div className="space-y-8">
      <section aria-labelledby="totals-h" className="space-y-3">
        <h2 id="totals-h" className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
          Platform today
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Kpi label="Total jobs" value={t.jobs} href={can('job:read') ? '/admin/jobs' : undefined} />
          <Kpi label="Published jobs" value={t.published} hint={`${n(t.active)} open to applicants`} href={can('job:read') ? '/admin/jobs?status=published' : undefined} />
          <Kpi label="Companies" value={t.companies} hint={`${n(t.verifiedCompanies)} verified`} href={can('company:read') ? '/admin/companies' : undefined} />
          <Kpi label="Job seekers" value={t.users} hint={`${n(t.activeUsers)} accounts enabled`} href={can('user:read') ? '/admin/people' : undefined} />
        </div>
        {!analyticsOnly && <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {([
            ['Draft jobs', t.draft, '/admin/jobs?status=draft', 'job:read'], ['Pending jobs', t.pendingReview, '/admin/jobs?status=pending_review', 'job:read'],
            ['Scheduled jobs', t.scheduled, '/admin/jobs?queue=scheduled', 'job:read'], ['Featured jobs', t.featured, '/admin/jobs?featured=true', 'job:read'],
            ['Expired jobs', t.expired, '/admin/jobs?status=expired', 'job:read'], ['Closing soon', t.closingSoon, '/admin/jobs?queue=closing_soon', 'job:read'],
            ['Employers', t.employers, '/admin/employers', 'employer:read'], ['Pending employer accounts', t.pendingEmployers, '/admin/employers?status=pending', 'employer:read'],
            ['Articles', t.articles, '/admin/articles', 'article:read'], ['Total reports', t.reports, '/admin/review?tab=reports', 'report:read'],
            ['Newsletter subscribers', t.newsletterSubscribers, '/admin/newsletter', 'notification:read'],
          ] as const).map(([label, value, href, permission]) => <Kpi key={label} label={label} value={value} href={can(permission) ? href : undefined} />)}
          <Kpi label="Saved jobs" value={t.savedJobs} /><Kpi label="Application clicks" value={t.applyClicks} hint="Across current records" />
        </div>}
      </section>

      {!analyticsOnly && <Operations data={data} />}

      <section aria-labelledby="window-h" className="space-y-3">
        <h2 id="window-h" className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
          {data.window.from} to {data.window.to} ({data.window.days} {data.window.days === 1 ? 'day' : 'days'})
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          {(
            [
              ['Jobs published', 'jobsPublished'],
              ['New registrations', 'registrations'],
              ['Job views', 'views'],
              ['Apply clicks', 'applyClicks'],
              ['Reports opened', 'reportsOpened'],
            ] as const
          ).map(([label, key]) => (
            <Card key={key}>
              <CardContent className="space-y-1 p-4">
                <p className="text-xs font-medium text-muted-foreground">{label}</p>
                <p className="text-2xl font-semibold tabular-nums">{n(c[key])}</p>
                {data.comparison && p && <Delta current={c[key]} previous={p[key]} />}
              </CardContent>
            </Card>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          Apply clicks count visitors who left for an employer’s site. They do not show that an application was submitted.
        </p>
      </section>

      <section id="analytics-users" tabIndex={-1} aria-labelledby="growth-h" className="scroll-mt-24 space-y-3">
        <h2 id="growth-h" className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
          Growth
        </h2>
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full min-w-[32rem] text-sm">
            <caption className="sr-only">Registrations and jobs published, last day, week and month, compared with the span before</caption>
            <thead className="bg-secondary/50 text-left text-xs uppercase tracking-wider text-muted-foreground">
              <tr>
                <th scope="col" className="px-4 py-2.5 font-medium">Span</th>
                <th scope="col" className="px-4 py-2.5 font-medium">New registrations</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Jobs published</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {(['daily', 'weekly', 'monthly'] as const).map((span) => (
                <tr key={span}>
                  <th scope="row" className="px-4 py-2.5 text-left font-medium capitalize">{span === 'daily' ? 'Last day' : span === 'weekly' ? 'Last 7 days' : 'Last 30 days'}</th>
                  {(['registrations', 'jobsPublished'] as const).map((metric) => (
                    <td key={metric} className="px-4 py-2.5 tabular-nums">
                      {n(g[span][metric].current)}{' '}
                      <span className="text-xs text-muted-foreground">
                        {g[span][metric].changePct === null ? '(no earlier data)' : `(${g[span][metric].changePct! >= 0 ? '+' : ''}${g[span][metric].changePct}% vs. before)`}
                      </span>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section id="analytics-applications" tabIndex={-1} aria-labelledby="trend-h" className="scroll-mt-24 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 id="trend-h" className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Activity trends</h2>
          <select aria-label="Group chart by" value={grouping} onChange={(event) => setGrouping(event.target.value as Grouping)} className="h-9 rounded-md border border-input bg-card px-2 text-sm">
            <option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option>
          </select>
        </div>
        <Card>
          <CardContent className="p-4">
            <SeriesChart data={groupedSeries(data.series, grouping)} keys={[...SERIES_KEYS]} label={`${grouping} activity trend`} />
          </CardContent>
        </Card>
      </section>

      <section aria-labelledby="dist-h" className="grid gap-6 lg:grid-cols-2">
        <h2 id="dist-h" className="sr-only">Distributions</h2>
        <Card>
          <CardContent className="space-y-3 p-4">
            <h3 className="font-semibold">Jobs by category (active)</h3>
            <RankedBars rows={data.distributions.categories.map((r) => ({ key: r.id ?? r.name, label: r.name, value: r.count }))} unit="jobs" />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="space-y-3 p-4">
            <h3 className="font-semibold">City-wise demand (active)</h3>
            <RankedBars rows={data.distributions.cities.map((r) => ({ key: r.id, label: r.name, value: r.count }))} unit="openings" />
          </CardContent>
        </Card>
        <Card>
          <CardContent id="analytics-companies" tabIndex={-1} className="scroll-mt-24 space-y-3 p-4">
            <h3 className="font-semibold">Top companies (active jobs)</h3>
            <RankedBars
              rows={data.distributions.topCompanies.map((r) => ({ key: r.id, label: r.name, value: r.openJobs, href: can('job:read') ? `/admin/jobs?company=${r.id}` : undefined }))}
              unit="jobs"
            />
          </CardContent>
        </Card>
        <Card>
          <CardContent id="analytics-jobs" tabIndex={-1} className="scroll-mt-24 space-y-3 p-4">
            <h3 className="font-semibold">Job engagement (top 10 by views)</h3>
            <RankedBars
              rows={data.engagement.topJobs.map((j) => ({ key: j.id, label: `${j.title}${j.companyName ? ` · ${j.companyName}` : ''}`, value: j.views, href: j.slug ? `/jobs/${j.slug}` : undefined }))}
              unit="views"
            />
          </CardContent>
        </Card>
        <Card><CardContent className="space-y-3 p-4">
          <h3 className="font-semibold">Most clicked jobs</h3>
          <RankedBars unit="clicks" rows={data.engagement.mostClicked.map((row) => ({ key: row.id, label: row.title, value: row.applyClicks, href: row.slug ? `/jobs/${row.slug}` : undefined }))} />
        </CardContent></Card>
        {([{ title: 'Job type distribution', rows: data.distributions.jobTypes }, { title: 'Work mode distribution', rows: data.distributions.workModes }]).map(({ title, rows }) => <Card key={title}>
          <CardContent className="space-y-3 p-4"><h3 className="font-semibold">{title}</h3>
            <RankedBars unit="jobs" rows={rows.map(({ id, name, count }) => ({ key: id, label: name, value: count }))} />
          </CardContent>
        </Card>)}
        <Card><CardContent id="analytics-search" tabIndex={-1} className="scroll-mt-24 space-y-3 p-4">
          <h3 className="font-semibold">Most searched skills</h3>
          <p className="text-xs text-muted-foreground">Counts first-page search requests with a skill filter.</p>
          <RankedBars unit="searches" rows={(data.popularSearches ?? []).map(({ id, label, count }) => ({ key: id, label, value: count }))} />
        </CardContent></Card>
        <Card><CardContent id="analytics-content" tabIndex={-1} className="scroll-mt-24 space-y-3 p-4">
          <h3 className="font-semibold">Content performance</h3>
          <RankedBars unit="article opens" rows={data.articlePerformance.map(({ id, label, count, slug }) => ({ key: id, label, value: count, href: slug ? `/articles/${slug}` : undefined }))} />
        </CardContent></Card>
      </section>
    </div>
  );
}

function Operations({ data }: { data: Overview }) {
  const { can } = useAdminPerms();
  const activity = useQuery({ queryKey: ['admin', 'recent-activity'], queryFn: () => adminService.audit({ limit: 5 }), enabled: can('audit_log:read'), refetchInterval: 60_000 });
  const health = useQuery({ queryKey: ['admin', 'system-health'], queryFn: () => workspaceService.read<HealthReport>('/system/health'), enabled: can('setting:read'), refetchInterval: 60_000 });
  const actionRows = [
    { label: 'Job submissions', value: data.totals.pendingSubmissions, to: '/admin/review', permission: 'submission:read' },
    { label: 'Company verification requests', value: data.totals.pendingVerifications, to: '/admin/company-verifications', permission: 'company:read' },
    { label: 'Open reports', value: data.totals.openReports, to: '/admin/review?tab=reports', permission: 'report:read' },
  ];
  return <section aria-label="Operational overview" className="grid min-w-0 gap-4 lg:grid-cols-2 2xl:grid-cols-3">
    <Card><CardContent className="space-y-3 p-4"><h2 className="font-semibold">Needs attention</h2>
      {actionRows.map(({ label, value, to, permission }) => <div key={label} className="flex justify-between gap-2 text-sm">
        {can(permission) ? <Link to={to} className="underline-offset-4 hover:underline">{label}</Link> : <span>{label}</span>}
        <strong className="tabular-nums">{n(value)}</strong>
      </div>)}
      {can('setting:read') && (health.isError || health.data?.status === 'down') && <Link to="/admin/health" className="block text-sm font-medium text-destructive">Check system health</Link>}
    </CardContent></Card>
    <Card><CardContent className="space-y-3 p-4"><h2 className="font-semibold">Upcoming deadlines</h2>
      {!data.upcomingDeadlines.length && <p className="text-sm text-muted-foreground">No open job deadlines in the next seven days.</p>}
      {data.upcomingDeadlines.map((job) => <div key={job.id} className="flex justify-between gap-2 text-sm">
        <span className="min-w-0 truncate" title={`${job.title} · ${job.companyName}`}>{job.title}</span>
        <time dateTime={job.deadline} className="shrink-0 text-muted-foreground">{new Date(job.deadline).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' })}</time>
      </div>)}
    </CardContent></Card>
    {can('audit_log:read') && <Card><CardContent className="space-y-3 p-4">
      <div className="flex items-center justify-between gap-2"><h2 className="font-semibold">Recent activity</h2><Link className="text-sm underline" to="/admin/audit">View activity</Link></div>
      {activity.isPending && <p role="status" className="text-sm text-muted-foreground">Loading activity…</p>}
      {activity.isError && <ErrorState error={activity.error} onRetry={() => activity.refetch()} />}
      {activity.data?.items.length === 0 && <p className="text-sm text-muted-foreground">No activity yet.</p>}
      {activity.data?.items.map((row) => <div key={row.id} className="flex flex-wrap justify-between gap-2 text-sm"><span>{row.action.replaceAll('.', ' ')}</span>
        <time dateTime={row.createdAt} className="text-xs text-muted-foreground">{new Date(row.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: 'numeric' })}</time>
      </div>)}
    </CardContent></Card>}
  </section>;
}
