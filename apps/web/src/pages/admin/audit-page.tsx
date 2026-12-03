import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { PageHeader } from '@/components/admin/admin-shell';
import { EmptyState, ErrorState } from '@/components/common/states';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/form-controls';
import { formatDate } from '@/lib/format';
import { useDebounced } from '@/hooks/use-browser';
import { adminService, downloadCsv } from '@/services/admin.service';
import { useAdminPerms } from '@/hooks/use-admin-perms';

/** Read-only trail of staff actions. Sensitive values are redacted by the server before they are stored. */
export default function AuditPage() {
  const [params, setParams] = useSearchParams();
  const action = params.get('action') ?? '';
  const resourceType = params.get('resource') ?? '';
  const setAction = (value: string) => setParams((current) => { const next = new URLSearchParams(current); if (value) next.set('action', value); else next.delete('action'); return next; }, { replace: true });
  const setResourceType = (value: string) => setParams((current) => { const next = new URLSearchParams(current); if (value) next.set('resource', value); else next.delete('resource'); return next; }, { replace: true });
  const [resourceId, setResourceId] = useState('');
  const [actorId, setActorId] = useState('');
  const [result, setResult] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [exportError, setExportError] = useState('');
  const { can } = useAdminPerms();
  const [page, setPage] = useState(1);
  const rawFilters = useMemo(() => ({ action: action || undefined, resourceType: resourceType || undefined, resourceId: resourceId || undefined,
    actorId: actorId || undefined, result: result || undefined, from: from || undefined, to: to || undefined }), [action, resourceType, resourceId, actorId, result, from, to]);
  const filters = useDebounced(rawFilters, 300);
  const query = { ...filters, page, limit: 25 };
  const list = useQuery({ queryKey: ['admin', 'audit', query], queryFn: () => adminService.audit(query), placeholderData: (p) => p });

  return (
    <>
      <PageHeader title="Audit log" description="Who changed what, and when. Entries cannot be edited or deleted."
        actions={can('audit_log:export') ? <Button variant="outline" onClick={() => { setExportError(''); void downloadCsv('/api/v1/admin/audit/export.csv', filters, `jobsetu-audit-${new Date().toISOString().slice(0, 10)}.csv`).catch((err: Error) => setExportError(err.message)); }}>Export CSV</Button> : undefined} />
      {exportError && <p role="alert" className="mb-3 text-sm text-destructive">{exportError}</p>}
      <Card className="mb-4">
        <CardContent className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-4">
          <div>
            <label htmlFor="a-action" className="mb-1 block text-xs font-medium text-muted-foreground">Action (for example job.publish)</label>
            <Input id="a-action" value={action} onChange={(e) => { setAction(e.target.value.trim()); setPage(1); }} placeholder="Any action" />
          </div>
          <div>
            <label htmlFor="a-type" className="mb-1 block text-xs font-medium text-muted-foreground">Record type</label>
            <Select id="a-type" value={resourceType} onChange={(e) => { setResourceType(e.target.value); setPage(1); }}>
              <option value="">Any</option>
              {['Job', 'Company', 'User', 'Admin', 'Role', 'Report', 'JobSubmission'].map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </Select>
          </div>
          <div>
            <label htmlFor="a-id" className="mb-1 block text-xs font-medium text-muted-foreground">Record id (24-character id)</label>
            <Input id="a-id" value={resourceId} onChange={(e) => { setResourceId(e.target.value.trim()); setPage(1); }} placeholder="Any" />
          </div>
          <div><label htmlFor="a-actor" className="mb-1 block text-xs font-medium text-muted-foreground">Actor id</label><Input id="a-actor" value={actorId} onChange={(e) => { setActorId(e.target.value.trim()); setPage(1); }} placeholder="Any" /></div>
          <div><label htmlFor="a-result" className="mb-1 block text-xs font-medium text-muted-foreground">Result</label><Select id="a-result" value={result} onChange={(e) => { setResult(e.target.value); setPage(1); }}><option value="">Any</option><option value="success">Success</option><option value="failure">Failure</option></Select></div>
          <div><label htmlFor="a-from" className="mb-1 block text-xs font-medium text-muted-foreground">From</label><Input id="a-from" type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }} /></div>
          <div><label htmlFor="a-to" className="mb-1 block text-xs font-medium text-muted-foreground">To</label><Input id="a-to" type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(1); }} /></div>
        </CardContent>
      </Card>

      {list.isError && <ErrorState error={list.error} onRetry={() => list.refetch()} />}
      {list.data?.items.length === 0 && <EmptyState title="No entries match" description="Clear the filters to see more of the log." />}
      <ol className="space-y-2">
        {list.data?.items.map((e) => (
          <li key={e.id}>
            <Card>
              <CardContent className="space-y-2 p-4 text-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p>
                    <span className="font-mono font-medium">{e.action}</span> on {e.resource.type}
                    {e.resource.id && <span className="font-mono text-xs text-muted-foreground"> {e.resource.id}</span>}
                  </p>
                  <time dateTime={e.createdAt} className="text-xs text-muted-foreground">{formatDate(e.createdAt)}</time>
                </div>
                <p className="text-xs text-muted-foreground">
                  By {e.actor.email ?? e.actor.kind}{e.actor.role && ` (${e.actor.role})`} · {e.result}
                  {e.ip && ` · from ${e.ip}`}
                  {e.reason && ` · ${e.reason}`}
                  {e.requestId && ` · request ${e.requestId}`}
                </p>
                {(e.changes || e.metadata) && (
                  <details className="text-xs">
                    <summary className="cursor-pointer text-primary">Details</summary>
                    <pre className="mt-2 max-h-64 overflow-auto rounded-md bg-secondary/60 p-3">{JSON.stringify({ changes: e.changes, metadata: e.metadata }, null, 2)}</pre>
                  </details>
                )}
              </CardContent>
            </Card>
          </li>
        ))}
      </ol>
      {list.data && list.data.pagination.totalPages > 1 && (
        <nav aria-label="Pagination" className="mt-4 flex items-center justify-between text-sm">
          <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
          <span className="text-muted-foreground">Page {page} of {list.data.pagination.totalPages}</span>
          <Button variant="outline" size="sm" disabled={page >= list.data.pagination.totalPages} onClick={() => setPage(page + 1)}>Next</Button>
        </nav>
      )}
    </>
  );
}
