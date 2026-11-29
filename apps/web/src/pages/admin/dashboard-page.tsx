import { DownloadIcon } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { PageHeader } from '@/components/admin/admin-shell';
import { RankedBars, SeriesChart } from '@/components/admin/series-chart';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { ErrorState } from '@/components/common/states';
import { adminService, downloadCsv, type Overview, type Period } from '@/services/admin.service';
import { useAdminPerms } from '@/hooks/use-admin-perms';

/** Calendar days in India time, so "last 7 days" matches what the team sees on the clock. */
const todayIST = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const shiftDays = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const RANGES = [
  { label: 'Last 7 days', days: 7 },
  { label: 'Last 30 days', days: 30 },
  { label: 'Last 90 days', days: 90 },
] as const;

const n = (v: number) => v.toLocaleString('en-IN');

function Kpi({ label, value, hint, href }: { label: string; value: number; hint?: string; href?: string }) {
  const body = (
    <Card className="h-full">
      <CardContent className="space-y-1 p-4">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <p className="text-2xl font-semibold tabular-nums">{n(value)}</p>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </CardContent>
    </Card>
  );
  return href ? (
    <a href={href} className="block rounded-xl hover:ring-2 hover:ring-primary/30 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
      {body}
    </a>
  ) : (
    body
  );
}

/** Change against the comparison period. Shows "new" when the previous period had nothing to compare with. */
function Delta({ current, previous }: { current: number; previous: number | undefined }) {
  if (previous === undefined) return null;
  if (previous === 0) return <span className="text-xs text-muted-foreground">{current === 0 ? 'No change' : 'New vs. none before'}</span>;
  const pct = Math.round(((current - previous) / previous) * 1000) / 10;
  return (
    <span className={pct >= 0 ? 'text-xs text-success' : 'text-xs text-destructive'}>
      {pct >= 0 ? '+' : ''}
      {pct}% vs. previous ({n(previous)})
    </span>
  );
}

export default function AdminDashboardPage() {
  const { can } = useAdminPerms();
  const [days, setDays] = useState<number>(30);
  const [compare, setCompare] = useState(true);
  const to = todayIST();
  const from = shiftDays(to, -(days - 1));
  const q = { from, to, compare };
  const overview = useQuery({
    queryKey: ['admin', 'overview', from, to, compare],
    queryFn: () => adminService.overview(q),
    staleTime: 60_000,
  });
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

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
        title="Dashboard"
        description="Figures come from stored records. Days are calendar days in India Standard Time."
        actions={
          <>
            <label className="sr-only" htmlFor="range">Date range</label>
            <select
              id="range"
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
              className="h-9 rounded-md border border-input bg-background px-3 text-sm"
            >
              {RANGES.map((r) => (
                <option key={r.days} value={r.days}>
                  {r.label}
                </option>
              ))}
            </select>
            <label className="inline-flex items-center gap-2 text-sm">
              <input type="checkbox" checked={compare} onChange={(e) => setCompare(e.target.checked)} className="size-4 accent-primary" />
              Compare with previous period
            </label>
            {can('analytics:export') && (
              <Button variant="outline" size="sm" onClick={doExport} disabled={exporting || overview.isPending}>
                <DownloadIcon /> {exporting ? 'Preparing…' : 'Export CSV'}
              </Button>
            )}
          </>
        }
      />
      {exportError && (
        <p role="alert" className="mb-4 text-sm text-destructive">
          {exportError}
        </p>
      )}

      {overview.isPending && <p className="text-sm text-muted-foreground" role="status">Loading figures…</p>}
      {overview.isError && <ErrorState error={overview.error} onRetry={() => overview.refetch()} />}

      {overview.data && <Body data={overview.data} />}
    </>
  );
}

function Body({ data }: { data: Overview }) {
  const t = data.totals;
  const c = data.current;
  const p: Partial<Period> = data.previous ?? {};
  const g = data.growth;

  return (
    <div className="space-y-8">
      <section aria-labelledby="totals-h" className="space-y-3">
        <h2 id="totals-h" className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
          Platform today
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Kpi label="Total jobs" value={t.jobs} href="/admin/jobs" />
          <Kpi label="Active jobs" value={t.active} hint="Published and before the last date" href="/admin/jobs?status=published" />
          <Kpi label="Pending review" value={t.pendingReview} hint="Jobs awaiting review" href="/admin/jobs?status=pending_review" />
          <Kpi label="Expired jobs" value={t.expired} href="/admin/jobs?status=expired" />
          <Kpi label="Closed jobs" value={t.closed} href="/admin/jobs?status=closed" />
          <Kpi label="Pending submissions" value={t.pendingSubmissions} hint="Employer and public submissions" href="/admin/review" />
          <Kpi label="Open reports" value={t.openReports} hint="Not yet resolved or dismissed" href="/admin/review" />
          <Kpi label="Companies" value={t.companies} hint={`${n(t.verifiedCompanies)} verified`} />
          <Kpi label="Job seekers" value={t.users} href="/admin/people" />
          <Kpi label="Employer accounts" value={t.employers} />
        </div>
      </section>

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
                {data.comparison && <Delta current={c[key]} previous={p[key]} />}
              </CardContent>
            </Card>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          Apply clicks count visitors who left for an employer’s site. They do not show that an application was submitted.
        </p>
      </section>

      <section aria-labelledby="growth-h" className="space-y-3">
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

      <section aria-labelledby="trend-h" className="space-y-3">
        <h2 id="trend-h" className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
          Daily trend
        </h2>
        <Card>
          <CardContent className="p-4">
            <SeriesChart data={data.series} keys={['jobsPublished', 'registrations', 'views', 'applyClicks']} />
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
          <CardContent className="space-y-3 p-4">
            <h3 className="font-semibold">Top companies (active jobs)</h3>
            <RankedBars
              rows={data.distributions.topCompanies.map((r) => ({ key: r.id, label: r.name, value: r.openJobs, href: `/admin/jobs?company=${r.id}` }))}
              unit="jobs"
            />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="space-y-3 p-4">
            <h3 className="font-semibold">Job engagement (top 10 by views)</h3>
            <RankedBars
              rows={data.engagement.topJobs.map((j) => ({ key: j.id, label: `${j.title}${j.companyName ? ` · ${j.companyName}` : ''}`, value: j.views, href: j.slug ? `/jobs/${j.slug}` : undefined }))}
              unit="views"
            />
          </CardContent>
        </Card>
      </section>

      <section aria-labelledby="search-h">
        <Card>
          <CardContent className="space-y-1 p-4">
            <h2 id="search-h" className="font-semibold">Popular searches</h2>
            <p className="text-sm text-muted-foreground">
              Not shown yet. JobSetu does not record search queries, so a ranked list would be invented. It will appear here once search
              logging is in place.
            </p>
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
