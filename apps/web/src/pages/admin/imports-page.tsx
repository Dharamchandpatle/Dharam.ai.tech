import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { csvUploadSchema, IMPORT_FIELDS, importSourceCreateSchema, PUBLISH_POLICIES, STAGED_STATUSES, type CsvUploadInput, type ImportSourceCreateInput } from '@jobsetu/shared';
import { readImportFile } from '@/lib/import-workbook';
import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { AdminPagination, AdminTable, humanize, MutationFeedback, QueryContent, StaffPermission, useAdminFilters } from '@/components/admin/admin-data';
import { PageHeader } from '@/components/admin/admin-shell';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Select, Textarea } from '@/components/ui/form-controls';
import { Sheet, SheetContent } from '@/components/ui/sheet';
import { useAdminPerms } from '@/hooks/use-admin-perms';
import { downloadCsv } from '@/services/admin.service';
import { workspaceService as api } from '@/services/admin-workspace.service';

type Counts = Record<string, number>;
type Source = Omit<ImportSourceCreateInput, 'windowStartHour' | 'windowEndHour' | 'enabled'> & {
  id: string; enabled: boolean; window: { startHour: number; endHour: number }; health: { state: string; lastError?: string | null; lastRunAt: string | null; lastSuccessAt: string | null } | null; nextRunAt: string | null;
};
type Run = { id: string; sourceId: string | null; sourceName: string; trigger: string; status: string; counts: Counts; startedAt: string; finishedAt: string | null; nextAttemptAt: string | null; errorCount: number; error: string | null };
type Issue = { field: string; message: string; severity: string };
type Staged = { retryFields?: Record<string,string>; id: string; status: string; sourceName: string; fields: { title?: string; companyName?: string }; issues: Issue[]; duplicateOf: { job: string; reason: string }[] };
type Preview = { totalRows: number; malformedRows: number; counts: Counts; rows: { row: number; status: string; title: string | null; companyName: string | null; issues: Issue[] }[] };
type ImportHealth = { staleImported: number; failedRunsLast24h: number; staged: Counts; applicationLinks: { broken: number; sample: { title: string; slug: string }[] }; closingSoon: number; scheduledDrafts: number; importedUnverifiedLive: number; tasks: { id: string; task: string; source: string; trigger: string; status: string; startedAt: string | null; completedAt: string; lastSucceededAt: string | null; lastFailedAt: string | null; nextScheduledAt: string | null; summary: Counts | null; error: string | null; recovery: string | null; durationMs: number }[] };

const label = 'grid gap-1.5 text-sm font-medium';
const dateText = (value: string) => new Date(value).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
const templateMap = Object.fromEntries(IMPORT_FIELDS.map((field) => [field, field]));
const requiredMap = { sourceIdentifier: 'id', title: 'title', companyName: 'company', description: 'description', applyUrl: 'apply_url' };
const read = (data: FormData, key: string) => String(data.get(key) ?? '').trim();

export default function ImportsPage() {
  const { params } = useAdminFilters();
  const { can } = useAdminPerms();
  const tab = params.get('tab') ?? 'sources';
  const tabs = [['sources', 'Sources'], ['history', 'History'], ['review', 'Staged listings'], ['duplicates', 'Duplicates'], ['health', 'Health'], ['upload', 'CSV / Excel upload']] as const;
  return <>
    <PageHeader title="Job imports" description="Manage approved sources, review staged listings and monitor scheduled work." />
    <nav aria-label="Import views" className="mb-5 flex flex-wrap gap-2">
      {tabs.filter(([key]) => key !== 'upload' || can('import:import')).map(([key, title]) => <Button asChild key={key} size="sm" variant={tab === key ? 'secondary' : 'outline'}>
        <Link to={key === 'sources' ? '/admin/imports' : `/admin/imports?tab=${key}`} aria-current={tab === key ? 'page' : undefined}>{title}</Link>
      </Button>)}
    </nav>
    {tab === 'upload' ? <StaffPermission permission="import:import"><CsvUpload /></StaffPermission> : <StaffPermission permission="import:read">
      {tab === 'history' ? <History /> : tab === 'review' || tab === 'duplicates' ? <StagedQueue key={tab} duplicate={tab === 'duplicates'} /> : tab === 'health' ? <Health /> : <Sources />}
    </StaffPermission>}
  </>;
}

function Sources() {
  const { page, setFilter } = useAdminFilters();
  const { can } = useAdminPerms();
  const [editor, setEditor] = useState<Source | 'new' | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['admin', 'imports', 'sources', page], queryFn: () => api.list<Source>('/import/sources', { page }) });
  const act = useMutation({
    mutationFn: async ({ row, action }: { row: Source; action: 'toggle' | 'test' | 'run' }) => action === 'toggle' ? api.write<Source>(`/import/sources/${row.id}`, 'PATCH', { enabled: !row.enabled }) : api.write<Preview | { kind: string; status?: string; reason?: string }>(`/import/sources/${row.id}/${action}`, 'POST', {}),
    onSuccess: async (result) => { if ('totalRows' in result) setPreview(result); await qc.invalidateQueries({ queryKey: ['admin', 'imports'] }); },
  });
  const outcome = act.data && 'kind' in act.data ? `${humanize(act.data.kind)}${act.data.status ? ` · ${act.data.status}` : ''}${act.data.reason ? ` · ${act.data.reason}` : ''}` : null;
  return <div className="space-y-4">
    {can('import:update') && <Button onClick={() => setEditor('new')}>Add source</Button>}
    <MutationFeedback error={act.error} message={outcome ?? (act.isSuccess && act.variables?.action === 'toggle' ? 'Source schedule updated.' : null)} />
    {list.data?.items.length === 0 && <Card className="p-4 text-sm text-muted-foreground">
      <p className="font-medium text-foreground">No scheduled import sources are configured.</p>
      <p className="mt-1">Scheduled sources are approved external CSV or JSON feeds. Text, screenshot, PDF, URL, Excel and CSV uploads are manual import modes and do not appear here. Add a source only when you have documented permission and its terms and contact details.</p>
    </Card>}
    <QueryContent query={list}>{list.data && <>
      <AdminTable title="Import sources" rows={list.data.items} columns={[
        { name: 'Source', render: (row) => <>{row.name}<p className="text-muted-foreground">{humanize(row.connectorType)}</p></> },
        { name: 'Health / last sync', render: (row) => <>{row.enabled ? row.health?.state ?? 'Unknown' : 'Disabled'}<p className="text-muted-foreground">{row.health?.lastError ?? (row.health?.lastSuccessAt ? `Last successful sync ${dateText(row.health.lastSuccessAt)}` : row.health?.lastRunAt ? `Last attempt ${dateText(row.health.lastRunAt)}` : 'Not synced yet')}</p></> },
        { name: 'Next run (IST)', render: (row) => row.nextRunAt ? dateText(row.nextRunAt) : '—' },
        { name: 'Actions', render: (row) => can('import:import') && <div className="flex flex-wrap gap-2">
          {can('import:update') && <Button variant="outline" size="sm" onClick={() => setEditor(row)}>Edit</Button>}
          <Button variant="outline" size="sm" disabled={act.isPending} onClick={() => act.mutate({ row, action: 'toggle' })}>{row.enabled ? 'Disable' : 'Enable'}</Button>
          <Button variant="outline" size="sm" disabled={act.isPending} onClick={() => act.mutate({ row, action: 'test' })}>Preview</Button>
          <Button variant="outline" size="sm" disabled={act.isPending || !row.enabled} onClick={() => act.mutate({ row, action: 'run' })}>Run now</Button>
        </div> },
      ]} />
      <AdminPagination data={list.data.pagination} onChange={(value) => setFilter('page', String(value))} />
    </>}</QueryContent>
    <Sheet open={Boolean(editor)} onOpenChange={(open) => { if (!open) setEditor(null); }}><SheetContent side="right" title={editor === 'new' ? 'Add import source' : 'Edit import source'} className="admin-workspace max-w-xl text-foreground">
      {editor && <SourceEditor source={editor === 'new' ? undefined : editor} done={async () => { await qc.invalidateQueries({ queryKey: ['admin', 'imports'] }); setEditor(null); }} />}
    </SheetContent></Sheet>
    {preview && <Card className="space-y-3 p-4"><div className="flex items-center justify-between"><h2 className="font-semibold">Source preview</h2><Button variant="ghost" onClick={() => setPreview(null)}>Close preview</Button></div><PreviewRows data={preview} /></Card>}
  </div>;
}

function SourceEditor({ source, done }: { source?: Source; done: () => Promise<void> }) {
  const save = useMutation({ mutationFn: async (data: FormData) => {
    const parsed = importSourceCreateSchema.safeParse({
      name: read(data, 'name'), url: read(data, 'url'), termsUrl: read(data, 'termsUrl'), contactEmail: read(data, 'email'),
      connectorType: read(data, 'connector'), authorizationBasis: read(data, 'basis'), fieldMap: JSON.parse(read(data, 'mapping')),
      defaults: source?.defaults ?? {}, enabled: data.has('enabled'), publishPolicy: read(data, 'policy'),
      frequencyMinutes: Number(read(data, 'frequency')), windowStartHour: Number(read(data, 'start')), windowEndHour: Number(read(data, 'end')),
      rateLimitPerMinute: Number(read(data, 'rate')),
    });
    if (!parsed.success) throw new Error(parsed.error.issues[0]?.message);
    return api.write(source ? `/import/sources/${source.id}` : '/import/sources', source ? 'PATCH' : 'POST', parsed.data);
  }, onSuccess: done });
  return <form className="space-y-3 p-4" onSubmit={(event) => { event.preventDefault(); save.mutate(new FormData(event.currentTarget)); }}>
    <label className={label}>Source name<Input name="name" required minLength={3} maxLength={120} defaultValue={source?.name} /></label>
    <label className={label}>Format<Select name="connector" defaultValue={source?.connectorType ?? 'csv_url'}><option value="csv_url">CSV feed</option><option value="json_url">JSON feed</option></Select></label>
    <label className={label}>Feed URL<Input name="url" type="url" required defaultValue={source?.url} /></label>
    <label className={label}>Terms URL<Input name="termsUrl" type="url" required defaultValue={source?.termsUrl} /></label>
    <label className={label}>Permission to import<Textarea name="basis" required minLength={20} maxLength={1000} defaultValue={source?.authorizationBasis} /></label>
    <label className={label}>Source contact email<Input name="email" type="email" required defaultValue={source?.contactEmail} /></label>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className={label}>Frequency (minutes)<Input name="frequency" type="number" min={15} max={10080} required defaultValue={source?.frequencyMinutes ?? 1440} /></label>
      <label className={label}>Requests per minute<Input name="rate" type="number" min={1} max={10} required defaultValue={source?.rateLimitPerMinute ?? 2} /></label>
      <label className={label}>Window starts (IST hour)<Input name="start" type="number" min={0} max={23} required defaultValue={source?.window.startHour ?? 0} /></label>
      <label className={label}>Window ends (IST hour)<Input name="end" type="number" min={0} max={23} required defaultValue={source?.window.endHour ?? 23} /></label>
    </div>
    <label className={label}>Publish policy<Select name="policy" defaultValue={source?.publishPolicy ?? 'on_approval'}>{PUBLISH_POLICIES.map((value) => <option value={value} key={value}>{humanize(value)}</option>)}</Select></label>
    <MappingInput initial={source?.fieldMap ?? requiredMap} />
    <label className="flex items-center gap-2 text-sm"><input name="enabled" type="checkbox" defaultChecked={source?.enabled} />Enable scheduled fetches</label>
    <MutationFeedback error={save.error} /><Button disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save source'}</Button>
  </form>;
}

function MappingInput({ initial }: { initial: Record<string, string> }) {
  return <label className={label}>Field mapping (DharamAiTech field to source column)
    <Textarea name="mapping" required rows={6} className="font-mono" defaultValue={JSON.stringify(initial, null, 2)} />
  </label>;
}

function History() {
  const { page, setFilter } = useAdminFilters();
  const { can } = useAdminPerms();
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['admin', 'imports', 'history', page], queryFn: () => api.list<Run>('/import/runs', { page }) });
  const download = useMutation({ mutationFn: (id: string) => downloadCsv(`/api/v1/admin/import/runs/${id}/errors.csv`, {}, 'jobsetu-import-errors.csv') });
  const retry = useMutation({ mutationFn: (id: string) => api.write<{ kind: string; status?: string; reason?: string }>(`/import/runs/${id}/retry`, 'POST', {}), onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'imports'] }) });
  return <QueryContent query={list}>{list.data && <>
    <MutationFeedback error={download.error ?? retry.error} message={retry.isSuccess ? `Retry ${humanize(retry.data.kind)}${retry.data.status ? ` · ${retry.data.status}` : ''}${retry.data.reason ? ` · ${retry.data.reason}` : ''}` : null} />
    <AdminTable title="Import history" rows={list.data.items} columns={[
      { name: 'Source', render: (row) => <>{row.sourceName}<p className="text-muted-foreground">{humanize(row.trigger)}</p></> }, { name: 'Status', render: (row) => row.status },
      { name: 'Started / completed (IST)', render: (row) => <>{dateText(row.startedAt)}<p className="text-muted-foreground">{row.finishedAt ? dateText(row.finishedAt) : 'Still running'}</p></> },
      { name: 'Result / recovery', render: (row) => <><CountsList counts={row.counts} /><p>{row.error}</p>{row.nextAttemptAt && <p className="text-muted-foreground">Next automatic retry {dateText(row.nextAttemptAt)}</p>}{can('import:import') && row.status === 'failed' && row.sourceId && <Button className="mt-2" variant="outline" size="sm" disabled={retry.isPending} onClick={() => retry.mutate(row.id)}>Retry source now</Button>}</> },
      { name: 'Errors', render: (row) => row.errorCount > 0 && <Button variant="outline" size="sm" disabled={download.isPending} onClick={() => download.mutate(row.id)}>Download CSV</Button> },
    ]} /><AdminPagination data={list.data.pagination} onChange={(value) => setFilter('page', String(value))} />
  </>}</QueryContent>;
}

function StagedQueue({ duplicate }: { duplicate: boolean }) {
  const { page, params, setFilter } = useAdminFilters();
  const { can } = useAdminPerms();
  const status = duplicate ? 'duplicate_review' : params.get('status') ?? 'needs_review';
  const list = useQuery({ queryKey: ['admin', 'imports', 'staged', status, page], queryFn: () => api.list<Staged>('/import/staged', { status, page }) });
  return <>
    {!duplicate && <Select aria-label="Staged status" className="mb-4 w-auto" value={status} onChange={(event) => setFilter('status', event.target.value)}>
      {STAGED_STATUSES.map((value) => <option value={value} key={value}>{humanize(value)}</option>)}
    </Select>}
    <QueryContent query={list}>{list.data && <>
      <AdminTable title="Staged listings" rows={list.data.items} columns={[
        { name: 'Listing', render: (row) => <>{row.fields.title || 'Untitled listing'}<p className="text-muted-foreground">{row.fields.companyName} · {row.sourceName}</p></> },
        { name: 'Review', render: (row) => <><Issues issues={row.issues} />{row.duplicateOf.map(({ job, reason }) => <p className="text-sm" key={job}>{reason} <code>{job}</code></p>)}</> },
        { name: 'Decision', render: (row) => row.status === 'invalid' && can('import:import') ? <RetryRow row={row} /> : (can('import:approve') || can('import:reject')) && ['needs_review', 'duplicate_review'].includes(row.status) ? <StagedDecision row={row} /> : humanize(row.status) },
      ]} /><AdminPagination data={list.data.pagination} onChange={(value) => setFilter('page', String(value))} />
    </>}</QueryContent>
  </>;
}

function RetryRow({ row }: { row: Staged }) {
  const [raw, setRaw] = useState(() => JSON.stringify(row.retryFields ?? { title: row.fields.title ?? '', companyName: row.fields.companyName ?? '' }, null, 2));
  const qc = useQueryClient();
  const retry = useMutation({ mutationFn: () => api.write('/import/staged/' + row.id + '/retry','POST',{ fields: JSON.parse(raw) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin','imports'] }) });
  return <details><summary>Correct and retry</summary><label className={label}>Mapped fields<Textarea rows={7} value={raw} onChange={e => setRaw(e.target.value)} /></label>
    <Button size="sm" disabled={retry.isPending} onClick={() => retry.mutate()}>Validate corrected row</Button><MutationFeedback error={retry.error} /></details>;
}

function StagedDecision({ row }: { row: Staged }) {
  const { can } = useAdminPerms();
  const qc = useQueryClient();
  const [decision, setDecision] = useState<'approve' | 'reject' | null>(null);
  const act = useMutation({ mutationFn: (data: FormData) => api.write(`/import/staged/${row.id}/${decision}`, 'POST', decision === 'reject' ? { reason: read(data, 'reason') } : {
    companyId: read(data, 'company') || undefined, duplicateDecision: read(data, 'duplicate') || undefined,
    publishAt: read(data, 'publishAt') ? `${read(data, 'publishAt')}:00+05:30` : undefined,
  }), onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'imports'] }) });
  return decision ? <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); act.mutate(new FormData(event.currentTarget)); }}>
    {decision === 'reject' ? <label className={label}>Reason<Input name="reason" minLength={5} maxLength={500} required /></label> : <>
      {row.status === 'duplicate_review' && <label className={label}>Duplicate decision<Select name="duplicate"><option value="skip">Skip duplicate</option><option value="create">Different listing</option></Select></label>}
      <label className={label}>Company ID override<Input name="company" pattern="[a-fA-F0-9]{24}" /></label>
      <label className={label}>Publish later (IST)<Input type="datetime-local" name="publishAt" /></label>
    </>}
    <Button size="sm" disabled={act.isPending}>Confirm {decision === 'approve' ? 'approval' : 'rejection'}</Button>
    <Button type="button" variant="ghost" size="sm" onClick={() => setDecision(null)}>Back</Button>
    <MutationFeedback error={act.error} />
  </form> : <div className="flex gap-2">{can('import:approve') && can('job:publish') && <Button variant="outline" size="sm" onClick={() => setDecision('approve')}>Approve</Button>}<Button variant="outline" size="sm" onClick={() => setDecision('reject')}>Reject</Button></div>;
}

function CsvUpload() {
  const revision = useRef(0);
  const [loadingFile, setLoadingFile] = useState(false);
  const [csv, setCsv] = useState('');
  const [pending, setPending] = useState<CsvUploadInput | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const preview = useMutation({ mutationFn: (data: FormData) => {
    const body = csvUploadSchema.parse({ sourceName: read(data, 'sourceName'), csv, fieldMap: JSON.parse(read(data, 'mapping')) });
    if (new TextEncoder().encode(JSON.stringify(body)).length > 100 * 1024) throw new Error('The request is larger than 100 KB. Split the CSV into smaller batches.');
    const version = revision.current;
    return api.write<Preview>('/import/upload/preview', 'POST', body).then((response) => ({ response, body, version }));
  }, onSuccess: ({ body, version }) => { if (version === revision.current) setPending(body); } });
  const qc = useQueryClient();
  const commit = useMutation({ mutationFn: (body: CsvUploadInput) => api.write('/import/upload/commit', 'POST', body), onSuccess: async () => {
    setPending(null); await qc.invalidateQueries({ queryKey: ['admin', 'imports'] });
  } });
  const template = useMutation({ mutationFn: () => downloadCsv('/api/v1/admin/import/template.csv', {}, 'jobsetu-import-template.csv') });
  return <Card className="max-w-4xl space-y-4 p-4 sm:p-6">
    <Button variant="outline" disabled={template.isPending} onClick={() => template.mutate()}>Download template</Button>
    <form className="space-y-3" onChange={() => { revision.current++; setPending(null); }} onSubmit={(event) => { event.preventDefault(); setPending(null); preview.mutate(new FormData(event.currentTarget)); }}>
      <label className={label}>Source name<Input name="sourceName" defaultValue="Manual file upload" required minLength={3} maxLength={120} /></label>
      <label className={label}>CSV or Excel file (first worksheet)<Input type="file" disabled={loadingFile} accept=".csv,.xlsx,text/csv" onChange={async (event) => {
        const file = event.target.files?.[0]; setFileError(null); setCsv('');
        if (!file) return;
        setLoadingFile(true);
        try { setCsv(await readImportFile(file)); } catch (error) { setFileError(error instanceof Error ? error.message : 'The file could not be read.'); }
        finally { setLoadingFile(false); }
      }} /></label>
      <label className={label}>CSV contents<Textarea value={csv} onChange={(event) => setCsv(event.target.value)} required rows={6} /></label>
      <MappingInput initial={templateMap} />
      <MutationFeedback error={preview.error ?? template.error ?? (fileError ? new Error(fileError) : null)} />
      <Button disabled={loadingFile || !csv || preview.isPending || commit.isPending}>Preview rows</Button>
    </form>
    {pending && preview.data && <div className="space-y-3">
      <PreviewRows data={preview.data.response} />
      <Button disabled={commit.isPending} onClick={() => commit.mutate(pending)}>Stage these rows for review</Button>
    </div>}
    <MutationFeedback error={commit.error} message={commit.isSuccess ? 'Import staged. Open Staged listings to review the results.' : null} />
  </Card>;
}

function PreviewRows({ data }: { data: Preview }) {
  return <><p className="text-sm">{data.totalRows} total rows · {data.malformedRows} malformed</p><CountsList counts={data.counts} />
    <AdminTable title="Import preview" rows={data.rows.map((row) => ({ ...row, id: String(row.row) }))} columns={[
      { name: 'Row', render: (row) => row.row }, { name: 'Listing', render: (row) => row.title ?? '—' },
      { name: 'Company', render: (row) => row.companyName ?? '—' }, { name: 'Status', render: (row) => humanize(row.status) },
      { name: 'Issues', render: (row) => <Issues issues={row.issues} /> },
    ]} /></>;
}

function Issues({ issues }: { issues: Issue[] }) {
  return <ul className="space-y-1">{issues.map((issue, index) => <li key={`${issue.field}-${index}`} className={issue.severity === 'error' ? 'text-destructive' : 'text-muted-foreground'}>{issue.message}</li>)}</ul>;
}

function CountsList({ counts }: { counts: Counts }) {
  return <ul className="flex flex-wrap gap-x-3 text-sm text-muted-foreground">{Object.entries(counts).map(([key, value]) => <li key={key}>{humanize(key)} {value}</li>)}</ul>;
}

function Health() {
  const { can } = useAdminPerms();
  const data = useQuery({ queryKey: ['admin', 'imports', 'health'], queryFn: () => api.read<ImportHealth>('/import/health'), refetchInterval: 60_000 });
  const [confirmation, setConfirmation] = useState<'automation/run' | 'links/check' | null>(null);
  const run = useMutation({ mutationFn: (action: 'automation/run' | 'links/check') => api.write(`/import/${action}`, 'POST', {}), onSuccess: async () => { setConfirmation(null); await data.refetch(); } });
  return <QueryContent query={data}>{data.data && <div className="space-y-4">
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[
      ['Imports last seen over 30 days ago', data.data.staleImported], ['Failed runs in 24 hours', data.data.failedRunsLast24h], ['Scheduled drafts', data.data.scheduledDrafts], ['Closing soon', data.data.closingSoon], ['Broken application links', data.data.applicationLinks.broken],
    ].map(([name, value]) => <Card key={name} className="p-4"><p className="text-sm text-muted-foreground">{name}</p><strong className="mt-1 block text-2xl">{value}</strong></Card>)}</div>
    {can('import:update') && <div className="flex flex-wrap gap-2"><Button variant="outline" onClick={() => setConfirmation('automation/run')}>Run maintenance</Button><Button variant="outline" onClick={() => setConfirmation('links/check')}>Check application links</Button></div>}
    {confirmation && <Card className="space-y-2 p-4"><p>{confirmation === 'automation/run' ? 'Run scheduled publishing, expiry, archival and application link checks now?' : 'Check the next batch of live application links now?'}</p>
      <div className="flex gap-2"><Button disabled={run.isPending} onClick={() => run.mutate(confirmation)}>Start check</Button><Button variant="outline" onClick={() => setConfirmation(null)}>Back</Button></div>
    </Card>}
    <MutationFeedback error={run.error} message={run.isSuccess ? 'Checks completed.' : null} />
    <Card className="space-y-3 p-4"><h2 className="font-semibold">Staged listings</h2><CountsList counts={data.data.staged} /></Card>
    <h2 className="font-semibold">Background tasks</h2>
    <AdminTable title="Background tasks" empty="No scheduled tasks have completed yet" rows={data.data.tasks} columns={[
      { name: 'Task / source', render: (row) => <>{row.task}<p className="text-muted-foreground">{row.source} · {humanize(row.trigger)}</p></> }, { name: 'Status / counts', render: (row) => <>{row.status}{row.summary && <CountsList counts={row.summary} />}</> },
      { name: 'Started / completed (IST)', render: (row) => <>{row.startedAt ? dateText(row.startedAt) : '—'}<p className="text-muted-foreground">{dateText(row.completedAt)}</p></> },
      { name: 'Last sync / next run', render: (row) => <>{row.lastSucceededAt ? dateText(row.lastSucceededAt) : 'Not succeeded yet'}<p className="text-muted-foreground">{row.nextScheduledAt ? dateText(row.nextScheduledAt) : 'No next run recorded'}</p></> },
      { name: 'Failure / recovery', render: (row) => row.error ? <>{row.error}<p className="text-muted-foreground">{row.recovery}</p></> : '—' },
    ]} />
    <AdminTable title="Broken application links" empty="No known broken application links" rows={data.data.applicationLinks.sample.map((row) => ({ ...row, id: row.slug }))}
      columns={[{ name: 'Job', render: (row) => row.title }, { name: 'Listing', render: (row) => <Link className="underline" to={`/jobs/${row.slug}`}>Open listing</Link> }]} />
  </div>}</QueryContent>;
}
