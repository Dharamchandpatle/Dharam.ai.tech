import { AI_IMPORT_ACTIVE_STATUSES, AI_IMPORT_SOURCE_KINDS, type AiImportSession, type AiImportSourceKind } from '@jobsetu/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { humanize, MutationFeedback } from '@/components/admin/admin-data';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Select } from '@/components/ui/form-controls';
import { useAdminPerms } from '@/hooks/use-admin-perms';
import { apiRequest } from '@/services/api-client';
import { importApi, importQuery, retryUrl, sources, targetLabels, wizardUrl, type IntakeOptions } from './universal-import-config';

const summary = (value?: number) => value === undefined ? 'Unavailable' : new Intl.NumberFormat().format(value);
const time = (ms?: number) => ms === undefined ? 'Unavailable' : ms < 1000 ? summary(ms) + ' ms' : (ms / 1000).toFixed(1) + ' s';
const active = (status: AiImportSession['status']) => AI_IMPORT_ACTIVE_STATUSES.some((entry) => entry === status);
const endpoint = importApi + '/sessions';

export function ImportHistory() {
  const { can } = useAdminPerms();
  const cache = useQueryClient();
  const [source, setSource] = useState<AiImportSourceKind | ''>('');
  const [page, setPage] = useState(1);
  const [confirm, setConfirm] = useState<string>();
  const rows = useQuery({
    queryKey: [...importQuery, 'history', page, source],
    queryFn: ({ signal }) => apiRequest<AiImportSession[]>(endpoint, { signal, query: { page, source } }).then((result) => result.data),
    refetchInterval: (query) => query.state.data?.some((row) => active(row.status)) ? 3000 : false,
  });
  const remove = useMutation({
    mutationFn: (id: string) => apiRequest(endpoint + '/' + id, { method: 'DELETE' }),
    onSuccess: async () => {
      setConfirm(undefined);
      if (rows.data?.length === 1 && page > 1) setPage(page - 1);
      await cache.invalidateQueries({ queryKey: importQuery });
    },
  });
  return <section className="space-y-4" aria-label="Import history">
    <Card className="flex flex-wrap items-end justify-between gap-3 p-4">
      <div><h2 className="font-semibold">Import history</h2><p className="text-sm text-muted-foreground">Review and manage imports created with your staff account.</p></div>
      <label className="grid gap-1 text-sm">Filter by source
        <Select value={source} onChange={(event) => { setSource(event.target.value as AiImportSourceKind | ''); setPage(1); }}>
          <option value="">All sources</option>
          {AI_IMPORT_SOURCE_KINDS.map((key) => <option key={key} value={key}>{sources[key].title}</option>)}
        </Select>
      </label>
    </Card>
    {rows.isPending && <p role="status">Loading imports…</p>}
    <MutationFeedback error={rows.error ?? remove.error} />
    {rows.data?.length === 0 && <Card className="p-5 text-sm text-muted-foreground">No imports on this page.</Card>}
    {rows.data?.map((row) => <Card key={row.id} className="min-w-0 space-y-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="break-words font-semibold">{row.filename ?? row.url?.domain ?? sources[row.sourceKind].title}</h3>
          <p className="break-all text-sm text-muted-foreground">{row.url?.originalUrl ?? row.options.sourceUrl ?? row.id}</p>
        </div>
        <span className="rounded-full border bg-muted px-3 py-1 text-xs capitalize">{humanize(row.status)}</span>
      </div>
      <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3 2xl:grid-cols-6">
        {[
          ['Import ID', row.id], ['Source type', sources[row.sourceKind].format], ['Target', targetLabels[row.options.target]],
          ['Created by', row.createdBy ?? 'Staff'], ['Created time', new Date(row.createdAt).toLocaleString()],
          ['Processing duration', active(row.status) ? 'In progress' : time(row.processingMs)],
          ['Extracted', summary(row.extractedCount)], ['Saved', summary(row.savedCount)],
          ['Failed records / ranges', summary(row.failedCount)], ['Duplicate records', summary(row.duplicateCount)],
          ['Grounding rejections', summary(row.validationFailures)], ['Worker recoveries', summary(row.recoveries)],
        ].map(([label, value]) => <div key={label} className="min-w-0"><dt className="text-muted-foreground">{label}</dt><dd className="break-words font-medium">{value}</dd></div>)}
      </dl>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" asChild><Link to={wizardUrl(row)}>{active(row.status) ? 'View progress' : row.extractedCount ? 'Resume review' : 'View details'}</Link></Button>
        {!active(row.status) && <Button size="sm" variant="outline" asChild><Link to={retryUrl(row)}>{row.extractedCount ? 'Reprocess' : 'Retry'}</Link></Button>}
        {can('ai:manage') && !active(row.status) && (confirm === row.id
          ? <><Button size="sm" variant="destructive" loading={remove.isPending} onClick={() => remove.mutate(row.id)}>Confirm history deletion</Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirm(undefined)}>Cancel</Button></>
          : <Button size="sm" variant="ghost" onClick={() => { remove.reset(); setConfirm(row.id); }}>Delete import</Button>)}
      </div>
    </Card>)}
    {(page > 1 || rows.data?.length === 30) && <nav className="flex flex-wrap items-center gap-3" aria-label="History pages">
      <Button variant="outline" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</Button>
      <span>Page {page}</span>
      <Button variant="outline" disabled={rows.data?.length !== 30 || page === 10_000} onClick={() => setPage(page + 1)}>Next</Button>
    </nav>}
  </section>;
}

type UsageRow = { _id: string | null; attempts: number; succeeded: number; inputTokens: number; outputTokens: number; totalTokens: number;
  averageLatencyMs: number | null; cacheHits: number; invalidResponses: number; tokenReports: number };
type Latency = { samples: number; p50Ms: number | null; p95Ms: number | null };
type Usage = { since: string; totals: UsageRow[]; daily: UsageRow[]; models: UsageRow[]; performance: {
  total?: number; failed?: number; partial?: number; validationFailures?: number; recoveries?: number;
  providerLatency: Latency; processingLatency: Latency;
} };

export function ImportUsage() {
  const [days, setDays] = useState('7');
  const usage = useQuery({
    queryKey: [...importQuery, 'usage', days],
    queryFn: ({ signal }) => apiRequest<Usage>(importApi + '/usage', { signal, query: { days } }).then((result) => result.data),
  });
  const totals = usage.data?.totals[0];
  const performance = usage.data?.performance;
  const max = Math.max(1, ...(usage.data?.daily.map(({ attempts }) => attempts) ?? []));
  return <section className="space-y-4" aria-label="AI usage">
    <Card className="flex flex-wrap items-end justify-between gap-3 p-4">
      <div><h2 className="font-semibold">AI usage</h2><p className="text-sm text-muted-foreground">Recorded Universal AI Importer provider attempts across staff accounts.</p></div>
      <label className="grid gap-1 text-sm">Period<Select value={days} onChange={(event) => setDays(event.target.value)}>
        <option value="7">Last 7 days</option><option value="30">Last 30 days</option>
      </Select></label>
    </Card>
    {usage.isPending && <p role="status">Loading recorded usage…</p>}
    <MutationFeedback error={usage.error} />
    {usage.data && !totals && <Card className="p-5 text-sm text-muted-foreground">No provider attempts were recorded in this period.</Card>}
    {totals && <>
      <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          ['Provider attempts', summary(totals.attempts)], ['Succeeded', summary(totals.succeeded)],
          ['Other outcomes', summary(totals.attempts - totals.succeeded)], ['Average latency', time(totals.averageLatencyMs ?? undefined)],
          ['Cache hits', summary(totals.cacheHits)], ['Invalid structured responses', summary(totals.invalidResponses)],
          ['Attempts with reported token totals', summary(totals.tokenReports)],
          ['Recorded input tokens', summary(totals.inputTokens)], ['Recorded output tokens', summary(totals.outputTokens)],
          ['Recorded total tokens', summary(totals.totalTokens)],
        ].map(([label, value]) => <Card key={label} className="p-4"><dt className="text-sm text-muted-foreground">{label}</dt><dd className="mt-1 text-2xl font-semibold tabular-nums">{value}</dd></Card>)}
      </dl>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="min-w-0 space-y-4 p-4"><h3 className="font-semibold">Daily attempts (UTC)</h3>
          <ul className="space-y-3">{usage.data?.daily.map((row) => <li key={row._id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 text-sm">
            <span>{row._id}</span><span className="h-2 rounded-full bg-muted" aria-hidden="true">
              <span className="block h-full rounded-full bg-primary" style={{ width: (100 * row.attempts / max) + '%' }} />
            </span><span className="tabular-nums">{row.attempts}</span>
          </li>)}</ul>
        </Card>
        <Card className="min-w-0 space-y-4 p-4"><h3 className="font-semibold">By model</h3>
          <ul className="divide-y">{usage.data?.models.map((row) => <li key={row._id} className="space-y-1 py-2 text-sm">
            <p className="break-words font-medium">{row._id}</p><p className="text-muted-foreground">{row.attempts} attempts · {row.succeeded} succeeded · {summary(row.totalTokens)} reported tokens</p>
          </li>)}</ul>
        </Card>
      </div>
    </>}
    {performance && <Card className="min-w-0 space-y-3 p-4">
      <h3 className="font-semibold">Import performance</h3>
      <p className="text-sm text-muted-foreground">Latency uses up to 1,000 recent observations per measure. p95 requires 20 observations.</p>
      <dl className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
        {[
          ['Finished imports', summary(performance.total ?? 0)], ['Failed imports', summary(performance.failed ?? 0)],
          ['Partially failed imports', summary(performance.partial ?? 0)], ['Grounding rejections', summary(performance.validationFailures ?? 0)],
          ['Worker recoveries', summary(performance.recoveries ?? 0)],
          ...([['Provider latency', performance.providerLatency], ['Processing latency', performance.processingLatency]] as const)
            .map(([label, value]) => [label, 'p50 ' + time(value.p50Ms ?? undefined) + ' · p95 ' + time(value.p95Ms ?? undefined) + ' · ' + value.samples + ' samples']),
        ].map(([name, value]) => <div key={name}><dt className="text-muted-foreground">{name}</dt><dd className="font-medium">{value}</dd></div>)}
      </dl>
    </Card>}
  </section>;
}

type Settings = IntakeOptions & {
  provider: string; configured: boolean; models: Record<'fast' | 'smart', string>; modes: string[]; sources: AiImportSourceKind[];
  retentionDays: number; usageRetentionDays: number; requestsPerMinute: number; requestsPerDay: number; submissionsPerMinute: number; maxOutputTokens: number;
  smartConfigured: boolean; cacheHours: number;
};

export function ImportSettings() {
  const { can } = useAdminPerms();
  const [mode, setMode] = useState('fast');
  const settings = useQuery({
    queryKey: [...importQuery, 'settings'],
    queryFn: ({ signal }) => apiRequest<Settings>(importApi + '/settings', { signal }).then((result) => result.data),
  });
  const test = useMutation({
    mutationFn: () => apiRequest<{ connected: boolean; provider: string; model: string }>(importApi + '/connection-test', { method: 'POST', body: { mode } }),
  });
  const config = settings.data;
  if (!config) return settings.isPending ? <p role="status">Loading AI settings…</p> : <MutationFeedback error={settings.error} />;
  const groups = [
    { title: 'Provider and model routing', fields: [
      ['Provider', config.provider], ['Configuration', config.configured ? 'Configured' : 'Missing provider credentials'],
      ['Importer', config.enabled ? 'Enabled' : 'Disabled'], ['Fast model', config.models.fast], ['Smart model', config.smartConfigured ? config.models.smart : 'Unavailable'],
      ['Automatic model', config.smartConfigured ? 'Selected by source complexity' : 'Fast when inference is needed'], ['Processing modes', config.modes.map(humanize).join(', ')],
      ['Enabled sources', config.sources.map((source) => sources[source].title).join(', ') || 'None'],
    ] },
    { title: 'Usage limits', fields: [
      ['Provider attempts per minute', summary(config.requestsPerMinute)], ['Provider attempts per day (UTC)', summary(config.requestsPerDay)],
      ['Submissions per minute per client', summary(config.submissionsPerMinute)], ['Maximum output tokens per attempt', summary(config.maxOutputTokens)],
    ] },
    { title: 'Upload limits', fields: [
      ['Maximum text characters', summary(config.maxInputChars)], ['Maximum standard file size', config.maxFileBytes / 1_000_000 + ' MB'],
      ['Maximum image batch', config.maxImageCount + ' images / ' + config.maxImageBatchBytes / 1_000_000 + ' MB'],
      ['Maximum PDF', config.maxPdfBytes / 1_000_000 + ' MB / ' + config.maxPdfPages + ' pages'],
    ] },
    { title: 'Retention', fields: [
      ['Finished import sessions', config.retentionDays + ' days'], ['Provider usage records', config.usageRetentionDays + ' days'],
      ['Private extraction cache', config.cacheHours ? config.cacheHours + ' hours' : 'Disabled'],
      ['Source files and text', 'Cleared when processing ends or is cancelled'],
    ] },
  ];
  return <section className="space-y-4" aria-label="AI settings">
    <Card className="space-y-3 p-4">
      <h2 className="font-semibold">AI settings</h2><p className="text-sm text-muted-foreground">Configuration comes from the server environment.</p>
      {can('ai:test') && config.configured && config.enabled && <div className="flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-sm">Connection test model
          <Select value={mode} disabled={test.isPending} onChange={(event) => { setMode(event.target.value); test.reset(); }}>
            <option value="fast">Fast</option>{config.smartConfigured && <option value="smart">Smart</option>}
          </Select>
        </label>
        <Button loading={test.isPending} onClick={() => test.mutate()}>Test connection</Button>
      </div>}
      <MutationFeedback error={test.error} />
      {test.data?.data.connected && <p role="status">Connected to {test.data.data.provider} using {test.data.data.model}.</p>}
    </Card>
    <div className="grid gap-4 lg:grid-cols-2">{groups.map(({ title, fields }) => <Card key={title} className="min-w-0 space-y-3 p-4">
      <h3 className="font-semibold">{title}</h3><dl className="divide-y text-sm">{fields.map(([name, value]) => <div key={name} className="grid gap-1 py-2 sm:grid-cols-2">
        <dt className="text-muted-foreground">{name}</dt><dd className="break-words font-medium">{value}</dd>
      </div>)}</dl>
    </Card>)}</div>
  </section>;
}
