import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { PageHeader } from '@/components/admin/admin-shell';
import { EmptyState, ErrorState } from '@/components/common/states';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/form-controls';
import { formatDate } from '@/lib/format';
import { adminService } from '@/services/admin.service';

/** Read-only trail of staff actions. Sensitive values are redacted by the server before they are stored. */
export default function AuditPage() {
  const [params, setParams] = useSearchParams();
  const action = params.get('action') ?? '';
  const resourceType = params.get('resource') ?? '';
  const setAction = (value: string) => setParams((current) => { const next = new URLSearchParams(current); if (value) next.set('action', value); else next.delete('action'); return next; }, { replace: true });
  const setResourceType = (value: string) => setParams((current) => { const next = new URLSearchParams(current); if (value) next.set('resource', value); else next.delete('resource'); return next; }, { replace: true });
  const [resourceId, setResourceId] = useState('');
  const [page, setPage] = useState(1);
  const query = { action: action || undefined, resourceType: resourceType || undefined, resourceId: resourceId || undefined, page, limit: 25 };
  const list = useQuery({ queryKey: ['admin', 'audit', query], queryFn: () => adminService.audit(query), placeholderData: (p) => p });

  return (
    <>
      <PageHeader title="Audit log" description="Who changed what, and when. Entries cannot be edited or deleted." />
      <Card className="mb-4">
        <CardContent className="grid gap-3 p-4 sm:grid-cols-3">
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
                  By {e.actor.email ?? e.actor.kind}
                  {e.ip && ` · from ${e.ip}`}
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
