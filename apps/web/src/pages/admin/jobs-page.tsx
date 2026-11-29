import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { JobAdminAction } from '@jobsetu/shared';
import { DownloadIcon, PencilIcon, StarIcon, CopyIcon } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { PageHeader } from '@/components/admin/admin-shell';
import { ErrorState, EmptyState } from '@/components/common/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/form-controls';
import { useAdminPerms } from '@/hooks/use-admin-perms';
import { formatDate } from '@/lib/format';
import { adminService, downloadCsv, type AdminJobRow } from '@/services/admin.service';
import { ApiRequestError } from '@/services/api-client';

const STATUS_LABEL: Record<AdminJobRow['status'], string> = {
  draft: 'Draft',
  pending_review: 'Pending review',
  published: 'Published',
  expired: 'Expired',
  closed: 'Closed',
  archived: 'Archived',
};

const ACTION_LABEL: Record<JobAdminAction, string> = {
  publish: 'Publish',
  unpublish: 'Unpublish',
  expire: 'Expire',
  close: 'Close',
  archive: 'Archive',
  restore: 'Restore to draft',
};

/** Which actions each status allows, and the permission each action needs. Mirrors the API's transition table. */
const ALLOWED: Record<AdminJobRow['status'], { action: JobAdminAction; permission: string }[]> = {
  draft: [
    { action: 'publish', permission: 'job:publish' },
    { action: 'archive', permission: 'job:delete' },
  ],
  pending_review: [
    { action: 'publish', permission: 'job:publish' },
    { action: 'archive', permission: 'job:delete' },
  ],
  published: [
    { action: 'unpublish', permission: 'job:update' },
    { action: 'expire', permission: 'job:update' },
    { action: 'close', permission: 'job:update' },
    { action: 'archive', permission: 'job:delete' },
  ],
  expired: [
    { action: 'publish', permission: 'job:publish' },
    { action: 'archive', permission: 'job:delete' },
  ],
  closed: [
    { action: 'publish', permission: 'job:publish' },
    { action: 'archive', permission: 'job:delete' },
  ],
  archived: [{ action: 'restore', permission: 'job:update' }],
};

const SORTS = [
  { value: 'updated', label: 'Recently updated' },
  { value: 'created', label: 'Recently created' },
  { value: 'postedAt', label: 'Posted date' },
  { value: 'deadline', label: 'Last date to apply' },
  { value: 'views', label: 'Most viewed' },
  { value: 'title', label: 'Title' },
];

const STATUSES = Object.keys(STATUS_LABEL) as AdminJobRow['status'][];

export default function AdminJobsPage() {
  const [params, setParams] = useSearchParams();
  const { can } = useAdminPerms();
  const qc = useQueryClient();
  const [selected, setSelected] = useState<string[]>([]);
  const [bulkAction, setBulkAction] = useState<JobAdminAction | ''>('');
  const [confirming, setConfirming] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState<AdminJobRow | null>(null);

  const page = Number(params.get('page') ?? 1) || 1;
  const filters = {
    q: params.get('q') ?? '',
    status: params.get('status') ?? '',
    company: params.get('company') ?? '',
    featured: params.get('featured') ?? '',
    source: params.get('source') ?? '',
    sort: params.get('sort') ?? 'updated',
    dir: params.get('dir') ?? 'desc',
  };
  const query = { ...filters, page, limit: 20 };

  const setFilter = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    next.delete('page');
    setSelected([]);
    setParams(next, { replace: true });
  };
  const setPage = (p: number) => {
    const next = new URLSearchParams(params);
    next.set('page', String(p));
    setParams(next, { replace: true });
  };

  const list = useQuery({
    queryKey: ['admin', 'jobs', query],
    queryFn: () => adminService.jobs(query),
    placeholderData: (prev) => prev,
  });

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['admin', 'jobs'] });
    void qc.invalidateQueries({ queryKey: ['admin', 'overview'] });
  };

  const single = useMutation({
    mutationFn: ({ id, action }: { id: string; action: JobAdminAction }) => adminService.jobAction(id, action),
    onSuccess: (job) => {
      setNotice(`“${job.title}” is now ${STATUS_LABEL[job.status].toLowerCase()}.`);
      refresh();
    },
    onError: (err) => setNotice(err instanceof ApiRequestError ? err.message : 'That change could not be saved.'),
  });

  const bulk = useMutation({
    mutationFn: () => adminService.bulkJobs(selected, bulkAction as JobAdminAction),
    onSuccess: (res) => {
      setConfirming(false);
      setSelected([]);
      setNotice(
        res.failed.length
          ? `${res.updated.length} updated. ${res.failed.length} could not be changed: ${res.failed.map((f) => f.reason).join(' ')}`
          : `${res.updated.length} ${res.updated.length === 1 ? 'job' : 'jobs'} updated.`,
      );
      refresh();
    },
    onError: (err) => setNotice(err instanceof ApiRequestError ? err.message : 'The bulk change could not be applied.'),
  });

  const feature = useMutation({
    mutationFn: ({ id, featured }: { id: string; featured: boolean }) => adminService.setFeatured(id, featured),
    onSuccess: () => refresh(),
  });

  const duplicate = useMutation({
    mutationFn: (id: string) => adminService.duplicateJob(id),
    onSuccess: (copy) => {
      setNotice(`Copied as a draft: “${copy.title}”. Nothing is live until you publish it.`);
      refresh();
    },
  });

  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const rows = list.data?.items ?? [];
  const pagination = list.data?.pagination;
  const bulkOptions = (Object.keys(ACTION_LABEL) as JobAdminAction[]).filter((a) => can(bulkPermission(a)));

  const onExport = () => downloadCsv('/api/v1/admin/jobs/export.csv', query, `jobsetu-jobs-${new Date().toISOString().slice(0, 10)}.csv`).catch((err: Error) => setNotice(err.message));

  return (
    <>
      <PageHeader
        title="Jobs"
        description="Every listing, in every state. Filters stay in the address bar, so you can share or bookmark a view."
        actions={
          can('job:export') ? (
            <Button variant="outline" size="sm" onClick={onExport}>
              <DownloadIcon /> Export CSV
            </Button>
          ) : null
        }
      />

      <Card className="mb-4">
        <CardContent className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-6">
          <div className="sm:col-span-2 xl:col-span-2">
            <label htmlFor="jq" className="mb-1 block text-xs font-medium text-muted-foreground">Search title, company or slug</label>
            <Input id="jq" type="search" defaultValue={filters.q} onKeyDown={(e) => e.key === 'Enter' && setFilter('q', (e.target as HTMLInputElement).value.trim())} onBlur={(e) => e.target.value.trim() !== filters.q && setFilter('q', e.target.value.trim())} />
          </div>
          <div>
            <label htmlFor="jstatus" className="mb-1 block text-xs font-medium text-muted-foreground">Status</label>
            <Select id="jstatus" value={filters.status} onChange={(e) => setFilter('status', e.target.value)}>
              <option value="">All statuses</option>
              {STATUSES.map((s) => (
                <option key={s} value={s}>{STATUS_LABEL[s]}</option>
              ))}
            </Select>
          </div>
          <div>
            <label htmlFor="jfeat" className="mb-1 block text-xs font-medium text-muted-foreground">Featured</label>
            <Select id="jfeat" value={filters.featured} onChange={(e) => setFilter('featured', e.target.value)}>
              <option value="">Any</option>
              <option value="true">Featured only</option>
              <option value="false">Not featured</option>
            </Select>
          </div>
          <div>
            <label htmlFor="jsource" className="mb-1 block text-xs font-medium text-muted-foreground">Source</label>
            <Select id="jsource" value={filters.source} onChange={(e) => setFilter('source', e.target.value)}>
              <option value="">Any</option>
              <option value="admin">Admin</option>
              <option value="submission">Approved submission</option>
              <option value="employer">Employer</option>
              <option value="import">Import</option>
            </Select>
          </div>
          <div>
            <label htmlFor="jsort" className="mb-1 block text-xs font-medium text-muted-foreground">Sort by</label>
            <Select id="jsort" value={filters.sort} onChange={(e) => setFilter('sort', e.target.value)}>
              {SORTS.map((s) => (
                <option key={s.value} value={s.value}>{s.label}</option>
              ))}
            </Select>
          </div>
          {filters.company && (
            <p className="text-sm text-muted-foreground sm:col-span-2 xl:col-span-6">
              Showing one company. <button type="button" className="text-primary underline underline-offset-4" onClick={() => setFilter('company', '')}>Clear company filter</button>
            </p>
          )}
        </CardContent>
      </Card>

      {notice && (
        <p role="status" className="mb-4 rounded-md border border-border bg-card px-4 py-2.5 text-sm">
          {notice}
        </p>
      )}

      {editing && <EditJobPanel job={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); refresh(); setNotice('Changes saved.'); }} />}

      {can('job:update') && selected.length > 0 && bulkOptions.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm">
          <span className="font-medium">{selected.length} selected</span>
          <label htmlFor="bulk" className="sr-only">Bulk action</label>
          <Select id="bulk" className="w-auto" value={bulkAction} onChange={(e) => { setBulkAction(e.target.value as JobAdminAction | ''); setConfirming(false); }}>
            <option value="">Choose an action</option>
            {bulkOptions.map((a) => (
              <option key={a} value={a}>{ACTION_LABEL[a]}</option>
            ))}
          </Select>
          {bulkAction && !confirming && (
            <Button size="sm" onClick={() => setConfirming(true)}>Review</Button>
          )}
          {bulkAction && confirming && (
            <>
              <span className="text-muted-foreground">
                {ACTION_LABEL[bulkAction]} {selected.length} job{selected.length === 1 ? '' : 's'}? Jobs that cannot take this change are reported, not skipped silently.
              </span>
              <Button size="sm" variant="outline" className="border-destructive/50 text-destructive" onClick={() => bulk.mutate()} disabled={bulk.isPending}>
                {bulk.isPending ? 'Applying…' : 'Confirm'}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>Cancel</Button>
            </>
          )}
        </div>
      )}

      {list.isError && <ErrorState error={list.error} onRetry={() => list.refetch()} />}
      {list.isPending && <p className="text-sm text-muted-foreground" role="status">Loading jobs…</p>}
      {list.data && rows.length === 0 && <EmptyState title="No jobs match these filters" description="Clear a filter to see more listings." />}

      {rows.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full min-w-[60rem] text-sm">
            <caption className="sr-only">Jobs matching the filters, with status and actions</caption>
            <thead className="bg-secondary/50 text-left text-xs uppercase tracking-wider text-muted-foreground">
              <tr>
                <th scope="col" className="w-10 px-3 py-2.5">
                  <input
                    type="checkbox"
                    aria-label="Select all jobs on this page"
                    checked={rows.length > 0 && rows.every((r) => selected.includes(r.id))}
                    onChange={(e) => setSelected(e.target.checked ? rows.map((r) => r.id) : [])}
                    className="size-4 accent-primary"
                  />
                </th>
                <th scope="col" className="px-3 py-2.5 font-medium">Job</th>
                <th scope="col" className="px-3 py-2.5 font-medium">Status</th>
                <th scope="col" className="px-3 py-2.5 font-medium">Last date</th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">Views</th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">Apply clicks</th>
                <th scope="col" className="px-3 py-2.5 font-medium"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((r) => (
                <tr key={r.id} className="align-top">
                  <td className="px-3 py-3">
                    <input type="checkbox" aria-label={`Select ${r.title}`} checked={selected.includes(r.id)} onChange={() => toggle(r.id)} className="size-4 accent-primary" />
                  </td>
                  <td className="px-3 py-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <a href={`/jobs/${r.slug}`} target="_blank" rel="noopener noreferrer" className="font-medium text-primary hover:underline underline-offset-4" aria-label={`${r.title} (preview, opens in a new tab)`}>
                        {r.title}
                      </a>
                      {r.isFeatured && <Badge variant="accent">Featured</Badge>}
                    </div>
                    <p className="text-xs text-muted-foreground">{r.companyName} · {r.source}</p>
                  </td>
                  <td className="px-3 py-3"><Badge variant="outline">{STATUS_LABEL[r.status]}</Badge></td>
                  <td className="px-3 py-3 whitespace-nowrap text-muted-foreground">{r.lastDateToApply ? formatDate(r.lastDateToApply) : 'Not stated'}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{r.views.toLocaleString('en-IN')}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{r.applyClicks.toLocaleString('en-IN')}</td>
                  <td className="px-3 py-3">
                    <div className="flex flex-wrap justify-end gap-1.5">
                      {can('job:update') && (
                        <Button variant="ghost" size="sm" onClick={() => setEditing(r)} aria-label={`Edit ${r.title}`}>
                          <PencilIcon /> Edit
                        </Button>
                      )}
                      {ALLOWED[r.status].filter((a) => can(a.permission)).map((a) => (
                        <Button
                          key={a.action}
                          variant={a.action === 'archive' ? 'ghost' : 'outline'}
                          size="sm"
                          disabled={single.isPending}
                          onClick={() => single.mutate({ id: r.id, action: a.action })}
                        >
                          {ACTION_LABEL[a.action]}
                        </Button>
                      ))}
                      {can('job:update') && (
                        <Button variant="ghost" size="sm" aria-pressed={r.isFeatured} onClick={() => feature.mutate({ id: r.id, featured: !r.isFeatured })} aria-label={r.isFeatured ? `Unfeature ${r.title}` : `Feature ${r.title}`}>
                          <StarIcon className={r.isFeatured ? 'fill-current' : undefined} /> {r.isFeatured ? 'Unfeature' : 'Feature'}
                        </Button>
                      )}
                      {can('job:create') && (
                        <Button variant="ghost" size="sm" disabled={duplicate.isPending} onClick={() => duplicate.mutate(r.id)}>
                          <CopyIcon /> Duplicate
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pagination && pagination.totalPages > 1 && (
        <nav aria-label="Pagination" className="mt-4 flex items-center justify-between text-sm">
          <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
          <span className="text-muted-foreground">Page {page} of {pagination.totalPages} · {pagination.total.toLocaleString('en-IN')} jobs</span>
          <Button variant="outline" size="sm" disabled={page >= pagination.totalPages} onClick={() => setPage(page + 1)}>Next</Button>
        </nav>
      )}
    </>
  );
}

/** Bulk actions need the same permission as their single-job counterparts. */
function bulkPermission(action: JobAdminAction): string {
  if (action === 'publish') return 'job:publish';
  if (action === 'archive') return 'job:delete';
  return 'job:update';
}

function EditJobPanel({ job, onClose, onSaved }: { job: AdminJobRow; onClose: () => void; onSaved: () => void }) {
  const [title, setTitle] = useState(job.title);
  const [deadline, setDeadline] = useState(job.lastDateToApply ? job.lastDateToApply.slice(0, 10) : '');
  const [applyUrl, setApplyUrl] = useState('');
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () =>
      adminService.updateJob(job.id, {
        title,
        lastDateToApply: deadline ? new Date(`${deadline}T23:59:59+05:30`).toISOString() : null,
        ...(applyUrl.trim() ? { applyUrl: applyUrl.trim() } : {}),
      }),
    onSuccess: onSaved,
    onError: (err) => setError(err instanceof ApiRequestError ? err.message : 'The changes could not be saved.'),
  });
  return (
    <Card className="mb-4 border-primary/40">
      <CardContent className="space-y-3 p-4">
        <h2 className="font-semibold">Edit “{job.title}”</h2>
        <p className="text-xs text-muted-foreground">Status changes use the buttons on each row. This form changes details only.</p>
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor="edit-title" className="mb-1 block text-xs font-medium text-muted-foreground">Title</label>
            <Input id="edit-title" value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div>
            <label htmlFor="edit-deadline" className="mb-1 block text-xs font-medium text-muted-foreground">Last date to apply (IST)</label>
            <Input id="edit-deadline" type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} />
          </div>
          <div>
            <label htmlFor="edit-url" className="mb-1 block text-xs font-medium text-muted-foreground">New apply link (optional)</label>
            <Input id="edit-url" type="url" placeholder="https://" value={applyUrl} onChange={(e) => setApplyUrl(e.target.value)} />
          </div>
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <div className="flex gap-2">
          <Button size="sm" onClick={() => save.mutate()} disabled={save.isPending || title.trim().length < 3}>
            {save.isPending ? 'Saving…' : 'Save changes'}
          </Button>
          <Button size="sm" variant="ghost" onClick={onClose}>Close</Button>
        </div>
      </CardContent>
    </Card>
  );
}
