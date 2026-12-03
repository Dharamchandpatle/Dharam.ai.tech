import { APPLICATION_STATUS_LABELS, APPLICATION_STATUSES, type ApplicationDTO, type ApplicationStatus } from '@jobsetu/shared';
import { useMutation } from '@tanstack/react-query';
import { ExternalLinkIcon, PencilIcon, PlusIcon, SearchIcon, Trash2Icon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { FormAlert } from '@/components/auth/auth-card';
import { EmptyState, ErrorState } from '@/components/common/states';
import { ApplicationForm } from '@/components/dashboard/application-form';
import { DashboardHeader } from '@/components/dashboard/dashboard-layout';
import { StatusSelect } from '@/components/dashboard/status-badge';
import { Pagination } from '@/components/jobs/pagination';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/form-controls';
import { Sheet, SheetContent } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { useDocumentTitle } from '@/hooks/use-document-title';
import { useApplications, useApplicationStats, useInvalidateMe } from '@/hooks/use-me';
import { formatDate, timeAgo } from '@/lib/format';
import { cn } from '@/lib/utils';
import { meService, type ApplicationsQuery } from '@/services/me.service';

function ApplicationCard({ app, onEdit, onMessage }: { app: ApplicationDTO; onEdit: () => void; onMessage: (m: string) => void }) {
  const invalidate = useInvalidateMe();
  const setStatus = useMutation({
    mutationFn: (status: ApplicationStatus) => meService.updateApplication(app.id, { status }),
    onSuccess: (_d, status) => { invalidate(); onMessage(`“${app.jobTitle}” moved to ${APPLICATION_STATUS_LABELS[status]}.`); },
  });
  const remove = useMutation({
    mutationFn: () => meService.deleteApplication(app.id),
    onSuccess: () => { invalidate(); onMessage(`Deleted “${app.jobTitle}” from your tracker.`); },
  });
  const [confirming, setConfirming] = useState(false);

  return (
    <Card className="p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
        <div className="min-w-0 flex-1 space-y-1">
          <p className="font-semibold">
            {app.jobSlug ? <Link to={`/jobs/${app.jobSlug}`} className="hover:text-primary">{app.jobTitle}</Link> : app.jobTitle}
          </p>
          <p className="text-sm text-muted-foreground">{[app.companyName, app.location].filter(Boolean).join(' · ')}</p>
          <p className="text-xs text-muted-foreground">
            {app.appliedAt ? `Applied ${formatDate(app.appliedAt)}` : 'Not applied yet'} · Updated {timeAgo(app.updatedAt)}
          </p>
          {app.notes && <p className="mt-1 whitespace-pre-line rounded-md bg-muted px-2 py-1 text-sm">{app.notes}</p>}
          {setStatus.isError && <p className="text-sm text-destructive">{setStatus.error.message}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <StatusSelect label={`Status for ${app.jobTitle}`} value={app.status} onChange={(s) => setStatus.mutate(s)} disabled={setStatus.isPending} />
          {app.applicationUrl && (
            <Button asChild variant="ghost" size="icon" title="Open application link">
              <a href={app.applicationUrl} target="_blank" rel="noopener noreferrer nofollow" aria-label={`Open application link for ${app.jobTitle}`}>
                <ExternalLinkIcon />
              </a>
            </Button>
          )}
          <Button variant="ghost" size="icon" onClick={onEdit} aria-label={`Edit ${app.jobTitle}`} title="Edit"><PencilIcon /></Button>
          {confirming ? (
            <span className="flex items-center gap-1">
              <Button size="sm" variant="outline" className="border-destructive/40 text-destructive" disabled={remove.isPending} onClick={() => remove.mutate()}>Delete</Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>Keep</Button>
            </span>
          ) : (
            <Button variant="ghost" size="icon" onClick={() => setConfirming(true)} aria-label={`Delete ${app.jobTitle}`} title="Delete"><Trash2Icon /></Button>
          )}
        </div>
      </div>
      {app.statusHistory.length > 1 && (
        <details className="mt-3 text-xs text-muted-foreground">
          <summary className="cursor-pointer select-none">Status history</summary>
          <ol className="mt-2 space-y-0.5">
            {app.statusHistory.map((h, i) => (
              <li key={i}>{APPLICATION_STATUS_LABELS[h.status]} — {formatDate(h.changedAt)}</li>
            ))}
          </ol>
        </details>
      )}
    </Card>
  );
}

export default function ApplicationsPage() {
  useDocumentTitle('Applications');
  const [params, setParams] = useSearchParams();
  const [message, setMessage] = useState<string>();
  const [editing, setEditing] = useState<ApplicationDTO | 'new' | null>(null);
  const invalidate = useInvalidateMe();
  const query: ApplicationsQuery = {
    q: params.get('q') || undefined,
    status: (params.get('status') as ApplicationStatus) || undefined,
    sort: (params.get('sort') as ApplicationsQuery['sort']) || undefined,
    page: Number(params.get('page')) || 1,
    limit: 20,
  };
  const [draft, setDraft] = useState(query.q ?? '');
  const { data, isLoading, isError, error, refetch } = useApplications(query);
  const { data: stats } = useApplicationStats();
  const total = stats ? Object.values(stats).reduce((a, b) => a + b, 0) : 0;

  const set = (patch: Record<string, string | undefined>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    if (!('page' in patch)) next.delete('page');
    setParams(next, { replace: true });
  };
  useEffect(() => {
    if (draft === (query.q ?? '')) return;
    const t = setTimeout(() => set({ q: draft.trim() || undefined }), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft]);

  const save = async (values: Parameters<React.ComponentProps<typeof ApplicationForm>['onSubmit']>[0]) => {
    if (editing && editing !== 'new') await meService.updateApplication(editing.id, values);
    else await meService.createApplication(values);
    setMessage(editing === 'new' ? `Added “${values.jobTitle}” to your tracker.` : 'Application updated.');
    setEditing(null);
    invalidate();
  };

  return (
    <>
      <DashboardHeader
        title="Application tracker"
        description="Privately record where you applied and follow each application from interest to offer."
        actions={<Button onClick={() => setEditing('new')}><PlusIcon /> Add application</Button>}
      />

      {stats && total > 0 && (
        <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Filter by status">
          <button type="button" onClick={() => set({ status: undefined })} className={cn('rounded-full border px-3 py-1 text-sm', !query.status && 'border-primary bg-primary/10 text-primary')}>
            All <span className="font-semibold">{total}</span>
          </button>
          {APPLICATION_STATUSES.map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={query.status === s}
              onClick={() => set({ status: query.status === s ? undefined : s })}
              className={cn('rounded-full border px-3 py-1 text-sm', query.status === s && 'border-primary bg-primary/10 text-primary')}
            >
              {APPLICATION_STATUS_LABELS[s]} <span className="font-semibold">{stats[s]}</span>
            </button>
          ))}
        </div>
      )}

      <div className="mb-4 flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <SearchIcon className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Search title, company or location" aria-label="Search applications" className="pl-9" />
        </div>
        <Select aria-label="Sort" className="sm:w-48" value={query.sort ?? 'updated'} onChange={(e) => set({ sort: e.target.value === 'updated' ? undefined : e.target.value })}>
          <option value="updated">Recently updated</option>
          <option value="applied">Application date</option>
        </Select>
      </div>

      {message && <div className="mb-4"><FormAlert tone="success" message={message} /></div>}

      {isError ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : isLoading ? (
        <div className="space-y-3">{Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-24 rounded-xl" />)}</div>
      ) : !data?.items.length ? (
        query.q || query.status ? (
          <EmptyState title="No applications match" action={<Button variant="outline" onClick={() => { setDraft(''); setParams({}); }}>Clear filters</Button>} />
        ) : (
          <EmptyState
            title="Track your first application"
            description="Add jobs you’ve applied to — on DharamAiTech or anywhere else — and update the status as you hear back."
            action={<Button onClick={() => setEditing('new')}><PlusIcon /> Add application</Button>}
          />
        )
      ) : (
        <div className="space-y-3">
          {data.items.map((a) => <ApplicationCard key={a.id} app={a} onEdit={() => setEditing(a)} onMessage={setMessage} />)}
          <Pagination meta={data.meta.pagination} onPage={(p) => set({ page: String(p) })} />
        </div>
      )}

      <Sheet open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        {editing !== null && (
          <SheetContent side="right" title={editing === 'new' ? 'Add application' : 'Edit application'}>
            <ApplicationForm initial={editing === 'new' ? undefined : editing} onSubmit={save} onCancel={() => setEditing(null)} />
          </SheetContent>
        )}
      </Sheet>
    </>
  );
}
