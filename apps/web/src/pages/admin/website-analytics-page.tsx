import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { WEBSITE_AREAS, adminAnalyticsQuerySchema, type WebsiteAnalytics } from '@jobsetu/shared';
import { QueryContent } from '@/components/admin/admin-data';
import { PageHeader } from '@/components/admin/admin-shell';
import { RankedBars, SeriesChart } from '@/components/admin/series-chart';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/form-controls';
import { apiRequest } from '@/services/api-client';

export default function WebsiteAnalyticsPage() {
  const indiaDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' });
  const today = indiaDate.format(new Date());
  const [window, setWindow] = useState(() => ({ from: indiaDate.format(new Date(Date.now() - 29 * 86_400_000)), to: today }));
  const [dateError, setDateError] = useState<string>();
  const result = useQuery({
    queryKey: ['admin', 'website-analytics', window],
    queryFn: async () => (await apiRequest<WebsiteAnalytics>('/api/v1/admin/analytics/website', { query: window })).data,
    refetchInterval: 60_000,
  });
  return <>
    <PageHeader title="Website Analytics" description="Public page opens by section and day in India Standard Time. Reporting starts when collection is deployed." />
    <form className="mb-5 flex flex-wrap items-end gap-3" onSubmit={(event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      const parsed = adminAnalyticsQuerySchema.safeParse({ from: form.get('from'), to: form.get('to') });
      if (!parsed.success) { setDateError(parsed.error.issues[0]?.message); return; }
      setDateError(undefined);
      setWindow({ from: parsed.data.from, to: parsed.data.to });
    }}>
      <label className="grid gap-1 text-sm">From<Input name="from" type="date" max={today} required defaultValue={window.from} /></label>
      <label className="grid gap-1 text-sm">To<Input name="to" type="date" max={today} required defaultValue={window.to} /></label>
      <Button>Apply dates</Button>
      <Button type="button" variant="outline" disabled={result.isFetching} onClick={() => { void result.refetch(); }}>Refresh</Button>
      {dateError && <p className="w-full text-sm text-destructive" role="alert">{dateError}</p>}
    </form>
    <QueryContent query={result}>{result.data && <div className="grid gap-4 xl:grid-cols-3">
      <Card className="space-y-2 p-4 xl:col-span-2">
        <h2 className="font-semibold">Page opens over time</h2>
        <p className="text-2xl font-semibold tabular-nums">{result.data.total.toLocaleString('en-IN')}</p>
        {result.data.total ? <SeriesChart data={result.data.days} keys={['pageOpens']} label="Daily public page opens" /> : <p className="text-sm text-muted-foreground">No page opens recorded in this period.</p>}
      </Card>
      <Card className="space-y-3 p-4">
        <h2 className="font-semibold">Public sections</h2>
        <RankedBars unit="opens" rows={result.data.areas.map(({ area, pageOpens }) => ({ key: area, label: WEBSITE_AREAS[area], value: pageOpens }))} />
      </Card>
    </div>}</QueryContent>
  </>;
}
