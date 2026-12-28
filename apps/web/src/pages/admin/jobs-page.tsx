import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { APPLY_METHODS, EXPERIENCE_LEVELS, EXPERIENCE_LEVEL_LABELS, JOB_ADMIN_ACTIONS, JOB_BULK_ACTIONS, JOB_SECTORS, JOB_TRANSITIONS, JOB_TYPES, WORK_MODES, adminJobUpdateSchema, jobBulkPermission, type AdminJobBulkInput, type AdminJobStatusInput, type JobAdminAction } from '@jobsetu/shared';
import { DownloadIcon, PencilIcon, StarIcon, CopyIcon } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { PageHeader } from '@/components/admin/admin-shell';
import { humanize, MutationFeedback, QueryContent } from '@/components/admin/admin-data';
import { JobDetailFields, jobDetailFields } from '@/components/admin/job-detail-fields';
import { JobDeadlineFields, jobDeadlineInput, jobDeadlineUtc } from '@/components/admin/job-deadline-fields';
import { JobCatalogPicker, catalogFields, catalogGrants, type JobCatalog, type JobCatalogChoice } from '@/components/admin/job-catalog-picker';
import { ImportRecordSheet, recordKinds, type ImportRecord } from '@/components/admin/import-record-sheet';
import { GraduationBatchPicker } from '@/components/admin/graduation-batch-picker';
import { JobSeoFields } from '@/components/admin/job-seo-fields';
import { ErrorState, EmptyState } from '@/components/common/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input, Select, Textarea } from '@/components/ui/form-controls';
import { useAdminPerms } from '@/hooks/use-admin-perms';
import { formatDate } from '@/lib/format';
import { adminService, downloadCsv, type AdminJobDetail, type AdminJobRow } from '@/services/admin.service';
import { ApiRequestError } from '@/services/api-client';
import { adminCatalogService } from '@/services/admin-catalog.service';

const STATUS_LABEL: Record<AdminJobRow['status'], string> = {
  draft: 'Draft',
  pending_review: 'Pending review',
  approved: 'Approved',
  rejected: 'Rejected',
  published: 'Published',
  expired: 'Expired',
  closed: 'Closed',
  archived: 'Archived',
};

const ACTION_LABEL: Record<JobAdminAction, string> = {
  submit_for_review: 'Submit for review',
  approve: 'Approve',
  reject: 'Reject',
  schedule: 'Schedule',
  cancel_schedule: 'Cancel schedule',
  publish: 'Publish',
  unpublish: 'Unpublish',
  expire: 'Expire',
  close: 'Close',
  archive: 'Archive',
  restore: 'Restore to draft',
};
const BULK_LABEL = { ...ACTION_LABEL, assign_category: 'Assign category', update_deadline: 'Update application deadline' };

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
  const { can, jobReviewRequired } = useAdminPerms();
  const qc = useQueryClient();
  const [selected, setSelected] = useState<string[]>([]);
  const [bulkAction, setBulkAction] = useState<AdminJobBulkInput['action'] | ''>('');
  const [confirming, setConfirming] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState<AdminJobRow | null>(null);
  const [preview, setPreview] = useState<AdminJobRow | null>(null);
  const [decision, setDecision] = useState<{ job: AdminJobRow; action: 'reject' | 'schedule' | 'archive' } | null>(null);
  const [bulkCategory, setBulkCategory] = useState('');
  const [bulkDeadline, setBulkDeadline] = useState('');
  const [clearDeadline, setClearDeadline] = useState(false);
  const [visible, setVisible] = useState(() => {
    try {
      const stored = JSON.parse(localStorage.getItem('jobsetu-admin-job-columns') ?? '{}') as Record<string, boolean>;
      return { views: stored.views !== false, clicks: stored.clicks !== false };
    } catch {
      return { views: true, clicks: true };
    }
  });
  const [savedFilter, setSavedFilter] = useState(() => {
    try { return localStorage.getItem('jobsetu-admin-job-filter') ?? ''; } catch { return ''; }
  });
  const categories = useQuery({
    queryKey: ['admin', 'bulk-job-categories'],
    queryFn: () => adminCatalogService.list('categories', { page: 1, limit: 100 }),
    enabled: can('category:read') && bulkAction === 'assign_category',
  });

  const page = Number(params.get('page') ?? 1) || 1;
  const filters = {
    q: params.get('q') ?? '',
    status: params.get('status') ?? '',
    company: params.get('company') ?? '',
    featured: params.get('featured') ?? '',
    queue: params.get('queue') ?? '',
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
    void qc.invalidateQueries({ queryKey: ['admin', 'job'] });
    void qc.invalidateQueries({ queryKey: ['admin', 'job-history'] });
    void qc.invalidateQueries({ queryKey: ['jobs'] });
    void qc.invalidateQueries({ queryKey: ['catalog'] });
  };

  const single = useMutation({
    mutationFn: ({ id, ...body }: { id: string } & AdminJobStatusInput) => adminService.jobAction(id, body),
    onSuccess: (job, request) => {
      setDecision(null);
      setNotice(request.action === 'schedule' ? `“${job.title}” was scheduled.` : `“${job.title}” is now ${STATUS_LABEL[job.status].toLowerCase()}.`);
      refresh();
    },
    onError: (err) => setNotice(err instanceof ApiRequestError ? err.message : 'That change could not be saved.'),
  });

  const bulk = useMutation({
    mutationFn: (action: AdminJobBulkInput['action']) => adminService.bulkJobs({
      ids: selected, action,
      ...(action === 'assign_category' && { categoryId: bulkCategory === 'none' ? null : bulkCategory }),
      ...(action === 'update_deadline' && { lastDateToApply: clearDeadline ? null : jobDeadlineUtc(bulkDeadline, '') }),
    }),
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
  const verify = useMutation({
    mutationFn: (job: AdminJobRow) => adminService.verifyJob(job.id, !job.verified),
    onSuccess: () => { setNotice('Verification saved.'); refresh(); },
    onError: (error) => setNotice(error.message),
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
  const bulkOptions = JOB_BULK_ACTIONS.filter((action) => can(jobBulkPermission(action)) && (action !== 'assign_category' || can('category:read')));
  const bulkReady = bulkAction === 'assign_category' ? Boolean(bulkCategory) : bulkAction === 'update_deadline' ? clearDeadline || Boolean(bulkDeadline) : Boolean(bulkAction);
  const changeColumn = (column: keyof typeof visible, checked: boolean) => {
    const next = { ...visible, [column]: checked };
    setVisible(next);
    try { localStorage.setItem('jobsetu-admin-job-columns', JSON.stringify(next)); } catch { /* Preferences remain available on this page. */ }
  };
  const rememberFilters = (value: string) => {
    setSavedFilter(value);
    try { localStorage.setItem('jobsetu-admin-job-filter', value); } catch { /* Keep the view for this page load. */ }
  };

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
              <option value="ai">Universal AI Importer</option>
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
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" onClick={() => {
          const view = new URLSearchParams(params);
          view.delete('page');
          rememberFilters(view.toString());
          setNotice('Job filters saved in this browser.');
        }} disabled={[...params.keys()].every((key) => key === 'page')}>Save filters</Button>
        {savedFilter && <>
          <Button size="sm" variant="outline" onClick={() => { setSelected([]); setParams(savedFilter); }}>Load saved filters</Button>
          <Button size="sm" variant="ghost" onClick={() => { rememberFilters(''); setNotice('Saved filters cleared.'); }}>Clear saved filters</Button>
        </>}
        <details className="rounded-md border border-border px-3 py-1.5 text-sm">
          <summary className="cursor-pointer">Columns</summary>
          <div className="flex flex-wrap gap-3 pt-2">
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={visible.views} onChange={(event) => changeColumn('views', event.target.checked)} />Views</label>
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={visible.clicks} onChange={(event) => changeColumn('clicks', event.target.checked)} />Apply clicks</label>
          </div>
        </details>
      </div>

      {notice && (
        <p role="status" className="mb-4 rounded-md border border-border bg-card px-4 py-2.5 text-sm">
          {notice}
        </p>
      )}

      {editing && <EditJobPanel job={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); refresh(); setNotice('Changes saved.'); }} />}
      {preview && <JobPreview key={preview.id} job={preview} onClose={() => setPreview(null)} />}
      {decision && <Card className="mb-4 border-primary/40 p-4">
        <form className="space-y-3" onSubmit={(event) => {
          event.preventDefault();
          const fields = new FormData(event.currentTarget);
          const reason = String(fields.get('reason') ?? '').trim();
          const time = String(fields.get('time') ?? '');
          single.mutate({ id: decision.job.id, action: decision.action, ...(reason && { reason }), ...(time && { publishAt: `${time}:00+05:30` }) });
        }}>
          <h2 className="font-semibold">{ACTION_LABEL[decision.action]} “{decision.job.title}”</h2>
          {decision.action === 'reject' && <label className="grid gap-1 text-sm">Reason for rejection<Textarea name="reason" required minLength={5} maxLength={500} /></label>}
          {decision.action === 'schedule' && <label className="grid gap-1 text-sm">Publishing date and time (IST)<Input name="time" type="datetime-local" required /></label>}
          {decision.action === 'archive' && <p className="text-sm text-muted-foreground">Archiving removes the listing from public discovery. It can be restored as a draft.</p>}
          <Button size="sm" disabled={single.isPending}>Confirm {ACTION_LABEL[decision.action].toLowerCase()}</Button>{' '}
          <Button type="button" variant="ghost" size="sm" onClick={() => setDecision(null)}>Cancel</Button>
        </form>
      </Card>}

      {selected.length > 0 && bulkOptions.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm">
          <span className="font-medium">{selected.length} selected</span>
          <label htmlFor="bulk" className="sr-only">Bulk action</label>
          <Select id="bulk" className="w-auto" value={bulkAction} onChange={(e) => { setBulkAction(e.target.value as AdminJobBulkInput['action'] | ''); setConfirming(false); }}>
            <option value="">Choose an action</option>
            {bulkOptions.map((a) => (
              <option key={a} value={a}>{BULK_LABEL[a]}</option>
            ))}
          </Select>
          {bulkAction === 'assign_category' && <Select aria-label="Assign category" className="w-auto" value={bulkCategory} disabled={confirming} onChange={(event) => setBulkCategory(event.target.value)}>
            <option value="">Choose category</option><option value="none">Clear category</option>
            {categories.data?.items.filter((category) => category.isActive !== false).map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
          </Select>}
          {bulkAction === 'update_deadline' && <>
            <Input aria-label="Bulk application deadline (IST)" type="date" className="w-auto" value={bulkDeadline} disabled={confirming || clearDeadline} onChange={(event) => setBulkDeadline(event.target.value)} />
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={clearDeadline} disabled={confirming} onChange={(event) => setClearDeadline(event.target.checked)} />Clear deadline</label>
          </>}
          {categories.isError && bulkAction === 'assign_category' && <MutationFeedback error={categories.error} />}
          {bulkAction && !confirming && (
            <Button size="sm" disabled={!bulkReady} onClick={() => setConfirming(true)}>Review</Button>
          )}
          {bulkAction && confirming && (
            <>
              <span className="text-muted-foreground">
                {BULK_LABEL[bulkAction]} · {selected.length} job{selected.length === 1 ? '' : 's'}
              </span>
              <Button size="sm" variant="outline" className="border-destructive/50 text-destructive" onClick={() => bulk.mutate(bulkAction)} disabled={bulk.isPending}>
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
        <div className="relative overflow-x-auto rounded-xl border border-border">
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
                {visible.views && <th scope="col" className="px-3 py-2.5 text-right font-medium">Views</th>}
                {visible.clicks && <th scope="col" className="px-3 py-2.5 text-right font-medium">Apply clicks</th>}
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
                      {['published', 'closed', 'expired'].includes(r.status) ? <a href={`/jobs/${r.slug}`} target="_blank" rel="noopener noreferrer" className="font-medium text-primary hover:underline underline-offset-4" aria-label={`${r.title} (public listing, opens in a new tab)`}>
                        {r.title}
                      </a> : <span className="font-medium">{r.title}</span>}
                      {r.isFeatured && <Badge variant="accent">Featured</Badge>}
                      {r.verified && <Badge variant="outline">Verified</Badge>}
                    </div>
                    <p className="text-xs text-muted-foreground">{r.companyName} · {r.importSessionId ? 'AI import' : r.source}</p>
                    {r.importSessionId && can('ai:universal_import') && <Link className="text-xs underline" to={'/admin/content/ai-importer?session=' + r.importSessionId}>Open import session</Link>}
                  </td>
                  <td className="px-3 py-3"><Badge variant="outline">{r.publishAt ? 'Scheduled' : STATUS_LABEL[r.status]}</Badge>
                    {r.publishAt && <p className="mt-1 whitespace-nowrap text-xs text-muted-foreground">{new Date(r.publishAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })} IST</p>}
                  </td>
                  <td className="px-3 py-3 whitespace-nowrap text-muted-foreground">{r.lastDateToApply ? formatDate(r.lastDateToApply) : 'Not stated'}</td>
                  {visible.views && <td className="px-3 py-3 text-right tabular-nums">{r.views.toLocaleString('en-IN')}</td>}
                  {visible.clicks && <td className="px-3 py-3 text-right tabular-nums">{r.applyClicks.toLocaleString('en-IN')}</td>}
                  <td className="px-3 py-3">
                    <div className="flex flex-wrap justify-end gap-1.5">
                      <Button size="sm" variant="ghost" onClick={() => setPreview(r)}>Preview</Button>
                      {can('job:update') && (
                        <Button variant="ghost" size="sm" onClick={() => setEditing(r)} aria-label={`Edit ${r.title}`}>
                          <PencilIcon /> Edit
                        </Button>
                      )}
                      {JOB_ADMIN_ACTIONS.filter((action) => JOB_TRANSITIONS[action].from.includes(r.status) && can(JOB_TRANSITIONS[action].permission)
                        && (action !== 'cancel_schedule' || r.publishAt)
                        && (!(r.importSessionId || jobReviewRequired) || !['publish', 'schedule'].includes(action) || !['draft', 'pending_review'].includes(r.status))).map((action) => (
                        <Button
                          key={action}
                          variant={action === 'archive' ? 'ghost' : 'outline'}
                          size="sm"
                          disabled={single.isPending}
                          onClick={() => {
                            if (action === 'reject' || action === 'schedule' || action === 'archive') {
                              setDecision({ job: r, action });
                              return;
                            }
                            single.mutate({ id: r.id, action });
                          }}
                        >
                          {action === 'schedule' && r.publishAt ? 'Reschedule' : ACTION_LABEL[action]}
                        </Button>
                      ))}
                      {can('job:publish') && <Button size="sm" variant="ghost" disabled={verify.isPending} onClick={() => verify.mutate(r)}>{r.verified ? 'Unverify' : 'Verify'}</Button>}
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
function JobPreview({ job, onClose }: { job: AdminJobRow; onClose: () => void }) {
  const detail = useQuery({ queryKey: ['admin', 'job', job.id], queryFn: () => adminService.job(job.id) });
  const history = useQuery({ queryKey: ['admin', 'job-history', job.id], queryFn: () => adminService.jobHistory(job.id) });
  return <Card className="mb-4 space-y-4 p-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Preview · {job.title}</h2><Button variant="ghost" size="sm" onClick={onClose}>Close preview</Button></div>
    <QueryContent query={detail}>{detail.data && <p className="whitespace-pre-wrap text-sm">{detail.data.description}</p>}</QueryContent>
    <h3 className="font-medium">Job activity</h3>
    <QueryContent query={history}>
      {history.data?.length ? <ul className="space-y-1 text-sm">{history.data.map((entry) => <li key={entry.id}>{entry.action} · {new Date(entry.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}</li>)}</ul> :
        <p className="text-sm text-muted-foreground">No activity recorded.</p>}
    </QueryContent>
  </Card>;
}

function EditJobPanel({ job, onClose, onSaved }: { job: AdminJobRow; onClose: () => void; onSaved: () => void }) {
  const detail = useQuery({ queryKey: ['admin', 'job', job.id], queryFn: () => adminService.job(job.id) });
  return <Card className="mb-4 min-w-0 border-primary/40 p-4">
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-semibold">Edit “{job.title}”</h2>
      <Button variant="ghost" size="sm" onClick={onClose}>Close editor</Button>
    </div>
    <QueryContent query={detail}>{detail.data && <EditJobForm key={detail.data.id} job={detail.data} onSaved={onSaved} />}</QueryContent>
  </Card>;
}

function EditJobForm({ job, onSaved }: { job: AdminJobDetail; onSaved: () => void }) {
  const { can } = useAdminPerms();
  const deadline = jobDeadlineInput(job.lastDateToApply, job.deadlineHasTime);
  const [record, setRecord] = useState<ImportRecord | null>(null);
  const [changed, setChanged] = useState<Partial<Record<JobCatalog, string[]>>>({});
  const [created, setCreated] = useState<Partial<Record<JobCatalog, JobCatalogChoice[]>>>({});
  const [batchesEdited, setBatchesEdited] = useState(false);
  const original: Record<JobCatalog, string[]> = {
    companies: [job.companyId], categories: job.categoryId ? [job.categoryId] : [], locations: job.locationIds ?? [], skills: job.skillIds ?? [],
  };
  const displayed: Record<JobCatalog, JobCatalogChoice[]> = {
    companies: [{ id: job.companyId, name: job.companyName }],
    categories: job.category ? [{ id: job.category._id, name: job.category.name }] : [],
    locations: (job.locations ?? []).map((row) => ({ ...row, id: row._id })),
    skills: (job.skills ?? []).map((row) => ({ id: row._id, name: row.name })),
  };
  const save = useMutation({
    mutationFn: (data: FormData) => {
      const text = (name: string) => String(data.get(name) ?? '').trim();
      const day = text('deadline');
      const time = text('deadlineTime');
      const details = jobDetailFields(data);
      if (!batchesEdited) delete details.batches;
      const parsed = adminJobUpdateSchema.safeParse({
        ...details, title: text('title'), description: text('description'),
        jobType: text('jobType'), workMode: text('workMode'), experienceLevel: text('experienceLevel'), sector: text('sector'),
        applyMethod: text('applyMethod'), applyUrl: text('applyUrl') || null, applyEmail: text('applyEmail') || null,
        ...(day !== deadline.date || time !== deadline.time ? { lastDateToApply: jobDeadlineUtc(day, time) } : {}),
        ...(changed.companies && { companyId: text('companyId') }),
        ...(changed.categories && { categoryId: text('categoryId') || null }),
        ...(changed.locations && { locationIds: data.getAll('locationIds').map(String) }),
        ...(changed.skills && { skillIds: data.getAll('skillIds').map(String) }),
        isUrgent: data.has('urgent'),
      });
      if (!parsed.success) throw new Error(parsed.error.issues[0]?.message);
      return adminService.updateJob(job.id, parsed.data);
    },
    onSuccess: onSaved,
  });
  return <><form className="min-w-0 space-y-4" onSubmit={(event) => {
    event.preventDefault();
    if (!save.isPending) save.mutate(new FormData(event.currentTarget));
  }}>
    <label className="grid gap-1 text-sm">Title<Input name="title" minLength={3} maxLength={150} required defaultValue={job.title} /></label>
    <label className="grid gap-1 text-sm">Description<Textarea name="description" rows={6} minLength={20} maxLength={20000} required defaultValue={job.description} /></label>
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {([
        ['jobType', 'Employment type', JOB_TYPES], ['workMode', 'Work mode', WORK_MODES],
        ['experienceLevel', 'Experience level', EXPERIENCE_LEVELS], ['sector', 'Sector', JOB_SECTORS], ['applyMethod', 'Application method', APPLY_METHODS],
      ] as const).map(([name, label, options]) => <label className="grid gap-1 text-sm" key={name}>{label}<Select name={name} defaultValue={job[name]}>
        {options.map((option) => <option key={option} value={option}>{name === 'experienceLevel' && option in EXPERIENCE_LEVEL_LABELS
          ? EXPERIENCE_LEVEL_LABELS[option as keyof typeof EXPERIENCE_LEVEL_LABELS] : humanize(option)}</option>)}
      </Select></label>)}
      <label className="grid gap-1 text-sm">Application link<Input name="applyUrl" type="url" defaultValue={job.applyUrl ?? ''} /></label>
      <label className="grid gap-1 text-sm">Application email<Input name="applyEmail" type="email" defaultValue={job.applyEmail ?? ''} /></label>
    </div>
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {([['companies', 'Company'], ['categories', 'Category'], ['locations', 'Locations'], ['skills', 'Skills']] as const).map(([entity, label]) =>
        <JobCatalogPicker key={entity + ':' + (created[entity]?.length ?? 0)} entity={entity} label={label} name={catalogFields[entity]}
          initial={changed[entity] ?? original[entity]} lookup={can(catalogGrants[entity])} required={entity === 'companies'}
          multiple={entity === 'locations' || entity === 'skills'} suggestions={[...displayed[entity], ...(created[entity] ?? [])]}
          onSelect={(ids) => setChanged((current) => ({ ...current, [entity]: ids }))}
          onCreate={can(recordKinds[entity].permission) ? setRecord : undefined} />)}
    </div>
    <GraduationBatchPicker initial={job.batches} onEdit={() => setBatchesEdited(true)} />
    <JobDeadlineFields initialDate={deadline.date} initialTime={deadline.time} published={job.status === 'published'}
      original={job.lastDateToApply ? { utc: job.lastDateToApply, exact: job.deadlineHasTime } : undefined} />
    <label className="flex items-center gap-2 text-sm"><input name="urgent" type="checkbox" defaultChecked={job.isUrgent} />Urgent listing</label>
    <JobDetailFields detail={job} recruitment={Boolean(job.government)} />
    <JobSeoFields detail={job} jobId={job.id} companyName={job.companyName} />
    <MutationFeedback error={save.error} />
    <Button size="sm" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save changes'}</Button>
  </form>
    {record && <ImportRecordSheet record={record} onClose={() => setRecord(null)} onCreated={(choice) => {
      const entity = record.entity;
      const current = changed[entity] ?? original[entity];
      const next = entity === 'locations' || entity === 'skills' ? [...new Set([...current, choice.id])] : [choice.id];
      setChanged((prior) => ({ ...prior, [entity]: next }));
      setCreated((prior) => ({ ...prior, [entity]: [...(prior[entity] ?? []), choice] }));
      setRecord(null);
    }} />}
  </>;
}
